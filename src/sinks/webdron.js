/**
 * Convenience bridge for running Foxy inside a webdron runtime.
 *
 * webdron uses superdough for sample playback (its `sd()` path) and exposes
 * an AudioContext (`ac`) + cps (`getCps`). Foxy stays standalone: this helper
 * only wires those pieces together.
 *
 * "Foxy + sd()" means: Foxy schedules FoxDot-style patterns, superdough renders
 * the audio; webdron's own sd()/Strudel patterns can play at the same time
 * because they share the same superdough backend and AudioContext.
 *
 * This is a thin adapter over FoxySession. `player(name)` is memoized, so two
 * calls with the same name return the same player.
 */
import {Clock} from "../clock.js";
import {createSession} from "../session.js";
import {createSuperdoughSink, syncClockBpm} from "./superdough.js";

export function createWebdronBridge(options = {}) {
    const {
        audioContext,
        getTime,
        superdough,
        getCps,
        bpm = 120,
        latency = 0.1,
        origin = null,
        beatsPerCycle = 4,
        lookahead = 0.1,
        tickSource = null,
        lateGrace = null,
        resumeAfter = null,
        sampleMap,
        useDefaultSampleMap = true,
        mapEvent,
        orbit,
        onError,
    } = options;

    const ac = audioContext ?? globalThis.__webdronAc;
    const timeFn = getTime ?? (ac ? () => ac.currentTime : undefined);
    if (typeof superdough !== "function") {
        throw new TypeError("createWebdronBridge needs a superdough function");
    }
    if (typeof timeFn !== "function") {
        throw new TypeError("createWebdronBridge needs getTime() or an AudioContext");
    }

    const cps = typeof getCps === "function" ? getCps : undefined;
    const clock = new Clock({bpm, time: timeFn, latency, origin});
    const session = createSession({
        clock,
        lookahead,
        tickSource,
        lateGrace,
        resumeAfter,
        defaultQuantise: options.defaultQuantise,
        updateQuantise: options.updateQuantise ?? "step",
        onError,
        sink: createSuperdoughSink({
            superdough,
            getTime: timeFn,
            clock,
            latency,
            cps: cps ?? undefined,
            beatsPerCycle,
            sampleMap,
            useDefaultSampleMap,
            mapEvent,
            orbit,
            onError: (error, event) => session.reportError(error, event?.player ?? null, event),
        }),
    });

    function syncTempo() {
        if (cps) return syncClockBpm(session.clock, cps, beatsPerCycle);
        return session.clock.bpm;
    }

    syncTempo();

    return {
        clock: session.clock,
        scheduler: session.scheduler,
        session,
        voice: (name) => session.voice(name),
        player: (name) => session.player(name),
        syncTempo,
        audioContext: ac,
    };
}
