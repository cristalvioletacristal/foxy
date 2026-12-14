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

    it("starts at a host origin instead, so a running transport defines the grid", () => {
        let seconds = 1_000;
        const clock = new Clock({bpm: 120, time: () => seconds, origin: 995});
        assert.equal(clock.timestamp, 5);
        assert.equal(clock.now(), 10); // 5 s at 2 beats/s
        seconds = 1_001;
        assert.equal(clock.now(), 12);
    });

    it("cannot be anchored by offsetting the time provider", () => {
        // The mistake ADR 0005 originally prescribed: a constant offset cancels
        // in `timestamp`, so the musical playhead still starts at zero. This
        // pins the cancellation in Clock; the plugin's wiring is covered by the
        // webdron smoke.
        const plain = new Clock({bpm: 60, time: () => 1_000});
        const shifted = new Clock({bpm: 60, time: () => 1_000 - 900});
        assert.equal(plain.now(), 0);
        assert.equal(shifted.now(), 0);
        assert.equal(shifted.origin, 100);
    });

    it("stays beat-continuous across a tempo change when anchored", () => {
        let seconds = 500;
        const clock = new Clock({bpm: 120, time: () => seconds, origin: 490});
        assert.equal(clock.now(), 20); // 10 s at 2 beats/s
        clock.bpm = 240;
        assert.equal(clock.now(), 20, "the playhead does not jump");
        seconds = 501;
        assert.equal(clock.now(), 24);
        // The mapping and the bar grid must agree with the playhead: a broken
        // segment rebuild would leave `now()` right and every duration wrong.
        assert.equal(clock.beatsToSeconds(clock.now()), clock.timestamp);
        assert.equal(clock.nextBar(), 28, "the next bar after beat 24 is 28");
    });

    it("keeps the host's bar phase across a tempo change", () => {
        // A host model: cycles accumulate, then the tempo doubles. Foxy is
        // locked to the host's cycle 0 and must stay on the same bar grid.
        let seconds = 0;
        const clock = new Clock({bpm: 120, time: () => seconds, origin: 0});
        let hostCycles = 0;
        let hostAt = 0;
        let hostCps = 0.5;

        // Change tempo off the bar and off the integer-second grid: a broken
        // segment rebuild can still land on the same bar phase by accident.
        seconds = 8.5; // 4.25 cycles = 17 beats
        hostCycles += (seconds - hostAt) * hostCps;
        hostAt = seconds;
        hostCps = 1;
        clock.bpm = hostCps * 60 * 4; // 1 cycle = 4 beats

        seconds = 9.5;
        hostCycles += (seconds - hostAt) * hostCps; // 1 cycle = 4 beats
        assert.equal(clock.now(), 21);
        const bar = clock.barLength();
        const hostBeat = (hostCycles * bar) % bar;
        const foxyBeat = clock.now() % bar;
        assert.ok(Math.abs(hostBeat - foxyBeat) < 1e-9, `phase drifted: ${foxyBeat} vs ${hostBeat}`);
    });

    it("moves the whole grid when the origin moves", () => {
        let seconds = 500;
        const clock = new Clock({bpm: 120, time: () => seconds, origin: 490});
        // Beat 20 is at audio time 500 (the origin plus ten seconds).
        assert.equal(clock.beatsToSeconds(20), 10);
        seconds = 500.1;
        const report = clock.reanchor(490.1);
        // The grid moved a tenth of a second later, so every beat's audio time
        // moved with it, and the playhead's beat number shrank by the same
        // amount (a tenth of a second at 120 bpm is a fifth of a beat).
        assert.ok(Math.abs(report.deltaSeconds - 0.1) < 1e-9, `delta was ${report.deltaSeconds}`);
        assert.ok(Math.abs(report.shiftBeats - 0.2) < 1e-9, `shift was ${report.shiftBeats}`);
        assert.equal(clock.origin, 490.1);
        assert.equal(clock.beatsToSeconds(20), 10);
        assert.equal(clock.origin + clock.beatsToSeconds(20), 500.1);
    });

    it("refuses to re-anchor into the future", () => {
        const clock = new Clock({bpm: 120, time: () => 10, origin: 0});
        assert.throws(() => clock.reanchor(11), RangeError);
        assert.throws(() => clock.reanchor("soon"), RangeError);
        assert.equal(clock.origin, 0);
    });

    it("keeps the scheduler ticking after the clock is re-anchored", () => {
        let seconds = 0;
        const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const player = new Player("p1", {clock, scheduler});
        player.play("play", "xxxx", {dur: 1});

        scheduler.tick(0);
        assert.equal(events.length, 1);

        // The host's grid moves a tenth of a second later. Without a rebased
        // baseline the scheduler's "never rewind" clamp would pin it to the
        // old grid and the session would go silent.
        seconds = 0.1;
        const {deltaSeconds} = clock.reanchor(0.1);
        scheduler.rebase(deltaSeconds);
        seconds = 1;
        scheduler.tick();
        assert.equal(events.length, 3, "the scheduler stopped after a re-anchor");
        assert.equal(events[1].beat, 1);
    });

    it("rejects an origin that is not a finite time in the past", () => {
        assert.throws(() => new Clock({time: () => 10, origin: 11}), RangeError);
        assert.throws(() => new Clock({time: () => 10, origin: Number.NaN}), RangeError);
        assert.throws(() => new Clock({time: () => 10, origin: "soon"}), RangeError);
        assert.throws(() => new Clock({time: () => 10, origin: "5"}), RangeError);
        assert.throws(() => new Clock({time: () => 10, origin: false}), RangeError);
        assert.equal(new Clock({time: () => 10, origin: 10}).now(), 0); // exactly now is fine
        assert.equal(new Clock({time: () => 10, origin: 0}).now(), 20); // 0 is an origin, not "unset"
        assert.equal(new Clock({time: () => 10, origin: -10}).now(), 40); // before the time domain is allowed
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
