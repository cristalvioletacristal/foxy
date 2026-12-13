import {describe, it} from "node:test";
import assert from "node:assert/strict";

import {Clock, Player, Scheduler} from "../src/index.js";
import {
  DEFAULT_PLAY_SAMPLE_MAP,
  createSuperdoughSink,
  cpsToBpm,
  eventToSuperdough,
  syncClockBpm,
} from "../src/sinks/superdough.js";

describe("superdough sink", () => {
  it("maps FoxDot play chars to default Dirt sample banks", () => {
    const event = {
      synth: "play",
      degree: "x",
      sample: 2,
      rate: 2,
      amp: 0.7,
      pan: -0.2,
      dur: 0.5,
      sus: 0.25,
      seconds: 0,
      delay: 0,
      beat: 0,
    };
    const value = eventToSuperdough(event);
    assert.deepEqual(value, {s: "bd", n: 2, speed: 2, gain: 0.7, pan: -0.2});
  });

  it("plays nothing for an unmapped play char", () => {
    const clock = new Clock({bpm: 120, time: () => 0});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (value) => calls.push(value),
      getTime: () => 0,
      clock,
    });
    sink({
      player: "p1",
      synth: "play",
      degree: "h", // FoxDot's finger snaps: no faithful sample in the pack
      dur: 1,
      sus: 1,
      seconds: 0,
      beat: 0,
      delay: 0,
      step: 0,
    });
    assert.deepEqual(calls, []);
  });

  it("can disable or override default play sample mapping", () => {
    const event = {synth: "play", degree: "x", sample: 0, dur: 1, sus: 1, seconds: 0, beat: 0, delay: 0};
    assert.equal(eventToSuperdough(event, {useDefaultSampleMap: false}), null);
    assert.equal(eventToSuperdough(event, {sampleMap: {x: "kick"}}).s, "kick");
    assert.equal(DEFAULT_PLAY_SAMPLE_MAP["o"], "sd");
  });

  it("maps play characters to FoxDot's own sample meanings", () => {
    const sound = (degree) =>
      eventToSuperdough({synth: "play", degree, dur: 1, sus: 1, seconds: 0, beat: 0, delay: 0})?.s;
    // FoxDot's character table (FoxDot/FoxDot/lib/Buffers.py:54-91).
    assert.equal(sound("x"), "bd"); // Bass drum
    assert.equal(sound("o"), "sd"); // Snare drum
    assert.equal(sound("-"), "hh"); // Hi hat closed
    assert.equal(sound("="), "oh"); // Hi hat open
    assert.equal(sound("*"), "cp"); // Clap
    assert.equal(sound("H"), "cp"); // Clap
    assert.equal(sound("#"), "cr"); // Crash
    assert.equal(sound("~"), "rd"); // Ride cymbal
    assert.equal(sound("s"), "sh"); // Shaker
    assert.equal(sound("S"), "tb"); // Tamborine
    assert.equal(sound("t"), "rim"); // Rimshot
    assert.equal(sound("T"), "cb"); // Cowbell
    assert.equal(sound("D"), "sd"); // Dirty snare
  });

  it("treats an unmapped play char as silence, as FoxDot does", () => {
    // "h" is FoxDot's finger snaps, "d" its woodblock: the loaded sample pack
    // has no faithful target, so they are silent rather than wrong.
    for (const degree of ["h", "d", "Z", "?", "0"]) {
      assert.equal(
        eventToSuperdough({synth: "play", degree, dur: 1, sus: 1, seconds: 0, beat: 0, delay: 0}),
        null,
      );
    }
  });

  it("can pass an unmapped play char through as a raw sample name", () => {
    const event = {synth: "play", degree: "Z", sample: 1, dur: 1, sus: 1, seconds: 0, beat: 0, delay: 0};
    assert.deepEqual(eventToSuperdough(event, {unknownSample: "name"}), {s: "Z", n: 1});
  });

  it("maps pitched events to note values", () => {
    const event = {
      synth: "pads",
      degree: 0,
      midinote: 60,
      freq: 261.625,
      amp: 0.8,
      dur: 1,
      sus: 1,
      seconds: 0,
      delay: 0,
      beat: 0,
    };
    const value = eventToSuperdough(event);
    assert.deepEqual(value, {s: "pads", note: "C4", gain: 0.8});
  });

  it("clamps a deadline that is already in the past to now", () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => 10,
      clock,
    });

    sink({
      synth: "play",
      degree: "x",
      amp: 1,
      dur: 0.5,
      sus: 0.5,
      seconds: -2, // the step is late: its deadline would be in the past
      delay: 0,
      beat: 0,
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], 10, "the deadline is clamped to the audio clock's now");
  });

  it("puts the sink in the clock's own time domain", () => {
    let seconds = 0;
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
    seconds = 2; // the clock was created two seconds ago
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => seconds,
      clock,
    });

    sink({
      synth: "play",
      degree: "x",
      amp: 1,
      dur: 0.5,
      sus: 0.5,
      seconds: 2, // two seconds since the clock's origin
      delay: 0,
      beat: 4,
    });

    // The clock's origin is two seconds before the sink's audio time, so the
    // deadline is the clock's origin plus the event's seconds, not "now" plus
    // them: the old default put every deadline two seconds late.
    assert.equal(calls[0][1], 2);
  });

  it("places a locked clock's deadlines at the host origin", () => {
    let seconds = 100; // audio clock
    const hostOrigin = 90; // the host's cycle 0 happened ten seconds ago
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds, origin: hostOrigin});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => seconds,
      clock,
    });

    sink({
      synth: "play",
      degree: "x",
      amp: 1,
      dur: 0.5,
      sus: 0.5,
      seconds: 10, // ten seconds since musical zero, i.e. now
      delay: 0,
      beat: 20,
    });

    // deadline = host origin + event seconds. The clock's creation time is not
    // part of it, so the sink shares the host's grid exactly.
    assert.equal(calls[0][1], 90 + 10);
  });

  it("schedules through superdough using clock-origin seconds", () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => 10,
      clock,
      latency: 0.05,
      cps: 0.5,
    });

    sink({
      synth: "play",
      degree: "x",
      sample: 0,
      amp: 1,
      dur: 0.5,
      sus: 0.5,
      seconds: 0.5, // 1 beat at 120bpm
      delay: 0,
      beat: 1,
    });

    assert.equal(calls.length, 1);
    const [value, deadline, duration, cps, begin] = calls[0];
    assert.deepEqual(value, {s: "bd", n: 0, gain: 1});
    assert.equal(deadline, 10 + 0.5);
    assert.ok(Math.abs(duration - 0.25) < 1e-9);
    assert.equal(cps, 0.5);
    assert.equal(begin, 0.25); // beat 1 / 4 beats-per-cycle
  });

  it("puts the host's orbit into the superdough value", () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => 0,
      clock,
      latency: 0,
      orbit: 7,
    });

    sink({synth: "play", degree: "x", dur: 1, sus: 1, seconds: 0, delay: 0, beat: 0});
    assert.equal(calls[0][0].orbit, 7);
  });

  it("rejects an invalid orbit number", () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    assert.throws(
      () => createSuperdoughSink({superdough: () => {}, getTime: () => 0, clock, orbit: 1.5}),
      RangeError,
    );
  });

  it("puts a deadline at its musical time, with no latency shift", () => {
    // A sink latency used to be added to every deadline, which put Foxy a
    // constant `latency` behind a host pattern (an audible flam). The deadline
    // is the musical time; scheduling margin is the scheduler's `lookahead`.
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0, latency: 0.2});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => 0,
      clock,
      latency: 0.2, // accepted for compatibility, must not move the deadline
    });

    sink({synth: "pads", midinote: 60, dur: 1, sus: 1, seconds: 0, delay: 0, beat: 0});
    assert.equal(calls[0][1], 0, "the clock latency shifted the deadline");
  });

  it("applies FoxDot-style delay as a beat offset", () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => 0,
      clock,
      latency: 0,
    });

    sink({
      synth: "pads",
      midinote: 64,
      amp: 1,
      dur: 1,
      sus: 1,
      seconds: 1,
      delay: 0.5, // half beat
      beat: 2,
    });

    const [, deadline] = calls[0];
    assert.ok(Math.abs(deadline - 1.25) < 1e-9);
  });

  it("uses the tempo active at the event beat for durations", () => {
    let seconds = 0;
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => 0,
      clock,
      latency: 0,
    });

    seconds = 1; // beat 2
    clock.bpm = 240;
    sink({
      synth: "pads",
      midinote: 60,
      seconds: clock.beatsToSeconds(2),
      dur: 1,
      sus: 1,
      beat: 2,
      delay: 0,
    });

    assert.equal(calls[0][1], 1); // deadline: event.seconds
    assert.ok(Math.abs(calls[0][2] - 0.25) < 1e-9); // one beat at 240 bpm
  });

  it("passes through extra effect options but not Foxy internals", () => {
    const value = eventToSuperdough({
      synth: "play",
      degree: "x",
      sample: 0,
      amp: 1,
      pan: 0,
      dur: 1,
      sus: 1,
      seconds: 0,
      delay: 0,
      beat: 0,
      room: 0.4,
      lpf: 800,
      player: "bd",
      step: 0,
      scale: [0, 2, 4],
    });
    assert.equal(value.room, 0.4);
    assert.equal(value.lpf, 800);
    assert.equal(value.player, undefined);
    assert.equal(value.step, undefined);
    assert.equal(value.scale, undefined);
    assert.equal(value.delay, undefined);
  });

  it("integrates with Scheduler/Player as a sink", () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (value, deadline, duration, cps, begin) =>
        calls.push({value, deadline, duration, cps, begin}),
      getTime: () => 100,
      clock,
      latency: 0,
      cps: 0.5,
    });
    const scheduler = new Scheduler({clock, sink});
    const p = new Player("bd", {clock, scheduler});
    p.play("play", "x", {dur: 1});

    scheduler.tick(0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].value.s, "bd");
    assert.equal(calls[0].deadline, 100);
  });

  it("supports live cps functions for webdron/strudel tempo sync", () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    let cps = 0.5;
    const calls = [];
    const sink = createSuperdoughSink({
      superdough: (...args) => calls.push(args),
      getTime: () => 0,
      clock,
      cps: () => cps,
    });

    sink({synth: "play", degree: "x", seconds: 0, dur: 1, sus: 1, beat: 4, delay: 0});
    cps = 1;
    sink({synth: "play", degree: "x", seconds: 0, dur: 1, sus: 1, beat: 8, delay: 0});

    assert.deepEqual(calls.map((c) => c[3]), [0.5, 1]);
    assert.deepEqual(calls.map((c) => c[4]), [1, 2]);
  });

  it("converts cps to bpm and syncs a Foxy clock", () => {
    assert.equal(cpsToBpm(0.5, 4), 120);
    const clock = new Clock({bpm: 100});
    assert.equal(syncClockBpm(clock, 1, 4), 240);
    assert.equal(clock.bpm, 240);
  });

  it("surfaces async superdough errors to onError", async () => {
    const clock = new Clock({bpm: 120, meter: [4, 4], time: () => 0});
    const errors = [];
    const sink = createSuperdoughSink({
      superdough: async () => {
        throw new Error("boom");
      },
      getTime: () => 0,
      clock,
      onError: (err) => errors.push(err),
    });

    sink({synth: "play", degree: "x", seconds: 0, dur: 1, sus: 1, beat: 0, delay: 0});
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(errors.length, 1);
    assert.match(String(errors[0].message ?? errors[0]), /boom/);
  });
});
