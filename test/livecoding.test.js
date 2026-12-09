import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {
    Clock,
    Player,
    Scheduler,
    createFoxyRuntime,
    createSession,
    createWebdronBridge,
} from "../src/index.js";

function rig(options = {}) {
    let seconds = 0;
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
    const events = [];
    const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
    const session = createSession({clock, scheduler, ...options});
    return {
        clock,
        scheduler,
        session,
        events,
        at(value) {
            seconds = value;
            return seconds;
        },
        tick(value = seconds) {
            scheduler.tick(value);
            return events;
        },
    };
}

describe("live session identity", () => {
    it("returns the same player for a name and never duplicates it", () => {
        const r = rig();
        const bd = r.session.player("bd");
        assert.equal(r.session.player("bd"), bd);

        r.session.play("bd", "play", "x---", {dur: 1});
        r.at(2);
        r.tick(2);
        r.at(2.5);
        r.session.play("bd", "play", "o---", {dur: 1});
        r.tick(2.5);

        assert.equal(r.session.players.size, 1);
        assert.equal(r.scheduler.players.size, 1);
        assert.deepEqual(
            r.events.map((event) => [event.beat, event.degree]),
            [
                [4, "x"],
                [5, "o"],
            ],
        );
    });

    it("starts a new session player at the next bar", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1});

        r.tick(0);
        assert.equal(r.events.length, 0);

        r.at(2);
        r.tick(2);
        assert.equal(r.events.length, 1);
        assert.equal(r.events[0].beat, 4);
    });

    it("honours quantise:false for an immediate start", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, quantise: false});

        r.tick(0);
        assert.equal(r.events.length, 1);
        assert.equal(r.events[0].beat, 0);
    });
});

describe("live edits", () => {
    it("keeps timing phase and restarts the pattern cursor on update", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0

        r.at(2.5); // beat 5
        r.session.play("p", "pads", [7, 8, 9], {dur: 1});
        r.tick(2.5);

        assert.deepEqual(r.events.map((event) => event.degree), [0, 7]);
        assert.equal(r.events[1].beat, 5);
        assert.equal(r.session.player("p").nextBeat, 6);
    });

    it("stages a bar-quantised update and lets the old pattern finish", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        for (const seconds of [2, 2.5, 3, 3.5]) {
            r.at(seconds);
            r.tick(seconds);
        }
        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 2, 3]);

        r.at(3.5); // beat 7
        r.session.play("p", "pads", [7, 8, 9], {dur: 1, quantise: "bar"});
        r.at(4);
        r.tick(4); // next bar, beat 8

        assert.equal(r.events.at(-1).beat, 8);
        assert.equal(r.events.at(-1).degree, 7);
    });

    it("cancels a staged update when the player is stopped", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1});
        r.at(2);
        r.tick(2); // next bar, beat 4

        r.at(2.5); // beat 5
        r.session.play("p", "pads", [7], {dur: 1, quantise: "bar"});
        assert.notEqual(r.session.player("p").pending, null);

        r.session.stop("p");
        r.at(4);
        r.tick(4); // beat 8, past the staged boundary

        assert.equal(r.session.player("p").playing, false);
        assert.equal(r.session.player("p").pending, null);
        assert.deepEqual(r.events.map((event) => event.degree), [0]);
    });

    it("does not replay history already inside the lookahead", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, quantise: false});
        r.tick(0);
        assert.equal(r.events.length, 1);

        // Same tick again must not resend beat 0.
        r.tick(0);
        assert.equal(r.events.length, 1);
    });
    it("skips missed steps after a long scheduler gap", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, quantise: false});
        r.tick(0);

        // The clock jumps 10s (20 beats) without ticking: beats 1..19 are
        // history and must not be dumped into the sink at once.
        r.at(10);
        r.tick(10);

        assert.deepEqual(r.events.map((event) => event.beat), [0, 20]);
    });
});

describe("live tempo", () => {
    it("keeps musical position continuous when bpm changes", () => {
        let seconds = 0;
        const clock = new Clock({bpm: 120, time: () => seconds});
        seconds = 1;
        assert.equal(clock.now(), 2);

        clock.bpm = 240;
        assert.equal(clock.now(), 2);

        seconds = 1.5;
        assert.equal(clock.now(), 4); // half a second at 240 bpm = 2 beats
    });

    it("applies session tempo changes at the next bar by default", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, quantise: false});
        r.tick(0);

        r.at(1); // beat 2
        r.session.setBpm(240);
        assert.equal(r.clock.bpm, 120);

        r.at(1.5); // beat 3, still old tempo
        assert.equal(r.clock.bpm, 120);

        r.at(2); // bar line, new tempo
        assert.equal(r.clock.bpm, 240);
        assert.equal(r.clock.now(), 4);

        r.at(2.5);
        assert.equal(r.clock.now(), 6);
    });

    it("applies an immediate tempo change without a beat jump", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, quantise: false});
        r.tick(0);

        r.at(1); // beat 2
        r.session.setBpm(240, {at: "now"});
        assert.equal(r.clock.now(), 2);
        assert.equal(r.clock.bpm, 240);

        r.at(1.5);
        assert.equal(r.clock.now(), 4);
    });
});

describe("live error handling", () => {
    it("quarantines a failing player and keeps the others advancing", () => {
        const r = rig();
        const bad = r.session.player("bad");
        const good = r.session.player("good");
        bad.play("pads", [0], {dur: 1, quantise: false});
        good.play("pads", [0], {dur: 1, quantise: false});
        bad.advanceUntil = () => {
            throw new Error("boom");
        };

        r.tick(0);

        assert.equal(good.eventsPlayed, 1);
        assert.equal(bad.playing, false);
        assert.equal(r.scheduler.players.has(bad), false);
        const status = r.session.status();
        assert.equal(status.lastError.message, "boom");
        assert.equal(status.lastError.player, "bad");
        // Quarantine keeps the definition for post-mortem/status.
        const badStatus = status.players.find((player) => player.name === "bad");
        assert.equal(badStatus.synth, "pads");
        assert.equal(badStatus.errored, "boom");
    });

    it("can be configured to continue after a player error", () => {
        const r = rig({onPlayerError: "continue"});
        const bad = r.session.player("bad");
        bad.play("pads", [0], {dur: 1, quantise: false});
        bad.advanceUntil = () => {
            throw new Error("boom");
        };

        r.tick(0);
        assert.equal(bad.playing, true);
        assert.equal(r.scheduler.players.has(bad), true);
        assert.equal(r.session.status().lastError.message, "boom");
    });

    it("catches a throwing sink without stopping the clock", () => {
        let seconds = 0;
        const clock = new Clock({bpm: 120, time: () => seconds});
        const scheduler = new Scheduler({
            clock,
            sink: () => {
                throw new Error("sink boom");
            },
        });
        const session = createSession({clock, scheduler});
        session.play("p", "pads", [0], {dur: 1, quantise: false});

        assert.doesNotThrow(() => scheduler.tick(0));
        assert.equal(session.status().lastError.message, "sink boom");
        assert.equal(session.player("p").playing, true);
    });

    it("reports errors through session.on('error')", () => {
        const r = rig();
        const seen = [];
        r.session.on("error", (payload) => seen.push(payload));
        const bad = r.session.player("bad");
        bad.play("pads", [0], {dur: 1, quantise: false});
        bad.advanceUntil = () => {
            throw new Error("boom");
        };

        r.tick(0);
        assert.equal(seen.length, 1);
        assert.equal(seen[0].player, "bad");
        assert.equal(seen[0].error.message, "boom");
    });
});

describe("live lifecycle", () => {
    it("hushes every player and empties the scheduler", () => {
        const r = rig();
        r.session.play("a", "pads", [0], {dur: 1, quantise: false});
        r.session.play("b", "pads", [0], {dur: 1, quantise: false});
        r.tick(0);

        r.session.hush();
        assert.equal(r.session.player("a").playing, false);
        assert.equal(r.session.player("b").playing, false);
        assert.equal(r.scheduler.players.size, 0);
    });

    it("keeps only one player", () => {
        const r = rig();
        r.session.play("a", "pads", [0], {dur: 1, quantise: false});
        r.session.play("b", "pads", [0], {dur: 1, quantise: false});

        r.session.only("a");
        assert.equal(r.session.player("a").playing, true);
        assert.equal(r.session.player("b").playing, false);
    });

    it("only() also silences foreign players in the scheduler", () => {
        const r = rig();
        r.session.play("a", "pads", [0], {dur: 1, quantise: false});
        const foreign = new Player("foreign", {clock: r.clock, scheduler: r.scheduler});
        foreign.play("pads", [0], {dur: 1, quantise: false});

        r.session.only("a");
        assert.equal(r.session.player("a").playing, true);
        assert.equal(foreign.playing, false);
        assert.equal(r.scheduler.players.has(foreign), false);
    });

    it("reports status without throwing", () => {
        const r = rig();
        const status = r.session.status();
        assert.equal(status.running, false);
        assert.equal(status.beat, 0);
        assert.equal(status.bar, 1);
        assert.deepEqual(status.players, []);
        assert.equal(status.lastError, null);

        r.session.start();
        assert.equal(r.session.status().running, true);
        r.session.pause();
        assert.equal(r.session.status().running, false);
    });
});

describe("adapters use the session registry", () => {
    it("memoizes players in the webdron bridge", () => {
        const bridge = createWebdronBridge({
            audioContext: {currentTime: 0},
            superdough: () => {},
        });
        const first = bridge.player("bd");
        assert.equal(bridge.player("bd"), first);

        first.play("play", "x---", {dur: 1, quantise: false});
        bridge.scheduler.tick(0);
        assert.equal(first.eventsPlayed, 1);
    });

    it("routes async sink errors through the session error channel", async () => {
        const errors = [];
        const runtime = createFoxyRuntime({
            superdough: async () => {
                throw new Error("sink boom");
            },
            getTime: () => 0,
            onError: (payload) => errors.push(payload),
        });
        try {
            runtime.play("x", "play", "x-", {dur: 1, quantise: false});
            runtime.scheduler.tick(0);
            await new Promise((resolve) => setTimeout(resolve, 0));

            assert.equal(errors.length, 1);
            assert.equal(errors[0].error.message, "sink boom");
            assert.equal(errors[0].player, "x");
            assert.equal(runtime.status().lastError.message, "sink boom");
            assert.equal(runtime("x").playing, true);
        } finally {
            runtime.dispose();
        }
    });

    it("memoizes players in createFoxyRuntime", () => {
        const runtime = createFoxyRuntime({superdough: () => {}, getTime: () => 0});
        try {
            assert.equal(runtime("x"), runtime("x"));
            runtime.play("x", "play", "x-", {dur: 1, quantise: false});
            runtime.scheduler.tick(0);
            assert.equal(runtime("x").eventsPlayed, 1);
        } finally {
            runtime.dispose();
        }
    });
});
