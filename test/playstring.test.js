import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {
    P,
    PRand,
    Pattern,
    SampleRef,
    SubSequence,
    parsePlayString,
    PlayStringError,
} from "../src/index.js";
import {fixtures, jser} from "./helpers.js";

const fx = fixtures.playstrings;

function values(pattern, count) {
    return pattern.values(count).map(jser);
}

describe("play strings", () => {
    const parity = {
        plain: "x-o-",
        nested: "x(xo)-",
        square: "x[--]o-",
        angle: "x<xo>-",
        sole_round: "(xo)",
        sole_angle: "<xo>",
        layered_angles: "<x><o>",
        layered_complex: "<x ><  o[ o]>< -(-=)>",
        angle_context: "a<x o>b",
    };

    for (const [name, text] of Object.entries(parity)) {
        it(`matches the FoxDot fixture for ${name}`, () => {
            const p = P(text);
            assert.deepEqual(jser(p), fx[name].pattern);
            assert.deepEqual(p.values(8).map(jser), fx[name].values);
        });
    }

    it("parses plain characters", () => {
        assert.deepEqual(values(P("x-o-"), 8), fx.plain.values);
    });

    it("laces round-bracket groups", () => {
        const p = P("x(xo)-");
        assert.ok(p.data[1] instanceof Pattern);
        assert.deepEqual(values(p, 8), fx.nested.values);
    });

    it("layers angle-bracket groups like FoxDot", () => {
        assert.deepEqual(values(P("x<xo>-"), 8), fx.angle.values);
    });

    it("parses square brackets into sub-sequences", () => {
        const p = P("x[--]o-");
        assert.ok(p.data[1] instanceof SubSequence);
        assert.deepEqual(values(p, 8), fx.square.values);
    });

    it("parses curly brackets into a seeded random pattern", () => {
        const p = P("x{-o}");
        assert.ok(p.data[1] instanceof PRand);
        const first = p.values(8);
        assert.ok(first.every((value, index) => (index % 2 === 0 ? value === "x" : value === "-" || value === "o")));

        const a = parsePlayString("x{-o}", {rng: 42});
        const b = parsePlayString("x{-o}", {rng: 42});
        assert.deepEqual(a.values(8), b.values(8));
    });

    it("parses sample references", () => {
        const p = P("|x2|");
        const ref = p.data[0];
        assert.ok(ref instanceof SampleRef);
        assert.equal(ref.char, "x");
        assert.equal(ref.sample, 2);
    });

    it("unwraps a group that is the whole play string", () => {
        assert.deepEqual(jser(P("(xo)")), {type: "Pattern", data: ["x", "o"]});
        assert.deepEqual(jser(P("<xo>")), {type: "Pattern", data: ["x", "o"]});
        assert.deepEqual(jser(P("((xo))")), {type: "Pattern", data: ["x", "o"]});
        assert.deepEqual(jser(P("[--]")), {
            type: "Pattern",
            data: [{type: "PGroupPrime", kind: "PGroupPlus", data: ["-", "-"]}],
        });
    });

    it("throws on an unclosed bracket", () => {
        assert.throws(() => parsePlayString("x(o"), (error) => {
            assert.ok(error instanceof PlayStringError);
            assert.match(error.message, /Missing closing/);
            return true;
        });
    });

    it("throws on an empty bracket group", () => {
        assert.throws(() => parsePlayString("x()"), PlayStringError);
        assert.throws(() => parsePlayString("x[]"), PlayStringError);
        assert.throws(() => parsePlayString("x{}"), PlayStringError);
    });

    it("throws on an unmatched closing bracket", () => {
        assert.throws(() => parsePlayString("x)o"), PlayStringError);
        assert.throws(() => parsePlayString("x]o"), PlayStringError);
        assert.throws(() => parsePlayString("x}o"), PlayStringError);
        assert.throws(() => parsePlayString("x>o"), PlayStringError);
    });

    it("throws on a malformed sample reference", () => {
        assert.throws(() => parsePlayString("|x|"), PlayStringError);
        assert.throws(() => parsePlayString("|xn|"), PlayStringError);
    });

    it("requires a string", () => {
        assert.throws(() => parsePlayString(42), TypeError);
    });
});
