/**
 * Beat clock and lookahead scheduler.
 *
 * Foxy keeps musical time in beats, like FoxDot's TempoClock, and converts to
 * seconds only when an event is handed to a sink. The clock is injectable so
 * tests can drive it without real time.
 *
 * Tempo is a piecewise map rather than a single linear factor. Changing bpm
 * moves the *rate* of musical time, not the playhead: `clock.now()` is
 * continuous across tempo changes.
 */

const EPSILON = 1e-9;

function positiveNumber(value, label) {
    if (!Number.isFinite(value) || value <= 0) {
        throw new RangeError(`${label} must be a positive finite number, got ${value}`);
    }
    return value;
}

function normalizeMeter(meter) {
    if (typeof meter === "number") {
        positiveNumber(meter, "meter");
        return [meter, 4];
    }
    if (!Array.isArray(meter) || meter.length !== 2) {
        throw new TypeError("meter must be a number or [numerator, denominator]");
    }
    const [numerator, denominator] = meter;
    positiveNumber(numerator, "meter numerator");
    positiveNumber(denominator, "meter denominator");
    return [numerator, denominator];
}

export class Clock {
    constructor({bpm = 120, meter = [4, 4], time = () => Date.now() / 1000, latency = 0.1, origin = null} = {}) {
        this._bpm = positiveNumber(Number(bpm), "bpm");
        this.meter = normalizeMeter(meter);
        this.time = typeof time === "function" ? time : () => Number(time);
        // Musical zero is this clock's origin, in the same (audio) time domain
        // as `time`; event.seconds is therefore relative to it, and a WebAudio
        // sink can add it to its own currentTime. It defaults to the moment the
        // clock was created. A host whose transport has been running passes the
        // host's cycle origin instead, so Foxy starts at the phase the host is
        // already in and the two bar grids coincide (ADR 0005).
        //
        // This has to be an origin, not an offset on `time`: `timestamp` is
        // `time() - origin`, so a constant offset on the provider cancels.
        const now = this.time();
        if (origin === null || origin === undefined) {
            this.origin = now;
        } else {
            if (typeof origin !== "number" || !Number.isFinite(origin)) {
                throw new RangeError(`clock origin must be a finite time, got ${origin}`);
            }
            if (origin > now + EPSILON) {
                throw new RangeError("clock origin cannot be later than now; musical time would start before zero");
            }
            this.origin = origin;
        }
        this.latency = Number(latency);
        if (!Number.isFinite(this.latency) || this.latency < 0) {
            throw new RangeError("clock latency must be a non-negative finite number");
        }
        // Tempo segments are sorted by musical time. Each one says: from this
        // beat/second onward, one beat is worth 60/bpm seconds.
        this._segments = [{startBeat: 0, startSeconds: 0, bpm: this._bpm}];
    }

    get bpm() {
        return this._segmentAtBeat(this.now()).bpm;
    }

    set bpm(value) {
        // Low-level setter: immediate and beat-continuous. Quantized tempo
        // changes belong on scheduleBpm()/the session.
        this.scheduleBpm(value, {at: "now"});
    }

    get timestamp() {
        return this.time() - this.origin;
    }

    now() {
        return this.secondsToBeats(this.timestamp);
    }

    /**
     * Move the clock's origin to a new grid.
     *
     * The tempo map is relative to the origin, so moving the origin moves
     * every beat's audio time with it: the players keep their beat numbers
     * and follow the grid. That is what makes a small correction small
     * (ADR 0006).
     *
     * Returns how far the grid moved, in seconds, and how much the playhead's
     * beat number changed. The scheduler's baseline and the players have to
     * be told about the first; the second is what a voice that has to *join*
     * the grid is measured against.
     */
    reanchor(origin) {
        const value = Number(origin);
        if (typeof origin !== "number" || !Number.isFinite(value)) {
            throw new RangeError(`clock origin must be a finite time, got ${origin}`);
        }
        const now = this.time();
        if (value > now + EPSILON) {
            throw new RangeError("clock origin cannot be later than now; musical time would start before zero");
        }
        const before = this.now();
        const deltaSeconds = value - this.origin;
        // The whole map moves with the origin: the tempo history is a model of
        // the host's tempo, and the host moves its own history when it
        // re-anchors. The playhead's beat number shifts by the same amount,
        // so it stays in the same segment and keeps its rate.
        this.origin = value;
        return {deltaSeconds, shiftBeats: before - this.now()};
    }

    secondsToBeats(seconds) {
        const value = Number(seconds);
        const segment = this._segmentAtSeconds(value);
        return segment.startBeat + (value - segment.startSeconds) * (segment.bpm / 60);
    }

    beatsToSeconds(beats) {
        const value = Number(beats);
        const segment = this._segmentAtBeat(value);
        return segment.startSeconds + (value - segment.startBeat) * (60 / segment.bpm);
    }

    /**
     * Duration of `beats` at the tempo active at `atBeat` (default: now).
     *
     * This is not `beatsToSeconds()`: that converts an absolute musical
     * position to an absolute wall-clock time. Durations must always use the
     * tempo segment active when the event happens, otherwise a tempo change
     * silently stretches or compresses already-scheduled notes.
     */
    beatDuration(beats = 1, atBeat = this.now()) {
        const value = Number(beats);
        const segment = this._segmentAtBeat(Number(atBeat));
        return value * (60 / segment.bpm);
    }

    /**
     * Change tempo at a musical boundary.
     *
     * `at`: "now" | "beat" | "bar" (default) | absolute beat number.
     * Returns the clock for chaining.
     */
    scheduleBpm(value, {at = "bar"} = {}) {
        const bpm = positiveNumber(Number(value), "bpm");
        let beat;
        if (at === "now" || at === false) beat = this.now();
        else if (at === "beat") beat = this.nextAt(1);
        else if (at === "bar" || at === true) beat = this.nextBar();
        else if (typeof at === "number" && Number.isFinite(at)) {
            if (at < this.now() - EPSILON) {
                throw new RangeError("cannot schedule bpm in the past; use {at: 'now'}");
            }
            beat = at;
        } else throw new TypeError("scheduleBpm at must be 'now', 'beat', 'bar', or a beat number");
        this._addSegment(beat, bpm);
        return this;
    }

    _segmentAtBeat(beat) {
        const segments = this._segments;
        let found = segments[0];
        for (let index = 0; index < segments.length; index += 1) {
            if (segments[index].startBeat <= beat + EPSILON) found = segments[index];
            else break;
        }
        return found;
    }

    _segmentAtSeconds(seconds) {
        const segments = this._segments;
        let found = segments[0];
        for (let index = 0; index < segments.length; index += 1) {
            if (segments[index].startSeconds <= seconds + EPSILON) found = segments[index];
            else break;
        }
        return found;
    }

    _addSegment(startBeat, bpm) {
        const nowBeat = this.now();
        let beat = Number(startBeat);
        const immediate = !Number.isFinite(beat) || beat <= nowBeat + EPSILON;
        if (immediate) beat = nowBeat;

        const active = this._segmentAtBeat(beat);
        if (active && Math.abs(active.bpm - bpm) < EPSILON) return;

        // Replace any segment at the same musical position.
        this._segments = this._segments.filter((segment) => Math.abs(segment.startBeat - beat) > EPSILON);
        this._segments.push({startBeat: beat, startSeconds: 0, bpm});
        this._segments.sort((a, b) => a.startBeat - b.startBeat);
        this._recomputeSegments();
    }

    _recomputeSegments() {
        const segments = this._segments;
        if (segments.length === 0) return;
        if (Math.abs(segments[0].startBeat) < EPSILON) segments[0].startSeconds = 0;
        for (let index = 1; index < segments.length; index += 1) {
            const previous = segments[index - 1];
            const current = segments[index];
            current.startSeconds =
                previous.startSeconds + (current.startBeat - previous.startBeat) * (60 / previous.bpm);
        }
    }

    /** FoxDot: (numerator / denominator) * 4 beats. */
    barLength() {
        return (this.meter[0] / this.meter[1]) * 4;
    }

    bars(n = 1) {
        return this.barLength() * n;
    }

    /** FoxDot's next_bar: always the *next* bar, even on a bar line. */
    nextBar() {
        const length = this.barLength();
        return (Math.floor(this.now() / length) + 1) * length;
    }

    /** The next beat where `beat % size === offset`. */
    nextAt(size, offset = 0) {
        return Math.floor(this.now() / size) * size + size + offset;
    }
}

export class Scheduler {
    constructor({
        clock,
        sink = () => {},
        lookahead = 0.1,
        lateGrace = null,
        resumeAfter = null,
        tickSource = null,
        onError = null,
    } = {}) {
        if (!(clock instanceof Clock)) throw new TypeError("Scheduler needs a Clock");
        this.clock = clock;
        this.sink = sink;
        this.lookahead = positiveNumber(Number(lookahead), "lookahead");
        // How late a step may be and still be emitted. Defaults to one beat at
        // the current tempo: a step that is only just late still sounds, but a
        // stall no longer dumps a bar of stale notes into the sink.
        this.lateGrace = lateGrace === null
            ? null
            : positiveNumber(Number(lateGrace), "lateGrace");
        // A gap longer than this means the session was away (a background tab,
        // a long GC): the backlog is skipped instead of replayed.
        this.resumeAfter = resumeAfter === null
            ? null
            : positiveNumber(Number(resumeAfter), "resumeAfter");
        // A tick source takes a callback and returns an unsubscribe function.
        // The default wraps setInterval; a host can pass the audio thread's
        // clock instead, which the browser never throttles.
        this.tickSource = typeof tickSource === "function" ? tickSource : null;
        this.onError = typeof onError === "function" ? onError : null;
        this.players = new Set();
        this._ticked = new WeakSet();
        this._unsubscribe = null;
        this._lastSeconds = -Infinity;
    }

    add(player) {
        if (!player || typeof player.advanceUntil !== "function") {
            throw new TypeError("Scheduler can only add objects with advanceUntil()");
        }
        this.players.add(player);
        return player;
    }

    remove(player) {
        this.players.delete(player);
        return player;
    }

    clear() {
        for (const player of this.players) {
            if (typeof player.reset === "function") player.reset();
            else player.stop();
        }
        this.players.clear();
        return this;
    }

    /** Schedule every event due before `nowSeconds + lookahead`. */
    tick(nowSeconds = this.clock.timestamp) {
        const now = Number(nowSeconds);
        if (!Number.isFinite(now)) throw new TypeError("Scheduler.tick() needs a finite time");
        // Never move backwards: that would replay events.
        const previous = this._lastSeconds;
        const effective = Math.max(now, previous);
        this._lastSeconds = effective;
        const horizonBeat = this.clock.secondsToBeats(effective + this.lookahead);
        const nowBeat = this.clock.secondsToBeats(effective);
        // A step that is only slightly late is still emitted (the sink clamps a
        // past deadline to "now"), so a short hiccup does not punch a hole in
        // the music. The grace window is one beat: the old window was a whole
        // bar, which turned a one-second stall into a burst of stale notes.
        const resumeAfter = this.resumeAfter ?? this.clock.beatDuration(this.clock.barLength(), nowBeat);
        const resumed = Number.isFinite(previous) && effective - previous > resumeAfter;
        // Durations are converted with the tempo at the current beat, never
        // with the clock's current bpm: after a tempo change the two differ.
        const beatSeconds = this.clock.beatDuration(1, nowBeat);
        const lookaheadBeats = this.lookahead / beatSeconds;
        // How late a step may be. By default a step may be late by its own
        // length; `lateGrace` caps that (in seconds, so it follows the tempo).
        const graceBeats = this.lateGrace === null ? 1 : this.lateGrace / beatSeconds;
        const stepGraceBeats = this.lateGrace === null ? Infinity : graceBeats;
        for (const player of [...this.players]) {
            try {
                // A player that has not advanced a step yet has no history to
                // keep: it starts at the current position, not a beat ago.
                // Rests do not emit events, so "has it played" is not the test.
                // A foreign player may not expose a cursor at all; the
                // scheduler remembers that it has ticked it before.
                const fresh = typeof player.step === "number"
                    ? !(player.step > 0)
                    : !this._ticked.has(player);
                this._ticked.add(player);
                const threshold = fresh || resumed ? nowBeat - lookaheadBeats : nowBeat - graceBeats;
                // A step may be late by less than its own length, and never by
                // more than the configured grace. The rule is evaluated per
                // step, with that step's own duration. A player that does not
                // know the rule ignores the extra argument.
                const stepThreshold = !fresh && !resumed
                    ? (dur) => nowBeat - Math.min(dur, stepGraceBeats)
                    : null;
                player.advanceUntil(horizonBeat, this.sink, threshold, stepThreshold);
            } catch (error) {
                // One bad player must not starve the rest of the set.
                if (this.onError) this.onError(error, player);
                else throw error;
            }
        }
        return this;
    }

    /**
     * Start pumping. `tickSource` takes a callback and returns an
     * unsubscribe function; the default is a `setInterval` at `intervalMs`.
     * A host passes its audio-thread clock so the scheduler cannot be
     * throttled by the browser.
     */
    start({intervalMs = 25, tickSource = this.tickSource} = {}) {
        if (this._unsubscribe) return this;
        const source = typeof tickSource === "function" ? tickSource : null;
        if (source) {
            const unsubscribe = source(() => this.tick(this.clock.timestamp));
            this._unsubscribe = typeof unsubscribe === "function" ? unsubscribe : () => {};
            return this;
        }
        positiveNumber(Number(intervalMs), "intervalMs");
        const timer = setInterval(() => this.tick(this.clock.timestamp), intervalMs);
        this._unsubscribe = () => clearInterval(timer);
        return this;
    }

    stop() {
        // Release the field first: a throwing unsubscribe must not wedge the
        // scheduler, and a later start() must be able to subscribe again.
        const unsubscribe = this._unsubscribe;
        this._unsubscribe = null;
        if (unsubscribe) unsubscribe();
        return this;
    }

    /**
     * Move the scheduler's baseline after the clock's origin moved.
     *
     * The baseline lives in the origin-relative domain (`clock.timestamp`), so
     * moving the origin by `deltaSeconds` moves that domain by the same
     * amount. Without this the "never rewind" clamp would pin the scheduler
     * to the old grid and the session would go silent (ADR 0006).
     */
    rebase(deltaSeconds) {
        const delta = Number(deltaSeconds);
        if (!Number.isFinite(delta)) throw new TypeError("Scheduler.rebase needs a finite delta");
        if (Number.isFinite(this._lastSeconds)) this._lastSeconds -= delta;
        return this;
    }
}

let defaultClock = new Clock();

export function getDefaultClock() {
    return defaultClock;
}

export function setDefaultClock(clock) {
    if (!(clock instanceof Clock)) throw new TypeError("setDefaultClock expects a Clock");
    defaultClock = clock;
    return defaultClock;
}
