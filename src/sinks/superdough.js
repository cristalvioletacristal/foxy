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
 * Default mapping from FoxDot `play` string characters to common
 * Dirt-Samples/superdough bank names. Override/extend with `sampleMap`.
 *
 * `.` and whitespace are rests handled by the player, not sample characters.
 */
export const DEFAULT_PLAY_SAMPLE_MAP = {
  // FoxDot basics
  x: "bd",
  X: "bd",
  o: "sd",
  O: "sd",
  "-": "hh",
  "=": "oh",
  "*": "cp",
  "+": "hh",
  "~": "cr",
  "#": "cr",
  "^": "hh",
  h: "hh",
  H: "hh",
  r: "rd",
  R: "rd",
  s: "sd",
  S: "sd",
  d: "bd",
  D: "bd",
  // leave unknown chars to fall back to the char itself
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
  return char;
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
 * @param {{mapEvent?: (value: object, event: object) => object, sampleMap?: Record<string,string>, useDefaultSampleMap?: boolean}} [options]
 * @returns {object}
 */
export function eventToSuperdough(event, options = {}) {
  const value = {s: soundFor(event, options)};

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
 * - deadline = originAudio + event.seconds + delaySeconds + latency
 *
 * @param {object} options
 * @param {(value: object, deadline: number, hapDuration: number, cps?: number, begin?: number) => any} options.superdough
 * @param {() => number} options.getTime Current audio time in seconds.
 * @param {import("../clock.js").Clock} options.clock Foxy clock (used for beat->seconds).
 * @param {number} [options.latency] Scheduling lookahead in seconds. Defaults to
 *   `clock.latency` (0.1).
 * @param {number} [options.originAudio] Audio time corresponding to Foxy clock origin. Defaults to getTime() at sink creation.
 * @param {number|(() => number)} [options.cps] Cycles per second passed to superdough. May be a function for live tempo sync. Defaults to clock.bpm/60/4 (1 cycle = 4 beats).
 * @param {number} [options.beatsPerCycle=4] Beat-to-cycle mapping used for superdough's `begin` value.
 * @param {(value: object, event: object) => object} [options.mapEvent] Final escape hatch for value shaping; receives mapped value.
 * @param {Record<string,string>} [options.sampleMap] Extra/override FoxDot play-char -> sample-name mappings.
 * @param {boolean} [options.useDefaultSampleMap=true] Use built-in FoxDot play-char mappings.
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
    latency: latencyOption,
    mapEvent,
    sampleMap,
    useDefaultSampleMap = true,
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
  // One latency source: an explicit sink option wins, otherwise follow the
  // clock so a host that configures the clock gets the deadline it expects.
  const latency = latencyOption ?? clock.latency ?? 0.1;
  if (!Number.isFinite(latency) || latency < 0) {
    throw new RangeError("createSuperdoughSink needs a non-negative latency");
  }

  const originAudio =
    options.originAudio === undefined ? getTime() : Number(options.originAudio);
  if (!Number.isFinite(originAudio)) {
    throw new TypeError("createSuperdoughSink needs a finite originAudio");
  }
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
      const deadline = originAudio + (event.seconds ?? 0) + delaySeconds + latency;
      const durationSeconds = Math.max(0.001, durationAt(event.sus ?? event.dur ?? 0.25));
      const value = eventToSuperdough(event, {mapEvent, sampleMap, useDefaultSampleMap});
      if (orbit !== undefined) value.orbit = orbit;
      const cps = readCps();
      const begin = (event.beat ?? 0) / beatsPerCycle;
      // superdough may return a Promise; do not let rejections crash the scheduler.
      const result = superdough(value, deadline, durationSeconds, cps, begin);
      if (result && typeof result.catch === "function") {
        result.catch((error) => onError(error, event));
      }
    } catch (error) {
      onError(error, event);
    }
  };
}
