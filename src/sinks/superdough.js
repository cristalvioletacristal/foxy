/**
 * Superdough sink for Foxy.
 *
 * Maps Foxy player events to `superdough(value, deadline, hapDuration, cps, begin)`.
 * This lets Foxy use webdron/superdough sample loading and playback.
 *
 * No runtime dependency on webdron or superdough; the caller injects them.
 */

const DRUM_ALIASES = {
  bd: "bd",
  sd: "sd",
  hh: "hh",
  oh: "oh",
  cp: "cp",
  rim: "rim",
  lt: "lt",
  mt: "mt",
  ht: "ht",
  rd: "rd",
  cr: "cr",
};

/**
 * FoxDot play characters mapped to the sample banks a host provides.
 *
 * FoxDot resolves a play character to a sample folder: letters to
 * `<letter>/lower|upper`, punctuation to `_/<longname>`
 * (`FoxDot/FoxDot/lib/Buffers.py:31-124`), with the meanings documented in
 * `DESCRIPTIONS` (`Buffers.py:54-91`). The targets below are the banks the
 * webdron host loads (`tidalcycles/uzu-drumkit`: bd brk cb cp cr hh ht lt
 * misc mt oh rd rim sd sh tb).
 *
 * Characters with no faithful target are left out on purpose: in FoxDot an
 * unmapped character is silence (`Buffers.py:239-249`), and pointing it at an
 * unrelated sound would be worse than silence.
 */
export const DEFAULT_PLAY_SAMPLE_MAP = {
  x: "bd", // Bass drum
  X: "bd", // Heavy kick (the pack has no heavier kick)
  o: "sd", // Snare drum
  O: "sd", // Heavy snare (the pack has no heavier snare)
  "-": "hh", // Hi hat closed
  "=": "oh", // Hi hat open
  "*": "cp", // Clap
  H: "cp", // Clap
  "#": "cr", // Crash
  "~": "rd", // Ride cymbal
  s: "sh", // Shaker
  S: "tb", // Tamborine
  t: "rim", // Rimshot
  T: "cb", // Cowbell
  e: "cb", // Electronic cowbell
  D: "sd", // Dirty snare
  v: "bd", // Soft kick
  V: "bd", // Hard kick
  i: "sd", // Jungle snare
  I: "sd", // Rock snare
  u: "sd", // Soft snare
  k: "sh", // Wood shaker
  m: "mt", // 808 toms
  M: "mt", // Acoustic toms
  a: "hh", // Gameboy hihat
  A: "bd", // Gameboy kick drum
  ":": "hh", // Hi-hats
};

function noteName(midinote) {
  const names = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const n = Math.round(Number(midinote));
  const octave = Math.floor(n / 12) - 1;
  return `${names[((n % 12) + 12) % 12]}${octave}`;
}

function resolvePlaySound(event, options = {}) {
  const char = String(event.degree ?? "bd");
  const useDefault = options.useDefaultSampleMap !== false;
  const map = {
    ...(useDefault ? DEFAULT_PLAY_SAMPLE_MAP : null),
    ...(options.sampleMap ?? null),
  };
  if (Object.prototype.hasOwnProperty.call(map, char)) return map[char];
  // An unmapped character is silence, as in FoxDot. A host that wants the
  // character used as a raw sample name asks for it explicitly.
  if (options.unknownSample === "name") return char;
  return null;
}

function soundFor(event, options = {}) {
  if (event.synth === "play") return resolvePlaySound(event, options);
  return DRUM_ALIASES[event.synth] ?? event.synth;
}

/**
 * Convert webdron/Strudel cps (cycles per second) to Foxy bpm.
 * Default mapping: 1 cycle = 4 beats.
 */
export function cpsToBpm(cps, beatsPerCycle = 4) {
  const value = Number(cps) * 60 * Number(beatsPerCycle);
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError("cpsToBpm needs positive cps and beatsPerCycle");
  }
  return value;
}

/**
 * Keep a Foxy clock's bpm aligned with a cps source.
 * Returns the applied bpm.
 */
export function syncClockBpm(clock, cps, beatsPerCycle = 4) {
  if (!clock || typeof clock.bpm !== "number") {
    throw new TypeError("syncClockBpm needs a Foxy clock");
  }
  const bpm = cpsToBpm(typeof cps === "function" ? cps() : cps, beatsPerCycle);
  clock.bpm = bpm;
  return bpm;
}

/**
 * Convert a Foxy event to a superdough value object.
 *
 * FoxDot musical `delay` (beat offset) is handled by the sink scheduler and is
 * not forwarded as a superdough effect field.
 *
 * @param {object} event
 * @param {{mapEvent?: (value: object, event: object) => object, sampleMap?: Record<string,string>, useDefaultSampleMap?: boolean, unknownSample?: "silence"|"name"}} [options]
 * @returns {object|null} `null` when the event has no sound: an unmapped play
 *   character is silence, as in FoxDot.
 */
export function eventToSuperdough(event, options = {}) {
  const sound = soundFor(event, options);
  if (sound === null) return null;
  const value = {s: sound};

  if (event.synth === "play") {
    if (event.sample !== undefined && event.sample !== null) value.n = event.sample;
    if (Number.isFinite(event.rate) && event.rate !== 1) value.speed = event.rate;
  } else {
    if (Number.isFinite(event.midinote)) value.note = noteName(event.midinote);
    else if (Number.isFinite(event.freq)) value.freq = event.freq;
  }

  if (Number.isFinite(event.amp)) value.gain = event.amp;
  if (Number.isFinite(event.pan) && event.pan !== 0) value.pan = event.pan;

  // Pass through backend/effect options, excluding Foxy scheduling/identity fields.
  for (const [key, val] of Object.entries(event)) {
    if (val === undefined || val === null) continue;
    if (
      [
        "player",
        "synth",
        "beat",
        "seconds",
        "dur",
        "sus",
        "amp",
        "degree",
        "oct",
        "root",
        "scale",
        "midinote",
        "freq",
        "rate",
        "pan",
        "sample",
        "delay", // musical beat offset; scheduled by sink
        "step",
      ].includes(key)
    ) {
      continue;
    }
    value[key] = val;
  }

  if (typeof options.mapEvent === "function") {
    return options.mapEvent(value, event) ?? value;
  }
  return value;
}

/**
 * Create a sink that plays Foxy events through superdough.
 *
 * Timing model:
 * - Foxy `event.seconds` is seconds since the Foxy clock origin.
 * - The sink maps that origin to an audio-time origin.
 * - deadline = originAudio + event.seconds + delaySeconds
 * - a deadline already in the past is clamped to now.
 *
 * The deadline is the event's musical time. It deliberately does **not** add a
 * latency: doing so shifted every Foxy event behind a host pattern by exactly
 * that amount, which is audible as a constant flam. Scheduling margin belongs
 * to the scheduler's `lookahead`, not to the sink.
 *
 * @param {object} options
 * @param {(value: object, deadline: number, hapDuration: number, cps?: number, begin?: number) => any} options.superdough
 * @param {() => number} options.getTime Current audio time in seconds.
 * @param {import("../clock.js").Clock} options.clock Foxy clock (used for beat->seconds).
 * @param {number} [options.originAudio] Audio time corresponding to Foxy clock origin. Defaults to the audio time of the clock's own origin.
 * @param {number|(() => number)} [options.cps] Cycles per second passed to superdough. May be a function for live tempo sync. Defaults to clock.bpm/60/4 (1 cycle = 4 beats).
 * @param {number} [options.beatsPerCycle=4] Beat-to-cycle mapping used for superdough's `begin` value.
 * @param {(value: object, event: object) => object} [options.mapEvent] Final escape hatch for value shaping; receives mapped value.
 * @param {Record<string,string>} [options.sampleMap] Extra/override FoxDot play-char -> sample-name mappings.
 * @param {boolean} [options.useDefaultSampleMap=true] Use built-in FoxDot play-char mappings.
 * @param {"silence"|"name"} [options.unknownSample="silence"] What an unmapped play character does: silence (FoxDot's rule) or pass the character through as a raw sample name.
 * @param {number} [options.orbit] Superdough orbit number. The host must route
 *   this orbit into its master output; superdough alone does not connect it.
 * @param {(error: unknown, event: object) => void} [options.onError]
 * @returns {(event: object) => void}
 */
export function createSuperdoughSink(options = {}) {
  const {
    superdough,
    getTime,
    clock,
    mapEvent,
    sampleMap,
    useDefaultSampleMap = true,
    unknownSample = "silence",
    orbit,
    onError = (error) => console.error("[foxy] superdough sink:", error),
  } = options;

  if (typeof superdough !== "function") {
    throw new TypeError("createSuperdoughSink needs a superdough function");
  }
  if (typeof getTime !== "function") {
    throw new TypeError("createSuperdoughSink needs a getTime function");
  }
  if (!clock || typeof clock.beatsToSeconds !== "function") {
    throw new TypeError("createSuperdoughSink needs a Foxy clock");
  }
  // One clock domain: by default the audio origin is the audio time of the
  // clock's own origin, so the gap between "when the clock was created" and
  // "when the sink was created" is not added to every deadline. A clock
  // without a `timestamp` cannot be placed in that domain and falls back to
  // the sink's own creation time.
  //
  // The origin is read *live* (the clock's own), not frozen at construction:
  // a clock whose origin moves (a host re-locking the grid, ADR 0006) must
  // take its deadlines with it.
  const explicitOriginAudio =
    options.originAudio === undefined ? null : Number(options.originAudio);
  if (explicitOriginAudio !== null && !Number.isFinite(explicitOriginAudio)) {
    throw new TypeError("createSuperdoughSink needs a finite originAudio");
  }
  // The offset between the sink's audio time and the clock's own, measured
  // once: in one domain it is zero, and it bridges a sink whose getTime is
  // offset from the clock's time provider.
  const clockOriginAtCreation = Number(clock.origin);
  const clockTimestampAtCreation = Number(clock.timestamp);
  const originOffset =
    getTime() -
    (Number.isFinite(clockTimestampAtCreation) ? clockTimestampAtCreation : 0) -
    (Number.isFinite(clockOriginAtCreation) ? clockOriginAtCreation : 0);
  const originAudio = () => {
    if (explicitOriginAudio !== null) return explicitOriginAudio;
    // The clock's origin is read live, not frozen at construction: a clock
    // whose origin moves (a host re-locking the grid, ADR 0006) must take
    // its deadlines with it.
    const clockOrigin = Number(clock.origin);
    return originOffset + (Number.isFinite(clockOrigin) ? clockOrigin : 0);
  };
  const beatsPerCycle = options.beatsPerCycle === undefined ? 4 : Number(options.beatsPerCycle);
  if (!Number.isFinite(beatsPerCycle) || beatsPerCycle <= 0) {
    throw new RangeError("createSuperdoughSink needs a positive beatsPerCycle");
  }
  if (orbit !== undefined && (!Number.isInteger(orbit) || orbit < 0)) {
    throw new RangeError("createSuperdoughSink orbit must be a non-negative integer");
  }

  const cpsOption = options.cps;
  const readCps = () => {
    const raw = typeof cpsOption === "function" ? cpsOption() : (cpsOption === undefined ? clock.bpm / 60 / beatsPerCycle : cpsOption);
    const cps = Number(raw);
    if (!Number.isFinite(cps) || cps <= 0) {
      throw new RangeError("createSuperdoughSink cps must be positive");
    }
    return cps;
  };
  // Validate up front (throws early for bad static config).
  readCps();

  return function sink(event) {
    try {
      // Durations use the tempo active at the event's beat. `beatsToSeconds`
      // converts an absolute musical position, which is only coincidentally
      // equal to a duration while the tempo is constant.
      const durationAt = (beats) =>
        typeof clock.beatDuration === "function"
          ? clock.beatDuration(beats, event.beat ?? 0)
          : clock.beatsToSeconds(beats);
      const delaySeconds = durationAt(event.delay ?? 0);
      const deadline = originAudio() + (event.seconds ?? 0) + delaySeconds;
      // A step that is slightly late still sounds: clamp its deadline to now
      // instead of handing the audio backend a time in the past.
      const when = Math.max(getTime(), deadline);
      const durationSeconds = Math.max(0.001, durationAt(event.sus ?? event.dur ?? 0.25));
      const value = eventToSuperdough(event, {mapEvent, sampleMap, useDefaultSampleMap, unknownSample});
      if (value === null) return; // an unmapped play character is silence
      if (orbit !== undefined) value.orbit = orbit;
      const cps = readCps();
      const begin = (event.beat ?? 0) / beatsPerCycle;
      // superdough may return a Promise; do not let rejections crash the scheduler.
      const result = superdough(value, when, durationSeconds, cps, begin);
      if (result && typeof result.catch === "function") {
        result.catch((error) => onError(error, event));
      }
    } catch (error) {
      onError(error, event);
    }
  };
}
