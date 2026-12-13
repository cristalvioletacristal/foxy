import {Clock} from "./clock.js";
import {createSession} from "./session.js";
import {createSuperdoughSink, syncClockBpm} from "./sinks/superdough.js";

/**
 * Livecoding-friendly Foxy runtime.
 *
 * Designed for editor/global use (webdron, standalone demos).
 * Keeps players by name so re-evaluating code updates patterns instead of
 * spawning duplicate schedulers. This is a thin adapter over FoxySession.
 */
export function createFoxyRuntime(options = {}) {
    const {
        superdough,
        getTime,
        audioContext,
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
        defaultQuantise = "bar",
        updateQuantise = "step",
    } = options;

    if (typeof superdough !== "function") {
        throw new TypeError("createFoxyRuntime needs a superdough function");
    }
    const timeFn = getTime ?? (audioContext ? () => audioContext.currentTime : undefined);
    if (typeof timeFn !== "function") {
        throw new TypeError("createFoxyRuntime needs getTime() or audioContext");
    }

    const clock = new Clock({bpm, time: timeFn, latency, origin});
    const session = createSession({
        clock,
        lookahead,
        tickSource,
        lateGrace,
        resumeAfter,
        defaultQuantise,
        updateQuantise,
        onError,
        sink: createSuperdoughSink({
            superdough,
            getTime: timeFn,
            clock,
            latency,
            cps: typeof getCps === "function" ? getCps : undefined,
            beatsPerCycle,
            sampleMap,
            useDefaultSampleMap,
            mapEvent,
            orbit,
            onError: (error, event) => session.reportError(error, event?.player ?? null, event),
        }),
    });

    let tempoTimer = null;

    function syncTempo() {
        if (typeof getCps === "function") return syncClockBpm(session.clock, getCps, beatsPerCycle);
        return session.clock.bpm;
    }

    function ensureStarted() {
        syncTempo();
        if (!tempoTimer && typeof getCps === "function") {
            tempoTimer = setInterval(syncTempo, 250);
        }
        session.start();
        return session;
    }

    // Convenient callable: foxy("drums").play("x.o-x.o-", {dur: 1/4})
    function foxy(name) {
        return session.voice(name);
    }

    foxy.voice = (name) => session.voice(name);
    foxy.player = (name) => session.player(name);
    foxy.p = foxy.player;
    foxy.clock = session.clock;
    foxy.scheduler = session.scheduler;
    foxy.session = session;
    foxy.players = session.players;
    foxy.syncTempo = syncTempo;
    foxy.start = ensureStarted;

    foxy.play = (name, ...args) => {
        ensureStarted();
        return session.voice(name).play(...args);
    };

    foxy.stop = (name) => {
        session.stop(name);
        return foxy;
    };

    foxy.hush = () => {
        session.hush();
        return foxy;
    };

    foxy.only = (name) => {
        session.only(name);
        return foxy;
    };

    foxy.status = () => session.status();

    foxy.dispose = () => {
        if (tempoTimer) clearInterval(tempoTimer);
        tempoTimer = null;
        session.dispose();
        session.players.clear();
    };

    return foxy;
}
