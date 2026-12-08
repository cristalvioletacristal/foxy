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
 */
import {Clock, Scheduler} from "../clock.js";
import {Player} from "../player.js";
import {createSuperdoughSink, syncClockBpm} from "./superdough.js";

export function createWebdronBridge(options = {}) {
  const {
    audioContext,
    getTime,
    superdough,
    getCps,
    bpm = 120,
    latency = 0.1,
    beatsPerCycle = 4,
    sampleMap,
    useDefaultSampleMap = true,
    mapEvent,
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

  const clock = new Clock({bpm, time: timeFn});
  const cps = typeof getCps === "function" ? getCps : undefined;
  if (cps) syncClockBpm(clock, cps, beatsPerCycle);

  const scheduler = new Scheduler({
    clock,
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
      onError,
    }),
  });

  function syncTempo() {
    if (cps) return syncClockBpm(clock, cps, beatsPerCycle);
    return clock.bpm;
  }

  function player(name) {
    return new Player(name, {clock, scheduler});
  }

  return {clock, scheduler, player, syncTempo, audioContext: ac};
}
