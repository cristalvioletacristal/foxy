import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {Clock, Scheduler, Player} from "../src/index.js";

function movableClock() {
    let seconds = 0;
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
    return {
        clock,
        setSeconds(value) {
            seconds = value;
        },
        advance(seconds) {
            seconds += seconds;
            return seconds;
        },
    };
}

describe("Clock", () => {
    it("converts between beats and seconds at 120 bpm", () => {
        const clock = new Clock({bpm: 120, time: () => 0});
        assert.equal(clock.secondsToBeats(1), 2);
        assert.equal(clock.beatsToSeconds(1), 0.5);
        assert.equal(clock.beatDuration(4), 2);
    });

    it("computes bar length from the meter", () => {
        assert.equal(new Clock({meter: [4, 4]}).barLength(), 4);
        assert.equal(new Clock({meter: [3, 4]}).barLength(), 3);
        assert.equal(new Clock({meter: [6, 8]}).barLength(), 3);
        assert.equal(new Clock({meter: 5}).barLength(), 5);
    });

    it("returns the next bar, never the current one", () => {
        let beat = 0;
        const clock = new Clock({bpm: 60, meter: [4, 4], time: () => beat});
        assert.equal(clock.nextBar(), 4);
        beat = 1.5;
        assert.equal(clock.nextBar(), 4);
        beat = 4;
        assert.equal(clock.nextBar(), 8);

        let compoundSeconds = 0;
        const compound = new Clock({bpm: 60, meter: [6, 8], time: () => compoundSeconds});
        compoundSeconds = 2;
        assert.equal(compound.nextBar(), 3);
    });

    it("starts musical time at its own origin", () => {
        const clock = new Clock({bpm: 60, time: () => 1_000});
        assert.equal(clock.timestamp, 0);
        assert.equal(clock.now(), 0);
    });

    it("rejects invalid tempo, meter, and latency", () => {
        assert.throws(() => new Clock({bpm: 0}), RangeError);
        assert.throws(() => new Clock({bpm: Number.NaN}), RangeError);
        assert.throws(() => new Clock({meter: [0, 4]}), RangeError);
        assert.throws(() => new Clock({meter: [4]}), TypeError);
        assert.throws(() => new Clock({latency: -1}), RangeError);
    });

    it("changes tempo through the setter", () => {
        const clock = new Clock({bpm: 120, time: () => 0});
        clock.bpm = 60;
        assert.equal(clock.beatsToSeconds(1), 1);
        assert.throws(() => {
            clock.bpm = -1;
        }, RangeError);
    });

    it("computes durations from the tempo at the event beat", () => {
        let seconds = 0;
        const clock = new Clock({bpm: 120, time: () => seconds});

        assert.equal(clock.beatDuration(1), 0.5);
        assert.equal(clock.beatDuration(1), 0.5);

        seconds = 1;
        clock.bpm = 240;
        // Playhead stays at beat 2; a beat now lasts 0.25s.
        assert.equal(clock.now(), 2);
        assert.equal(clock.beatDuration(1), 0.25);
        assert.equal(clock.beatDuration(1, 2), 0.25);
        // Beats before the change still belong to the old segment.
        assert.equal(clock.beatDuration(1, 1), 0.5);
    });

    it("schedules a future beat and rejects a beat in the past", () => {
        let seconds = 0;
        const clock = new Clock({bpm: 120, time: () => seconds});
        seconds = 1; // beat 2

        clock.scheduleBpm(240, {at: 6});
        assert.equal(clock.bpm, 120);

        seconds = 3; // beat 6, the scheduled boundary
        assert.equal(clock.now(), 6);
        assert.equal(clock.bpm, 240);

        assert.throws(() => clock.scheduleBpm(180, {at: 1}), RangeError);
    });
});

describe("Scheduler", () => {
    it("emits each event once, in beat order", () => {
        const {clock, setSeconds} = movableClock();
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const p = new Player("p1", {clock, scheduler});
        p.play("pads", [0, 2], {dur: 0.5});

        scheduler.tick(0);
        scheduler.tick(0.1);
        setSeconds(0.2);
        scheduler.tick(0.2);
        setSeconds(0.2);
        scheduler.tick(0.2);
        setSeconds(0.5);
        scheduler.tick(0.5);

        assert.deepEqual(events.map((event) => event.beat), [0, 0.5, 1]);
        assert.deepEqual(events.map((event) => event.degree), [0, 2, 0]);
    });

    it("never rewinds time", () => {
        const {clock, setSeconds} = movableClock();
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const p = new Player("p1", {clock, scheduler});
        p.play("pads", [0], {dur: 1});

        setSeconds(1);
        scheduler.tick(1);
        scheduler.tick(0);
        setSeconds(1);
        scheduler.tick(1);
        assert.deepEqual(events.map((event) => event.beat), [2]);
    });

    it("drives the scheduler from an injected tick source", () => {
        const {clock, setSeconds} = movableClock();
        const events = [];
        let subscribed = 0;
        let unsubscribed = 0;
        let tick = null;
        const scheduler = new Scheduler({
            clock,
            sink: (event) => events.push(event),
            tickSource: (callback) => {
                subscribed += 1;
                tick = callback;
                return () => {
                    unsubscribed += 1;
                    tick = null;
                };
            },
        });
        const p = new Player("p1", {clock, scheduler});
        p.play("pads", [0], {dur: 1});

        scheduler.start();
        assert.equal(subscribed, 1);
        assert.equal(typeof tick, "function");

        setSeconds(1);
        tick();
        assert.equal(events.length, 1);

        scheduler.stop();
        assert.equal(unsubscribed, 1);
        assert.equal(tick, null);
    });

    it("validates its inputs", () => {
        assert.throws(() => new Scheduler({}), TypeError);
        const clock = new Clock();
        assert.throws(() => new Scheduler({clock, lookahead: 0}), RangeError);
        assert.throws(() => new Scheduler({clock}).tick(Number.NaN), TypeError);
    });

    it("stops all players on clear", () => {
        const {clock} = movableClock();
        const scheduler = new Scheduler({clock});
        const p = new Player("p1", {clock, scheduler});
        p.play("pads", [0]);
        scheduler.clear();
        assert.equal(scheduler.players.size, 0);
        assert.equal(p.playing, false);
        assert.equal(p.synth, null);
    });
});
