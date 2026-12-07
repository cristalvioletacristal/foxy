import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {
    SCALES,
    Scale,
    freqToMidi,
    getFreqAndMidi,
    midi,
    midiToFreq,
    rootToMidi,
} from "../src/index.js";
import {fixtures} from "./helpers.js";

const fx = fixtures.scale;

describe("scale definitions", () => {
    it("matches FoxDot's core scales", () => {
        for (const [name, semitones] of Object.entries(fx.definitions)) {
            assert.deepEqual([...Scale[name]], semitones, name);
            assert.deepEqual([...SCALES[name]], semitones, name);
        }
    });

    it("lists scale names and rejects unknown ones", () => {
        assert.deepEqual(Scale.names(), [
            "aeolian", "altered", "bebopDom", "bebopDorian", "bebopMaj",
            "bebopMelMin", "blues", "chinese", "chromatic", "custom", "default",
            "diminished", "dorian", "dorian2", "egyptian", "freq", "halfDim",
            "halfWhole", "harmonicMajor", "harmonicMinor", "hungarianMinor",
            "indian", "justMajor", "justMinor", "locrian", "locrianMajor",
            "lydian", "lydianAug", "lydianDom", "lydianMinor", "major",
            "majorPentatonic", "melMin5th", "melodicMajor", "melodicMinor",
            "minMaj", "minor", "minorPentatonic", "mixolydian", "phrygian",
            "prometheus", "romanianMinor", "susb9", "wholeHalf", "wholeTone",
            "yu", "zhi",
        ]);
        assert.throws(() => Scale.get("does-not-exist"), (error) => {
            assert.ok(error instanceof TypeError);
            assert.match(error.message, /Known scales/);
            return true;
        });
    });

    it("lets Scale.default be replaced and reset", () => {
        const original = Scale.default;
        Scale.set("minor");
        assert.deepEqual(Scale.default.values(), [...Scale.minor]);
        Scale.reset();
        assert.equal(Scale.default, original);
    });
});

describe("midi() parity", () => {
    const cases = [
        "major_oct5_deg0",
        "major_oct5_deg7",
        "major_oct5_deg1_5",
        "minor_oct4_deg0",
        "chromatic_oct4_deg3",
        "major_root_d",
    ];
    for (const name of cases) {
        it(name, () => {
            const expected = fx[name];
            let actual;
            switch (name) {
                case "major_oct5_deg0": actual = midi(Scale.major, 5, 0); break;
                case "major_oct5_deg7": actual = midi(Scale.major, 5, 7); break;
                case "major_oct5_deg1_5": actual = midi(Scale.major, 5, 1.5); break;
                case "minor_oct4_deg0": actual = midi(Scale.minor, 4, 0); break;
                case "chromatic_oct4_deg3": actual = midi(Scale.chromatic, 4, 3); break;
                case "major_root_d": actual = midi(Scale.major, 5, 0, 2); break;
                default: throw new Error(name);
            }
            assert.equal(actual, expected);
        });
    }

    it("accepts a scale array and a note-name root", () => {
        assert.equal(midi([0, 2, 4, 5, 7, 9, 11], 5, 0, "D"), 62);
    });

    it("handles negative degrees without losing the octave", () => {
        assert.equal(midi(Scale.major, 5, -1), 59);
        assert.equal(midi(Scale.major, 5, -7), 48);
    });

    it("rejects empty scales and non-finite input", () => {
        assert.throws(() => midi([], 5, 0), RangeError);
        assert.throws(() => midi(Scale.major, Number.NaN, 0), TypeError);
    });
});

describe("frequency conversion", () => {
    it("matches A4 = 440 Hz", () => {
        assert.equal(midiToFreq(69), fx.freq.midiToFreq69);
        assert.equal(midiToFreq(60), fx.freq.midiToFreq60);
        assert.ok(Math.abs(freqToMidi(440) - 69) < 1e-12);
        assert.ok(Math.abs(freqToMidi(261.6255653005986) - 60) < 1e-9);
    });

    it("returns frequency and midi together", () => {
        const {freq, midinote} = getFreqAndMidi(0, 5, 0, Scale.major);
        assert.equal(midinote, 60);
        assert.equal(freq, midiToFreq(60));
    });
});

describe("root notes", () => {
    it("matches FoxDot's chromatic root table", () => {
        for (const [name, value] of Object.entries(fx.roots)) {
            assert.equal(rootToMidi(name), value, name);
        }
    });

    it("passes numeric roots through and rejects bad names", () => {
        assert.equal(rootToMidi(3), 3);
        assert.throws(() => rootToMidi("H"), TypeError);
        assert.throws(() => rootToMidi("C##"), TypeError);
    });
});
