/**
 * FoxySession — the live-coding seam.
 *
 * One long-lived object owns the clock, scheduler, player registry, sink and
 * lifecycle. Editors evaluate code and call `session.voice(name).play(...)` (or
 * the explicit `session.play(name, synth, value, options)`); re-evaluating a
 * name updates the existing player instead of creating a duplicate.
 *
 * The session does not evaluate JavaScript. The host (webdron, a browser
 * console, a standalone page) owns code evaluation and calls this API.
 */

import {Clock, Scheduler} from "./clock.js";
import {isPlainObject} from "./internal.js";
import {Player} from "./player.js";

/**
 * Normalize the short live-coding play form.
 *
 *   play("x.o-x.o-", {dur})          -> ["play", "x.o-x.o-", {dur}]
 *   play("saw", [0, 3, 7], {dur})    -> ["saw", [0, 3, 7], {dur}]
 *   play("play", "x.o-x.o-", {dur})  -> ["play", "x.o-x.o-", {dur}]
 *
 * A plain object as the second argument means "these are options"; anything
 * else is an explicit synth/value pair. This is intentionally not synth-name
 * sniffing: the core has no synth registry.
 */
function normalizePlayCall(synthOrValue, value, options) {
    if (typeof synthOrValue !== "string" || synthOrValue.length === 0) {
        throw new TypeError("voice.play() needs a non-empty synth name or play string");
    }
    if (options === undefined && (value === undefined || isPlainObject(value))) {
        return ["play", synthOrValue, value ?? {}];
    }
    return [synthOrValue, value, options ?? {}];
}

function createVoice(player) {
    const voice = {
        name: player.name,
        player,
        play(...args) {
            player.play(...normalizePlayCall(...args));
            return voice;
        },
        stop() {
            player.stop();
            return voice;
        },
        reset() {
            player.reset();
            return voice;
        },
        hush() {
            player.hush();
            return voice;
        },
        setQuantise(policy) {
            player.setQuantise(policy);
            return voice;
        },
        setRelock(policy) {
            player.setRelock(policy);
            return voice;
        },
    };
    for (const key of ["clock", "scheduler", "playing", "synth", "nextBeat", "eventsPlayed", "errored"]) {
        Object.defineProperty(voice, key, {
            enumerable: true,
            get: () => player[key],
        });
    }
    Object.defineProperty(voice, "quantise", {
        enumerable: true,
        get: () => player.updateQuantise,
    });
    return Object.freeze(voice);
}

/** A duration in seconds: finite and positive, like the scheduler's. */
function positiveSeconds(value, name) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds) || seconds <= 0) {
        throw new RangeError(`session ${name} must be a positive number of seconds`);
    }
    return seconds;
}

export class FoxySession {
    constructor(options = {}) {
        const {
            clock: providedClock,
            scheduler: providedScheduler,
            sink,
            bpm = 120,
            meter = [4, 4],
            time,
            latency = 0.1,
            origin = null,
            lookahead = 0.1,
            intervalMs = 25,
            tickSource = null,
            lateGrace = null,
            resumeAfter = null,
            defaultQuantise = "bar",
            updateQuantise = "step",
            onError = null,
            onPlayerError = "quarantine",
            autoStart = false,
        } = options;

        // A provided clock owns its own origin: `origin` only applies when the
        // session builds the clock.
        this.clock = providedClock ?? new Clock({bpm, meter, time, latency, origin});
        this.defaultQuantise = defaultQuantise;
        this.updateQuantise = updateQuantise;
        // The default re-lock policy: when a voice joins a new grid, what it
        // plays when it joins, and what a sub-bar correction does (ADR 0006).
        this.defaultRelock = {when: "bar", phase: "preserve", small: "shift", ...(options.relock ?? {})};
        this.onPlayerError = onPlayerError;
        this.players = new Map();
        this._voices = new WeakMap();
        this._listeners = new Map();
        this._running = false;
        this._intervalMs = intervalMs;
        this._lastError = null;

        // Wrap the sink so a throwing sink cannot stop the clock either. When a
        // scheduler is injected (tests, custom hosts), wrap the sink it already
        // has unless the caller passed an explicit one.
        const baseSink =
            typeof sink === "function" ? sink : (providedScheduler?.sink ?? (() => {}));
        const safeSink = (event) => {
            try {
                baseSink(event);
            } catch (error) {
                this._reportError(error, event?.player ?? null, event);
            }
        };

        this.scheduler =
            providedScheduler ??
            new Scheduler({
                clock: this.clock,
                sink: safeSink,
                lookahead,
                lateGrace,
                tickSource,
                onError: (error, player) => this._handlePlayerError(error, player),
            });
        // A provided scheduler still routes through the session.
        this.scheduler.sink = safeSink;
        this.scheduler.onError = (error, player) => this._handlePlayerError(error, player);
        // The scheduler options apply to an injected scheduler too: the host's
        // audio-thread clock should drive the session whoever built it.
        if (tickSource !== null) {
            if (typeof tickSource !== "function") {
                throw new TypeError("session tickSource must be a function");
            }
            this.scheduler.tickSource = tickSource;
        }
        if (lateGrace !== null) this.scheduler.lateGrace = positiveSeconds(lateGrace, "lateGrace");
        if (resumeAfter !== null) this.scheduler.resumeAfter = positiveSeconds(resumeAfter, "resumeAfter");

        if (typeof onError === "function") this.on("error", onError);
        if (autoStart) this.start();
    }

    /** The stable player for `name`; creates it on first use. */
    player(name) {
        const key = String(name ?? "p1");
        let player = this.players.get(key);
        if (!player) {
            player = new Player(key, {
                clock: this.clock,
                scheduler: this.scheduler,
                defaultQuantise: this.defaultQuantise,
                updateQuantise: this.updateQuantise,
            });
            this.players.set(key, player);
        }
        return player;
    }

    /**
     * The live-coding handle for `name`.
     *
     * A voice is stable for a name and delegates to the same Player:
     * `voice.play("x.o-x.o-", {dur})` uses the percussion synth `play`, while
     * `voice.play("saw", [0, 3, 7], {dur})` names a pitched synth explicitly.
     * Use `session.player(name)` for the low-level Player.
     */
    voice(name) {
        const player = this.player(name);
        let voice = this._voices.get(player);
        if (!voice) {
            voice = createVoice(player);
            this._voices.set(player, voice);
        }
        return voice;
    }

    /** Create-or-update a player with the explicit `play(synth, value, options)` form. */
    play(name, synth, value, options = {}) {
        return this.player(name).play(synth, value, options);
    }

    /** Graceful stop: the player stops before its next step. */
    stop(name) {
        if (name === undefined) return this.hush();
        const player = this.players.get(String(name));
        if (player) player.stop();
        return this;
    }

    /**
     * Choose when a re-evaluation of a voice is heard.
     *
     * `"step"` (the default, and FoxDot's behaviour) swaps the pattern at the
     * next step; `"bar"` swaps it on the next bar and restarts the pattern
     * from its first step. The setting is sticky per player.
     */
    setQuantise(name, policy) {
        this.player(name).setQuantise(policy);
        return this;
    }

    /**
     * Sticky per-player re-lock policy: when the voice joins a new grid, what
     * it plays when it joins, and what a sub-bar correction does (ADR 0006).
     */
    setRelock(name, policy) {
        this.player(name).setRelock(policy);
        return this;
    }

    /** Silence everything now and cancel pending edits. */
    hush() {
        for (const player of this.players.values()) player.hush();
        this.scheduler.players.clear();
        return this;
    }

    /** Keep only `name` playing; silence the rest. */
    only(name) {
        const keep = String(name);
        for (const [key, player] of this.players) {
            if (key !== keep) player.hush();
        }
        // The scheduler is the source of truth for what actually ticks, so
        // silence foreign/raw players that never went through this session too.
        for (const player of [...this.scheduler.players]) {
            if (player.name === keep) continue;
            if (typeof player.hush === "function") player.hush();
            else if (typeof player.stop === "function") player.stop();
            this.scheduler.players.delete(player);
        }
        return this;
    }

    start(options = {}) {
        if (this._running) return this;
        if (options.tickSource !== undefined) {
            if (options.tickSource !== null && typeof options.tickSource !== "function") {
                throw new TypeError("session tickSource must be a function");
            }
            this.scheduler.tickSource = options.tickSource;
        }
        // Start first: a tick source that throws must not leave the session
        // marked as running, or it could never be started again.
        this.scheduler.start({
            intervalMs: options.intervalMs ?? this._intervalMs,
            tickSource: options.tickSource ?? this.scheduler.tickSource,
        });
        this._running = true;
        return this;
    }

    pause() {
        this._running = false;
        this.scheduler.stop();
        return this;
    }

    dispose() {
        // The scheduler's unsubscribe may throw; the rest of the teardown must
        // still happen.
        try {
            this.pause();
        } finally {
            this.scheduler.onError = null;
            this._listeners.clear();
        }
        return this;
    }

    get running() {
        return this._running;
    }

    get bpm() {
        return this.clock.bpm;
    }

    /** FoxDot-style tempo change: applies at the next bar by default. */
    set bpm(value) {
        this.setBpm(value);
    }

    setBpm(value, {at = "bar"} = {}) {
        this.clock.scheduleBpm(value, {at});
        return this;
    }

    on(event, handler) {
        if (typeof handler !== "function") throw new TypeError("session.on() needs a handler");
        const key = String(event);
        if (!this._listeners.has(key)) this._listeners.set(key, new Set());
        this._listeners.get(key).add(handler);
        return () => this.off(key, handler);
    }

    off(event, handler) {
        this._listeners.get(String(event))?.delete(handler);
        return this;
    }

    _emit(event, payload) {
        for (const handler of this._listeners.get(event) ?? []) {
            try {
                handler(payload);
            } catch {
                // A broken listener must not take the clock down either.
            }
        }
    }

    /** Report an error from a host/sink through the session error channel. */
    reportError(error, player = null, event = null) {
        this._reportError(error, player, event);
        return this;
    }

    _reportError(error, player, event = null) {
        const name = typeof player === "string" ? player : (player?.name ?? null);
        this._lastError = {error, player: name, time: this.clock.now()};
        this._emit("error", {error, player: name, time: this.clock.now(), event});
    }

    _handlePlayerError(error, player) {
        if (!player) {
            this._reportError(error, null);
            return;
        }
        player.errored = error;
        if (this.onPlayerError !== "continue") {
            // Quarantine: stop this voice but keep its definition for status().
            if (typeof player.quarantine === "function") player.quarantine(error);
            else {
                player.hush();
                player.errored = error;
            }
            this.scheduler.players.delete(player);
        }
        this._reportError(error, player);
    }

    /**
     * Move the session's grid to a new origin.
     *
     * The clock's origin *is* the grid: moving it moves every beat's audio
     * time with it, so the voices follow (ADR 0006). The scheduler's baseline
     * is rebased into the new domain and the sink reads the clock's origin
     * live, so nothing is left on the old grid.
     *
     * A voice can also *join* the grid: its next step is placed on the new bar
     * grid, keeping its place in the pattern (`phase: "preserve"`) or starting
     * the pattern again (`phase: "restart"`).
     *
     * Options override the session default and a voice's own policy:
     * - `when`: "bar" | "step" | "now" — when a voice joins
     * - `phase`: "preserve" | "restart" — what it plays when it joins
     * - `small`: "shift" | "join" — what a sub-bar correction does
     */
    reanchor(origin, options = {}) {
        const previousOrigin = this.clock.origin;
        const {deltaSeconds, shiftBeats} = this.clock.reanchor(origin);
        this.scheduler.rebase(deltaSeconds);
        const bar = this.clock.barLength();
        const now = this.clock.now();
        // A correction smaller than a beat is a shift: the voices move with
        // the grid. A bigger one means the voices have to catch up and join.
        const isSmall = Math.abs(shiftBeats) < 1;
        const voices = [];
        for (const player of this.players.values()) {
            const policy = {...this.defaultRelock, ...(player.relock ?? {}), ...options};
            const join = !isSmall || policy.small === "join";
            if (!join || !player.playing) continue;
            // Where the voice would be if it had followed the grid: its beat
            // number minus the shift the playhead took.
            const caughtUp = player.nextBeat - shiftBeats;
            let target = Math.max(caughtUp, now);
            if (policy.when === "bar") {
                target = Math.ceil(target / bar) * bar;
            } else if (policy.when === "step") {
                const step = player.currentStepDuration();
                if (step > 0) target = caughtUp + Math.ceil((target - caughtUp) / step) * step;
            }
            player.rebase({target, restart: policy.phase === "restart"});
            voices.push({name: player.name, beat: target, restart: policy.phase === "restart"});
        }
        const report = {
            at: now,
            from: previousOrigin,
            origin,
            shiftBeats,
            deltaSeconds,
            small: isSmall,
            voices,
        };
        this._lastRelock = report;
        this._emit("relock", report);
        return report;
    }

    /**
     * Align the session's grid with a reference grid.
     *
     * A host describes its own grid the way the transport does: the audio time
     * of its beat zero (`origin`) and its rate in beats per second (`rate`).
     * The session measures how far its own grid is from that and corrects the
     * difference.
     *
     * It does **not** adopt the reference's origin. A host whose tempo
     * changed has a *piecewise* map: its origin jumps by the whole elapsed
     * time, while its grid moves by a tick. Adopting the origin would put
     * Foxy hundreds of beats away from the host (ADR 0006).
     *
     * Returns the re-lock report, or null when the grids already agree (or
     * when the two rates disagree, in which case the difference is a tempo
     * disagreement rather than a phase).
     */
    alignTo({origin, rate, at = null, offset = 0, tolerance = 0.01} = {}) {
        const value = Number(origin);
        const beatsPerSecond = Number(rate);
        if (typeof origin !== "number" || !Number.isFinite(value)) {
            throw new RangeError(`alignTo needs a finite origin, got ${origin}`);
        }
        if (!Number.isFinite(beatsPerSecond) || beatsPerSecond <= 0) {
            throw new RangeError(`alignTo needs a positive rate, got ${rate}`);
        }
        // The two grids must move at the same rate, or the difference between
        // them is a tempo disagreement, not a phase.
        if (Math.abs(this.clock.bpm / 60 - beatsPerSecond) > 0.01 * beatsPerSecond) return null;
        const when = at === null ? this.clock.time() : Number(at);
        const reference = offset + beatsPerSecond * (when - value);
        // The grids agree when the difference is a whole number of bars: a
        // numbering offset (the session and the host's transport started at
        // different times) is not a phase error, and correcting it would move
        // the grid by minutes. The correction is the smallest one that aligns
        // them — the phase error within the bar.
        const bar = this.clock.barLength();
        // A second time sample can cross an audio render quantum and look like a phase error.
        const raw = this.clock.secondsToBeats(when - this.clock.origin) - reference;
        let errorBeats = ((raw % bar) + bar) % bar;
        if (errorBeats > bar / 2) errorBeats -= bar;
        if (Math.abs(errorBeats) < tolerance) return null;
        const deltaSeconds = errorBeats / beatsPerSecond;
        // The origin cannot be in the future: musical time would start before
        // zero. A correction that overshoots is clamped and the next tick
        // finishes it.
        const target = Math.min(this.clock.origin + deltaSeconds, this.clock.time());
        return this.reanchor(target);
    }

    status() {
        const beat = this.clock.now();
        const barLength = this.clock.barLength();
        return {
            running: this._running,
            bpm: this.clock.bpm,
            beat,
            bar: Math.floor(beat / barLength) + 1,
            players: [...this.players.values()].map((player) => ({
                name: player.name,
                playing: player.playing,
                synth: player.synth,
                nextBeat: player.nextBeat,
                eventsPlayed: player.eventsPlayed,
                errored: player.errored ? String(player.errored?.message ?? player.errored) : null,
            })),
            lastError: this._lastError
                ? {
                      message: String(this._lastError.error?.message ?? this._lastError.error),
                      player: this._lastError.player,
                  }
                : null,
            relock: this._lastRelock ?? null,
        };
    }
}

export function createSession(options = {}) {
    return new FoxySession(options);
}
