import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {
    Clock,
    PRand,
    Player,
    Scheduler,
    createFoxyRuntime,
    createSession,
    createWebdronBridge,
} from "../src/index.js";

/** A PRand that counts how often it is asked for a value. */
class CountingRand extends PRand {
    constructor(data, counter, options) {
        super(data, options);
        this.counter = counter;
    }

    getitem() {
        this.counter.count += 1;
        return super.getitem();
    }
}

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

        r.session.play("bd", "play", "xoxo", {dur: 1});
        r.at(2);
        r.tick(2);
        r.at(2.5);
        r.session.play("bd", "play", "aoxa", {dur: 1});
        r.tick(2.5);

        assert.equal(r.session.players.size, 1);
        assert.equal(r.scheduler.players.size, 1);
        // The second event is step 1 of the new pattern ("aoxa"[1] = "o"), not
        // step 0 ("a"): the cursor continued.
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

    it("starts a new player on the host's bar grid when the clock is anchored", () => {
        let seconds = 500;
        const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds, origin: 490});
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const session = createSession({clock, scheduler});

        // Beat 20 now; the host's next bar is 24, not 4 (its own origin).
        session.play("p", "pads", [0], {dur: 1});
        scheduler.tick();
        assert.equal(events.length, 0);

        seconds = 502; // timestamp 12 s = beat 24
        scheduler.tick();
        assert.equal(events.length, 1);
        assert.equal(events[0].beat, 24);
    });

    it("moves the voices with the grid when the host grid moves a little", () => {
        // A tempo change moves the host's grid by a fraction of a beat. The
        // voices follow it: their beat numbers stay, so their audio time moves
        // with the grid (ADR 0006).
        let seconds = 0;
        const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const session = createSession({clock, scheduler});
        session.play("p", "pads", [0], {dur: 1, quantise: false});
        scheduler.tick(0);
        assert.equal(events.length, 1);
        assert.equal(events[0].beat, 0);

        seconds = 0.1;
        const report = session.reanchor(0.1);
        assert.equal(report.small, true);
        assert.ok(Math.abs(report.shiftBeats - 0.2) < 1e-9, `shift was ${report.shiftBeats}`);
        assert.equal(clock.origin, 0.1);

        // The next step keeps its beat number, so it lands a tenth of a second
        // later: the grid moved, and the voice moved with it.
        seconds = 1;
        scheduler.tick();
        const player = session.player("p");
        assert.equal(player.nextBeat, 3);
        // Beat 3 was at audio time 1.5 before the move and 1.6 after it: the
        // grid moved, and the voice moved with it.
        assert.ok(Math.abs(clock.origin + clock.beatsToSeconds(player.nextBeat) - 1.6) < 1e-9);
    });

    it("joins a voice to the new bar grid when the host grid moves a long way", () => {
        // The transport started after Foxy: the host's cycle 0 is now, and the
        // voices have to catch up and join the bar grid instead of following
        // the grid ten seconds into the future.
        let seconds = 0;
        const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const session = createSession({clock, scheduler});
        session.play("p", "pads", [0], {dur: 1, quantise: false});
        scheduler.tick(0);

        seconds = 10;
        const report = session.reanchor(10);
        assert.equal(report.small, false);
        const player = session.player("p");
        assert.equal(player.nextBeat % 4, 0, `the voice did not join the bar grid: ${player.nextBeat}`);
        assert.ok(player.nextBeat <= 4, `the voice is still ten seconds away: ${player.nextBeat}`);
    });

    it("compares aligned grids at one instant even when the audio clock advances between reads", () => {
        const quantum = 128 / 44100;
        for (const bpm of [120, 240, 480]) {
            const origin = 10.125;
            let seconds = origin;
            const clock = new Clock({bpm, origin, time: () => (seconds += quantum)});
            const session = createSession({clock, sink: () => {}});
            seconds = 65;
            const grid = {origin, rate: bpm / 60};
            assert.equal(session.alignTo({...grid, at: clock.time()}), null);
            assert.equal(session.alignTo(grid), null);
            assert.equal(clock.origin, origin);
        }
    });

    it("corrects a tempo change by the phase error, not by adopting the host origin", () => {
        // The host's own arithmetic after a tempo change: it re-anchors its
        // checkpoint one tick later, so its *origin* jumps by the whole elapsed
        // time while its *grid* moves by that tick (43 ms).
        const cpsOld = 0.5;
        const cpsNew = 1;
        const t1 = 200; // the cps change happens here (cycle 100)
        const tick = 0.043;
        const hostOriginAfter = t1 + tick - (t1 * cpsOld) / cpsNew;

        let seconds = 0;
        const clock = new Clock({bpm: cpsOld * 240, meter: [4, 4], time: () => seconds});
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const session = createSession({clock, scheduler});
        session.play("p", "pads", [0], {dur: 1, quantise: false});

        // The tempo event: Foxy's rate follows the host.
        seconds = t1;
        clock.bpm = cpsNew * 240;

        // The host's checkpoint: one tick later, with its origin moved.
        seconds = t1 + tick;
        const report = session.alignTo({
            origin: hostOriginAfter,
            rate: cpsNew * 4,
            at: seconds,
        });
        assert.ok(report, "the tempo change was not corrected");
        // The correction is the tick (43 ms), not the host's origin (100 s).
        assert.ok(
            Math.abs(report.deltaSeconds - tick) < 1e-6,
            `the correction was ${report.deltaSeconds} s, expected ${tick} s`,
        );
        assert.ok(
            Math.abs(clock.origin - tick) < 1e-6,
            `Foxy's origin became ${clock.origin}, expected ${tick}`,
        );

        // The grids agree: Foxy's beat and the host's beat position match.
        const reference = cpsNew * 4 * (seconds - hostOriginAfter);
        assert.ok(Math.abs(clock.now() - reference) < 1e-6, `${clock.now()} vs ${reference}`);
    });

    it("catches up with a transport that started after the session", () => {
        // Foxy's session exists; the transport starts later, so the host's grid
        // is a minute away from Foxy's own. Only the *phase* matters: a whole
        // number of bars is the same grid, so the correction is the fraction of
        // a bar that is left — not the whole minute.
        let seconds = 0;
        const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
        const scheduler = new Scheduler({clock, sink: () => {}});
        const session = createSession({clock, scheduler});
        session.play("p", "pads", [0], {dur: 1, quantise: false});

        seconds = 60.25;
        const hostOrigin = 60.25; // the transport's cycle 0 is now
        const report = session.alignTo({origin: hostOrigin, rate: 0.5 * 4, at: seconds});
        assert.ok(report, "the transport start was not corrected");
        // 0.25 s at 120 bpm is half a beat: the half bar the two grids were
        // apart. Correcting the whole minute would move the set a minute into
        // the future.
        assert.ok(
            Math.abs(report.deltaSeconds - 0.25) < 1e-6,
            `corrected by ${report.deltaSeconds} s, expected 0.25 s`,
        );
        // The grids agree afterwards: the difference is a whole number of bars.
        const reference = 0.5 * 4 * (seconds - hostOrigin);
        const difference = clock.now() - reference;
        assert.ok(
            Math.abs(difference % clock.barLength()) < 1e-6 ||
                Math.abs(difference % clock.barLength() - clock.barLength()) < 1e-6,
            `the grids are ${difference} beats apart`,
        );
    });

    it("takes the policies from the play options", () => {
        // The policies are options of the voice, like `dur` or `room`: they
        // are written in the play call and they are sticky.
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, "relock-small": "join"});
        assert.deepEqual(r.session.player("p").relock, {small: "join"});

        r.session.play("q", "pads", [0], {dur: 1, "update-quantise": "bar"});
        assert.equal(r.session.player("q").updateQuantise, "bar");

        // A later play call without the options keeps them.
        r.session.play("p", "pads", [0], {dur: 1});
        assert.deepEqual(r.session.player("p").relock, {small: "join"});
        assert.equal(r.session.player("q").updateQuantise, "bar");

        // And the policies never reach the sink as sound options.
        r.session.play("s", "pads", [0], {dur: 1, quantise: false, "relock-when": "now"});
        r.at(0);
        r.tick(0);
        const event = r.events[0];
        assert.equal(event.relock, undefined);
        assert.equal(event["relock-when"], undefined);
        assert.equal(event["update-quantise"], undefined);

        // The nested form works too, and is a policy like the flat one.
        r.session.play("t", "pads", [0], {dur: 1, relock: {small: "join"}});
        assert.deepEqual(r.session.player("t").relock, {small: "join"});
        r.at(0);
        r.tick(0);
        assert.equal(r.events.at(-1).relock, undefined, "the nested policy reached the sink");
    });

    it("reports the re-lock and lets a voice choose its own policy", () => {
        let seconds = 0;
        const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
        const scheduler = new Scheduler({clock, sink: () => {}});
        const session = createSession({clock, scheduler});
        const seen = [];
        session.on("relock", (payload) => seen.push(payload));

        session.play("p", "pads", [0], {dur: 1, quantise: false});
        // This voice wants to restart its pattern when it joins.
        session.setRelock("p", {phase: "restart"});

        seconds = 10;
        const report = session.reanchor(10);
        assert.equal(seen.length, 1);
        assert.equal(seen[0].origin, 10);
        assert.equal(seen[0].from, 0);
        assert.equal(seen[0].voices.length, 1);
        assert.equal(seen[0].voices[0].restart, true);
        assert.equal(session.player("p").step, 0, "the pattern did not restart");
        assert.equal(session.status().relock.origin, 10);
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
    it("keeps timing phase and the pattern cursor on update", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0

        r.at(2.5); // beat 5
        r.session.play("p", "pads", [7, 8, 9], {dur: 1});
        r.tick(2.5);

        // The cursor continued at step 1, so the new pattern is indexed 1 % 3.
        assert.deepEqual(r.events.map((event) => event.degree), [0, 8]);
        assert.equal(r.events[1].beat, 5);
        assert.equal(r.session.player("p").nextBeat, 6);
    });

    it("indexes a re-evaluated pattern by the absolute step", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0
        r.at(3);
        r.tick(3); // beat 6, step 2

        r.session.play("p", "pads", [10, 11, 12, 13, 14], {dur: 1});
        r.at(3.5);
        r.tick(3.5); // beat 7, step 3

        // The cursor is at step 3, so the five-value pattern starts at 3 % 5.
        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 2, 13]);
        assert.equal(r.events.at(-1).beat, 7);
    });

    it("advances the pattern cursor over a rest", () => {
        const r = rig();
        r.session.play("p", "play", "x.", {dur: 1, quantise: false});
        r.tick(0); // beat 0, step 0
        r.at(0.5);
        r.tick(0.5); // beat 1: a rest, but the cursor still advances
        r.at(1);
        r.tick(1); // beat 2, step 2

        r.session.play("p", "play", "oaoa", {dur: 1});
        r.at(1.5);
        r.tick(1.5); // beat 3, step 3 → 3 % 4 = 3 → "a"

        assert.deepEqual(
            r.events.map((event) => [event.beat, event.degree]),
            [
                [0, "x"],
                [2, "x"],
                [3, "a"],
            ],
        );
    });

    it("restarts the pattern on an aligned swap", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0
        r.at(2.5);
        r.tick(2.5); // beat 5, step 1
        r.at(3);
        r.tick(3); // beat 6, step 2

        r.session.play("p", "pads", [7, 8, 9], {dur: 1, quantise: "bar"});
        r.at(4);
        r.tick(4); // beat 8: the old pattern finishes its bar, then the swap

        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 2, 3, 7]);
        assert.equal(r.events.at(-1).beat, 8);
    });

    it("restarts the pattern on an immediate aligned swap", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0
        r.at(2.5);
        r.tick(2.5); // beat 5, step 1
        r.at(3);
        r.tick(3); // beat 6, step 2

        r.session.play("p", "pads", [7, 8, 9, 10], {dur: 1, quantise: "beat"});
        r.at(3.5);
        r.tick(3.5); // beat 7: the swap lands on the next beat, from the top

        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 2, 7]);
        assert.equal(r.events.at(-1).beat, 7);
    });

    it("restarts the pattern on a swap quantised to a beat number", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0
        r.at(2.5);
        r.tick(2.5); // beat 5, step 1
        r.at(3);
        r.tick(3); // beat 6, step 2

        r.session.play("p", "pads", [7, 8, 9, 10], {dur: 1, quantise: 7});
        r.at(3.5);
        r.tick(3.5); // beat 7: the swap is due now, from the top

        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 2, 7]);
        assert.equal(r.events.at(-1).beat, 7);
    });

    it("swaps a voice at the next bar when its quantise policy says so", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0
        r.at(2.5);
        r.tick(2.5); // beat 5, step 1
        r.at(3);
        r.tick(3); // beat 6, step 2

        r.session.setQuantise("p", "bar");
        r.session.play("p", "pads", [7, 8, 9, 10], {dur: 1});
        r.at(3.5);
        r.tick(3.5); // beat 7: the old pattern finishes its bar
        r.at(4);
        r.tick(4); // beat 8: the swap lands, from the top of the new pattern

        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 2, 3, 7]);
        assert.equal(r.events.at(-1).beat, 8);
    });

    it("keeps the per-player quantise policy until it is changed", () => {
        const r = rig();
        const voice = r.session.voice("p");
        assert.equal(voice.quantise, "step");

        voice.setQuantise("bar");
        assert.equal(voice.quantise, "bar");
        assert.equal(r.session.player("p").updateQuantise, "bar");

        // A per-call policy still wins for that call only.
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1, quantise: "step"});
        assert.equal(voice.quantise, "bar");
        assert.throws(() => voice.setQuantise("whenever"), TypeError);
    });

    it("releases the tick source when the session is disposed", () => {
        let unsubscribed = 0;
        const r = rig({
            tickSource: () => () => {
                unsubscribed += 1;
            },
        });
        r.session.start();
        r.session.dispose();
        assert.equal(unsubscribed, 1);
    });

    it("judges lateness against each step's own duration", () => {
        // A 16/4 bar, so a gap of a few beats is a lateness and not a resume.
        let seconds = 0;
        const clock = new Clock({bpm: 120, meter: [16, 4], time: () => seconds});
        const events = [];
        const scheduler = new Scheduler({clock, sink: (event) => events.push(event)});
        const session = createSession({clock, scheduler});
        // A duration pattern: the first step lasts a beat, the second four,
        // the third a quarter.
        session.play("p", "pads", [0, 1, 2], {dur: [1, 4, 0.25], quantise: false});
        scheduler.tick(0); // beat 0, step 0 (one beat long)

        seconds = 2.8;
        scheduler.tick(2.8); // beat 5.6

        // The step at beat 1 lasts four beats and is more than four beats
        // late: dropped. The step at beat 5 lasts a quarter of a beat and is
        // 0.6 beats late: dropped. The step at beat 5.25 lasts a beat and is
        // 0.35 beats late: kept.
        assert.deepEqual(events.map((event) => event.beat), [0, 5.25]);
    });

    it("resolves a generator duration once per step", () => {
        const counter = {count: 0};
        const r = rig();
        r.session.play("p", "pads", [0], {
            dur: new CountingRand([2, 3], counter, {rng: 7}),
            quantise: false,
        });
        r.tick(0);
        assert.equal(counter.count, 1, "one step, one duration");

        // Idle ticks must not ask for a duration at all.
        for (let i = 1; i <= 5; i += 1) {
            r.at(i * 0.1);
            r.tick(i * 0.1);
        }
        assert.equal(counter.count, 1);

        r.at(2);
        r.tick(2);
        assert.equal(r.events.length, 3);
        // The event's duration is the step's own length, so it is the gap to
        // the next step.
        assert.equal(r.events[1].beat - r.events[0].beat, r.events[0].dur);
        assert.equal(r.events[2].beat - r.events[1].beat, r.events[1].dur);
    });

    it("converts the grace with the tempo at the current beat", () => {
        let seconds = 0;
        const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
        const thresholds = [];
        const scheduler = new Scheduler({clock, lateGrace: 2});
        // A foreign player: it has a cursor but does not know the per-step rule.
        scheduler.add({
            step: 1,
            advanceUntil(horizon, sink, notBefore) {
                thresholds.push(notBefore);
            },
        });
        clock.scheduleBpm(60, {at: 2}); // the tempo halves at beat 2
        seconds = 2;
        scheduler.tick(2); // beat 3

        // Two seconds of grace at 60 bpm is two beats, so the threshold is
        // beat 1 — not beat 0, which is what treating the duration as an
        // absolute position would give.
        assert.equal(thresholds.at(-1), 1);
    });

    it("lets a host supply a tick source to the runtime and the bridge", () => {
        let subscribed = 0;
        let unsubscribed = 0;
        const tickSource = () => {
            subscribed += 1;
            return () => {
                unsubscribed += 1;
            };
        };

        const runtime = createFoxyRuntime({
            superdough: () => {},
            getTime: () => 0,
            tickSource,
            lateGrace: 2,
        });
        assert.equal(runtime.session.scheduler.tickSource, tickSource);
        assert.equal(runtime.session.scheduler.lateGrace, 2);
        runtime.start();
        assert.equal(subscribed, 1);
        runtime.dispose();
        assert.equal(unsubscribed, 1);

        const bridge = createWebdronBridge({
            superdough: () => {},
            getTime: () => 0,
            tickSource,
            resumeAfter: 30,
        });
        assert.equal(bridge.session.scheduler.tickSource, tickSource);
        assert.equal(bridge.session.scheduler.resumeAfter, 30);
        bridge.session.start();
        assert.equal(subscribed, 2);
        bridge.session.dispose();
        assert.equal(unsubscribed, 2);
    });

    it("keeps the first sounding step of a pattern that starts with a rest", () => {
        const r = rig();
        r.session.play("p", "play", ".x", {dur: 1, quantise: false});
        r.tick(0); // beat 0: a rest, no event

        r.at(0.75);
        r.tick(0.75); // beat 1.5

        // The step at beat 1 is half a beat late, less than its own length,
        // so it is kept even though the rest before it emitted nothing.
        assert.deepEqual(r.events.map((event) => event.beat), [1]);
    });

    it("does not stay running when the tick source throws", () => {
        const r = rig({
            tickSource: () => {
                throw new Error("no audio thread");
            },
        });
        assert.throws(() => r.session.start(), /no audio thread/);
        assert.equal(r.session.running, false);

        // The session can still be started later with a working source.
        r.session.scheduler.tickSource = () => () => {};
        r.session.start();
        assert.equal(r.session.running, true);
    });

    it("releases a throwing unsubscribe", () => {
        let subscribed = 0;
        const r = rig({
            tickSource: () => {
                subscribed += 1;
                return () => {
                    throw new Error("cannot unsubscribe");
                };
            },
        });
        r.session.start();
        assert.equal(subscribed, 1);
        assert.throws(() => r.session.pause(), /cannot unsubscribe/);

        // The scheduler is not wedged: it subscribed again.
        r.session.scheduler.tickSource = () => {
            subscribed += 1;
            return () => {};
        };
        r.session.start();
        assert.equal(subscribed, 2);
        r.session.pause();
    });

    it("forwards the scheduler options to an injected scheduler", () => {
        const r = rig({lateGrace: 2, resumeAfter: 30});
        assert.equal(r.scheduler.lateGrace, 2);
        assert.equal(r.scheduler.resumeAfter, 30);
    });

    it("caps the lateness with the configured grace", () => {
        const play = (options) => {
            const r = rig(options);
            r.session.play("p", "pads", [0], {dur: 1, quantise: false});
            r.tick(0); // beat 0
            r.at(1.2);
            r.tick(1.2); // beat 2.4
            return r.events.map((event) => event.beat);
        };
        // By default a step may be late by its own length: the step at beat 1
        // (1.4 beats late) is dropped, the step at beat 2 (0.4 beats late) is
        // kept.
        assert.deepEqual(play({}), [0, 2]);
        // A tight grace (0.1 s = 0.2 beats at 120 bpm) drops the later one too.
        assert.deepEqual(play({lateGrace: 0.1}), [0]);
    });

    it("keeps a step that is late by less than its own length", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, quantise: false});
        r.tick(0); // beat 0

        r.at(0.75);
        r.tick(0.75); // beat 1.5: the step at beat 1 is half a beat late

        assert.deepEqual(r.events.map((event) => event.beat), [0, 1]);
    });

    it("drops a step that is later than its own length", () => {
        const r = rig();
        r.session.play("p", "pads", [0], {dur: 1, quantise: false});
        r.tick(0); // beat 0

        r.at(1.2);
        r.tick(1.2); // beat 2.4

        // The step at beat 1 was more than a beat late and is dropped; the step
        // at beat 2 was only 0.4 beats late and is kept.
        assert.deepEqual(r.events.map((event) => event.beat), [0, 2]);
    });

    it("cancels a graceful stop when the voice is redefined in the same edit", () => {
        const r = rig();
        r.session.play("p", "pads", [0, 1, 2, 3], {dur: 1});
        r.at(2);
        r.tick(2); // beat 4, step 0
        r.at(2.5);
        r.tick(2.5); // beat 5, step 1

        r.session.stop("p");
        r.session.play("p", "pads", [7, 8, 9, 10], {dur: 1});
        r.at(3);
        r.tick(3); // beat 6, step 2

        // The redefinition cancelled the stop, and the cursor continued at
        // step 2 ("[7, 8, 9, 10]"[2] = 9), not step 0.
        assert.equal(r.session.player("p").playing, true);
        assert.deepEqual(r.events.map((event) => event.degree), [0, 1, 9]);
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

    it("forwards a host origin through the session, runtime and bridge", () => {
        // The documented way to build a session is `createSession()`, so the
        // phase lock must survive that path, not only a hand-built Clock.
        const session = createSession({time: () => 500, origin: 490, autoStart: false});
        try {
            assert.equal(session.clock.origin, 490);
            assert.equal(session.clock.now(), 20);
        } finally {
            session.dispose();
        }

        const runtime = createFoxyRuntime({superdough: () => {}, getTime: () => 500, origin: 490});
        try {
            assert.equal(runtime.clock.origin, 490);
            assert.equal(runtime.clock.now(), 20);
        } finally {
            runtime.dispose();
        }

        const bridge = createWebdronBridge({
            audioContext: {currentTime: 500},
            superdough: () => {},
            origin: 490,
        });
        try {
            assert.equal(bridge.clock.origin, 490);
            assert.equal(bridge.clock.now(), 20);
        } finally {
            bridge.session.dispose();
        }
    });
});

describe("session.voice facade", () => {
    it("is stable for a name and shares the session player", () => {
        const r = rig();
        const voice = r.session.voice("p1");
        assert.equal(r.session.voice("p1"), voice);
        assert.equal(voice.player, r.session.player("p1"));
        assert.equal(voice.name, "p1");
    });

    it("uses the percussion synth for the short play-string form", () => {
        const r = rig();
        const voice = r.session.voice("p1");
        voice.play("x.o-", {dur: 0.5, quantise: false});

        r.tick(0);
        assert.equal(r.events.length, 1);
        assert.equal(r.events[0].synth, "play");
        assert.equal(r.events[0].degree, "x");
        assert.equal(r.events[0].dur, 0.5);
        assert.equal(voice.synth, "play");
    });

    it("accepts the short form without an options object", () => {
        const r = rig();
        const voice = r.session.voice("p1");
        voice.play("x.o-");
        assert.equal(voice.synth, "play");

        r.at(2);
        r.tick(2);
        assert.equal(r.events[0].synth, "play");
        assert.equal(r.events[0].degree, "x");
    });

    it("keeps the explicit synth/value forms", () => {
        const r = rig();
        const drums = r.session.voice("drums");
        const bass = r.session.voice("bass");

        drums.play("play", "x-", {dur: 1, quantise: false});
        bass.play("saw", [0, 3], {dur: 1, quantise: false, oct: 2});

        r.tick(0);
        assert.deepEqual(
            r.events
                .map((event) => [event.player, event.synth, event.degree])
                .sort((a, b) => a[0].localeCompare(b[0])),
            [
                ["bass", "saw", 0],
                ["drums", "play", "x"],
            ],
        );
        const bassEvents = r.events.filter((event) => event.player === "bass");
        assert.ok(bassEvents.every((event) => event.midinote !== null));
    });

    it("accepts an explicit synth and value without options", () => {
        const r = rig();
        const voice = r.session.voice("p1");
        voice.play("saw", [0, 3]);
        assert.equal(voice.synth, "saw");
        r.at(2);
        r.tick(2);
        assert.equal(r.events[0].midinote, 60);
    });

    it("treats a synth-looking first argument as a play string", () => {
        const r = rig();
        const voice = r.session.voice("p1");
        voice.play("saw", {dur: 0.5, quantise: false});

        r.tick(0);
        assert.equal(r.events[0].synth, "play");
        assert.equal(r.events[0].degree, "s");
    });

    it("rejects an empty or non-string first argument", () => {
        const r = rig();
        assert.throws(() => r.session.voice("p1").play(""), TypeError);
        assert.throws(() => r.session.voice("p1").play([]), TypeError);
    });

    it("updates the same player without duplicating it", () => {
        const r = rig();
        const voice = r.session.voice("p1");
        voice.play("xoxo", {dur: 1, quantise: false});
        r.tick(0);

        voice.play("aoxa", {dur: 1});
        r.at(0.5);
        r.tick(0.5);

        assert.equal(r.session.players.size, 1);
        assert.equal(r.scheduler.players.size, 1);
        // The second event is step 1 of the new pattern ("aoxa"[1] = "o").
        assert.deepEqual(
            r.events.map((event) => [event.beat, event.degree]),
            [
                [0, "x"],
                [1, "o"],
            ],
        );
        assert.equal(voice.nextBeat, 2);
    });

    it("passes quantise through to the player", () => {
        const immediate = rig();
        immediate.session.voice("p1").play("x", {dur: 1, quantise: false});
        immediate.tick(0);
        assert.equal(immediate.events[0].beat, 0);

        const bar = rig();
        bar.session.voice("p1").play("x", {dur: 1, quantise: "bar"});
        bar.tick(0);
        assert.equal(bar.events.length, 0);
        bar.at(2);
        bar.tick(2);
        assert.equal(bar.events[0].beat, 4);
    });

    it("delegates stop, reset and hush to the player", () => {
        const r = rig();
        const voice = r.session.voice("p1");
        voice.play("x---", {dur: 1, quantise: false});
        r.tick(0);

        voice.stop();
        r.at(1);
        r.tick(1);
        assert.equal(voice.playing, false);

        voice.play("o---", {dur: 1, quantise: false});
        assert.equal(voice.playing, true);
        voice.hush();
        assert.equal(voice.playing, false);
        assert.equal(voice.synth, null);
        voice.play("---o", {dur: 1, quantise: false});
        voice.reset();
        assert.equal(voice.playing, false);
        assert.equal(voice.synth, null);
    });

    it("locks the explicit session.play path to the low-level guard", () => {
        const r = rig();
        assert.throws(
            () => r.session.play("p", "play", {dur: 1}),
            /options object as the pattern/,
        );
    });
});

describe("live adapters expose the voice facade", () => {
    it("createFoxyRuntime routes foxy(name) and foxy.play through the facade", () => {
        const runtime = createFoxyRuntime({superdough: () => {}, getTime: () => 0});
        try {
            assert.equal(runtime("x"), runtime("x"));
            assert.equal(runtime("x").player, runtime.player("x"));

            runtime("x").play("x-", {dur: 1, quantise: false});
            runtime.scheduler.tick(0);
            assert.equal(runtime("x").synth, "play");
            assert.equal(runtime("x").eventsPlayed, 1);

            const second = runtime("y");
            runtime.play("y", "o-", {dur: 1, quantise: false});
            runtime.scheduler.tick(0);
            assert.equal(second.synth, "play");
            assert.equal(second.eventsPlayed, 1);
        } finally {
            runtime.dispose();
        }
    });

    it("createWebdronBridge exposes voice beside player", () => {
        const bridge = createWebdronBridge({
            audioContext: {currentTime: 0},
            superdough: () => {},
        });
        const voice = bridge.voice("bd");
        assert.equal(bridge.voice("bd"), voice);
        assert.equal(voice.player, bridge.player("bd"));

        voice.play("x---", {dur: 1, quantise: false});
        bridge.scheduler.tick(0);
        assert.equal(voice.eventsPlayed, 1);
        assert.equal(voice.synth, "play");
    });
});
