import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {
    P,
    PGroup,
    Pattern,
    add,
    div,
    mul,
    pipe,
    sub,
    zip,
} from "../src/index.js";
import {fixtures, jser} from "./helpers.js";

const fx = fixtures.patterns;
const op = fixtures.operations;
const method = fixtures.methods;

function values(pattern, count) {
    return pattern.values(count).map(jser);
}

describe("Pattern parity with FoxDot", () => {
    it("cycles values forever and supports negative indices", () => {
        const p = P([0, 1, 2]);
        assert.deepEqual(jser(p), fx.cycle.data);
        assert.equal(p.length, fx.cycle.len);
        assert.deepEqual(values(p, 8), fx.cycle.values);
        assert.deepEqual([-4, -3, -2, -1, 0, 1, 2, 3].map((i) => p.getitem(i)), fx.negative.values);
    });

    it("laces nested patterns one value per outer cycle", () => {
        const p = P([0, 1, 2, [3, 4]]);
        assert.deepEqual(jser(p), fx.nested_lace.data);
        assert.equal(p.length, fx.nested_lace.len);
        assert.deepEqual(values(p, 8), fx.nested_lace.values);
    });

    it("keeps PGroup values simultaneous", () => {
        const p = P(0, 2, 4);
        assert.ok(p instanceof PGroup);
        assert.deepEqual(jser(p), fx.group.data);
        assert.equal(p.length, fx.group.len);
        assert.deepEqual(values(p, 8), fx.group.values);
    });

    it("keeps a PGroup nested inside a Pattern intact", () => {
        const p = P([0, new PGroup([1, 2]), 3]);
        assert.deepEqual(jser(p), fx.group_in_pattern.data);
        assert.equal(p.length, fx.group_in_pattern.len);
        assert.deepEqual(values(p, 8), fx.group_in_pattern.values);
    });

    it("treats a scalar as an infinite single-value pattern", () => {
        const p = P(5);
        assert.deepEqual(jser(p), fx.scalar.data);
        assert.equal(p.length, fx.scalar.len);
        assert.deepEqual(values(p, 8), fx.scalar.values);
    });

    it("has an empty pattern with length zero", () => {
        const p = new Pattern();
        assert.equal(p.length, 0);
        assert.throws(() => p.getitem(0), RangeError);
    });

    it("parses character play strings into patterns", () => {
        const p = P("x-o-");
        assert.deepEqual(jser(p), fx.chars.data);
        assert.deepEqual(values(p, 8), fx.chars.values);
    });
});

describe("Pattern arithmetic parity", () => {
    it("laces by raw length, not expanded length", () => {
        assert.deepEqual(jser(P([0, 1, 2]).add(P([10, 20]))), op.add.data);
    });

    it("supports free-function radd", () => {
        assert.deepEqual(jser(add(10, P([0, 1, 2]))), op.radd.data);
    });

    it("multiplies element-wise", () => {
        assert.deepEqual(jser(P([1, 2, 3]).mul(2)), op.mul.data);
    });

    it("turns division by zero into zero, like FoxDot", () => {
        assert.deepEqual(jser(div(P([1, 2, 3]), 0)), op.div_zero.data);
    });

    it("keeps PGroup arithmetic grouped", () => {
        const result = P(0, 2, 4).add(10);
        assert.ok(result instanceof PGroup);
        assert.deepEqual(jser(result), op.group_add.data);
    });

    it("turns mixed PGroup/Pattern arithmetic into a Pattern of groups", () => {
        assert.deepEqual(jser(P(0, 2, 4).add(P([10, 20]))), {
            type: "Pattern",
            data: [
                {type: "PGroup", data: [10, 12, 14]},
                {type: "PGroup", data: [20, 22, 24]},
            ],
        });
        assert.deepEqual(jser(P([0, 1]).add(P(10, 20))), {
            type: "Pattern",
            data: [
                {type: "PGroup", data: [10, 20]},
                {type: "PGroup", data: [11, 21]},
            ],
        });
        assert.deepEqual(jser(P(0, 2).add(P([10, [20, 30]]))), {
            type: "Pattern",
            data: [
                {type: "PGroup", data: [10, 12]},
                {
                    type: "Pattern",
                    data: [
                        {type: "PGroup", data: [20, 22]},
                        {type: "PGroup", data: [30, 32]},
                    ],
                },
            ],
        });
    });

    it("laces nested lists inside a PGroup", () => {
        const p = P(0, [2, 3]);
        assert.deepEqual(jser(p), {
            type: "Pattern",
            data: [
                {type: "PGroup", data: [0, 2]},
                {type: "PGroup", data: [0, 3]},
            ],
        });
        assert.equal(p.length, 2);
    });

    it("exposes prefix helpers", () => {
        assert.deepEqual(jser(sub(P([5, 6]), 1)), {type: "Pattern", data: [4, 5]});
        assert.deepEqual(jser(mul(P([2, 3]), 2)), {type: "Pattern", data: [4, 6]});
        assert.deepEqual(jser(pipe(P([1]), P([2]))), {type: "Pattern", data: [1, 2]});
        assert.deepEqual(jser(zip(P([1, 2]), P([3]))), {
            type: "Pattern",
            data: [
                {type: "PGroup", data: [1, 3]},
                {type: "PGroup", data: [2, 3]},
            ],
        });
    });
});

describe("Pattern methods parity", () => {
    const cases = {
        rotate: () => P([0, 1, 2, 3]).rotate(1),
        palindrome: () => P([0, 1, 2]).palindrome(),
        palindrome_trim: () => P([0, 1, 2, 3]).palindrome(1),
        stutter: () => P([0, 1, 2]).stutter(2),
        stutter_list: () => P([0, 1, 2, 3]).stutter([1, 3]),
        every: () => P([0, 1, 2, 3]).every(2, "rotate", 1),
        mirror: () => P([0, 1, 2, 3]).mirror(),
        pipe: () => P([0, 1, 2]).pipe(P([10, 20])),
        zip: () => P([0, 1, 2]).zip(P([10, 20])),
        loop: () => P([0, 1]).loop(3),
        trim: () => P([0, 1, 2, 3, 4]).trim(2),
    };

    for (const [name, build] of Object.entries(cases)) {
        it(`${name} matches the FoxDot fixture`, () => {
            const p = build();
            assert.deepEqual(jser(p), method[name].data);
            assert.equal(p.length, method[name].len);
        });
    }
});

describe("Pattern invariants", () => {
    it("does not mutate the source when rotating", () => {
        const p = P([0, 1, 2, 3]);
        const r = p.rotate(1);
        assert.deepEqual(values(p, 4), [0, 1, 2, 3]);
        assert.deepEqual(values(r, 4), [1, 2, 3, 0]);
        assert.notEqual(p, r);
    });

    it("includes nested patterns in the expanded length", () => {
        assert.equal(P([0, 1, 2, [3, 4]]).length, 8);
        assert.equal(P([0, 1, 2, [3, 4]]).rawLength, 4);
    });

    it("rejects indexing a non-finite index", () => {
        assert.throws(() => P([0]).getitem(Number.NaN), TypeError);
    });

    it("is iterable over its expanded length", () => {
        assert.deepEqual([...P([0, 1, 2, [3, 4]])], [0, 1, 2, 3, 0, 1, 2, 4]);
    });
});
