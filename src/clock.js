/**
 * Beat clock and lookahead scheduler.
 *
 * Foxy keeps musical time in beats, like FoxDot's TempoClock, and converts to
 * seconds only when an event is handed to a sink. The clock is injectable so
 * tests can drive it without real time.
 */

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
    constructor({bpm = 120, meter = [4, 4], time = () => Date.now() / 1000, latency = 0.25} = {}) {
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
    }

    get bpm() {
        return this._bpm;
    }

    set bpm(value) {
        this._bpm = positiveNumber(Number(value), "bpm");
    }

    get timestamp() {
        return this.time() - this.origin;
    }

    now() {
        return this.secondsToBeats(this.timestamp);
    }

    secondsToBeats(seconds) {
        return (this._bpm / 60) * Number(seconds);
    }

    beatsToSeconds(beats) {
        return (60 / this._bpm) * Number(beats);
    }

    beatDuration(beats = 1) {
        return this.beatsToSeconds(beats);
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
    constructor({clock, sink = () => {}, lookahead = 0.1} = {}) {
        if (!(clock instanceof Clock)) throw new TypeError("Scheduler needs a Clock");
        this.clock = clock;
        this.sink = sink;
        this.lookahead = positiveNumber(Number(lookahead), "lookahead");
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
        const effective = Math.max(now, this._lastSeconds);
        this._lastSeconds = effective;
        const horizonBeat = this.clock.secondsToBeats(effective + this.lookahead);
        const nowBeat = this.clock.secondsToBeats(effective);
        // A freshly started player that is already more than one lookahead
        // behind skips that history instead of replaying stale notes.
        const notBefore = nowBeat - this.clock.secondsToBeats(this.lookahead);
        for (const player of [...this.players]) {
            player.advanceUntil(horizonBeat, this.sink, notBefore);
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
