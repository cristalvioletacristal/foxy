/**
 * FoxySession — the live-coding seam.
 *
 * One long-lived object owns the clock, scheduler, player registry, sink and
 * lifecycle. Editors evaluate code and call `session.play(...)`; re-evaluating
 * a name updates the existing player instead of creating a duplicate.
 *
 * The session does not evaluate JavaScript. The host (webdron, a browser
 * console, a standalone page) owns code evaluation and calls this API.
 */

import {Clock, Scheduler} from "./clock.js";
import {Player} from "./player.js";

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
            lookahead = 0.1,
            intervalMs = 25,
            defaultQuantise = "bar",
            updateQuantise = "step",
            onError = null,
            onPlayerError = "quarantine",
            autoStart = false,
        } = options;

        this.clock = providedClock ?? new Clock({bpm, meter, time, latency});
        this.defaultQuantise = defaultQuantise;
        this.updateQuantise = updateQuantise;
        this.onPlayerError = onPlayerError;
        this.players = new Map();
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
                onError: (error, player) => this._handlePlayerError(error, player),
            });
        // A provided scheduler still routes through the session.
        this.scheduler.sink = safeSink;
        this.scheduler.onError = (error, player) => this._handlePlayerError(error, player);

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

    /** Create-or-update a player. */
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
        this._running = true;
        this.scheduler.start({intervalMs: options.intervalMs ?? this._intervalMs});
        return this;
    }

    pause() {
        this._running = false;
        this.scheduler.stop();
        return this;
    }

    dispose() {
        this.pause();
        this.scheduler.onError = null;
        this._listeners.clear();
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
        };
    }
}

export function createSession(options = {}) {
    return new FoxySession(options);
}
