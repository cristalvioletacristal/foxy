/**
 * Page-side instrumentation for tools/audio-probe.mjs.
 *
 * The probe reads this file as text and evaluates it inside the browser page
 * (Runtime.evaluate), so it must stay a self-contained browser script: no
 * imports, no Node APIs, one expression that evaluates to a promise. It is
 * copied into the page verbatim — keep it plain JavaScript so it can be
 * linted and read like source instead of living inside a string.
 *
 * What it installs:
 *   - an AudioWorklet onset detector on Foxy's own superdough orbit
 *     (core.sdcontroller.getOrbit(orbit).output), before master gain and
 *     limiter, reporting the sample-accurate time of the first sample above
 *     threshold with a release latch;
 *   - wrappers around the scheduler tick, the sink and session.alignTo, so
 *     every event, tick and alignment decision is recorded;
 *   - a 250 ms sampler of the clock's state.
 *
 * The module URLs are discovered from the page's own resource list and
 * imported from those exact URLs, so the imported module records are the ones
 * the plugin uses, not second copies.
 */
(async () => {
    const probe = window.__probe = {
        ticks: [], hostTicks: [], events: [], onsets: [], samples: [],
        marks: [], relocks: [], alignCalls: [], tempoChanges: [], phase: "steady",
    };
    const session = foxy.session();
    const clock = session.clock;
    const resources = performance.getEntriesByType("resource").map((entry) => entry.name);
    const coreUrl = resources.find((name) => /packages\/core\/index\.mjs/.test(name));
    const sdUrl = resources.find((name) => /deps\/superdough\.js/.test(name));
    const transportUrl = resources.find((name) => /packages\/core\/transport\.mjs/.test(name));
    if (!coreUrl || !sdUrl || !transportUrl) {
        return {error: "module URLs not found", coreUrl, sdUrl, transportUrl};
    }
    const core = await import(coreUrl);
    const sd = await import(sdUrl);
    await import(transportUrl);
    const ac = core.ac;
    probe.ac = ac;
    probe.transportUrl = transportUrl;
    const readCps = () => (typeof core.getCps === "function" ? core.getCps() : null);
    const readRunning = () => {
        if (!foxy.transportPosition) return null;
        const transport = foxy.transportPosition();
        return transport ? transport.running === true : null;
    };

    const workletCode = [
        "class OnsetDetector extends AudioWorkletProcessor {",
        "  constructor(options) {",
        "    super();",
        "    const po = (options && options.processorOptions) || {};",
        "    this.threshold = po.threshold || 0.008;",
        "    this.release = po.release || 0.004;",
        "    this.armed = true;",
        "  }",
        "  process(inputs, outputs) {",
        "    const output = outputs[0];",
        "    if (output) for (const ch of output) ch.fill(0);",
        "    const input = inputs[0];",
        "    if (!input || !input.length) return true;",
        "    const ch = input[0];",
        "    let peak = 0;",
        "    let firstIdx = -1;",
        "    for (let i = 0; i < ch.length; i++) {",
        "      const a = ch[i] < 0 ? -ch[i] : ch[i];",
        "      if (a > peak) peak = a;",
        "      if (firstIdx < 0 && a >= this.threshold) firstIdx = i;",
        "    }",
        "    if (!this.armed) {",
        "      if (peak < this.release) this.armed = true;",
        "      return true;",
        "    }",
        "    if (peak >= this.threshold) {",
        "      this.armed = false;",
        "      const idx = firstIdx >= 0 ? firstIdx : 0;",
        "      this.port.postMessage({t: currentTime + idx / sampleRate, peak, quantum: currentTime, amp: ch[idx]});",
        "    }",
        "    return true;",
        "  }",
        "}",
        'registerProcessor("foxy-onset-detector", OnsetDetector);',
    ].join("\n");
    let tap = "worklet";
    let tapError = null;
    try {
        const blobUrl = URL.createObjectURL(new Blob([workletCode], {type: "application/javascript"}));
        await ac.audioWorklet.addModule(blobUrl);
        const node = new AudioWorkletNode(ac, "foxy-onset-detector", {
            numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
            processorOptions: {threshold: 0.008, release: 0.004},
        });
        node.port.onmessage = (event) => probe.onsets.push({
            t: event.data.t, peak: event.data.peak, quantum: event.data.quantum,
            amp: event.data.amp, wall: performance.now(),
        });
        const orbit = foxy.audioStatus().orbit;
        core.sdcontroller.getOrbit(orbit).output.connect(node);
        // A silent sink keeps the node pulled by the graph without adding
        // anything audible (and without touching Foxy's orbit signal).
        const mute = ac.createGain();
        mute.gain.value = 0;
        node.connect(mute);
        mute.connect(ac.destination);
    } catch (error) {
        tap = "failed: " + (error && error.message);
        tapError = String(error && error.stack || error);
    }

    const t = ac.currentTime;
    const sameInstance = {
        coreUrl, sdUrl, transportUrl,
        coreLoadedByPage: resources.includes(coreUrl),
        sdLoadedByPage: resources.includes(sdUrl),
        transportLoadedByPage: resources.includes(transportUrl),
        sdcontrollerSame: sd.getSuperdoughAudioController() === core.sdcontroller,
        sameAudioContext: sd.getAudioContext() === ac,
        coreAc: t,
        superdoughAc: sd.getAudioContext() ? sd.getAudioContext().currentTime : null,
        foxyAudio: foxy.audioStatus().currentTime,
        clockTime: clock.time(),
    };

    // The host's own clock tick, measured independently of Foxy. Both read
    // ac.currentTime inside the same callback, so they are one series in two
    // places -- the count and timestamp comparison is the 1:1 check.
    probe.hostTicks = [];
    core.onClockTick(() => {
        probe.hostTicks.push({audio: ac.currentTime, wall: performance.now()});
    });

    // Foxy's scheduler tick, with the origin, bpm and beat in effect at that
    // tick. The host's tempo is read here too: the cps change and the tempo
    // change it causes are two different instants, and the tick series is the
    // only place both are visible at 46 ms resolution.
    const sched = session.scheduler;
    const origTick = sched.tick.bind(sched);
    sched.tick = (arg) => {
        probe.ticks.push({
            audio: ac.currentTime, wall: performance.now(),
            origin: clock.origin, bpm: clock.bpm, beat: clock.now(),
            cps: readCps(), hostRunning: readRunning(),
        });
        return origTick(arg);
    };

    // The host's tempo-change event, timestamped when Foxy is told.
    if (typeof core.onTempoChange === "function") {
        core.onTempoChange((cps) => {
            probe.tempoChanges.push({
                audio: ac.currentTime, wall: performance.now(), cps, bpm: clock.bpm,
            });
        });
    }

    // The sink: record every event handed to superdough with the clock origin
    // in effect at the hand-off. event.seconds is relative to that origin, so
    // the note's musical time is origin_at_hand_off + event.seconds. The
    // segment snapshot lets the analysis check the grid against the piecewise
    // tempo map, not just a single bpm.
    const origSink = sched.sink;
    sched.sink = (event) => {
        probe.events.push({
            player: event.player, synth: event.synth, degree: event.degree,
            beat: event.beat, seconds: event.seconds, dur: event.dur,
            sus: event.sus, delay: event.delay, step: event.step,
            atAudio: ac.currentTime, atWall: performance.now(),
            origin: clock.origin, bpm: clock.bpm,
            segments: clock._segments ? clock._segments.map((seg) => ({
                startBeat: seg.startBeat, startSeconds: seg.startSeconds, bpm: seg.bpm,
            })) : null,
        });
        return origSink(event);
    };

    // The exact transition stamp: session.relock carries the move and what
    // happened to the voices. The alignment that caused it is still on the
    // stack (alignTo calls reanchor synchronously), so the rate in force at
    // the correction is read from probe.pendingAlign.
    session.on("relock", (report) => {
        const player = session.player("p1");
        const align = probe.pendingAlign;
        probe.relocks.push({
            label: probe.phase,
            at: report.at, from: report.from, origin: report.origin,
            shiftBeats: report.shiftBeats, deltaSeconds: report.deltaSeconds,
            small: report.small, voices: report.voices,
            audioAt: ac.currentTime, wallAt: performance.now(),
            clockOriginNow: clock.origin,
            nextBeat: player ? player.nextBeat : null,
            step: player ? player.step : null,
            alignRate: align ? align.rate : null,
            alignTolerance: align ? align.tolerance : null,
            alignErrorBeats: align ? align.errorBeats : null,
            alignRateGuardOk: align ? align.rateGuardOk : null,
            clockBpm: clock.bpm,
        });
    });

    // The plugin calls alignTo on every host tick. Wrapping it records the
    // calls that returned null because the phase error was inside tolerance
    // (or because the rate guard rejected them), so "no correction" is data
    // rather than an inference.
    const origAlign = session.alignTo.bind(session);
    session.alignTo = (args) => {
        const origin = args && args.origin;
        const rate = args && args.rate;
        const at = args && args.at !== undefined && args.at !== null ? args.at : clock.time();
        const offset = (args && args.offset) || 0;
        const tolerance = args && args.tolerance !== undefined ? args.tolerance : 0.01;
        const clockBpm = clock.bpm;
        let reference = null, raw = null, errorBeats = null;
        if (typeof origin === "number" && typeof rate === "number" && Number.isFinite(origin) && Number.isFinite(rate)) {
            reference = offset + rate * (at - origin);
            raw = clock.now() - reference;
            const bar = clock.barLength();
            errorBeats = ((raw % bar) + bar) % bar;
            if (errorBeats > bar / 2) errorBeats -= bar;
        }
        const before = clock.origin;
        const rateGuardOk = typeof rate === "number" && Number.isFinite(rate) && rate > 0 &&
            Number.isFinite(clockBpm) && Math.abs(clockBpm / 60 - rate) <= 0.01 * rate;
        probe.pendingAlign = {rate, tolerance, errorBeats, clockBpm, rateGuardOk};
        let result = null;
        try {
            result = origAlign(args);
        } finally {
            probe.pendingAlign = null;
        }
        probe.alignCalls.push({
            at, audioAt: ac.currentTime, wallAt: performance.now(),
            origin, rate, offset, tolerance, reference, raw, errorBeats,
            clockBpm, rateGuardOk,
            wouldCorrect: errorBeats === null ? null
                : Math.abs(errorBeats) >= tolerance && rateGuardOk,
            originBefore: before, originAfter: clock.origin,
            report: result ? {
                shiftBeats: result.shiftBeats, deltaSeconds: result.deltaSeconds,
                small: result.small, voices: result.voices,
                from: result.from, origin: result.origin,
            } : null,
        });
        return result;
    };

    // The canonical snapshot every phase reads. One definition, used by all
    // of them, so the four phases cannot drift apart.
    probe.snap = () => {
        const player = session.player("p1");
        return {
            audio: ac.currentTime, wall: performance.now(),
            beat: clock.now(), origin: clock.origin, bpm: clock.bpm,
            barLength: clock.barLength(),
            nextBeat: player ? player.nextBeat : null, step: player ? player.step : null,
            relocks: probe.relocks.length, events: probe.events.length, onsets: probe.onsets.length,
            transport: foxy.transportPosition ? foxy.transportPosition() : null,
        };
    };

    // The 250 ms sampler: the clock's own view of itself over time. The beat
    // is derived from the same audio-time snapshot recorded beside it, so a
    // getter crossing a render quantum cannot add a fake rate discontinuity.
    probe.timer = setInterval(() => {
        const audio = ac.currentTime;
        const status = foxy.status();
        const origin = clock.origin;
        const beat = clock.secondsToBeats ? clock.secondsToBeats(audio - origin) : status.beat;
        const transport = foxy.transportPosition ? foxy.transportPosition() : null;
        probe.samples.push({
            beat, reportedBeat: status.beat, bpm: status.bpm, audio, wall: performance.now(),
            origin, bar: status.bar,
            eventsPlayed: status.players.reduce((sum, player) => sum + player.eventsPlayed, 0),
            nextBeat: status.players[0] ? status.players[0].nextBeat : null,
            transport,
            hostCps: readCps(),
            phaseLock: foxy.phaseLock ? {
                locked: foxy.phaseLock.locked,
                relocked: foxy.phaseLock.relocked ?? null,
            } : null,
        });
    }, 250);

    return {
        tap, tapError,
        urls: {core: coreUrl, superdough: sdUrl, transport: transportUrl},
        sameInstance,
        acInfo: {
            state: ac.state, sampleRate: ac.sampleRate,
            baseLatency: ac.baseLatency, outputLatency: ac.outputLatency,
            currentTime: ac.currentTime,
        },
        clock: {
            origin: clock.origin, bpm: clock.bpm, barLength: clock.barLength(),
            lookahead: sched.lookahead, lateGrace: sched.lateGrace,
            resumeAfter: sched.resumeAfter,
        },
        scheduler: {hasTickSource: Boolean(sched.tickSource), players: sched.players.size},
        orbit: foxy.audioStatus().orbit,
        relockPolicy: {
            session: session.defaultRelock,
            player: session.player("p1").relock ?? null,
        },
        phaseLock: foxy.phaseLock ?? null,
        transport: foxy.transportPosition ? foxy.transportPosition() : null,
    };
})()
