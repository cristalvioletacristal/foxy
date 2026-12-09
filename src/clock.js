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
    constructor({bpm = 120, meter = [4, 4], time = () => Date.now() / 1000, latency = 0.1} = {}) {
        this._bpm = positiveNumber(Number(bpm), "bpm");
        this.meter = normalizeMeter(meter);
        this.time = typeof time === "function" ? time : () => Number(time);
        if (typeof this.time !== "function") throw new TypeError("clock time must be a function or number");
        // Musical time starts at zero when the clock is created; event.seconds
        // is therefore relative to this origin, which a WebAudio sink can add
        // to its own currentTime.
        this.origin = this.time();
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
    constructor({clock, sink = () => {}, lookahead = 0.1, onError = null} = {}) {
        if (!(clock instanceof Clock)) throw new TypeError("Scheduler needs a Clock");
        this.clock = clock;
        this.sink = sink;
        this.lookahead = positiveNumber(Number(lookahead), "lookahead");
        this.onError = typeof onError === "function" ? onError : null;
        this.players = new Set();
        this._timer = null;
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
        const effective = Math.max(now, this._lastSeconds);
        this._lastSeconds = effective;
        const horizonBeat = this.clock.secondsToBeats(effective + this.lookahead);
        const nowBeat = this.clock.secondsToBeats(effective);
        // Fresh players skip history older than one lookahead window. Already
        // playing players get more leeway (late ticks happen), but after a real
        // gap (pause/tab sleep/long GC) we drop missed notes instead of dumping a
        // backlog into the audio scheduler.
        const lookaheadBeats = (this.clock.bpm / 60) * this.lookahead;
        const notBefore = nowBeat - lookaheadBeats;
        const barSeconds = this.clock.beatDuration(this.clock.barLength(), nowBeat);
        const resumed = Number.isFinite(previous) && effective - previous > barSeconds;
        const staleBefore = resumed ? notBefore : nowBeat - Math.max(lookaheadBeats * 2, this.clock.barLength());
        for (const player of [...this.players]) {
            try {
                const threshold = player.eventsPlayed === 0 ? notBefore : staleBefore;
                player.advanceUntil(horizonBeat, this.sink, threshold);
            } catch (error) {
                // One bad player must not starve the rest of the set.
                if (this.onError) this.onError(error, player);
                else throw error;
            }
        }
        return this;
    }

    /** Convenience for browser hosts; tests should call tick() directly. */
    start({intervalMs = 25} = {}) {
        if (this._timer) return this;
        positiveNumber(Number(intervalMs), "intervalMs");
        this._timer = setInterval(() => this.tick(this.clock.timestamp), intervalMs);
        return this;
    }

    stop() {
        if (this._timer) clearInterval(this._timer);
        this._timer = null;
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
