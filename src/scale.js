/**
 * Scales, roots, MIDI notes, and frequencies.
 *
 * `midi()` is a direct port of FoxDot's Scale.midi: octave 5 degree 0 in the
 * major scale is MIDI 60, and fractional degrees interpolate inside the gap to
 * the next scale step. This is intentionally not the same as "octave 0 = MIDI 0".
 */

import {mod} from "./patterns/pattern.js";

const CHROMATIC_NOTES = ["C", " ", "D", " ", "E", "F", " ", "G", " ", "A", " ", "B"];

/**
 * Semitone sets copied from FoxDot's Scale definitions. Keeping the data
 * explicit means Foxy never silently invents a scale.
 */
export const SCALES = {
    aeolian: [0, 2, 3, 5, 7, 8, 10],
    altered: [0, 1, 3, 4, 6, 8, 10],
    bebopDom: [0, 2, 4, 5, 7, 9, 10, 11],
    bebopDorian: [0, 2, 3, 4, 5, 9, 10],
    bebopMaj: [0, 2, 4, 5, 7, 8, 9, 11],
    bebopMelMin: [0, 2, 3, 5, 7, 8, 9, 11],
    blues: [0, 3, 5, 6, 7, 10],
    chinese: [0, 4, 6, 7, 11],
    chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    custom: [0, 2, 3, 5, 6, 9, 10],
    default: [0, 2, 4, 5, 7, 9, 11],
    diminished: [0, 1, 3, 4, 6, 7, 9, 10],
    dorian: [0, 2, 3, 5, 7, 9, 10],
    dorian2: [0, 1, 3, 5, 6, 8, 9, 11],
    egyptian: [0, 2, 5, 7, 10],
    freq: [],
    halfDim: [0, 2, 3, 5, 6, 8, 10],
    halfWhole: [0, 1, 3, 4, 6, 7, 9, 10],
    harmonicMajor: [0, 2, 4, 5, 7, 8, 11],
    harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
    hungarianMinor: [0, 2, 3, 6, 7, 8, 11],
    indian: [0, 4, 5, 7, 10],
    justMajor: [0, 2, 4, 5, 7, 9, 11],
    justMinor: [0, 2, 3, 5, 7, 8, 10],
    locrian: [0, 1, 3, 5, 6, 8, 10],
    locrianMajor: [0, 2, 4, 5, 6, 8, 10],
    lydian: [0, 2, 4, 6, 7, 9, 11],
    lydianAug: [0, 2, 4, 6, 8, 9, 11],
    lydianDom: [0, 2, 4, 6, 7, 9, 10],
    lydianMinor: [0, 2, 4, 6, 7, 8, 10],
    major: [0, 2, 4, 5, 7, 9, 11],
    majorPentatonic: [0, 2, 4, 7, 9],
    melMin5th: [0, 2, 4, 5, 7, 8, 10],
    melodicMajor: [0, 2, 4, 5, 7, 8, 11],
    melodicMinor: [0, 2, 3, 5, 7, 9, 11],
    minMaj: [0, 2, 3, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10],
    minorPentatonic: [0, 3, 5, 7, 10],
    mixolydian: [0, 2, 4, 5, 7, 9, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10],
    prometheus: [0, 2, 4, 6, 11],
    romanianMinor: [0, 2, 3, 6, 7, 9, 10],
    susb9: [0, 1, 3, 5, 7, 9, 10],
    wholeHalf: [0, 2, 3, 5, 6, 8, 9, 11],
    wholeTone: [0, 2, 4, 6, 8, 10],
    yu: [0, 3, 5, 7, 10],
    zhi: [0, 2, 5, 7, 9],
};

export class ScaleType {
    constructor(name, semitones) {
        this.name = name;
        this.semitones = semitones.slice();
        this.data = this.semitones;
    }

    get length() {
        return this.semitones.length;
    }

    [Symbol.iterator]() {
        return this.semitones[Symbol.iterator]();
    }

    values() {
        return this.semitones.slice();
    }

    toString() {
        return `Scale(${this.name}, [${this.semitones.join(", ")}])`;
    }
}

function makeScaleTable() {
    const table = {};
    for (const [name, semitones] of Object.entries(SCALES)) {
        table[name] = new ScaleType(name, semitones);
    }
    return table;
}

const TABLE = makeScaleTable();

class ScaleRegistry {
    constructor() {
        this.default = TABLE.major;
    }

    names() {
        return Object.keys(TABLE).sort();
    }

    get(name) {
        if (name instanceof ScaleType) return name;
        if (Array.isArray(name)) return new ScaleType("custom", name);
        if (typeof name === "string") {
            if (!Object.hasOwn(TABLE, name)) {
                throw new TypeError(`Unknown scale ${JSON.stringify(name)}. Known scales: ${this.names().join(", ")}`);
            }
            return TABLE[name];
        }
        throw new TypeError("Scale must be a name, an array of semitones, or a ScaleType");
    }

    set(value) {
        this.default = this.get(
            typeof value === "string" && value === "default" ? "major" : value,
        );
        return this.default;
    }

    reset() {
        this.default = TABLE.major;
        return this.default;
    }
}

export const Scale = new ScaleRegistry();

// Individual named scales are convenient: Scale.major, Scale.minor, ...
for (const [name, scale] of Object.entries(TABLE)) {
    // `default` is the mutable current scale, not a fixed named scale.
    if (name === "default") continue;
    Object.defineProperty(Scale, name, {
        value: scale,
        enumerable: true,
        writable: false,
    });
}

/** Convert a note name (C, F#, Db) or MIDI number into a semitone offset. */
export function rootToMidi(root) {
    if (typeof root === "number") {
        if (!Number.isFinite(root)) throw new TypeError(`Invalid root: ${root}`);
        return root;
    }
    if (typeof root !== "string" || root.length < 1 || root.length > 2) {
        throw new TypeError(`Invalid root note: ${JSON.stringify(root)}`);
    }
    const letter = root[0].toUpperCase();
    const letterIndex = CHROMATIC_NOTES.indexOf(letter);
    if (letterIndex === -1) throw new TypeError(`Invalid root note: ${JSON.stringify(root)}`);
    const accidental = root[1]?.toLowerCase();
    if (accidental && accidental !== "#" && accidental !== "b") {
        throw new TypeError(`Invalid root note: ${JSON.stringify(root)}`);
    }
    const offset = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
    return mod(letterIndex + offset, CHROMATIC_NOTES.length);
}

function scaleSemitones(scale) {
    if (scale === undefined || scale === null) return Scale.default.values();
    const semitones = Array.isArray(scale) ? scale : Scale.get(scale).values();
    if (semitones.length === 0) throw new RangeError("Scale cannot be empty");
    return semitones;
}

/** FoxDot's Scale.midi, including fractional degrees and microtones. */
export function midi(scale, octave, degree, root = 0, stepsPerOctave = 12) {
    const semitones = scaleSemitones(scale);
    const oct = Number(octave);
    const deg = Number(degree);
    const rt = typeof root === "string" ? rootToMidi(root) : Number(root);
    if (!Number.isFinite(oct) || !Number.isFinite(deg) || !Number.isFinite(rt)) {
        throw new TypeError("midi() expects finite octave, degree, and root values");
    }

    const lo = Math.floor(deg);
    let octaveShifted = oct + Math.floor(lo / semitones.length);
    const index = mod(lo, semitones.length);
    let micro = deg - lo;
    if (micro > 0) {
        const extended = semitones.concat([stepsPerOctave]);
        micro *= extended[index + 1] - semitones[index];
    }

    return stepsPerOctave * octaveShifted + rt + semitones[index] + micro;
}

export function midiToFreq(midinote) {
    return 440 * 2 ** ((midinote - 69) / 12);
}

export function freqToMidi(freq) {
    return 12 * Math.log2(freq / 440) + 69;
}

export function getFreqAndMidi(degree, octave = 5, root = 0, scale = Scale.default) {
    const midinote = midi(scale, octave, degree, root);
    return {freq: midiToFreq(midinote), midinote};
}
