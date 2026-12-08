import {Clock, Scheduler} from "./clock.js";
import {Player} from "./player.js";
import {createSuperdoughSink, syncClockBpm} from "./sinks/superdough.js";

/**
 * Livecoding-friendly Foxy runtime.
 *
 * Designed for editor/global use (webdron, standalone demos).
 * Keeps players by name so re-evaluating code updates patterns instead of
 * spawning duplicate schedulers.
 */
export function createFoxyRuntime(options = {}) {
  const {
    superdough,
    getTime,
    audioContext,
    getCps,
    bpm = 120,
    latency = 0.1,
    beatsPerCycle = 4,
    sampleMap,
    useDefaultSampleMap = true,
    mapEvent,
    onError,
  } = options;

  if (typeof superdough !== "function") {
    throw new TypeError("createFoxyRuntime needs a superdough function");
  }
  const timeFn = getTime ?? (audioContext ? () => audioContext.currentTime : undefined);
  if (typeof timeFn !== "function") {
    throw new TypeError("createFoxyRuntime needs getTime() or audioContext");
  }

  const clock = new Clock({bpm, time: timeFn});
  const scheduler = new Scheduler({
    clock,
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
      onError,
    }),
  });

  const players = new Map();
  let tempoTimer = null;

  function syncTempo() {
    if (typeof getCps === "function") return syncClockBpm(clock, getCps, beatsPerCycle);
    return clock.bpm;
  }

  function ensureStarted() {
    syncTempo();
    if (!tempoTimer && typeof getCps === "function") {
      tempoTimer = setInterval(syncTempo, 250);
    }
    scheduler.start();
  }

  function player(name) {
    const key = String(name ?? "p1");
    if (!players.has(key)) {
      players.set(key, new Player(key, {clock, scheduler}));
    }
    return players.get(key);
  }

  // Convenient callable: foxy("bd").play("play", "x-o-", {dur:1/2})
  function foxy(name) {
    return player(name);
  }

  foxy.player = player;
  foxy.p = player;
  foxy.clock = clock;
  foxy.scheduler = scheduler;
  foxy.players = players;
  foxy.syncTempo = syncTempo;
  foxy.start = ensureStarted;

  foxy.play = (name, synth, value, opts) => {
    ensureStarted();
    const p = player(name);
    p.play(synth, value, opts);
    return p;
  };

  foxy.stop = (name) => {
    if (name === undefined) {
      for (const p of players.values()) p.stop();
      return foxy;
    }
    player(name).stop();
    return foxy;
  };

  foxy.hush = () => {
    for (const p of players.values()) p.stop();
    scheduler.clear();
    return foxy;
  };

  foxy.dispose = () => {
    if (tempoTimer) clearInterval(tempoTimer);
    tempoTimer = null;
    scheduler.stop();
    scheduler.clear();
    players.clear();
  };

  return foxy;
}
