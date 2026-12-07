import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {Clock, TimeVar, V, expvar, linvar} from "../src/index.js";

function beatClock() {
    let beat = 0;
    const clock = new Clock({bpm: 60, time: () => beat});
    return {
        clock,
        setBeat(value) {
            beat = value;
        },
    };
}

describe("TimeVar", () => {
    it("selects values by beat and repeats each for its duration", () => {
        const {clock} = beatClock();
        const v = new TimeVar([10, 20], 4, {clock});
        assert.equal(v.now(0), 10);
        assert.equal(v.now(3.999), 10);
        assert.equal(v.now(4), 20);
        assert.equal(v.now(7.999), 20);
        assert.equal(v.now(8), 10);
    });

    it("uses the bar length when no duration is given", () => {
        const {clock} = beatClock();
        const v = new TimeVar([1, 2], undefined, {clock});
        assert.equal(v.now(3.999), 1);
        assert.equal(v.now(4), 2);
    });

    it("cycles durations independently of values", () => {
        const {clock} = beatClock();
        const v = new TimeVar([1, 2, 3], [1, 2], {clock});
        assert.equal(v.now(0), 1);
        assert.equal(v.now(1), 2);
        assert.equal(v.now(3), 3);
        assert.equal(v.now(4), 1);
    });

    it("interpolates with linvar and expvar", () => {
        const {clock} = beatClock();
        const linear = new linvar([0, 10], 4, {clock});
        assert.equal(linear.now(2), 5);
        assert.equal(linear.now(4), 10);

        const exponential = new expvar([0, 10], 4, {clock});
        assert.equal(exponential.now(2), 2.5);
    });

    it("supports arithmetic children", () => {
        const {clock} = beatClock();
        const v = new TimeVar([1, 2], 4, {clock});
        assert.equal(v.add(10).now(0), 11);
        assert.equal(v.mul(3).now(0), 3);
        assert.equal(v.sub(2).now(0), -1);
        assert.equal(v.div(0).now(0), 0);
    });

    it("updates values and durations in place", () => {
        const {clock} = beatClock();
        const v = new TimeVar([1, 2], 4, {clock});
        v.update([7, 8], 2);
        assert.equal(v.now(0), 7);
        assert.equal(v.now(2), 8);
    });

    it("rejects non-positive durations when they are used", () => {
        const {clock} = beatClock();
        const v = new TimeVar([1, 2], 0, {clock});
        assert.throws(() => v.now(0), RangeError);
    });

    it("supports named vars", () => {
        V.clear();
        const {clock} = beatClock();
        V.set("cutoff", new TimeVar([200, 800], 4, {clock}));
        assert.equal(V.has("cutoff"), true);
        assert.equal(V.get("cutoff").now(0), 200);
        assert.throws(() => V.get("missing"), ReferenceError);
        V.delete("cutoff");
        assert.equal(V.has("cutoff"), false);
    });

    it("V() constructs a TimeVar and V.lin constructs a linvar", () => {
        const {clock} = beatClock();
        assert.ok(V([1], 1, {clock}) instanceof TimeVar);
        assert.ok(V.lin([1, 2], 4, {clock}) instanceof linvar);
    });
});
