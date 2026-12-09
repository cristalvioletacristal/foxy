import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {Clock, P, Player, Scheduler, TimeVar} from "../src/index.js";

function rig() {
    let seconds = 0;
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
    const events = [];
    const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
    return {
        clock,
        scheduler,
        events,
        at(value) {
            seconds = value;
            return seconds;
        },
        player(name = "p1") {
            return new Player(name, {clock, scheduler});
        },
    };
}

describe("Player events", () => {
    it("emits pitched events with midi and frequency", () => {
        const r = rig();
        const p = r.player();
        p.play("pads", [0, 2], {dur: 0.5, oct: 5, scale: "major"});

        r.scheduler.tick(0);
        const [first] = r.events;
        assert.equal(first.player, "p1");
        assert.equal(first.synth, "pads");
        assert.equal(first.beat, 0);
        assert.equal(first.seconds, 0);
        assert.equal(first.dur, 0.5);
        assert.equal(first.sus, 1);
        assert.equal(first.degree, 0);
        assert.equal(first.oct, 5);
        assert.equal(first.midinote, 60);
        assert.ok(Math.abs(first.freq - 261.6255653005986) < 1e-9);
        assert.deepEqual(first.scale, [0, 2, 4, 5, 7, 9, 11]);
    });

    it("advances by the resolved duration", () => {
        const r = rig();
        const p = r.player();
        p.play("pads", [0, 1, 2, 3], {dur: [0.5, 1]});

        r.scheduler.tick(0);
        r.at(0.5);
        r.scheduler.tick(0.5);
        r.at(1);
        r.scheduler.tick(1);

        assert.deepEqual(r.events.map((event) => event.beat), [0, 0.5, 1.5, 2]);
        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 2, 3]);
    });

    it("treats play strings as sample characters", () => {
        const r = rig();
        const p = r.player("bd");
        p.play("play", "x-o-", {dur: 0.5});

        r.scheduler.tick(0);
        r.at(0.25);
        r.scheduler.tick(0.25);

        assert.deepEqual(r.events.map((event) => event.degree), ["x", "-"]);
        assert.deepEqual(r.events.map((event) => event.midinote), [null, null]);
        assert.deepEqual(r.events.map((event) => event.freq), [null, null]);
        assert.equal(r.events[0].dur, 0.5);
        assert.equal(r.events[0].sus, 0.5);
    });

    it("treats . and whitespace in play strings as rests", () => {
        const r = rig();
        const p = r.player("drums");
        p.play("play", "x.o ", {dur: 1});

        assert.deepEqual(p.eventsFor(0, 0).map((event) => event.degree), ["x"]);
        assert.deepEqual(p.eventsFor(1, 1), []);
        assert.deepEqual(p.eventsFor(2, 2).map((event) => event.degree), ["o"]);
        assert.deepEqual(p.eventsFor(3, 3), []);
    });

    it("spreads [] sub-sequences across the step", () => {
        const r = rig();
        const p = r.player("bd");
        p.play("play", "x[--]o-", {dur: 0.5, sus: 0.5});
        p.eventsPlayed = 0;

        const stepOne = p.eventsFor(0.5, 1);
        assert.equal(stepOne.length, 2);
        assert.deepEqual(stepOne.map((event) => event.delay), [0, 0.25]);
        assert.deepEqual(stepOne.map((event) => event.degree), ["-", "-"]);
        assert.deepEqual(stepOne.map((event) => event.dur), [0.25, 0.25]);
        assert.deepEqual(stepOne.map((event) => event.seconds), [0.25, 0.375]);
    });

    it("emits PGroup values as a chord on one beat", () => {
        const r = rig();
        const p = r.player();
        p.play("pads", P(0, 4, 7), {dur: 1, oct: 5});
        const events = p.eventsFor(0, 0);
        assert.equal(events.length, 3);
        assert.deepEqual(events.map((event) => event.beat), [0, 0, 0]);
        assert.deepEqual(events.map((event) => event.degree), [0, 4, 7]);
    });

    it("resolves TimeVar options at the event beat", () => {
        const r = rig();
        const p = r.player();
        const amp = new TimeVar([0.2, 0.8], 4, {clock: r.clock});
        p.play("pads", 0, {amp, dur: 1});

        r.scheduler.tick(0);
        r.at(0.5);
        r.scheduler.tick(0.5);
        r.at(1);
        r.scheduler.tick(1);
        r.at(1.5);
        r.scheduler.tick(1.5);

        assert.deepEqual(r.events.map((event) => event.amp), [0.2, 0.2, 0.2, 0.2]);
        assert.equal(p.eventsFor(4, 4)[0].amp, 0.8);
    });

    it("honours sample references and sample options", () => {
        const r = rig();
        const p = r.player("bd");
        p.play("play", "|x2|", {dur: 1, sample: 0});
        const [event] = p.eventsFor(0, 0);
        assert.equal(event.degree, "x");
        assert.equal(event.sample, 2);
    });

    it("passes effect options through to the sink", () => {
        const r = rig();
        const p = r.player();
        p.play("pads", 0, {dur: 1, room: 0.7, verb: [0.1, 0.2]});
        assert.equal(p.eventsFor(0, 0)[0].room, 0.7);
        assert.equal(p.eventsFor(0, 1)[0].verb, 0.2);
    });

    it("supports root as a note name", () => {
        const r = rig();
        const p = r.player();
        p.play("pads", 0, {root: "D", oct: 5});
        const [event] = p.eventsFor(0, 0);
        assert.equal(event.root, 2);
        assert.equal(event.midinote, 62);
    });
});

describe("Player lifecycle", () => {
    it("stops before the next step", () => {
        const r = rig();
        const p = r.player();
        p.play("pads", [0, 1], {dur: 1});
        r.scheduler.tick(0);
        p.stop();
        r.at(1);
        r.scheduler.tick(1);
        assert.deepEqual(r.events.map((event) => event.degree), [0]);
        assert.equal(p.playing, false);
    });

    it("can be reset and played again", () => {
        const r = rig();
        const p = r.player();
        p.play("pads", [0], {dur: 1});
        r.scheduler.tick(0);
        p.reset();
        assert.equal(p.playing, false);
        assert.equal(p.synth, null);

        r.at(2);
        p.play("pads", [3], {dur: 1});
        r.at(2);
        r.scheduler.tick(2);
        assert.deepEqual(r.events.map((event) => event.degree), [0, 3]);
    });

    it("rejects an empty synth name", () => {
        const r = rig();
        assert.throws(() => r.player().play("", 0), TypeError);
    });

    it("rejects an options object passed as the pattern", () => {
        const r = rig();
        assert.throws(() => r.player().play("x.o-", {dur: 0.5}), /options object as the pattern/);
    });

    it("still accepts array, Pattern and PGroup values", () => {
        const r = rig();
        const p = r.player();
        for (const value of [[0, 1], P([0, 1]), P(0, 4)]) {
            p.play("pads", value, {dur: 1});
            assert.ok(p.eventsFor(0, 0).length >= 1);
        }
    });

    it("auto-registers with the scheduler", () => {
        const r = rig();
        const p = r.player();
        assert.equal(r.scheduler.players.has(p), true);
    });

    it("does not emit when no player is playing", () => {
        const r = rig();
        r.player();
        r.scheduler.tick(10);
        assert.equal(r.events.length, 0);
    });
});
