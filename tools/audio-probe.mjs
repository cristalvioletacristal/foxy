#!/usr/bin/env node
/**
 * Measure Foxy's live-coding timing against the rendered audio in webdron.
 *
 * Requires Node >= 22 (the global WebSocket; Node 21 needs
 * --experimental-websocket) and Chromium/Chrome. The repository's own
 * `engines` field stays >= 20 for the core; the headless browser tools use
 * WebSocket.
 *
 * Prerequisites:
 *   - Node >= 22
 *   - webdron dev server running (default http://localhost:3000/)
 *   - Chromium/Chrome installed (override with CHROME=/path/to/chrome)
 *
 * Usage:
 *   node tools/audio-probe.mjs [--seconds N] [--out FILE]
 *   WEBDRON_URL=http://localhost:3000/ node tools/audio-probe.mjs
 *
 * The tool is the consolidated form of the ad-hoc probe scripts: a real
 * browser, an AudioWorklet onset detector on Foxy's own superdough orbit, the
 * sink and scheduler wrapped, and the measurements re-derived from the raw
 * arrays. It gates on the audio clock first: if `AudioContext.currentTime`
 * does not advance at 1x real time (headless Chromium can freeze it with no
 * audio device), it says so and stops instead of reporting meaningless
 * timing numbers.
 */
import {spawn} from "node:child_process";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {connect as netConnect} from "node:net";

const USAGE = `Usage: node tools/audio-probe.mjs [--seconds N] [--out FILE] [--simulate-frozen-sink]
  Requires Node >= 22 (global WebSocket) and Chromium.
  --seconds N   steady-state measurement length in seconds (default: 60)
  --out FILE    also write the raw JSON (arrays + analysis) to FILE
  --simulate-frozen-sink
                measure a sink that froze its audio origin at the re-anchor:
                every note after a re-anchor is shifted back by that
                re-anchor's correction, and the ADR 0006 check must fail
Environment:
  WEBDRON_URL   webdron dev server URL (default: http://localhost:3000/)
  CHROME        Chromium/Chrome binary (default: chromium)
  CDP_PORT      DevTools port (default: 9350)`;

function failUsage(message) {
    console.error(message);
    console.error(USAGE);
    process.exit(2);
}

function parseArgs(argv) {
    const options = {seconds: 60, out: null, help: false, simulateFrozenSink: false};
    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg === "--help" || arg === "-h") {
            options.help = true;
        } else if (arg === "--simulate-frozen-sink") {
            options.simulateFrozenSink = true;
        } else if (arg === "--seconds" || arg.startsWith("--seconds=")) {
            const value = arg.includes("=") ? arg.slice("--seconds=".length) : argv[++index];
            if (value === undefined) failUsage("--seconds needs a value");
            const seconds = Number(value);
            if (!Number.isFinite(seconds) || seconds <= 0) {
                failUsage(`--seconds must be a positive finite number, got ${JSON.stringify(value)}`);
            }
            options.seconds = seconds;
        } else if (arg === "--out" || arg.startsWith("--out=")) {
            const value = arg.includes("=") ? arg.slice("--out=".length) : argv[++index];
            if (value === undefined) failUsage("--out needs a file path");
            options.out = value;
        } else {
            failUsage(`unknown argument: ${arg}`);
        }
    }
    return options;
}

if (typeof WebSocket === "undefined") {
    console.error("FAIL: Node >= 22 is required (global WebSocket; Node 21 needs --experimental-websocket)");
    process.exit(2);
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
    console.log(USAGE);
    process.exit(0);
}

const URL_TO_TEST = process.env.WEBDRON_URL || "http://localhost:3000/";
const CHROME = process.env.CHROME || "chromium";
const PORT = Number(process.env.CDP_PORT || 9350);
const SECONDS = options.seconds;
const OUT_FILE = options.out;
// The frozen-sink simulation: measure the sink that kept the origin it had
// before a re-anchor. Every note after a re-anchor then sounds deltaSeconds
// earlier than the grid says, and the ADR 0006 check has to fail on it.
const SIMULATE_FROZEN_SINK = options.simulateFrozenSink;
const profile = `/tmp/foxy-audio-probe-${Date.now()}`;
const log = (...args) => console.error(`[audio-probe ${new Date().toISOString().slice(11, 19)}]`, ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A stale browser from an interrupted run holds the CDP port, and a new run
// would silently attach to it instead of its own tab. Refuse, as the smoke does.
function portInUse(port) {
    return new Promise((resolve) => {
        const socket = netConnect({host: "127.0.0.1", port});
        socket.setTimeout(300);
        socket.once("connect", () => {
            socket.destroy();
            resolve(true);
        });
        socket.once("error", () => resolve(false));
        socket.once("timeout", () => {
            socket.destroy();
            resolve(false);
        });
    });
}

if (await portInUse(PORT)) {
    console.error(
        `FAIL: CDP port ${PORT} is already in use - a previous probe run was interrupted.\n` +
            `      Kill it first: pkill -f 'remote-debugging-port=${PORT}'`,
    );
    process.exit(1);
}

// Chromium keeps its own scratch directory (the profile's singleton lock and
// the URL fetcher's temp files) in the system temp dir, so every run would
// leave an /tmp/org.chromium.Chromium.* directory behind. Pointing TMPDIR at
// the profile puts those inside it, and the cleanup below takes them with it.
await mkdir(profile, {recursive: true});

const chrome = spawn(
    CHROME,
    [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        // Mute the output like the smoke. Muting does not stop the audio clock
        // or the graph; the probe measures rendered samples, not audibility.
        "--mute-audio",
        "--autoplay-policy=no-user-gesture-required",
        `--remote-debugging-port=${PORT}`,
        `--user-data-dir=${profile}`,
        "about:blank",
    ],
    // Detached so the whole browser tree is killed as one group.
    {
        stdio: ["ignore", "ignore", "ignore"],
        detached: true,
        env: {...process.env, TMPDIR: profile},
    },
);

function killChrome() {
    try {
        process.kill(-chrome.pid, "SIGKILL");
    } catch {
        try {
            chrome.kill("SIGKILL");
        } catch {}
    }
}

let ws = null;
let cleanedUp = false;
async function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    try {
        ws?.close();
    } catch {}
    killChrome();
    await rm(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 100}).catch(() => {});
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(signal, async () => {
        await cleanup();
        process.exit(1);
    });
}

chrome.on("error", async (error) => {
    console.error(`FAIL: could not launch Chromium (${CHROME}): ${error.message}`);
    await cleanup();
    process.exit(1);
});

let nextId = 1;
const pending = new Map();
const consoleLines = [];
const exceptions = [];

async function waitForJson(path, {method = "GET"} = {}) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        try {
            const response = await fetch(`http://127.0.0.1:${PORT}${path}`, {method});
            if (response.ok) return response.json();
        } catch {
            // server not up yet
        }
        await sleep(100);
    }
    throw new Error(`CDP endpoint ${path} did not come up`);
}

function send(method, params = {}) {
    const id = nextId++;
    ws.send(JSON.stringify({id, method, params}));
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            if (pending.has(id)) {
                pending.delete(id);
                reject(new Error(`timeout: ${method}`));
            }
        }, 180_000);
        pending.set(id, {
            resolve: (value) => {
                clearTimeout(timer);
                resolve(value);
            },
            reject: (error) => {
                clearTimeout(timer);
                reject(error);
            },
        });
    });
}

async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
        allowUnsafeEvalBlockedByCSP: true,
    });
    if (result.exceptionDetails) {
        throw new Error(
            result.exceptionDetails.exception?.description ?? result.exceptionDetails.text,
        );
    }
    return result.result.value;
}

async function connect() {
    await waitForJson("/json/version");
    const target = await waitForJson(`/json/new?${encodeURIComponent(URL_TO_TEST)}`, {method: "PUT"});
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.addEventListener("open", resolve, {once: true});
        ws.addEventListener("error", reject, {once: true});
    });
    ws.addEventListener("message", (message) => {
        const payload = JSON.parse(message.data);
        if (payload.id && pending.has(payload.id)) {
            const {resolve, reject} = pending.get(payload.id);
            pending.delete(payload.id);
            if (payload.error) reject(new Error(JSON.stringify(payload.error)));
            else resolve(payload.result);
        }
        if (payload.method === "Runtime.consoleAPICalled") {
            const text = payload.params.args
                .map((arg) => arg.value ?? arg.description ?? arg.type)
                .join(" ");
            consoleLines.push({type: payload.params.type, text});
        }
        if (payload.method === "Runtime.exceptionThrown") {
            const details = payload.params.exceptionDetails;
            exceptions.push(details.exception?.description ?? details.text);
        }
    });
    await send("Runtime.enable");
    await send("Page.enable");
}

async function waitFor(predicate, {attempts = 80, delay = 250, what = "condition"} = {}) {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (await predicate()) return true;
        await sleep(delay);
    }
    throw new Error(`did not happen after ${attempts * delay} ms: ${what}`);
}

// ── Page instrumentation ───────────────────────────────────────────────────
// Read the page-side experiment from its own file: the instrumentation is
// ordinary JavaScript, lintable and editable without template-literal escapes.
const INSTRUMENT = await readFile(
    new URL("./audio-probe.instrument.js", import.meta.url),
    "utf8",
);

// ── The run ────────────────────────────────────────────────────────────────
async function run() {
    const report = {
        tool: "tools/audio-probe.mjs",
        url: URL_TO_TEST,
        chrome: CHROME,
        cdpPort: PORT,
        args: {seconds: SECONDS, out: OUT_FILE, simulateFrozenSink: SIMULATE_FROZEN_SINK},
        startedAt: new Date().toISOString(),
        phases: {},
    };

    await connect();

    // Bring the page up and unlock audio the way a user would. A programmatic
    // button.click() is not a trusted gesture; dispatch a real key event too,
    // or the AudioContext can stay suspended at currentTime 0.
    await waitFor(async () => (await evaluate("typeof window.foxy")) === "function", {
        attempts: 60, delay: 250, what: "window.foxy was not installed",
    });
    for (const type of ["keyDown", "keyUp"]) {
        await send("Input.dispatchKeyEvent", {
            type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65,
        });
    }
    await evaluate(`(() => {
        const button = [...document.querySelectorAll("button")]
            .find((candidate) => /start|play|audio|sound/i.test(candidate.textContent || ""));
        if (button) button.click();
        return Boolean(button);
    })()`);
    await waitFor(async () => (await evaluate("typeof window.webdronSetCode")) === "function", {
        attempts: 120, delay: 250, what: "window.webdronSetCode was not installed",
    });

    // Start the host transport first, so the Foxy session is created while a
    // host cycle grid exists (the ADR 0005 creation-time lock). The plugin's
    // foxy.transportPosition() delegates to its core module only after the
    // session is created, so read the host transport from the page's existing
    // core module URL before that.
    await evaluate(`window.webdronSetCode('d1: sd(s("bd ~ ~ ~")).out()')`);
    await waitFor(async () => await evaluate(`(async () => {
        const url = performance.getEntriesByType("resource").map((entry) => entry.name)
            .find((name) => /packages\\/core\\/index\\.mjs/.test(name));
        if (!url) return false;
        const core = await import(url);
        const transport = core.transportPosition ? core.transportPosition() : null;
        return Boolean(transport && transport.running);
    })()`), {
        attempts: 80, delay: 250, what: "the host transport did not start",
    });
    await sleep(800);

    // Create the session (the plugin creates it lazily on the first play).
    // The measured set is restarted after the gate and instrumentation, so
    // this first play leaves no in-flight note in the measurement window.
    await evaluate(`p1.play("x.x.x.x.", {dur: 2})`);
    await waitFor(async () => await evaluate(`(() => {
        const status = foxy.status();
        return Boolean(status && status.ready && status.running && foxy.audioStatus());
    })()`), {attempts: 80, delay: 250, what: "the Foxy session did not become ready"});

    // ── Phase 1: the gate ────────────────────────────────────────────────
    log("audio clock gate: checking currentTime advances at 1x real time over 3 s");
    const gate = await evaluate(`(async () => {
        const first = foxy.audioStatus();
        if (!first) return {error: "foxy.audioStatus() is empty"};
        const start = {
            audio: first.currentTime, wall: performance.now(),
            state: first.state, sampleRate: first.sampleRate,
        };
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const last = foxy.audioStatus();
        const end = {
            audio: last.currentTime, wall: performance.now(),
            state: last.state, sampleRate: last.sampleRate,
        };
        const wallSeconds = (end.wall - start.wall) / 1000;
        const audioSeconds = end.audio - start.audio;
        return {
            stateStart: start.state, stateEnd: end.state,
            sampleRate: start.sampleRate, sampleRateEnd: end.sampleRate,
            audioStart: start.audio, audioEnd: end.audio,
            wallStart: start.wall, wallEnd: end.wall,
            audioSeconds, wallSeconds,
            ratio: wallSeconds > 0 ? audioSeconds / wallSeconds : null,
            tolerance: 0.01,
        };
    })()`);
    report.gate = gate;
    const gateOk =
        gate &&
        !gate.error &&
        gate.stateStart === "running" &&
        gate.stateEnd === "running" &&
        Number.isFinite(gate.sampleRate) &&
        gate.sampleRate > 0 &&
        gate.sampleRateEnd === gate.sampleRate &&
        Number.isFinite(gate.ratio) &&
        Math.abs(gate.ratio - 1) <= 0.01;
    report.gateOk = gateOk;
    if (!gateOk) {
        report.gateFailed = true;
        report.error =
            gate?.error ??
            `AudioContext.currentTime did not advance at 1x real time ` +
                `(state ${gate?.stateStart}->${gate?.stateEnd}, ratio ${gate?.ratio}); ` +
                `timing numbers would be meaningless, stopping before measuring`;
        return {report, raw: null, analysis: null, failed: true, gateFailed: true};
    }

    // ── Phase 2 setup: instrumentation ───────────────────────────────────
    log("installing onset detector, sink/tick/alignTo wrappers and 250 ms sampler");
    const instrument = await evaluate(INSTRUMENT);
    if (instrument.error) throw new Error(`instrumentation failed: ${instrument.error}`);
    report.instrument = instrument;
    if (instrument.tap !== "worklet") {
        throw new Error(`onset detector worklet failed to attach: ${instrument.tap} ${instrument.tapError ?? ""}`);
    }
    const same = instrument.sameInstance;
    const moduleInstancesOk = Boolean(
        same &&
            same.coreLoadedByPage &&
            same.sdLoadedByPage &&
            same.transportLoadedByPage &&
            same.sdcontrollerSame &&
            same.sameAudioContext &&
            /packages\/core\/index\.mjs/.test(same.coreUrl) &&
            /deps\/superdough\.js/.test(same.sdUrl) &&
            /packages\/core\/transport\.mjs/.test(same.transportUrl),
    );
    if (!moduleInstancesOk) {
        throw new Error(`module-instance assertion failed: ${JSON.stringify(same)}`);
    }
    instrument.moduleInstancesOk = moduleInstancesOk;

    // Stop the bring-up voice, let its last in-flight note sound, then clear
    // the arrays and start the steady set from a clean boundary. This keeps
    // pre-instrumentation hand-offs/onsets out of the pairing.
    await evaluate("p1.stop()");
    await waitFor(async () => await evaluate(`(() => {
        const session = foxy.session();
        const player = session && session.player("p1");
        return Boolean(player && player.playing === false);
    })()`), {attempts: 50, delay: 100, what: "the bring-up voice did not stop"});
    await sleep(1000);
    await evaluate(`(() => {
        const probe = window.__probe;
        for (const key of ["ticks", "hostTicks", "events", "onsets", "samples", "marks", "relocks", "alignCalls", "tempoChanges"]) {
            probe[key].length = 0;
        }
        probe.phase = "steady";
        return true;
    })()`);

    // Start the steady set. dur: 2 keeps the kick every 4 beats (2 s at 120
    // bpm, 0.5 s at 480 bpm). The kick's envelope falls below the detector's
    // 0.004 release level only after ~250 ms; comfortably closer hits cannot
    // be resolved and the detector would silently lose them.
    await evaluate(`p1.play("x.x.x.x.", {dur: 2})`);
    await waitFor(async () => (await evaluate("window.__probe.events.length > 0")), {
        attempts: 80, delay: 100, what: "the steady set did not schedule an event",
    });
    const steadyStart = await evaluate(`(() => {
        const probe = window.__probe;
        return {
            audio: probe.ac.currentTime, wall: performance.now(),
            events: probe.events.length, onsets: probe.onsets.length,
            ticks: probe.ticks.length, hostTicks: probe.hostTicks.length,
        };
    })()`);
    log(`steady state: measuring for ${SECONDS} s`);
    const checkDelay = Math.min(3500, SECONDS * 1000);
    await sleep(checkDelay);
    const early = await evaluate(`({
        events: window.__probe.events.length,
        onsets: window.__probe.onsets.length,
    })`);
    if (early.events === 0 || early.onsets === 0) {
        throw new Error(
            `instrumentation saw no ${early.events === 0 ? "sink events" : "onsets"} after ${checkDelay} ms; ` +
                `the sample or onset detector is not working`,
        );
    }
    if (SECONDS * 1000 > checkDelay) await sleep(SECONDS * 1000 - checkDelay);
    const steadyEnd = await evaluate(`(() => {
        const probe = window.__probe;
        return {
            audio: probe.ac.currentTime, wall: performance.now(),
            events: probe.events.length, onsets: probe.onsets.length,
            ticks: probe.ticks.length, hostTicks: probe.hostTicks.length,
        };
    })()`);
    report.steady = {
        requestedSeconds: SECONDS,
        start: steadyStart,
        end: steadyEnd,
        elapsedAudioSeconds: Number((steadyEnd.audio - steadyStart.audio).toFixed(6)),
        elapsedWallSeconds: Number(((steadyEnd.wall - steadyStart.wall) / 1000).toFixed(6)),
        handoffs: steadyEnd.events - steadyStart.events,
        onsets: steadyEnd.onsets - steadyStart.onsets,
    };

    // ── Phase 3: deliberate main-thread stalls ───────────────────────────
    for (const [label, ms] of [["stall-1.5s", 1500], ["stall-3s", 3000]]) {
        log(`${label}: blocking the main thread for ${ms} ms, then 12 s recovery`);
        await evaluate(`window.__probe.phase = ${JSON.stringify(label)}`);
        await evaluate(`(() => {
            const probe = window.__probe;
            const before = probe.snap();
            const t0 = performance.now();
            while (performance.now() - t0 < ${ms}) {}
            const after = probe.snap();
            const mark = {
                label: ${JSON.stringify(label)}, kind: "stall", requestedMs: ${ms},
                blockedWallMs: performance.now() - t0, before, after,
            };
            probe.marks.push(mark);
            return mark;
        })()`);
        await sleep(12_000);
    }

    // ── Phase 4: the host grid moves (setcps(2)) ─────────────────────────
    log("host grid move: setcps(2), then 20 s observation");
    await evaluate(`window.__probe.phase = "host-grid"`);
    const cpsMark = await evaluate(`(() => {
        const probe = window.__probe;
        const before = probe.snap();
        setcps(2);
        const after = probe.snap();
        const mark = {label: "setcps(2)", kind: "host-grid", before, after};
        probe.marks.push(mark);
        return mark;
    })()`);
    await sleep(20_000);
    const hostGridAfter = await evaluate(`(() => {
        const transport = foxy.transportPosition();
        const clock = foxy.session().clock;
        const audio = foxy.audioStatus();
        const reference = transport.cps * 4 * (audio.currentTime - transport.origin);
        const bar = clock.barLength();
        const raw = ((clock.now() - reference) % bar + bar) % bar;
        return {
            running: transport.running === true,
            locked: foxy.phaseLock ? foxy.phaseLock.locked === true : false,
            phaseDeltaBeats: Math.min(raw, bar - raw),
            foxyBeat: clock.now(), foxyOrigin: clock.origin, foxyBpm: clock.bpm,
            hostOrigin: transport.origin, hostCps: transport.cps,
            reference, audioTime: audio.currentTime,
            relocks: window.__probe.relocks.length,
            statusRelock: foxy.status().relock ?? null,
        };
    })()`);
    report.phases["host-grid"] = {mark: cpsMark, after: hostGridAfter};

    // ── Phase 5: the join, host running then stopped ─────────────────────
    async function applyPolicy(policy) {
        return await evaluate(`(async () => {
            foxy.setRelock("p1", ${JSON.stringify(policy)});
            let rel = null;
            for (let i = 0; i < 80; i += 1) {
                const player = foxy.session()?.player("p1");
                rel = player ? player.relock : null;
                if (rel && rel.small === "join" && rel.phase === ${JSON.stringify(policy.phase)}) break;
                await new Promise((resolve) => setTimeout(resolve, 25));
            }
            const session = foxy.session();
            const player = session.player("p1");
            const clock = session.clock;
            return {
                relock: rel, applied: player.relock, nextBeat: player.nextBeat, step: player.step,
                barLength: clock.barLength(), bpm: foxy.status().bpm, origin: clock.origin,
            };
        })()`);
    }

    async function forceJoin(label, hostRunning) {
        log(`${label}: forcing a 1.5-beat displaced alignTo (host ${hostRunning ? "running" : "stopped"})`);
        await evaluate(`window.__probe.phase = ${JSON.stringify(label)}`);
        return await evaluate(`(() => {
            const probe = window.__probe;
            const session = foxy.session();
            const clock = session.clock;
            const player = session.player("p1");
            const before = probe.snap();
            // The reference grid is displaced so alignTo measures a 1.5-beat
            // phase error: |shiftBeats| >= 1 takes the join branch, not the
            // small-shift branch.
            const at = clock.time();
            const rate = clock.bpm / 60;
            const bar = clock.barLength();
            const targetError = 1.5;
            const origin = at - (clock.now() - targetError) / rate;
            const report = session.alignTo({origin, rate, at});
            const after = probe.snap();
            const mark = {
                label: ${JSON.stringify(label)}, kind: "join", hostRunning: ${hostRunning ? "true" : "false"},
                before, after, requested: {origin, rate, at, targetError, bar},
                policy: player.relock,
                report: report ? {
                    at: report.at, from: report.from, origin: report.origin,
                    shiftBeats: report.shiftBeats, deltaSeconds: report.deltaSeconds,
                    small: report.small, voices: report.voices,
                } : null,
            };
            probe.marks.push(mark);
            return mark;
        })()`);
    }

    async function recordAfterWait(label, waitMs) {
        await sleep(waitMs);
        return await evaluate(`(() => {
            const probe = window.__probe;
            const snapshot = probe.snap();
            const mark = probe.marks.filter((candidate) =>
                candidate.kind === "join" && candidate.label === ${JSON.stringify(label)}).pop();
            if (mark) mark.afterWait = snapshot;
            return snapshot;
        })()`);
    }

    const joins = {};

    // B1: host running, phase preserve. The host corrects Foxy's displacement
    // on its next tick, so the join is visible for less than a tick.
    joins.policyRunning = await applyPolicy({small: "join", phase: "preserve"});
    await sleep(1500);
    joins.running = {
        force: await forceJoin("join-host-running-preserve", true),
    };
    joins.running.afterWait = await recordAfterWait("join-host-running-preserve", 8000);

    // Stop the host transport so nothing pulls Foxy back.
    log("stopping the host transport (transport.scheduler.stop())");
    const hostStop = await evaluate(`(async () => {
        const probe = window.__probe;
        const mod = await import(probe.transportUrl);
        const before = foxy.transportPosition() || {};
        const wallBefore = performance.now();
        const audioBefore = probe.ac.currentTime;
        mod.scheduler.stop();
        await new Promise((resolve) => setTimeout(resolve, 400));
        const after = foxy.transportPosition() || {};
        const mark = {
            label: "host-stop", kind: "host-stop",
            before: {audio: audioBefore, wall: wallBefore, transport: before},
            after: {audio: probe.ac.currentTime, wall: performance.now(), transport: after},
        };
        probe.marks.push(mark);
        return {
            url: probe.transportUrl,
            before: {running: before.running, cps: before.cps},
            after: {running: after.running, cps: after.cps},
        };
    })()`);
    report.hostStop = hostStop;

    // B2: host stopped, phase preserve. The join stands.
    joins.policyPreserveStopped = await applyPolicy({small: "join", phase: "preserve"});
    await sleep(1500);
    joins.preserveStopped = {
        force: await forceJoin("join-host-stopped-preserve", false),
    };
    joins.preserveStopped.afterWait = await recordAfterWait("join-host-stopped-preserve", 8000);

    // B3: host stopped, phase restart. The join stands and the cursor resets.
    joins.policyRestartStopped = await applyPolicy({small: "join", phase: "restart"});
    await sleep(1500);
    joins.restartStopped = {
        force: await forceJoin("join-host-stopped-restart", false),
    };
    joins.restartStopped.afterWait = await recordAfterWait("join-host-stopped-restart", 8000);
    report.joins = joins;

    // ── Pull the raw arrays out ──────────────────────────────────────────
    log("extracting raw arrays");
    const data = await evaluate(`(() => {
        const probe = window.__probe;
        clearInterval(probe.timer);
        const session = foxy.session();
        const clock = session.clock;
        return {
            ticks: probe.ticks,
            hostTicks: probe.hostTicks,
            events: probe.events,
            onsets: probe.onsets,
            samples: probe.samples,
            marks: probe.marks,
            relocks: probe.relocks,
            alignCalls: probe.alignCalls,
            tempoChanges: probe.tempoChanges,
            clock: {
                origin: clock.origin, bpm: clock.bpm, barLength: clock.barLength(),
                segments: clock._segments ? clock._segments.map((segment) => ({
                    startBeat: segment.startBeat, startSeconds: segment.startSeconds, bpm: segment.bpm,
                })) : null,
            },
            ac: {
                state: probe.ac.state, sampleRate: probe.ac.sampleRate,
                currentTime: probe.ac.currentTime,
                baseLatency: probe.ac.baseLatency, outputLatency: probe.ac.outputLatency,
            },
            status: foxy.status(),
            phaseLock: foxy.phaseLock ?? null,
            orbit: foxy.audioStatus()?.orbit ?? null,
        };
    })()`);
    report.data = data;
    report.consoleErrors = consoleLines.filter((line) => line.type === "error").map((line) => line.text);
    report.foxyConsoleErrors = report.consoleErrors.filter((text) => text.includes("[foxy]"));
    report.foxyConsole = consoleLines.filter((line) => line.text.includes("[foxy]")).map((line) => line.text);
    report.exceptions = exceptions;
    report.endedAt = new Date().toISOString();

    log(
        `raw: ${data.ticks.length} ticks, ${data.hostTicks.length} host ticks, ` +
            `${data.events.length} hand-offs, ${data.onsets.length} onsets, ` +
            `${data.samples.length} samples, ${data.relocks.length} relocks, ` +
            `${data.alignCalls.length} alignTo calls`,
    );

    const analysis = analyze(report, data);
    report.analysis = analysis;
    return {report, raw: data, analysis, failed: analysis.failed};
}

// ── Analysis (re-derived from the raw arrays, never from a run summary) ────
const quantile = (values, p) => {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const index = (sorted.length - 1) * p;
    const low = Math.floor(index);
    const high = Math.ceil(index);
    return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
};

const roundTo = (value, digits) => (value === null || value === undefined ? null : Number(value.toFixed(digits)));

const statsOf = (values, digits = 6) => {
    if (!values.length) return null;
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return {
        n: values.length,
        min: roundTo(Math.min(...values), digits),
        p50: roundTo(quantile(values, 0.5), digits),
        p95: roundTo(quantile(values, 0.95), digits),
        p99: roundTo(quantile(values, 0.99), digits),
        max: roundTo(Math.max(...values), digits),
        mean: roundTo(mean, digits),
    };
};

const piecewiseSeconds = (beat, segments) => {
    if (!segments || !segments.length) return null;
    let found = segments[0];
    for (const segment of segments) {
        if (segment.startBeat <= beat + 1e-9) found = segment;
        else break;
    }
    return found.startSeconds + (beat - found.startBeat) * (60 / found.bpm);
};

const durationMsAtBeat = (event) => {
    const segments = event.segments || [];
    let found = null;
    for (const segment of segments) {
        if (segment.startBeat <= event.beat + 1e-9) found = segment;
        else break;
    }
    const bpm = found ? found.bpm : event.bpm;
    return (event.dur * 60) / bpm * 1000;
};

const maxInWindow = (times, width) => {
    if (!times.length) return 0;
    const sorted = [...times].sort((a, b) => a - b);
    let max = 0;
    let left = 0;
    for (let right = 0; right < sorted.length; right += 1) {
        while (sorted[right] - sorted[left] > width) left += 1;
        max = Math.max(max, right - left + 1);
    }
    return max;
};

function analyze(report, data) {
    const moduleInstancesOk = Boolean(report.instrument?.moduleInstancesOk);
    const checks = [];
    const check = (name, category, pass, detail, tolerance) => {
        checks.push({name, category, pass: Boolean(pass), detail, tolerance});
    };

    const sampleRate = data.ac.sampleRate;
    const samplePeriodMs = 1000 / sampleRate;
    const quantumMs = (128 / sampleRate) * 1000;
    const workletPeriodMs = (2048 / sampleRate) * 1000;
    const quantumSeconds = 128 / sampleRate;
    const samplePeriodMsRounded = roundTo(samplePeriodMs, 6);
    const quantumMsRounded = roundTo(quantumMs, 6);
    const workletPeriodMsRounded = roundTo(workletPeriodMs, 6);
    const tickPeriodToleranceMs = samplePeriodMsRounded;
    const floatingToleranceMs = 0.000001;
    const bpmTolerance = 0.01;
    const bpmMatches = (bpm, target) =>
        Number.isFinite(bpm) && Number.isFinite(target) &&
        roundTo(Math.abs(bpm - target), 6) <= roundTo(bpmTolerance, 6);

    const marks = data.marks || [];
    const stallMarks = marks.filter((mark) => mark.kind === "stall");
    const hostMark = marks.find((mark) => mark.kind === "host-grid");
    const joinMarks = marks.filter((mark) => mark.kind === "join");
    const ticks = data.ticks || [];
    const hostTicks = data.hostTicks || [];
    const events = data.events || [];
    const onsets = data.onsets || [];
    const samples = data.samples || [];
    const relocks = [...(data.relocks || [])].sort((a, b) => a.audioAt - b.audioAt);
    const alignCalls = data.alignCalls || [];
    const tempoChanges = [...(data.tempoChanges || [])]
        .sort((a, b) => a.audio - b.audio);
    if (!tempoChanges.length && hostMark?.after?.transport && Number.isFinite(hostMark.after.transport.cps)) {
        tempoChanges.push({
            audio: hostMark.before.audio,
            wall: hostMark.before.wall,
            cps: hostMark.after.transport.cps,
        });
    }
    const joinLabels = new Set(joinMarks.map((mark) => mark.label));
    const joinFixtureTimes = [
        ...joinMarks.flatMap((mark) => [mark.before.audio, mark.after.audio]),
        ...relocks.filter((relock) => joinLabels.has(relock.label)).map((relock) => relock.audioAt),
    ];
    const deliberateJoinInterval = (a, b) =>
        joinFixtureTimes.some((time) => time >= a - 1e-9 && time <= b + 1e-9);

    // Gate check (normal path only; a failed gate returns before analysis).
    const gate = report.gate;
    const gateOk = Boolean(report.gateOk);
    check(
        "audio clock advances at 1x real time",
        "clock origin",
        gateOk,
        `state ${gate.stateStart}->${gate.stateEnd}, sampleRate=${gate.sampleRate}, ratio=${roundTo(gate.ratio, 6)}`,
        "state running; ratio within 1.000 +/- 0.01",
    );

    // ── 1. Tick cadence and 1:1 with the host clock ─────────────────────
    const overlapsStall = (a, b) =>
        stallMarks.some((mark) => a <= mark.after.audio + 0.5 && b >= mark.before.audio - 0.5);
    const intervals = [];
    for (let index = 1; index < ticks.length; index += 1) {
        const previous = ticks[index - 1];
        const current = ticks[index];
        intervals.push({
            a: previous.audio,
            b: current.audio,
            audioMs: (current.audio - previous.audio) * 1000,
            wallMs: current.wall - previous.wall,
        });
    }
    const steadyTickIntervals = intervals.filter(
        (interval) => interval.audioMs > 0 && !overlapsStall(interval.a, interval.b),
    );
    const steadyTickStats = statsOf(steadyTickIntervals.map((interval) => interval.audioMs), 6);
    const steadyTickWallStats = statsOf(steadyTickIntervals.map((interval) => interval.wallMs), 3);
    const steadyTickDistinct = [...new Set(steadyTickIntervals.map((interval) => roundTo(interval.audioMs, 6)))];
    // The main thread reads currentTime in 128-frame quanta, so a callback
    // that straddles a quantum boundary can see one tick a quantum early and
    // the next a quantum late. Those pairs are the two-clock convention, not
    // a scheduler interval change: their average is exact and p50/p99 stay
    // at the worklet period.
    const tickOffPeriod = steadyTickIntervals.filter(
        (interval) => Math.abs(interval.audioMs - workletPeriodMs) > tickPeriodToleranceMs,
    );
    const tickOffPeriodCount = tickOffPeriod.length;
    const tickMaxDeviationMs = tickOffPeriod.length
        ? Math.max(...tickOffPeriod.map((interval) =>
            Math.abs(interval.audioMs - workletPeriodMs)))
        : 0;
    // The scheduler is pumped by the host's worklet, so Foxy's tick interval
    // is the host's tick interval. The host's posts are sometimes late (the
    // main thread is busy), and that lateness is the host's, not the
    // scheduler's: the bound is the host's own measured deviation plus one
    // render quantum, so the check asks whether Foxy adds jitter of its own.
    const hostIntervals = [];
    for (let index = 1; index < hostTicks.length; index += 1) {
        const previous = hostTicks[index - 1];
        const current = hostTicks[index];
        if (!overlapsStall(previous.audio, current.audio)) {
            hostIntervals.push((current.audio - previous.audio) * 1000);
        }
    }
    const hostMaxDeviationMs = hostIntervals.length
        ? Math.max(...hostIntervals.map((ms) => Math.abs(ms - workletPeriodMs)))
        : 0;
    const hostIntervalStats = statsOf(hostIntervals, 6);
    const hostOffPeriodCount = hostIntervals.filter(
        (ms) => Math.abs(ms - workletPeriodMs) > tickPeriodToleranceMs,
    ).length;
    const tickDeviationBoundMs = hostMaxDeviationMs + quantumMs;

    // The host's tick and Foxy's tick are the same event: the plugin pumps
    // the scheduler from the host's onClockTick. The two series are matched
    // in order, because the host can post twice inside one audio quantum and
    // Foxy's tick is read after the plugin's callback has done its alignment
    // work - so the two readers are a few milliseconds apart, and the null
    // sink's audio clock runs in bursts.
    let matchedTickPairs = 0;
    let exactTickMatches = 0;
    let maxTickDiffMs = 0;
    const matchedTickDiffsMs = [];
    {
        let foxy = 0;
        let host = 0;
        while (foxy < ticks.length && host < hostTicks.length) {
            const diffMs = roundTo(Math.abs(hostTicks[host].audio - ticks[foxy].audio) * 1000, 6);
            if (diffMs <= workletPeriodMsRounded) {
                matchedTickPairs += 1;
                matchedTickDiffsMs.push(diffMs);
                if (diffMs === 0) exactTickMatches += 1;
                maxTickDiffMs = Math.max(maxTickDiffMs, diffMs);
                foxy += 1;
                host += 1;
            } else if (hostTicks[host].audio < ticks[foxy].audio) {
                host += 1;
            } else {
                foxy += 1;
            }
        }
    }
    const matchedTickDiffStats = statsOf(matchedTickDiffsMs, 6);
    const tickCountsEqual = ticks.length > 0 && ticks.length === hostTicks.length;
    const tickPeriodOk =
        steadyTickStats &&
        hostIntervalStats &&
        // The host's own modal interval is the worklet period.
        roundTo(Math.abs(hostIntervalStats.p50 - workletPeriodMsRounded), 6) <= tickPeriodToleranceMs &&
        // The scheduler's intervals are the host's intervals: same p50, same
        // p99, no more off-period intervals than the host has.
        roundTo(Math.abs(steadyTickStats.p50 - hostIntervalStats.p50), 6) <= quantumMsRounded &&
        roundTo(Math.abs(steadyTickStats.p99 - hostIntervalStats.p99), 6) <= quantumMsRounded &&
        roundTo(tickMaxDeviationMs, 6) <= roundTo(tickDeviationBoundMs, 6) &&
        tickOffPeriodCount <= hostOffPeriodCount + 2;
    check(
        "scheduler tick interval equals the host worklet period",
        "tempo",
        tickPeriodOk,
        steadyTickStats && hostIntervalStats
            ? `Foxy p50=${steadyTickStats.p50} ms p99=${steadyTickStats.p99} ms (n=${steadyTickStats.n}); ` +
              `host p50=${hostIntervalStats.p50} ms p99=${hostIntervalStats.p99} ms (n=${hostIntervalStats.n}); ` +
              `off-period: Foxy ${tickOffPeriodCount}, host ${hostOffPeriodCount} ` +
              `(max deviation ${roundTo(tickMaxDeviationMs, 6)} ms; the host's own ${roundTo(hostMaxDeviationMs, 6)} ms + one quantum)`
            : "no steady intervals",
        `the host's p50 = 2048/sampleRate = ${workletPeriodMsRounded} ms (+/- one sample period ${samplePeriodMsRounded} ms); ` +
            `the scheduler's p50/p99 and off-period count are the host's (+/- one quantum)`,
    );
    check(
        "Foxy ticks are 1:1 with the host onClockTick",
        "tempo",
        tickCountsEqual &&
            matchedTickPairs === ticks.length &&
            matchedTickDiffStats &&
            roundTo(matchedTickDiffStats.p50, 6) <= quantumMsRounded,
        `${ticks.length} Foxy ticks, ${hostTicks.length} host ticks; ${matchedTickPairs} matched in order, ` +
            `${exactTickMatches} at the same instant; median difference=${matchedTickDiffStats ? matchedTickDiffStats.p50 : "n/a"} ms, ` +
            `max difference=${roundTo(maxTickDiffMs, 6)} ms`,
        `counts equal; every Foxy tick matched to a host tick within one tick period ` +
            `(${workletPeriodMsRounded} ms), the median pair within one render quantum (${quantumMsRounded} ms)`,
    );
    const tick = {
        workletPeriodMs: workletPeriodMsRounded,
        steadyIntervals: steadyTickStats ? steadyTickStats.n : 0,
        steadyAudioMs: steadyTickStats,
        steadyWallMs: steadyTickWallStats,
        steadyDistinctAudioMs: steadyTickDistinct,
        steadyOffPeriodIntervals: tickOffPeriodCount,
        steadyMaxDeviationFromWorkletPeriodMs: roundTo(tickMaxDeviationMs, 6),
        hostMaxDeviationFromWorkletPeriodMs: roundTo(hostMaxDeviationMs, 6),
        hostIntervalStats,
        hostOffPeriodIntervals: hostOffPeriodCount,
        tickDeviationBoundMs: roundTo(tickDeviationBoundMs, 6),
        foxyTicks: ticks.length,
        hostClockTicks: hostTicks.length,
        foxyTicksExactOnHostGrid: exactTickMatches,
        foxyTicksMatchedInOrder: matchedTickPairs,
        matchedTickDiffMs: matchedTickDiffStats,
        maxTickDifferenceMs: roundTo(maxTickDiffMs, 6),
    };

    // ── 2. Tempo, drift and clock origin (all samples; constant windows for drift) ──
    const splitAudio = hostMark ? hostMark.before.audio : Infinity;
    // Only the drift residual is defined against one constant tempo segment.
    const steadySamples = samples.filter((sample) => sample.audio <= splitAudio);
    const steadyBpmValues = [...new Set(steadySamples.map((sample) => sample.bpm))];
    const steadyHostCpsValues = [...new Set(steadySamples.map((sample) => sample.hostCps))];
    const steadyBpmChanges = steadySamples.filter(
        (sample, index) => index > 0 && sample.bpm !== steadySamples[index - 1].bpm,
    ).length;
    const steadyOriginValues = [...new Set(steadySamples.map((sample) => sample.origin))];
    const steadyBeatNonMonotonic = steadySamples.filter(
        (sample, index) => index > 0 && sample.beat < steadySamples[index - 1].beat,
    ).length;
    const residualValuesMs = steadySamples.map(
        (sample) => (sample.audio - (sample.origin + (sample.beat * 60) / sample.bpm)) * 1000,
    );
    const residualStats = statsOf(residualValuesMs, 6);

    // BPM runs over every sample: the first sample after a cps change is
    // kept and checked against the one-tick deadline, never dropped.
    const bpmRuns = [];
    for (let index = 0; index < samples.length; index += 1) {
        const sample = samples[index];
        if (index === 0 || sample.hostCps !== samples[index - 1].hostCps) {
            bpmRuns.push({hostCps: sample.hostCps, samples: []});
        }
        bpmRuns[bpmRuns.length - 1].samples.push(sample);
    }
    const uniqueNumbers = (values) => [...new Set(values)];
    let bpmFlicker = 0;
    let bpmCpsMismatches = 0;
    let bpmMismatchesAfterDeadline = 0;
    let maxBpmCpsError = 0;
    const transitionSampleMismatches = [];
    const latestTempoChangeBefore = (audio) => {
        let found = null;
        for (const change of tempoChanges) {
            if (change.audio <= audio + 1e-9) found = change;
            else break;
        }
        return found;
    };
    const sampleDeadlineMs = roundTo(workletPeriodMs + quantumMs, 6);
    for (let runIndex = 0; runIndex < bpmRuns.length; runIndex += 1) {
        const run = bpmRuns[runIndex];
        for (let index = 0; index < run.samples.length; index += 1) {
            const sample = run.samples[index];
            const validCps = typeof sample.hostCps === "number" &&
                Number.isFinite(sample.hostCps) && sample.hostCps > 0;
            const target = validCps ? sample.hostCps * 240 : null;
            const onTarget = target !== null && bpmMatches(sample.bpm, target);
            if (target !== null) {
                const error = Math.abs(sample.bpm - target);
                maxBpmCpsError = Math.max(maxBpmCpsError, error);
                if (!onTarget) {
                    bpmCpsMismatches += 1;
                    const change = latestTempoChangeBefore(sample.audio);
                    const elapsedMs = change ? (sample.audio - change.audio) * 1000 : null;
                    const withinDeadline = elapsedMs !== null &&
                        roundTo(elapsedMs, 6) <= sampleDeadlineMs;
                    if (!withinDeadline) bpmMismatchesAfterDeadline += 1;
                    transitionSampleMismatches.push({
                        audio: roundTo(sample.audio, 6),
                        bpm: sample.bpm,
                        hostCps: sample.hostCps,
                        targetBpm: target,
                        afterTempoChangeMs: roundTo(elapsedMs, 3),
                        withinOneTick: withinDeadline,
                    });
                }
            }
            if (index > 0) {
                const previous = run.samples[index - 1];
                const prevValid = typeof previous.hostCps === "number" &&
                    Number.isFinite(previous.hostCps) && previous.hostCps > 0;
                const prevTarget = prevValid ? previous.hostCps * 240 : null;
                const prevOnTarget = prevTarget !== null && bpmMatches(previous.bpm, prevTarget);
                if (prevOnTarget && (!onTarget || previous.bpm !== sample.bpm)) bpmFlicker += 1;
                else if (!prevOnTarget && !onTarget && previous.bpm !== sample.bpm) bpmFlicker += 1;
            }
        }
    }
    const bpmByHostCps = {};
    for (let runIndex = 0; runIndex < bpmRuns.length; runIndex += 1) {
        const run = bpmRuns[runIndex];
        const transitionRun = runIndex === 0 ? [] : run.samples.slice(0, 1);
        const key = run.hostCps === null || run.hostCps === undefined ? "null" : String(run.hostCps);
        bpmByHostCps[key] = {
            hostCps: run.hostCps,
            samples: run.samples.length,
            stableSamples: run.samples.length,
            bpmValues: uniqueNumbers(run.samples.map((sample) => sample.bpm)),
            stableBpmValues: uniqueNumbers(run.samples.map((sample) => sample.bpm)),
            transitionBpmValues: uniqueNumbers(transitionRun.map((sample) => sample.bpm)),
        };
    }
    const hostCpsChanges = Math.max(0, bpmRuns.length - 1);

    // Tick-level tempo transition check: the first tick after the host's
    // tempo change (within one worklet tick) must report cps*240.
    const bpmTransitions = [];
    let previousCps = bpmRuns[0]?.hostCps ?? null;
    for (const change of tempoChanges) {
        const targetBpm = change.cps * 240;
        const firstTick = ticks.find((entry) => entry.audio > change.audio + 1e-9) ??
            ticks.find((entry) => entry.audio >= change.audio - 1e-9) ?? null;
        const firstTickDelayMs = firstTick ? (firstTick.audio - change.audio) * 1000 : null;
        const reachedTick = ticks.find((entry) =>
            entry.audio > change.audio + 1e-9 && bpmMatches(entry.bpm, targetBpm)) ?? null;
        const reachedDelayMs = reachedTick ? (reachedTick.audio - change.audio) * 1000 : null;
        const withinOneTick = Boolean(
            firstTick &&
            firstTickDelayMs !== null &&
            roundTo(firstTickDelayMs, 6) <= workletPeriodMsRounded &&
            bpmMatches(firstTick.bpm, targetBpm),
        );
        bpmTransitions.push({
            fromCps: previousCps,
            toCps: change.cps,
            targetBpm,
            audio: roundTo(change.audio, 6),
            firstTickBpm: firstTick ? firstTick.bpm : null,
            firstTickDelayMs: roundTo(firstTickDelayMs, 6),
            reachedBpm: reachedTick ? reachedTick.bpm : null,
            reachedDelayMs: roundTo(reachedDelayMs, 6),
            deadlineMs: workletPeriodMsRounded,
            withinOneTick,
        });
        previousCps = change.cps;
    }

    const allBpmValues = [...new Set(samples.map((sample) => sample.bpm))];
    const allOriginValues = [...new Set(samples.map((sample) => sample.origin))];
    const beatRewindsAll = samples.filter(
        (sample, index) => index > 0 && sample.beat < samples[index - 1].beat,
    ).length;
    const originChanges = [];
    for (let index = 1; index < samples.length; index += 1) {
        const previous = samples[index - 1];
        const sample = samples[index];
        if (roundTo(sample.origin, 6) === roundTo(previous.origin, 6)) continue;
        const relock = relocks.find((entry) =>
            entry.audioAt > previous.audio - 1e-9 &&
            entry.audioAt <= sample.audio + 1e-9 &&
            roundTo(entry.origin, 6) === roundTo(sample.origin, 6));
        originChanges.push({
            audio: roundTo(sample.audio, 6),
            from: roundTo(previous.origin, 6),
            to: roundTo(sample.origin, 6),
            relock: Boolean(relock),
        });
    }
    const unexplainedOriginChanges = originChanges.filter((entry) => !entry.relock).length;

    // Playhead rate over consecutive samples: Foxy's beat must advance at
    // the active host rate. Deliberate phase-5 join fixtures are excluded;
    // the host-grid tempo change is not.
    const initialHostCps = bpmRuns[0]?.hostCps ?? null;
    const rateAtTime = (time) => {
        let cps = initialHostCps;
        for (const change of tempoChanges) {
            if (change.audio <= time + 1e-9) cps = change.cps;
            else break;
        }
        return typeof cps === "number" && Number.isFinite(cps) && cps > 0 ? cps * 4 : null;
    };
    const expectedBeatsBetween = (a, b) => {
        const startRate = rateAtTime(a);
        if (startRate === null) return null;
        let expected = 0;
        let cursor = a;
        let rate = startRate;
        for (const change of tempoChanges) {
            if (change.audio < a - 1e-9) continue;
            if (change.audio > b + 1e-9) break;
            const nextRate = change.cps * 4;
            if (!Number.isFinite(nextRate) || nextRate <= 0) continue;
            const split = Math.min(Math.max(change.audio, a), b);
            expected += rate * Math.max(0, split - cursor);
            cursor = Math.max(cursor, split);
            rate = nextRate;
        }
        expected += rate * Math.max(0, b - cursor);
        return expected;
    };
    // A re-anchor renumbers the playhead's beat: ADR 0006 has the beat
    // number shift with the origin, so the shift is a renumbering, not a
    // change of rate. It is added back before the advance is compared with
    // the rate - otherwise the check charges a designed discontinuity to the
    // playhead's tempo, and a correct re-anchor would fail it.
    const renumberingBetween = (fromAudio, toAudio) =>
        relocks
            .filter((relock) => relock.audioAt > fromAudio && relock.audioAt <= toAudio)
            .reduce((sum, relock) => sum + (relock.shiftBeats ?? 0), 0);
    const playheadRateRows = [];
    let playheadRateExcluded = 0;
    for (let index = 1; index < samples.length; index += 1) {
        const previous = samples[index - 1];
        const sample = samples[index];
        if (deliberateJoinInterval(previous.audio, sample.audio)) {
            playheadRateExcluded += 1;
            continue;
        }
        const deltaAudio = sample.audio - previous.audio;
        if (!(deltaAudio > 0)) continue;
        const expectedBeats = expectedBeatsBetween(previous.audio, sample.audio);
        if (expectedBeats === null) continue;
        const renumbered = renumberingBetween(previous.audio, sample.audio);
        const deltaBeat = sample.beat - previous.beat + renumbered;
        const errorBeats = Math.abs(deltaBeat - expectedBeats);
        const rateAfter = rateAtTime(sample.audio) ?? rateAtTime(previous.audio);
        const toleranceBeats = roundTo(quantumSeconds * rateAfter, 6);
        playheadRateRows.push({
            audioFrom: roundTo(previous.audio, 6),
            audioTo: roundTo(sample.audio, 6),
            deltaAudio: roundTo(deltaAudio, 6),
            deltaBeat: roundTo(deltaBeat, 6),
            renumberedBeats: roundTo(renumbered, 6),
            expectedBeats: roundTo(expectedBeats, 6),
            rateAfter,
            errorBeats: roundTo(errorBeats, 6),
            toleranceBeats,
            pass: roundTo(errorBeats, 6) <= toleranceBeats,
        });
    }
    const playheadRateViolations = playheadRateRows.filter((row) => !row.pass);
    const worstPlayheadRateRow = playheadRateRows.reduce(
        (worst, row) => (!worst || row.errorBeats > worst.errorBeats ? row : worst),
        null,
    );

    // Audio clock vs wall and implied bpm per constant-cps run, using every
    // sample interval except the deliberate forced-join fixtures.
    const firstSample = samples[0];
    const lastSample = samples[samples.length - 1];
    const audioVsWall =
        firstSample && lastSample && lastSample.wall > firstSample.wall
            ? (lastSample.audio - firstSample.audio) / ((lastSample.wall - firstSample.wall) / 1000)
            : null;
    const impliedBpmRuns = [];
    for (const run of bpmRuns) {
        let sumAudio = 0;
        let sumBeat = 0;
        let sumWall = 0;
        for (let index = 1; index < run.samples.length; index += 1) {
            const previous = run.samples[index - 1];
            const sample = run.samples[index];
            if (deliberateJoinInterval(previous.audio, sample.audio)) continue;
            sumAudio += sample.audio - previous.audio;
            // The re-anchor's renumbering is added back for the same reason as
            // in the playhead-rate check: it is not a tempo change.
            sumBeat += sample.beat - previous.beat + renumberingBetween(previous.audio, sample.audio);
            sumWall += (sample.wall - previous.wall) / 1000;
        }
        const expectedBpm = run.hostCps * 240;
        const impliedAudio = sumAudio > 0 ? (sumBeat / sumAudio) * 60 : null;
        const impliedWall = sumWall > 0 ? (sumBeat / sumWall) * 60 : null;
        impliedBpmRuns.push({
            hostCps: run.hostCps,
            expectedBpm,
            samples: run.samples.length,
            impliedBpmFromAudio: roundTo(impliedAudio, 6),
            impliedBpmFromWall: roundTo(impliedWall, 6),
            pass: impliedAudio !== null && bpmMatches(impliedAudio, expectedBpm),
        });
    }
    const impliedBpmAudio = steadySamples.length ? (() => {
        const first = steadySamples[0];
        const last = steadySamples[steadySamples.length - 1];
        return last.audio > first.audio ? ((last.beat - first.beat) / (last.audio - first.audio)) * 60 : null;
    })() : null;
    const impliedBpmWall = steadySamples.length ? (() => {
        const first = steadySamples[0];
        const last = steadySamples[steadySamples.length - 1];
        return last.wall > first.wall ? ((last.beat - first.beat) / ((last.wall - first.wall) / 1000)) * 60 : null;
    })() : null;

    check(
        "reported bpm follows host cps*240 within one tick of a tempo change",
        "tempo",
        samples.length > 0 &&
            bpmFlicker === 0 &&
            bpmMismatchesAfterDeadline === 0 &&
            bpmTransitions.length > 0 &&
            bpmTransitions.every((row) => row.withinOneTick),
        `flicker changes=${bpmFlicker}; bpm!=cps*240 samples=${bpmCpsMismatches} (after one-tick deadline=${bpmMismatchesAfterDeadline}; max error=${roundTo(maxBpmCpsError, 6)} bpm); all bpm values=${JSON.stringify(allBpmValues)}; ` +
            (bpmTransitions.length
                ? bpmTransitions.map((row) =>
                    `cps ${row.fromCps}->${row.toCps} target=${row.targetBpm}: first tick bpm=${row.firstTickBpm} after ${fmt(row.firstTickDelayMs, 3)} ms, reached bpm=${row.reachedBpm} after ${fmt(row.reachedDelayMs, 3)} ms (deadline ${fmt(row.deadlineMs, 3)} ms)`).join("; ")
                : "no tempo change seen"),
        `0 flicker while cps is constant; 0 samples past the one-tick deadline; the first scheduler tick after the host's tempo change (<= one tick ${workletPeriodMsRounded} ms) reports cps*240`,
    );
    check(
        "clock drift residual is bounded at the render quantum (pre-change constant tempo)",
        "tempo",
        residualStats &&
            roundTo(Math.abs(residualStats.p50), 6) === 0 &&
            roundTo(residualStats.p95, 6) <= quantumMsRounded &&
            roundTo(residualStats.p99, 6) <= quantumMsRounded &&
            roundTo(residualStats.max, 6) <= roundTo(8 * quantumMs, 6),
        residualStats
            ? `p50=${residualStats.p50} ms p95=${residualStats.p95} ms p99=${residualStats.p99} ms max=${residualStats.max} ms`
            : "no samples",
        `p50=0; p95,p99 <= one quantum (${quantumMsRounded} ms); max <= 8 quanta`,
    );
    check(
        "clock origin changes only at reported relocks and beat never rewinds (all samples)",
        "clock origin",
        samples.length > 0 && unexplainedOriginChanges === 0 && beatRewindsAll === 0,
        `origin values=${JSON.stringify(allOriginValues.map((value) => roundTo(value, 6)))}; origin changes=${originChanges.length} (explained by relock=${originChanges.length - unexplainedOriginChanges}, unexplained=${unexplainedOriginChanges}); beat rewind samples=${beatRewindsAll}`,
        "every origin change matches a relock event; beat never decreases",
    );
    check(
        "playhead advances at the active rate between consecutive samples",
        "tempo",
        playheadRateRows.length > 0 && playheadRateViolations.length === 0,
        `intervals=${playheadRateRows.length} (forced-join intervals excluded=${playheadRateExcluded}); violations=${playheadRateViolations.length}; ` +
            (worstPlayheadRateRow
                ? `max |Δbeat - Δaudio*activeRate|=${worstPlayheadRateRow.errorBeats} beats at audio ${worstPlayheadRateRow.audioFrom}->${worstPlayheadRateRow.audioTo} (Δbeat=${worstPlayheadRateRow.deltaBeat}, expected=${worstPlayheadRateRow.expectedBeats}, tolerance one quantum=${worstPlayheadRateRow.toleranceBeats} beats)`
                : "no intervals"),
        "|Δbeat - Δaudio * activeRate| <= one render quantum at the active rate (128/sampleRate s * beats/s)",
    );
    check(
        "audio clock advances at 1x and implied bpm matches host cps*240 (all samples)",
        "tempo",
        audioVsWall !== null &&
            roundTo(Math.abs(audioVsWall - 1), 6) <= roundTo(0.01, 6) &&
            impliedBpmRuns.length > 0 &&
            impliedBpmRuns.every((row) => row.pass),
        `audio/wall=${roundTo(audioVsWall, 9)}; ` +
            impliedBpmRuns.map((row) =>
                `cps=${row.hostCps}: implied bpm audio=${fmt(row.impliedBpmFromAudio, 6)} wall=${fmt(row.impliedBpmFromWall, 6)} expected=${row.expectedBpm}`).join("; "),
        "ratio 1.000 +/- 0.01; implied bpm = hostCps*240 (+/- 0.01 bpm)",
    );

    // Post-change steady phase at the host's new tempo (between the host-grid
    // relock and the deliberate join fixtures), so tolerances are exercised
    // at the post-change rate as well as at 120 bpm.
    const hostGridRelocks = relocks.filter((relock) => relock.label === "host-grid");
    const hostGridRelock = hostGridRelocks[hostGridRelocks.length - 1] ?? null;
    const postStartAudio = hostGridRelock ? hostGridRelock.audioAt : splitAudio;
    const firstJoinAudio = joinMarks.length
        ? Math.min(...joinMarks.map((mark) => mark.before.audio))
        : Infinity;
    // The post-change steady phase starts once the host tempo has settled on
    // Foxy (bpm == hostCps*240); the transient itself is checked separately
    // by the one-tick transition, playhead-rate and relock-classification checks.
    const postSteadySamples = samples.filter((sample) =>
        sample.audio > postStartAudio &&
        sample.audio < firstJoinAudio &&
        typeof sample.hostCps === "number" &&
        Number.isFinite(sample.hostCps) &&
        sample.hostCps > 0 &&
        bpmMatches(sample.bpm, sample.hostCps * 240));
    const segmentsForResidual = data.clock?.segments || [];
    const piecewiseResidualMs = (sample) => {
        const expected = segmentsForResidual.length
            ? sample.origin + piecewiseSeconds(sample.beat, segmentsForResidual)
            : sample.origin + (sample.beat * 60) / sample.bpm;
        return (sample.audio - expected) * 1000;
    };
    const postSteadyStats = statsOf(postSteadySamples.map(piecewiseResidualMs), 6);
    const postBpmValues = [...new Set(postSteadySamples.map((sample) => sample.bpm))];
    const postOriginValues = [...new Set(postSteadySamples.map((sample) => sample.origin))];
    const postHostCpsValues = [...new Set(postSteadySamples.map((sample) => sample.hostCps))];
    const postBeatRewinds = postSteadySamples.filter(
        (sample, index) => index > 0 && sample.beat < postSteadySamples[index - 1].beat,
    ).length;
    const postFirst = postSteadySamples[0];
    const postLast = postSteadySamples[postSteadySamples.length - 1];
    const postImpliedBpm =
        postFirst && postLast && postLast.audio > postFirst.audio
            ? ((postLast.beat - postFirst.beat) / (postLast.audio - postFirst.audio)) * 60
            : null;
    const postExpectedBpm = postHostCpsValues.length === 1 ? postHostCpsValues[0] * 240 : null;
    check(
        "post-change steady phase holds the host tempo and bounded drift",
        "tempo",
        postSteadySamples.length > 0 &&
            postBpmValues.length === 1 &&
            postOriginValues.length === 1 &&
            postHostCpsValues.length === 1 &&
            postBeatRewinds === 0 &&
            postExpectedBpm !== null &&
            bpmMatches(postBpmValues[0], postExpectedBpm) &&
            postImpliedBpm !== null &&
            bpmMatches(postImpliedBpm, postExpectedBpm) &&
            postSteadyStats &&
            roundTo(Math.abs(postSteadyStats.p50), 6) === 0 &&
            roundTo(postSteadyStats.p95, 6) <= quantumMsRounded &&
            roundTo(postSteadyStats.p99, 6) <= quantumMsRounded &&
            roundTo(postSteadyStats.max, 6) <= roundTo(8 * quantumMs, 6),
        postSteadySamples.length
            ? `n=${postSteadySamples.length}; bpm=${JSON.stringify(postBpmValues)} (expected ${postExpectedBpm}); implied bpm=${fmt(postImpliedBpm, 6)}; origins=${JSON.stringify(postOriginValues.map((value) => roundTo(value, 6)))}; rewinds=${postBeatRewinds}; drift p50=${postSteadyStats?.p50} ms p95=${postSteadyStats?.p95} ms p99=${postSteadyStats?.p99} ms max=${postSteadyStats?.max} ms`
            : "no post-change steady samples",
        `one bpm (hostCps*240), one origin, no rewinds; implied bpm matches; drift p50=0, p95/p99 <= one quantum (${quantumMsRounded} ms), max <= 8 quanta`,
    );

    const tempo = {
        samples: samples.length,
        steadySamples: steadySamples.length,
        sampleWindowSeconds: firstSample && lastSample
            ? roundTo((lastSample.wall - firstSample.wall) / 1000, 3)
            : null,
        bpmByHostCps,
        bpmFlicker,
        hostCpsChanges,
        bpmCpsMismatches,
        bpmMismatchesAfterDeadline,
        transitionSampleMismatches,
        bpmTransitions,
        maxBpmCpsError: roundTo(maxBpmCpsError, 6),
        allBpmValues,
        steadyBpmValues,
        steadyHostCpsValues,
        steadyBpmChanges,
        allOriginValues,
        originChanges,
        unexplainedOriginChanges,
        beatRewindsAll,
        steadyBeatNonMonotonic,
        driftResidualMs: residualStats,
        postSteady: {
            samples: postSteadySamples.length,
            bpmValues: postBpmValues,
            impliedBpm: roundTo(postImpliedBpm, 6),
            expectedBpm: postExpectedBpm,
            originValues: postOriginValues,
            beatRewinds: postBeatRewinds,
            driftResidualMs: postSteadyStats,
        },
        playheadRate: {
            intervals: playheadRateRows.length,
            excludedJoinIntervals: playheadRateExcluded,
            violations: playheadRateViolations.length,
            worst: worstPlayheadRateRow,
            rows: playheadRateRows,
        },
        impliedBpmRuns,
        quantumMs: quantumMsRounded,
        audioClockVsWall: roundTo(audioVsWall, 9),
        impliedBpmFromAudioClock: roundTo(impliedBpmAudio, 6),
        impliedBpmFromWall: roundTo(impliedBpmWall, 6),
    };

    // ── 3. Grid residual: constant tempo and the piecewise map ──────────
    const steadyBpm = steadyBpmValues.length ? steadyBpmValues[0] : (events[0]?.bpm ?? null);
    const steadyEvents = events.filter((event) => event.atAudio <= splitAudio);
    const eventsAfterTempo = events.filter((event) => event.atAudio > splitAudio);
    const steadyGridResidualsMs = steadyEvents.map(
        (event) => Math.abs(event.seconds - (event.beat * 60) / event.bpm) * 1000,
    );
    const steadyGridStats = statsOf(steadyGridResidualsMs, 9);
    const piecewiseResidualsMs = events.map((event) => {
        const segments = event.segments || data.clock?.segments || [];
        const expected = piecewiseSeconds(event.beat, segments);
        return expected === null ? NaN : Math.abs(event.seconds - expected) * 1000;
    });
    const piecewiseStats = statsOf(piecewiseResidualsMs.filter((value) => Number.isFinite(value)), 9);
    const afterTempoConstantResidualsMs = eventsAfterTempo.map(
        (event) => Math.abs(event.seconds - (event.beat * 60) / event.bpm) * 1000,
    );
    const afterTempoConstantMax = afterTempoConstantResidualsMs.length
        ? Math.max(...afterTempoConstantResidualsMs)
        : null;
    check(
        "grid residual is zero in the constant-tempo run",
        "phase",
        steadyGridStats && roundTo(steadyGridStats.max, 9) <= roundTo(floatingToleranceMs, 9),
        steadyGridStats
            ? `n=${steadyGridStats.n}, max |origin+seconds - (origin+beat*60/bpm)|=${steadyGridStats.max} ms`
            : "no steady events",
        `0 (floating noise <= ${floatingToleranceMs} ms)`,
    );
    check(
        "grid residual is zero against the piecewise tempo map",
        "phase",
        piecewiseStats &&
            roundTo(piecewiseStats.max, 9) <= roundTo(floatingToleranceMs, 9) &&
            eventsAfterTempo.length > 0,
        piecewiseStats
            ? `n=${piecewiseStats.n} (${eventsAfterTempo.length} after setcps), max |seconds - beatsToSeconds_piecewise(beat)|=${piecewiseStats.max} ms; constant-bpm formula across the change would be off by ${roundTo(afterTempoConstantMax, 3)} ms`
            : "no events",
        `0 (floating noise <= ${floatingToleranceMs} ms)`,
    );
    const grid = {
        steadyConstantTempo: {
            n: steadyGridStats ? steadyGridStats.n : 0,
            maxAbsMs: steadyGridStats ? steadyGridStats.max : null,
            bpm: steadyBpm,
        },
        piecewiseAll: {
            n: piecewiseStats ? piecewiseStats.n : 0,
            maxAbsMs: piecewiseStats ? piecewiseStats.max : null,
            eventsAfterTempoChange: eventsAfterTempo.length,
            constantBpmFormulaMaxAbsMsAcrossChange: roundTo(afterTempoConstantMax, 6),
        },
    };

    // ── 4. Real onsets vs the sink's musical time ───────────────────────
    // The sink schedules at origin_at_hand_off + event.seconds, reading the
    // clock origin live at the moment the event is handed to superdough.
    // Pairing against event.atAudio (the hand-off, ~75-100 ms before the
    // sound) would add that lookahead as a ~77 ms artefact.
    const sortedRelocks = relocks;
    const originAt = (audioTime) => {
        let origin = events[0]?.origin ?? samples[0]?.origin ?? 0;
        for (const relock of sortedRelocks) {
            if (relock.audioAt <= audioTime) origin = relock.origin;
            else break;
        }
        return origin;
    };
    const eventMusicalTimes = events.map((event) => ({
        ...event,
        musicalTime: event.origin + event.seconds,
    }));
    const pairs = [];
    for (const onset of onsets) {
        let best = null;
        let bestDistance = Infinity;
        for (const event of eventMusicalTimes) {
            const distance = Math.abs(event.musicalTime - onset.t);
            if (distance < bestDistance) {
                bestDistance = distance;
                best = event;
            }
        }
        // A late note from the 1.5 s stall is clamped to "now" and can sound
        // up to its own length (2 beats = 1 s at 120 bpm) after its musical
        // time; 1.5 s still matches it to the right event while refusing a
        // stray onset with no event nearby.
        if (best && bestDistance < 1.5) {
            const offsetMs = (onset.t - best.musicalTime) * 1000;
            const originAtOnset = originAt(onset.t);
            const handOffLateMs = (best.atAudio - best.musicalTime) * 1000;
            pairs.push({
                onset: onset.t,
                peak: onset.peak,
                beat: best.beat,
                step: best.step,
                dur: best.dur,
                seconds: best.seconds,
                eventOrigin: best.origin,
                eventAtAudio: best.atAudio,
                eventBpm: best.bpm,
                musicalTime: best.musicalTime,
                offsetMs,
                offsetOriginAtOnsetMs: (onset.t - (originAtOnset + best.seconds)) * 1000,
                handOffLeadMs: (best.musicalTime - best.atAudio) * 1000,
                handOffLateMs,
            });
        }
    }
    pairs.sort((a, b) => a.onset - b.onset);
    // A normal hand-off is ahead of its musical time (the lookahead), so
    // handOffLateMs is negative. A note clamped to "now" after a stall has a
    // positive handOffLateMs, and its onset is legitimately late; keep it out
    // of the constant-offset statistics and report it under the stalls.
    const normalPairs = pairs.filter((pair) => pair.handOffLateMs <= 1e-6);
    const latePairs = pairs.filter((pair) => pair.handOffLateMs > 1e-6);
    const offsetsMs = normalPairs.map((pair) => pair.offsetMs);
    const offsetStats = statsOf(offsetsMs, 6);
    const spreadMsRaw = offsetsMs.length ? Math.max(...offsetsMs) - Math.min(...offsetsMs) : null;
    const spreadMs = roundTo(spreadMsRaw, 6);
    const handOffLeadStats = statsOf(normalPairs.map((pair) => pair.handOffLeadMs), 3);
    const offsetOriginAtOnsetStats = statsOf(
        normalPairs.map((pair) => pair.offsetOriginAtOnsetMs),
        3,
    );
    check(
        "onset minus musical time is a constant below one sample wide",
        "phase",
        normalPairs.length > 0 &&
            spreadMsRaw !== null &&
            roundTo(spreadMsRaw, 6) < samplePeriodMsRounded &&
            offsetStats &&
            roundTo(Math.abs(offsetStats.p50), 6) < roundTo(1, 6),
        offsetStats
            ? `n=${normalPairs.length} normal notes` +
              (latePairs.length ? ` (${latePairs.length} late note(s) excluded)` : "") +
              `, min=${offsetStats.min} ms, p50=${offsetStats.p50} ms, max=${offsetStats.max} ms, spread=${spreadMs} ms`
            : "no normal onsets paired",
        `spread < one sample (${samplePeriodMsRounded} ms); |p50| < 1 ms (latency, not wobble)`,
    );
    check(
        "every onset pairs with a sink hand-off",
        "clock origin",
        onsets.length === pairs.length && events.length - pairs.length <= 1,
        `${onsets.length} onsets, ${events.length} hand-offs, ${pairs.length} pairs; unpaired onsets=${onsets.length - pairs.length}, unpaired hand-offs=${events.length - pairs.length}`,
        "all onsets paired; at most one hand-off still in flight at extraction",
    );
    const onsetsSection = {
        rule: "musical time = origin_at_hand_off + event.seconds (not event.atAudio)",
        events: events.length,
        onsets: onsets.length,
        pairs: pairs.length,
        normalPairs: normalPairs.length,
        latePairs: latePairs.length,
        unpairedOnsets: onsets.length - pairs.length,
        unpairedEvents: events.length - pairs.length,
        samplePeriodMs: samplePeriodMsRounded,
        offsetMs: offsetStats,
        spreadMs,
        handOffLeadMs: handOffLeadStats,
        offsetUsingOriginAtOnsetMs: offsetOriginAtOnsetStats,
    };

    // ── 5. Per-relock onset jumps ────────────────────────────────────────
    const meanOf = (values) =>
        values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const relockRows = sortedRelocks.map((relock, index) => {
        const previousAudio = index === 0 ? -Infinity : sortedRelocks[index - 1].audioAt;
        const nextAudio =
            index + 1 < sortedRelocks.length ? sortedRelocks[index + 1].audioAt : Infinity;
        const before = normalPairs.filter(
            (pair) => pair.onset >= previousAudio && pair.onset < relock.audioAt,
        );
        const after = normalPairs.filter(
            (pair) => pair.onset >= relock.audioAt && pair.onset < nextAudio,
        );
        const last5 = before.slice(-5);
        const first5 = after.slice(0, 5);
        const beforeP50 = last5.length ? quantile(last5.map((pair) => pair.offsetMs), 0.5) : null;
        const afterP50 = first5.length ? quantile(first5.map((pair) => pair.offsetMs), 0.5) : null;
        const beforeMean = meanOf(before.map((pair) => pair.offsetMs));
        // A sink that froze its audio origin at the re-anchor plays every
        // note after it deltaSeconds earlier than the grid says, so its
        // measured offset shifts by -delta. The simulation applies that shift
        // to the notes after this re-anchor; the check has to fail on it.
        const frozenShiftMs = SIMULATE_FROZEN_SINK ? relock.deltaSeconds * 1000 : 0;
        const afterMean = meanOf(after.map((pair) => pair.offsetMs - frozenShiftMs));
        const jumpMs = beforeMean !== null && afterMean !== null ? afterMean - beforeMean : null;
        const correctionRate =
            typeof relock.alignRate === "number" && Number.isFinite(relock.alignRate) && relock.alignRate > 0
                ? relock.alignRate
                : (typeof relock.bpmAtRelock === "number" && relock.bpmAtRelock > 0
                    ? relock.bpmAtRelock / 60
                    : null);
        const correctionBeats = correctionRate !== null
            ? Math.abs(relock.deltaSeconds) * correctionRate
            : null;
        return {
            index,
            label: relock.label ?? null,
            audioAt: roundTo(relock.audioAt, 6),
            deltaMs: roundTo(relock.deltaSeconds * 1000, 3),
            shiftBeats: roundTo(relock.shiftBeats, 6),
            small: relock.small,
            voices: relock.voices,
            nextBeatAtRelock: relock.nextBeat,
            stepAtRelock: relock.step,
            correctionRate,
            bpmAtRelock: relock.bpmAtRelock ?? relock.clockBpm ?? null,
            correctionBeats: roundTo(correctionBeats, 6),
            nBefore: before.length,
            nAfter: after.length,
            offsetBeforeP50Ms: roundTo(beforeP50, 6),
            offsetAfterP50Ms: roundTo(afterP50, 6),
            offsetBeforeMeanMs: roundTo(beforeMean, 6),
            offsetAfterMeanMs: roundTo(afterMean, 6),
            jumpMs: roundTo(jumpMs, 6),
            frozenSinkSimulated: SIMULATE_FROZEN_SINK,
            frozenSinkWouldJumpMs: roundTo(-relock.deltaSeconds * 1000, 3),
            frozenSinkMagnitudeMs: roundTo(Math.abs(relock.deltaSeconds * 1000), 3),
        };
    });
    const measurableJumps = relockRows.filter((row) => row.jumpMs !== null);
    // An absolute bound from the platform's timing granularity, not from the
    // same offset set the jump is measured on: the sink must keep the same
    // onset offset across a re-anchor to within one audio sample.
    const jumpToleranceMs = samplePeriodMsRounded;
    const maxJumpMs = measurableJumps.length
        ? Math.max(...measurableJumps.map((row) => Math.abs(row.jumpMs)))
        : null;
    const maxFrozenMagnitudeMs = relockRows.length
        ? Math.max(...relockRows.map((row) => row.frozenSinkMagnitudeMs))
        : 0;
    check(
        "sink follows the origin at the hand-off across every re-anchor",
        "clock origin",
        measurableJumps.length > 0 &&
            measurableJumps.every((row) =>
                roundTo(Math.abs(row.jumpMs), 6) <= jumpToleranceMs),
        `measured relocks=${measurableJumps.length}/${relockRows.length}; max |mean(offset_after)-mean(offset_before)|=${roundTo(maxJumpMs, 6)} ms (tol one sample period ${jumpToleranceMs} ms); frozen-sink jump would be up to ${roundTo(maxFrozenMagnitudeMs, 3)} ms` +
            (SIMULATE_FROZEN_SINK
                ? `; SIMULATED frozen sink: every note after a re-anchor shifted back by that re-anchor's correction`
                : ""),
        `per-relock |mean(offset_after) - mean(offset_before)| <= one sample period (${jumpToleranceMs} ms); a frozen sink would jump by |delta|`,
    );

    const classificationRows = relockRows.map((row) => {
        const correctionBeatsRounded = row.correctionBeats === null
            ? null
            : roundTo(row.correctionBeats, 6);
        const shiftAbs = roundTo(Math.abs(row.shiftBeats), 6);
        const agrees = correctionBeatsRounded !== null &&
            roundTo(Math.abs(correctionBeatsRounded - shiftAbs), 6) <= roundTo(1e-6, 6);
        const expectedSmall = correctionBeatsRounded === null ? null : correctionBeatsRounded < 1;
        const classified = correctionBeatsRounded !== null && row.small === expectedSmall;
        return {
            index: row.index,
            label: row.label,
            deltaMs: row.deltaMs,
            rateAtCorrection: row.correctionRate,
            correctionBeats: correctionBeatsRounded,
            shiftBeatsAbs: shiftAbs,
            shiftBeatsReported: row.shiftBeats,
            small: row.small,
            expectedSmall,
            agrees,
            classified,
        };
    });
    const classificationOk = classificationRows.length > 0 &&
        classificationRows.every((row) => row.agrees && row.classified);
    check(
        "re-anchor classification matches the correction in beats",
        "phase",
        classificationOk,
        classificationRows.map((row) =>
            `#${row.index} ${row.label ?? "relock"}: |delta|*rate=${fmt(row.correctionBeats, 6)} beats (rate ${fmt(row.rateAtCorrection, 3)} beats/s) vs |shiftBeats|=${fmt(row.shiftBeatsAbs, 6)} (agrees=${row.agrees}); small=${row.small} expected=${row.expectedSmall}`).join("; "),
        "|deltaSeconds| * rate_at_correction = |shiftBeats| (rounded to 6 dp); correction >= 1 beat must not be small=true",
    );

    // alignTo shadow model: same rate guard as session.alignTo, so the
    // predicted corrections match what the session actually did.
    const alignToWouldCorrect = alignCalls.filter((call) => call.wouldCorrect === true).length;
    const alignToCorrected = alignCalls.filter((call) => call.report).length;
    const alignToRateGuardRejected = alignCalls.filter((call) => call.rateGuardOk === false).length;
    // The shadow computes errorBeats before the real call; clock.time() can
    // advance one render quantum between the two reads, so near the tolerance
    // boundary the counts can differ by an ambiguous call. The rate guard is
    // modeled faithfully; the raw counts are reported rather than asserted.
    const alignToModelAgrees = alignToWouldCorrect === alignToCorrected;

    // ── 6. Burst check ──────────────────────────────────────────────────
    const maxHandoffsPer100ms = maxInWindow(events.map((event) => event.atAudio), 0.1);
    const maxOnsetsPer100ms = maxInWindow(onsets.map((onset) => onset.t), 0.1);
    check(
        "no stale-note burst: hand-offs and onsets stay one per 100 ms",
        "phase",
        maxHandoffsPer100ms <= 1 && maxOnsetsPer100ms <= 1,
        `max hand-offs=${maxHandoffsPer100ms}, max onsets=${maxOnsetsPer100ms} per 100 ms window`,
        "<= 1 per 100 ms window",
    );
    const burst = {maxSinkHandoffsPer100ms: maxHandoffsPer100ms, maxOnsetsPer100ms};

    // ── 7. Stalls ───────────────────────────────────────────────────────
    // The pattern spacing is 4 beats (2 s at 120 bpm); a step's own length is
    // event.dur = 2 beats (1 s at 120 bpm), which is the ADR 0004 grace.
    const steadyBeatGaps = [];
    for (let index = 1; index < steadyEvents.length; index += 1) {
        steadyBeatGaps.push(steadyEvents[index].beat - steadyEvents[index - 1].beat);
    }
    const beatSpacing = roundTo(
        steadyBeatGaps.length ? quantile(steadyBeatGaps, 0.5) : (events[0]?.dur ?? 4),
        6,
    );
    const stallResults = [];
    for (const mark of stallMarks) {
        const markIndex = marks.indexOf(mark);
        const nextBoundaryMark = marks
            .slice(markIndex + 1)
            .find((candidate) => ["stall", "host-grid", "join"].includes(candidate.kind));
        const boundaryAudio = nextBoundaryMark?.before?.audio ?? Infinity;
        const eventsAfter = events
            .filter((event) => event.atAudio > mark.after.audio && event.atAudio < boundaryAudio)
            .sort((a, b) => a.atAudio - b.atAudio);
        const eventsBefore = events
            .filter((event) => event.atAudio < mark.before.audio)
            .sort((a, b) => a.atAudio - b.atAudio);
        const eventsWithLateness = eventsAfter.map((event) => ({
            beat: event.beat,
            step: event.step,
            durBeats: event.dur,
            atAudio: event.atAudio,
            musicalTime: event.origin + event.seconds,
            lateMs: (event.atAudio - (event.origin + event.seconds)) * 1000,
            ownLengthMs: durationMsAtBeat(event),
        }));
        const lateNotes = eventsWithLateness.filter((entry) => entry.lateMs > 1e-6);
        const recoveryPairs = pairs.filter(
            (pair) => pair.onset >= mark.after.audio && pair.onset < boundaryAudio,
        );
        const recoveryNormalPairs = recoveryPairs.filter((pair) => pair.handOffLateMs <= 1e-6);
        const recoveryNormalStats = statsOf(
            recoveryNormalPairs.map((pair) => pair.offsetMs),
            6,
        );
        const recoveryAllStats = statsOf(
            recoveryPairs.map((pair) => pair.offsetMs),
            6,
        );
        const recoveryP50 = recoveryNormalStats ? recoveryNormalStats.p50 : null;
        const overallP50 = offsetStats ? offsetStats.p50 : null;
        const offsetReturnDiffMs =
            recoveryP50 !== null && overallP50 !== null ? Math.abs(recoveryP50 - overallP50) : null;
        const beatGapsAfter = [];
        for (let index = 1; index < eventsAfter.length; index += 1) {
            beatGapsAfter.push(eventsAfter[index].beat - eventsAfter[index - 1].beat);
        }
        const uniqueBeatGapsAfter = [...new Set(beatGapsAfter.map((value) => roundTo(value, 6)))];
        const relocksAroundStall = sortedRelocks.filter(
            (relock) =>
                relock.audioAt >= mark.before.audio - 1e-6 &&
                relock.audioAt <= mark.after.audio + 0.5,
        );
        const lastOnsetBefore = onsets
            .map((onset) => onset.t)
            .filter((time) => time < mark.before.audio)
            .pop();
        const firstOnsetAfter = onsets
            .map((onset) => onset.t)
            .filter((time) => time > mark.after.audio)
            .find((time) => time !== undefined);
        const onsetGapMs =
            lastOnsetBefore !== undefined && firstOnsetAfter !== undefined
                ? (firstOnsetAfter - lastOnsetBefore) * 1000
                : null;
        const blockedAudioSeconds = mark.after.audio - mark.before.audio;
        const barSeconds = (mark.before.barLength * 60) / mark.before.bpm;
        const holeBeyondStallMs =
            onsetGapMs !== null ? onsetGapMs - blockedAudioSeconds * 1000 : null;
        const beatSeconds = 60 / mark.before.bpm;
        const windowEvents = events
            .filter(
                (event) =>
                    event.atAudio >= mark.before.audio - 0.5 &&
                    event.atAudio <= mark.after.audio + 2.0,
            )
            .map((event) => event.atAudio);
        const windowOnsets = onsets
            .filter(
                (onset) => onset.t >= mark.before.audio - 0.5 && onset.t <= mark.after.audio + 2.0,
            )
            .map((onset) => onset.t);
        const beyondBar =
            roundTo(blockedAudioSeconds, 6) > roundTo(barSeconds, 6);
        const maxLateAllowed = beyondBar ? 0 : 1;
        const originChanged =
            roundTo(mark.after.origin, 6) !== roundTo(mark.before.origin, 6);
        check(
            `${mark.label}: no burst and origin unchanged`,
            "phase",
            maxInWindow(windowEvents, 0.1) <= 1 &&
                maxInWindow(windowOnsets, 0.1) <= 1 &&
                relocksAroundStall.length === 0 &&
                !originChanged,
            `max hand-offs=${maxInWindow(windowEvents, 0.1)}, max onsets=${maxInWindow(windowOnsets, 0.1)} per 100 ms; relocks=${relocksAroundStall.length}; origin changed=${originChanged}`,
            "<= 1 per 100 ms; 0 relocks; origin unchanged",
        );
        check(
            `${mark.label}: late notes obey ADR 0004`,
            "phase",
            lateNotes.length <= maxLateAllowed &&
                lateNotes.every((note) =>
                    roundTo(note.lateMs, 6) <= roundTo(note.ownLengthMs, 6)) &&
                (beyondBar
                    ? roundTo(blockedAudioSeconds, 6) > roundTo(barSeconds, 6)
                    : roundTo(blockedAudioSeconds, 6) < roundTo(barSeconds, 6)),
            `${lateNotes.length} late note(s)` +
                (lateNotes.length
                    ? ` (${lateNotes.map((note) => `${roundTo(note.lateMs, 3)} ms late at beat ${note.beat}, own length ${roundTo(note.ownLengthMs, 3)} ms`).join("; ")})`
                    : "") +
                `; blocked audio=${roundTo(blockedAudioSeconds, 3)} s vs bar=${roundTo(barSeconds, 3)} s`,
            beyondBar
                ? `no late note; gap beyond measured bar (${roundTo(barSeconds, 3)} s) skips the backlog`
                : `at most one late note, <= its own length (event.dur beats; pattern spacing ${beatSpacing} beats)`,
        );
        check(
            `${mark.label}: grid resumes on the same phase`,
            "phase",
            recoveryNormalStats !== null &&
                offsetReturnDiffMs !== null &&
                roundTo(offsetReturnDiffMs, 6) <= samplePeriodMsRounded &&
                uniqueBeatGapsAfter.every((gap) =>
                    roundTo(Math.abs(gap - beatSpacing), 6) <= roundTo(floatingToleranceMs, 6)),
            offsetReturnDiffMs !== null
                ? `post-stall normal offset p50 differs from overall p50 by ${roundTo(offsetReturnDiffMs, 6)} ms; beat gaps after stall=${JSON.stringify(uniqueBeatGapsAfter)} (steady=${beatSpacing})`
                : "no normal recovery pairs",
            `offset p50 within one sample period (${samplePeriodMsRounded} ms); beat steps resume at ${beatSpacing} beats`,
        );
        stallResults.push({
            label: mark.label,
            requestedMs: mark.requestedMs,
            beyondBar,
            maxLateAllowed,
            blockedWallMs: mark.blockedWallMs,
            blockedAudioSeconds: roundTo(blockedAudioSeconds, 6),
            barSeconds: roundTo(barSeconds, 3),
            barLengthBeats: mark.before.barLength,
            bpm: mark.before.bpm,
            beatSeconds: roundTo(beatSeconds, 6),
            patternSpacingBeats: roundTo(beatSpacing, 6),
            lateNotes: lateNotes.map((note) => ({
                beat: note.beat,
                step: note.step,
                durBeats: note.durBeats,
                lateMs: roundTo(note.lateMs, 3),
                ownLengthMs: roundTo(note.ownLengthMs, 3),
            })),
            lateNoteCount: lateNotes.length,
            maxHandoffsPer100msInWindow: maxInWindow(windowEvents, 0.1),
            maxOnsetsPer100msInWindow: maxInWindow(windowOnsets, 0.1),
            originChanged,
            relocksAroundStall: relocksAroundStall.length,
            lastOnsetBefore: roundTo(lastOnsetBefore, 6),
            firstOnsetAfter: roundTo(firstOnsetAfter, 6),
            onsetGapMs: roundTo(onsetGapMs, 3),
            holeBeyondStallMs: roundTo(holeBeyondStallMs, 1),
            holeBeyondStallBeats: roundTo(holeBeyondStallMs / 1000 / beatSeconds, 2),
            recoveryOffsetAllMs: recoveryAllStats,
            recoveryOffsetNormalMs: recoveryNormalStats,
            offsetReturnDiffMs: roundTo(offsetReturnDiffMs, 6),
            offsetReturnToleranceMs: samplePeriodMsRounded,
            beatGapsAfter: uniqueBeatGapsAfter,
            eventsBefore: eventsBefore.slice(-2).map((event) => ({
                beat: event.beat,
                lateByMs: roundTo((event.atAudio - (event.origin + event.seconds)) * 1000, 3),
            })),
            eventsAfter: eventsWithLateness.slice(0, 4).map((entry) => ({
                beat: entry.beat,
                atAudio: roundTo(entry.atAudio, 6),
                lateByMs: roundTo(entry.lateMs, 3),
            })),
        });
    }

    // ── 8. Host grid move ───────────────────────────────────────────────
    const hostRelocks = relockRows.filter((row) => row.label === "host-grid");
    const hostGrid = {
        mark: report.phases?.["host-grid"]?.mark ?? hostMark ?? null,
        after: report.phases?.["host-grid"]?.after ?? null,
        relocks: hostRelocks,
        firstRelock: hostRelocks[0] ?? null,
        maxFrozenDeltaMs: hostRelocks.length
            ? Math.max(...hostRelocks.map((row) => row.frozenSinkMagnitudeMs))
            : 0,
        phaseDeltaBeats: report.phases?.["host-grid"]?.after?.phaseDeltaBeats ?? null,
    };
    const hostAfter = hostGrid.after;
    const hostExpectedBpm = hostAfter && Number.isFinite(hostAfter.hostCps)
        ? hostAfter.hostCps * 240
        : null;
    const hostRate = hostAfter && Number.isFinite(hostAfter.hostCps)
        ? hostAfter.hostCps * 4
        : null;
    const hostPhaseQuantumBeats = hostRate !== null
        ? roundTo(quantumSeconds * hostRate, 6)
        : null;
    const hostPhaseErrorMs =
        hostAfter && Number.isFinite(hostAfter.phaseDeltaBeats) && hostRate
            ? (hostAfter.phaseDeltaBeats * 1000) / hostRate
            : null;
    hostGrid.expectedBpm = hostExpectedBpm;
    hostGrid.phaseQuantumBeats = hostPhaseQuantumBeats;
    hostGrid.phaseErrorMs = roundTo(hostPhaseErrorMs, 6);
    check(
        "setcps(2) moves the grid and Foxy re-anchors onto it",
        "phase",
        Boolean(hostMark) &&
            hostRelocks.length > 0 &&
            hostAfter &&
            hostAfter.running === true &&
            hostAfter.locked === true &&
            hostPhaseQuantumBeats !== null &&
            roundTo(hostAfter.phaseDeltaBeats, 6) <= hostPhaseQuantumBeats &&
            roundTo(hostPhaseErrorMs, 6) <= quantumMsRounded &&
            hostExpectedBpm !== null &&
            roundTo(Math.abs(hostAfter.foxyBpm - hostExpectedBpm), 6) <= roundTo(bpmTolerance, 6),
        hostAfter
            ? `${hostRelocks.length} relock(s); first shift=${hostGrid.firstRelock ? hostGrid.firstRelock.shiftBeats : "n/a"} beats, delta=${hostGrid.firstRelock ? hostGrid.firstRelock.deltaMs : "n/a"} ms; bpm=${roundTo(hostAfter.foxyBpm, 3)} (expected ${hostExpectedBpm}); phaseDeltaBeats=${roundTo(hostAfter.phaseDeltaBeats, 6)} (${fmt(hostPhaseErrorMs, 6)} ms)`
            : "host grid after-state missing",
        `at least one relock; host running+locked; locked phase error <= one render quantum (${quantumMsRounded} ms = ${hostPhaseQuantumBeats} beats at ${hostRate} beats/s) per tick; bpm hostCps*240`,
    );

    // ── 9. Joins ────────────────────────────────────────────────────────
    const joinRows = joinMarks.map((mark) => {
        const bar = mark.requested?.bar ?? mark.after.barLength;
        const report = mark.report;
        const voice = report?.voices?.find((candidate) => candidate.name === "p1") ?? null;
        const barRemainder = (value) => (value === null || value === undefined ? null : Math.abs(((value % bar) + bar) % bar));
        const cursorPreserved = mark.policy?.phase !== "restart";
        const cursorStep = {
            before: mark.before.step,
            after: mark.after.step,
            restartRequested: mark.policy?.phase === "restart",
            preserved: cursorPreserved ? mark.after.step === mark.before.step : mark.after.step === 0,
        };
        const joinDelta = roundTo(mark.after.origin - mark.before.origin, 6);
        const joinRelock = sortedRelocks.find((relock) =>
            roundTo(relock.audioAt, 6) === roundTo(mark.after.audio, 6) &&
            roundTo(relock.origin, 6) === roundTo(mark.after.origin, 6) &&
            roundTo(relock.deltaSeconds, 6) === joinDelta) ?? null;
        const extraRelocks = sortedRelocks.filter((relock) =>
            relock !== joinRelock &&
            relock.audioAt >= mark.after.audio - 1e-6 &&
            relock.audioAt <= (mark.afterWait?.audio ?? Infinity) + 1e-6);
        const pullback = extraRelocks[0] ?? null;
        const pullbackDelayMs = pullback
            ? (pullback.audioAt - mark.after.audio) * 1000
            : null;
        const pulledBack = pullback
            ? roundTo(Math.abs(pullback.origin - mark.before.origin), 6) <= roundTo(1e-6, 6)
            : null;
        const stoppedWithoutPullback = !mark.hostRunning
            ? extraRelocks.length === 0 &&
              mark.afterWait &&
              mark.afterWait.relocks === mark.after.relocks &&
              roundTo(mark.afterWait.origin, 9) === roundTo(mark.after.origin, 9)
            : null;
        return {
            label: mark.label,
            hostRunning: mark.hostRunning,
            policy: mark.policy,
            requested: mark.requested,
            before: mark.before,
            after: mark.after,
            afterWait: mark.afterWait ?? null,
            report,
            shiftBeats: report ? roundTo(report.shiftBeats, 6) : null,
            small: report ? report.small : null,
            voice: voice
                ? {
                      name: voice.name,
                      beat: voice.beat,
                      restart: voice.restart,
                      barRemainder: roundTo(barRemainder(voice.beat), 9),
                  }
                : null,
            nextBeatBarRemainder: roundTo(barRemainder(mark.after.nextBeat), 9),
            barLength: bar,
            cursorStep,
            originBefore: roundTo(mark.before.origin, 6),
            originAfter: roundTo(mark.after.origin, 6),
            deltaSeconds: roundTo(mark.after.origin - mark.before.origin, 6),
            pullback: pullback
                ? {
                      audioAt: roundTo(pullback.audioAt, 6),
                      delayMs: roundTo(pullbackDelayMs, 3),
                      shiftBeats: roundTo(pullback.shiftBeats, 6),
                      deltaSeconds: roundTo(pullback.deltaSeconds, 6),
                      origin: roundTo(pullback.origin, 6),
                      restoredOrigin: pulledBack,
                  }
                : null,
            pulledBack,
            stoppedWithoutPullback,
        };
    });
    for (const row of joinRows) {
        check(
            `${row.label}: lands on the bar grid and ${row.policy?.phase ?? "preserve"}s the cursor`,
            "phase",
            row.report &&
                row.report.small === false &&
                row.voice &&
                roundTo(row.voice.barRemainder, 9) <= roundTo(1e-9, 9) &&
                roundTo(row.nextBeatBarRemainder, 9) <= roundTo(1e-9, 9) &&
                row.cursorStep.preserved,
            row.report
                ? `small=${row.report.small}, shiftBeats=${row.shiftBeats}, nextBeat % barLength=${row.nextBeatBarRemainder}, step ${row.cursorStep.before}->${row.cursorStep.after} (${row.cursorStep.restartRequested ? "restart" : "preserve"})`
                : "no alignTo report",
            "join branch (|shiftBeats| >= 1); nextBeat % barLength == 0; preserve keeps step, restart sets step 0",
        );
        if (row.hostRunning) {
            check(
                `${row.label}: host pulls a Foxy-side displacement back within one tick`,
                "phase",
                row.pullback !== null &&
                    roundTo(row.pullback.delayMs, 6) <=
                        roundTo(workletPeriodMs + quantumMs, 6) &&
                    row.pullback.restoredOrigin === true,
            `pullback after ${row.pullback ? row.pullback.delayMs : "n/a"} ms (shift ${row.pullback ? row.pullback.shiftBeats : "n/a"} beats), origin restored=${row.pullback?.restoredOrigin === true}`,
                `<= one tick (${workletPeriodMsRounded} ms) + one quantum; origin returns to its pre-join value`,
            );
        } else {
            check(
                `${row.label}: host stopped, the join stands`,
                "clock origin",
                row.stoppedWithoutPullback === true,
                `extra relocks after join=${row.pullback ? 1 : 0}; origin before wait=${row.originAfter}, after wait=${row.afterWait ? roundTo(row.afterWait.origin, 6) : "n/a"}`,
                "0 relocks after the forced join; origin unchanged",
            );
        }
    }
    const joins = {
        hostStop: report.hostStop ?? null,
        policies: report.joins
            ? {
                  running: report.joins.policyRunning,
                  preserveStopped: report.joins.policyPreserveStopped,
                  restartStopped: report.joins.policyRestartStopped,
              }
            : null,
        rows: joinRows,
    };
    const joinsSection = {
        ...joins,
        reason: "a 1.5-beat displaced reference forces the |shiftBeats| >= 1 join branch",
    };

    // ── Console / page errors ───────────────────────────────────────────
    const foxyConsoleErrors = report.foxyConsoleErrors ?? [];
    const pageExceptions = report.exceptions ?? [];
    check(
        "no Foxy console errors or page exceptions",
        "clock origin",
        foxyConsoleErrors.length === 0 && pageExceptions.length === 0,
        `[foxy] errors=${foxyConsoleErrors.length}, page exceptions=${pageExceptions.length}` +
            (foxyConsoleErrors.length ? `; ${foxyConsoleErrors.slice(0, 2).join("; ")}` : ""),
        "0 Foxy console errors; 0 page exceptions",
    );

    // ── Relock summary in the analysis object ───────────────────────────
    const relocksSection = {
        count: relockRows.length,
        rows: relockRows,
        measurableJumpRows: measurableJumps.length,
        maxAbsJumpMs: roundTo(maxJumpMs, 6),
        jumpToleranceMs: roundTo(jumpToleranceMs, 6),
        maxFrozenSinkJumpMs: roundTo(maxFrozenMagnitudeMs, 3),
        classificationRows,
        alignToCalls: {
            total: alignCalls.length,
            returnedNull: alignCalls.filter((call) => !call.report).length,
            corrected: alignToCorrected,
            wouldCorrect: alignToWouldCorrect,
            rateGuardRejected: alignToRateGuardRejected,
            modelAgrees: alignToModelAgrees,
            errorBeatsAbsMax: alignCalls.length
                ? roundTo(Math.max(...alignCalls.map((call) => Math.abs(call.errorBeats ?? 0))), 6)
                : null,
        },
    };

    const failedChecks = checks.filter((entry) => !entry.pass);
    const categoryOrder = ["tempo", "phase", "clock origin"];
    const verdictCategory = failedChecks.length
        ? categoryOrder.find((category) => failedChecks.some((entry) => entry.category === category)) ??
          failedChecks[0].category
        : "stable";
    // The verdict names the category and the first failing check, so
    // "VERDICT: tempo" cannot be read as "the tempo is broken" when the
    // failing check is a tick tolerance. It deliberately does not carry the
    // number of further failures: which checks fail depends on the measured
    // state, and the verdict line has to be the same from run to run. The
    // full list is in the checks table and in the "points at" line.
    const verdict = failedChecks.length
        ? `${verdictCategory}: ${failedChecks[0].name}`
        : "stable";

    return {
        checks,
        failed: failedChecks.length > 0,
        failedChecks,
        verdict,
        verdictCategory,
        gate: {
            ...gate,
            ok: gateOk,
        },
        instrumentation: {
            tap: report.instrument?.tap,
            urls: report.instrument?.urls,
            sameInstance: report.instrument?.sameInstance,
            moduleInstancesOk,
            orbit: report.instrument?.orbit,
            acInfo: report.instrument?.acInfo,
            clock: report.instrument?.clock,
            scheduler: report.instrument?.scheduler,
            relockPolicy: report.instrument?.relockPolicy,
            phaseLock: report.instrument?.phaseLock,
            transport: report.instrument?.transport,
        },
        steady: report.steady,
        tick,
        tempo,
        grid,
        onsets: onsetsSection,
        relocks: relocksSection,
        burst,
        stalls: stallResults,
        hostGrid,
        joins: joinsSection,
        gear: {
            sampleRate,
            samplePeriodMs: samplePeriodMsRounded,
            quantumMs: roundTo(quantumMs, 6),
            workletPeriodMs: roundTo(workletPeriodMs, 6),
            ac: data.ac,
            clock: data.clock,
            status: data.status,
            phaseLock: data.phaseLock,
            orbit: data.orbit,
        },
    };
}

// ── Printed report ─────────────────────────────────────────────────────────
const fmt = (value, digits = 6) =>
    value === null || value === undefined || Number.isNaN(value) ? "n/a" : Number(value).toFixed(digits);
const fmtStat = (stats, unit = "ms", digits = 6) =>
    stats
        ? `n=${stats.n} min=${fmt(stats.min, digits)} ${unit} p50=${fmt(stats.p50, digits)} ${unit} p95=${fmt(stats.p95, digits)} ${unit} p99=${fmt(stats.p99, digits)} ${unit} max=${fmt(stats.max, digits)} ${unit} mean=${fmt(stats.mean, digits)} ${unit}`
        : "n/a";
const verdictMark = (pass) => (pass ? "PASS" : "FAIL");

const printSection = (title, rows = [], source = null) => {
    console.log(`── ${title} ──`);
    for (const row of rows) {
        if (typeof row === "string") {
            console.log(row);
            continue;
        }
        const [label, value, tolerance] = row;
        console.log(
            `  ${String(label).padEnd(29)}${value}${tolerance ? `   [tol: ${tolerance}]` : ""}`,
        );
    }
    if (source) console.log(`  source: ${source}`);
    console.log("");
};

const printTable = (headers, rows) => {
    const widths = headers.map((header, index) =>
        Math.max(header.length, ...rows.map((row) => String(row[index] ?? "").length)));
    const line = (row) => row.map((cell, index) => String(cell ?? "").padEnd(widths[index])).join("  ");
    console.log(`  ${line(headers)}`);
    for (const row of rows) console.log(`  ${line(row)}`);
};

function printReport(outcome) {
    const {report, analysis, gateFailed} = outcome;
    printSection("Foxy audio probe", [
        `  ${report.url}`,
        `  started ${report.startedAt}${report.endedAt ? `, ended ${report.endedAt}` : ""}; ` +
            `Chromium ${report.chrome}; CDP ${report.cdpPort}; --seconds ${report.args.seconds}` +
            (report.args.out ? `; --out ${report.args.out}` : "") +
            (report.args.simulateFrozenSink ? "; SIMULATED FROZEN SINK" : ""),
    ]);

    const gate = report.gate;
    if (gate) {
        printSection("0. Audio clock gate (before any timing claim)", [
            ["state", `${gate.stateStart} -> ${gate.stateEnd}`, 'both "running"'],
            ["sampleRate", `${gate.sampleRate} Hz -> ${gate.sampleRateEnd} Hz`, "finite, stable"],
            [
                "currentTime advance",
                `${fmt(gate.audioSeconds, 3)} s audio / ${fmt(gate.wallSeconds, 3)} s wall = ${fmt(gate.ratio, 6)} x`,
                "1.000 +/- 0.01",
            ],
            "  source: foxy.audioStatus() read twice 3.000 s apart",
            `  ${gateFailed ? "FAIL: audio clock is not real; stopping before measuring" : "PASS"}`,
        ]);
    }

    if (gateFailed || !analysis) {
        if (report.error) console.log(`  ${report.error}`);
        return;
    }

    const inst = analysis.instrumentation;
    const contextTimes = [
        inst.sameInstance.coreAc,
        inst.sameInstance.superdoughAc,
        inst.sameInstance.foxyAudio,
        inst.sameInstance.clockTime,
    ].filter((value) => typeof value === "number");
    const contextTimeSpreadMs =
        contextTimes.length > 1 ? (Math.max(...contextTimes) - Math.min(...contextTimes)) * 1000 : null;
    printSection("1. Instrumentation", [
        ["page module URLs imported", "the same instances the plugin uses", null],
        ["core", `${inst.urls.core} [page-loaded: ${inst.sameInstance.coreLoadedByPage}]`],
        ["superdough", `${inst.urls.superdough} [page-loaded: ${inst.sameInstance.sdLoadedByPage}]`],
        ["transport", `${inst.urls.transport} [page-loaded: ${inst.sameInstance.transportLoadedByPage}]`],
        [
            "same-instance assertions",
            `sdcontrollerSame=${inst.sameInstance.sdcontrollerSame}, sameAudioContext=${inst.sameInstance.sameAudioContext}, contextTimeSpread=${fmt(contextTimeSpreadMs, 6)} ms`,
            `true, true, <= one quantum ${fmt(analysis.gear.quantumMs, 6)} ms`,
        ],
        ["onset detector", `AudioWorklet "foxy-onset-detector" on core.sdcontroller.getOrbit(orbit=${inst.orbit}).output`],
        ["", "threshold 0.008, release 0.004; reports currentTime + idx / sampleRate"],
        [
            "Foxy clock",
            `origin=${fmt(inst.clock.origin, 6)} s, bpm=${fmt(inst.clock.bpm, 3)}, barLength=${inst.clock.barLength} beats, lookahead=${inst.clock.lookahead} s`,
        ],
        ["relock policy", `session=${JSON.stringify(inst.relockPolicy.session)}, p1=${JSON.stringify(inst.relockPolicy.player)}`],
    ]);

    const steady = analysis.steady;
    printSection("2. Steady state", [
        [
            "measured",
            `${steady.requestedSeconds} s requested; ${fmt(steady.elapsedAudioSeconds, 3)} s audio / ` +
                `${fmt(steady.elapsedWallSeconds, 3)} s wall; ${steady.handoffs} hand-offs, ${steady.onsets} onsets`,
        ],
    ]);

    const tick = analysis.tick;
    printSection("3. Tick cadence and host clock", [
        ["worklet period", `2048/${analysis.gear.sampleRate} = ${fmt(tick.workletPeriodMs, 6)} ms`, "expected origin of the steady interval"],
        [
            "steady Foxy tick interval",
            fmtStat(tick.steadyAudioMs, "ms", 6),
            `p50 and p99 = ${fmt(tick.workletPeriodMs, 6)} ms +/- one sample period ${fmt(analysis.gear.samplePeriodMs, 6)} ms`,
        ],
        [
            "",
            `distinct audio intervals=${JSON.stringify(tick.steadyDistinctAudioMs)}; off-period: `
            + `Foxy ${tick.steadyOffPeriodIntervals}, host ${tick.hostOffPeriodIntervals} `
            + `(max deviation ${fmt(tick.steadyMaxDeviationFromWorkletPeriodMs, 6)} ms; the host's own `
            + `${fmt(tick.hostMaxDeviationFromWorkletPeriodMs, 6)} ms + one quantum = ${fmt(tick.tickDeviationBoundMs, 6)} ms)`,
        ],
        ["steady tick interval, wall", fmtStat(tick.steadyWallMs, "ms", 3), "scheduling wake-up jitter, not the audio grid"],
        [
            "Foxy vs host onClockTick",
            `${tick.foxyTicks} Foxy = ${tick.hostClockTicks} host; ${tick.foxyTicksExactOnHostGrid} exact, ` +
                `${tick.foxyTicksMatchedInOrder} matched in order, ${tick.foxyTicksExactOnHostGrid} at the same instant; `
                + `median diff=${fmt(tick.matchedTickDiffMs?.p50, 6)} ms, max diff=${fmt(tick.maxTickDifferenceMs, 6)} ms`,
            "counts equal; every pair within one quantum",
        ],
    ], "wrapped session.scheduler.tick and core.onClockTick; stall windows excluded from the interval stats");

    const tempo = analysis.tempo;
    const tempoRows = [
        [
            "reported bpm by host cps",
            Object.entries(tempo.bpmByHostCps).map(([key, group]) =>
                `cps=${key}: bpm=${JSON.stringify(group.bpmValues)} (${group.samples} samples; transition bpm=${JSON.stringify(group.transitionBpmValues)})`).join("; "),
            "one value per constant-cps segment; transition kept",
        ],
        [
            "bpm flicker",
            `${tempo.bpmFlicker} changes while cps constant; ${tempo.hostCpsChanges} cps change(s); ` +
                `bpm!=cps*240 samples=${tempo.bpmCpsMismatches} (after one-tick deadline=${tempo.bpmMismatchesAfterDeadline}; max error ${fmt(tempo.maxBpmCpsError, 6)} bpm)`,
            "0 flicker, 0 past deadline",
        ],
        ...tempo.bpmTransitions.map((row) => [
            "cps transition",
            `cps ${row.fromCps}->${row.toCps}, target bpm=${row.targetBpm}; first tick bpm=${row.firstTickBpm} after ` +
                `${fmt(row.firstTickDelayMs, 3)} ms; reached bpm=${row.reachedBpm} after ${fmt(row.reachedDelayMs, 3)} ms`,
            `<= one tick ${fmt(row.deadlineMs, 3)} ms`,
        ]),
        [
            "drift residual (pre-change)",
            fmtStat(tempo.driftResidualMs, "ms", 6),
            `p50=0; p95,p99 <= one quantum (${fmt(tempo.quantumMs, 6)} ms); max <= 8 quanta [n=${tempo.steadySamples}/${tempo.samples}, ${fmt(tempo.sampleWindowSeconds, 3)} s]`,
        ],
        [
            "post-change steady",
            `n=${tempo.postSteady.samples}; bpm=${JSON.stringify(tempo.postSteady.bpmValues)} (expected ${tempo.postSteady.expectedBpm}), ` +
                `implied=${fmt(tempo.postSteady.impliedBpm, 6)}; origins=${JSON.stringify(tempo.postSteady.originValues.map((value) => roundTo(value, 6)))}; ` +
                `drift ${fmtStat(tempo.postSteady.driftResidualMs, "ms", 6)}`,
        ],
        [
            "origin across all samples",
            `${JSON.stringify(tempo.allOriginValues.map((value) => roundTo(value, 6)))}; changes=${tempo.originChanges.length} (unexplained=${tempo.unexplainedOriginChanges})`,
            "changes only at relocks",
        ],
        ["beat monotonicity (all)", `${tempo.beatRewindsAll} rewinds`, "0"],
        [
            "playhead rate (all samples)",
            `intervals=${tempo.playheadRate.intervals} (forced joins excluded=${tempo.playheadRate.excludedJoinIntervals}); violations=${tempo.playheadRate.violations}; ` +
                `worst=${tempo.playheadRate.worst ? `${tempo.playheadRate.worst.errorBeats} beats at audio ${tempo.playheadRate.worst.audioFrom}->${tempo.playheadRate.worst.audioTo} (tolerance ${tempo.playheadRate.worst.toleranceBeats} beats)` : "n/a"}`,
            "one render quantum at the active rate",
        ],
        [
            "audio clock vs wall",
            `${fmt(tempo.audioClockVsWall, 9)}; ` + tempo.impliedBpmRuns.map((row) =>
                `cps=${row.hostCps} implied bpm audio=${fmt(row.impliedBpmFromAudio, 6)} wall=${fmt(row.impliedBpmFromWall, 6)} expected=${row.expectedBpm}`).join("; "),
            "ratio 1.000 +/- 0.01; implied bpm hostCps*240 +/- 0.01",
        ],
    ];
    printSection("4. Tempo, drift and clock origin", tempoRows, "250 ms sampler (beat, bpm, audio, wall, origin) over all phases");

    const grid = analysis.grid;
    printSection("5. Grid residual", [
        [
            `constant-tempo (bpm ${fmt(grid.steadyConstantTempo.bpm, 3)})`,
            `n=${grid.steadyConstantTempo.n}, max |origin+seconds - (origin+beat*60/bpm)|=${fmt(grid.steadyConstantTempo.maxAbsMs, 9)} ms`,
            "0; floating noise <= 0.000001 ms",
        ],
        [
            "piecewise map (all events)",
            `n=${grid.piecewiseAll.n}, ${grid.piecewiseAll.eventsAfterTempoChange} after setcps; ` +
                `max |origin+seconds - (origin+beatsToSeconds_piecewise(beat))|=${fmt(grid.piecewiseAll.maxAbsMs, 9)} ms`,
            "0; floating noise <= 0.000001 ms",
        ],
        ["", `plain beat*60/bpm across the tempo change would be off by ${fmt(grid.piecewiseAll.constantBpmFormulaMaxAbsMsAcrossChange, 3)} ms`],
    ], "wrapped session.scheduler.sink, clock._segments snapshot at each hand-off");

    const onsets = analysis.onsets;
    printSection("6. Real onsets vs musical time", [
        ["rule", "musical time = origin_at_hand_off + event.seconds (NOT event.atAudio; the hand-off is a lookahead)"],
        [
            "onset - musical time",
            fmtStat(onsets.offsetMs, "ms", 6),
            `spread=${fmt(onsets.spreadMs, 6)} ms < one sample ${fmt(onsets.samplePeriodMs, 6)} ms; |p50| < 1 ms`,
        ],
        ["", `normal notes=${onsets.normalPairs}; late stall notes excluded=${onsets.latePairs} (reported under stalls)`],
        [
            "pairing",
            `${onsets.events} hand-offs, ${onsets.onsets} onsets, ${onsets.pairs} pairs; unpaired onsets=${onsets.unpairedOnsets}, unpaired hand-offs=${onsets.unpairedEvents}`,
            "all onsets paired; <= 1 hand-off in flight",
        ],
        ["hand-off lead", fmtStat(onsets.handOffLeadMs, "ms", 3), "context: the ~100 ms lookahead, not the onset offset"],
        ["contrast: origin at onset", fmtStat(onsets.offsetUsingOriginAtOnsetMs, "ms", 3), "shows old vs new origin across a re-anchor"],
    ], "AudioWorklet onset detector on Foxy's orbit + wrapped sink");

    const relocks = analysis.relocks;
    const relockRows = relocks.rows.flatMap((row) => {
        const voices = row.voices && row.voices.length
            ? row.voices.map((voice) => `${voice.name}@${voice.beat}${voice.restart ? " restart" : ""}`).join(",")
            : "none";
        return [
            [
                `#${row.index} ${row.label ?? "relock"}`,
                `audio=${fmt(row.audioAt, 4)} delta=${fmt(row.deltaMs, 3)} ms shift=${fmt(row.shiftBeats, 4)} beats ` +
                    `small=${row.small} voices=${voices} nextBeat=${row.nextBeatAtRelock} step=${row.stepAtRelock}`,
            ],
            [
                "",
                `correction=${fmt(row.correctionBeats, 6)} beats (|delta|*rate ${fmt(row.correctionRate, 3)} beats/s) ` +
                    `vs |shiftBeats|=${fmt(Math.abs(row.shiftBeats), 6)}; n before/after=${row.nBefore}/${row.nAfter}; ` +
                    `offset mean ${fmt(row.offsetBeforeMeanMs, 6)} -> ${fmt(row.offsetAfterMeanMs, 6)} ms; ` +
                    `jump=${fmt(row.jumpMs, 6)} ms; frozen sink would jump ${fmt(row.frozenSinkWouldJumpMs, 3)} ms` +
                    (row.jumpMs === null ? " (no samples on both sides)" : ""),
            ],
        ];
    });
    relockRows.push(
        [
            "max |mean jump|",
            `${fmt(relocks.maxAbsJumpMs, 6)} ms; frozen sink would jump up to ${fmt(relocks.maxFrozenSinkJumpMs, 3)} ms`,
            `<= one sample period ${fmt(relocks.jumpToleranceMs, 6)} ms`,
        ],
        [
            "alignTo calls",
            `${relocks.alignToCalls.total} total, ${relocks.alignToCalls.returnedNull} null, ${relocks.alignToCalls.corrected} corrected, ` +
                `shadow wouldCorrect=${relocks.alignToCalls.wouldCorrect}, rate-guard rejected=${relocks.alignToCalls.rateGuardRejected}, ` +
                `max |errorBeats|=${fmt(relocks.alignToCalls.errorBeatsAbsMax, 6)}`,
        ],
    );
    printSection("7. Re-anchors (per-relock onset jumps)", relockRows, "wrapped session.alignTo and session relock events");

    const burst = analysis.burst;
    printSection("8. Burst check", [
        [
            "max per 100 ms",
            `sink hand-offs=${burst.maxSinkHandoffsPer100ms}; onsets=${burst.maxOnsetsPer100ms}`,
            "<= 1; a burst would be >1",
        ],
    ], "event.atAudio and onset.t arrays");

    const stallRows = analysis.stalls.flatMap((stall) => {
        const lateText = stall.lateNotes.length
            ? stall.lateNotes.map((note) =>
                `beat ${note.beat}: ${fmt(note.lateMs, 3)} ms late <= own length ${fmt(note.ownLengthMs, 3)} ms (dur ${note.durBeats} beats)`).join("; ")
            : "none";
        return [
            [
                stall.label,
                `blocked ${fmt(stall.blockedWallMs, 1)} ms wall / ${fmt(stall.blockedAudioSeconds, 6)} s audio; bar=${fmt(stall.barSeconds, 3)} s ` +
                    `(${stall.barLengthBeats} beats at ${fmt(stall.bpm, 1)} bpm); hit spacing=${fmt(stall.patternSpacingBeats, 1)} beats`,
            ],
            [
                "  late notes",
                `${stall.lateNoteCount} (${lateText})`,
                stall.beyondBar ? "0 late notes because gap exceeds measured bar" : "at most 1 late note, <= its own length",
            ],
            [
                "  no burst / origin",
                `max hand-offs/100 ms=${stall.maxHandoffsPer100msInWindow}, max onsets/100 ms=${stall.maxOnsetsPer100msInWindow}; ` +
                    `relocks=${stall.relocksAroundStall}; origin changed=${stall.originChanged}`,
                "<= 1; 0; false",
            ],
            [
                "  gap and recovery",
                `gap=${fmt(stall.onsetGapMs, 1)} ms, hole beyond stall=${fmt(stall.holeBeyondStallMs, 1)} ms ` +
                    `(${fmt(stall.holeBeyondStallBeats, 2)} beats); post-stall offset ${fmtStat(stall.recoveryOffsetNormalMs, "ms", 6)}; ` +
                    `p50 differs by ${fmt(stall.offsetReturnDiffMs, 6)} ms; beat gaps after=${JSON.stringify(stall.beatGapsAfter)}`,
                `offset within one sample ${fmt(stall.offsetReturnToleranceMs, 6)} ms; beats stay on the grid`,
            ],
        ];
    });
    printSection("9. Main-thread stalls", stallRows, "busy-loop mark before/after, wrapped sink hand-offs, onsets, relock events");

    const host = analysis.hostGrid;
    printSection("10. Host grid moves (setcps(2))", [
        [
            "before -> after",
            `bpm ${fmt(host.mark?.before?.bpm, 3)} -> ${fmt(host.after?.foxyBpm, 3)}; host cps ${host.mark?.before?.transport?.cps} -> ` +
                `${host.after?.hostCps}; relocks=${host.relocks.length} (first delta=${fmt(host.firstRelock?.deltaMs, 3)} ms, ` +
                `shift=${fmt(host.firstRelock?.shiftBeats, 4)} beats, small=${host.firstRelock?.small})`,
        ],
        [
            "phase lock after move",
            `host running=${host.after?.running}, locked=${host.after?.locked}, phaseDeltaBeats=${fmt(host.phaseDeltaBeats, 6)} ` +
                `(${fmt(host.phaseErrorMs, 6)} ms)`,
            `running+locked; <= one render quantum ${fmt(analysis.gear.quantumMs, 6)} ms = ${host.phaseQuantumBeats} beats`,
        ],
    ], "foxy.transportPosition() + foxy.session().clock after 20 s; relock events; smoke's phase formula");

    const joins = analysis.joins;
    const joinRows = [];
    if (joins.hostStop) {
        joinRows.push([
            "host transport stop",
            `running ${joins.hostStop.before.running} -> ${joins.hostStop.after.running} ` +
                `(cps ${joins.hostStop.before.cps} -> ${joins.hostStop.after.cps})`,
        ]);
    }
    for (const row of joins.rows) {
        joinRows.push(
            [
                row.label,
                `host=${row.hostRunning ? "running" : "stopped"}, phase=${row.policy?.phase ?? "preserve"}; ` +
                    `small=${row.report?.small}, shiftBeats=${fmt(row.shiftBeats, 4)}, origin ${row.originBefore} -> ${row.originAfter} ` +
                    `(delta ${fmt(row.deltaSeconds, 6)} s), barLength=${row.barLength}`,
            ],
            [
                "  lands / cursor",
                `nextBeat % barLength=${fmt(row.nextBeatBarRemainder, 9)}; voice beat=${row.voice?.beat}, ` +
                    `voice % barLength=${fmt(row.voice?.barRemainder, 9)}; step ${row.cursorStep.before} -> ${row.cursorStep.after}`,
                `join branch small=false; remainders 0; ${row.cursorStep.restartRequested ? "after=0" : "after=before"}`,
            ],
        );
        if (row.hostRunning) {
            joinRows.push([
                "  host pulls back",
                row.pullback
                    ? `${fmt(row.pullback.delayMs, 3)} ms after the forced join (shift ${fmt(row.pullback.shiftBeats, 4)} beats, ` +
                      `delta ${fmt(row.pullback.deltaSeconds, 6)} s), origin restored=${row.pullback.restoredOrigin}`
                    : "no pullback seen",
                `<= one tick ${fmt(analysis.gear.workletPeriodMs, 3)} ms + one quantum; origin restored`,
            ]);
        } else {
            joinRows.push([
                "  join stands",
                `extra relocks after join=${row.pullback ? 1 : 0}, origin after wait=${fmt(row.afterWait?.origin, 6)} (before wait ${row.originAfter})`,
                "0 relocks; origin unchanged",
            ]);
        }
    }
    printSection("11. The join (alignTo with a 1.5-beat displaced reference)", joinRows,
        "foxy.session().alignTo called directly with a reference grid displaced by 1.5 beats; relock events");

    console.log("── Checks ──");
    const checkRows = analysis.checks.map((entry) => [
        verdictMark(entry.pass),
        entry.category,
        entry.name,
        entry.detail,
        entry.tolerance,
    ]);
    printTable(["Status", "Category", "Check", "Detail", "Tolerance"], checkRows);
    if (report.consoleErrors?.length) {
        console.log(
            `  NOTE: ${report.consoleErrors.length} page console error(s) (not Foxy's own): ${report.consoleErrors.slice(0, 2).join("; ")}`,
        );
    }
    console.log("");

    console.log("── Verdict ──");
    if (!analysis.failed) {
        console.log("  VERDICT: stable");
        const lateStall = analysis.stalls.find((stall) => stall.lateNoteCount > 0);
        const longStall = analysis.stalls.find((stall) => stall.beyondBar);
        const stallText = lateStall
            ? `the ${lateStall.label} note is ${fmt(lateStall.lateNotes[0].lateMs, 3)} ms late, inside its own ` +
              `${fmt(lateStall.lateNotes[0].ownLengthMs, 3)} ms (dur ${lateStall.lateNotes[0].durBeats} beats)` +
              (longStall ? `; the ${fmt(longStall.blockedAudioSeconds, 3)} s gap skips the backlog and keeps the phase` : "")
            : `no late notes at the stalls; the ${fmt(longStall?.blockedAudioSeconds ?? 0, 3)} s gap skips the backlog and keeps the phase`;
        console.log(
            "  rules out: tempo flicker; clock drift bounded at the render quantum; unannounced origin moves or beat rewinds; " +
                "a setInterval tick (interval = 2048/sampleRate, Foxy ticks 1:1 with the host worklet); a stale-note burst; " +
                "playhead-rate discontinuity; phase wobble (grid residual 0, onset offset below one sample wide, no per-relock jump).",
        );
        console.log(
            `  points at: a constant ${fmt(analysis.onsets.offsetMs?.p50, 3)} ms rendering offset between the sink's ` +
                "musical time and the detected onset (latency, not scheduling wobble); the host pulling a Foxy-side " +
                `join back within one tick (real host-grid behaviour); ADR 0004's rule at the stalls (${stallText}).`,
        );
    } else {
        console.log(`  VERDICT: ${analysis.verdict}`);
        console.log(
            `  rules out: the checks that passed above; points at: ${analysis.failedChecks
                .map((entry) => `${entry.category}: ${entry.name} (${entry.detail})`)
                .join("; ")}`,
        );
    }
    console.log("");

    printSection("What was not measured", [
        "  - Audibility. The onsets are samples rendered inside the WebAudio graph on Foxy's",
        "    superdough orbit (before master gain and limiter), NOT sound at a speaker - the tap",
        "    measures the graph, never the output. Where there is no audio device (a container, or",
        "    a headless browser) there is nothing behind it at all. Physical output latency is",
        "    unmeasured; ac.outputLatency is the null sink's nominal value. A human with speakers",
        "    still owes the audible check.",
        "  - Other voices, patterns or spacings: one kick pattern at dur: 2 (one hit every 4 beats);",
        "    sliced/continuous voices, delay, multi-voice sets and multi-segment tempo maps are untested.",
        "  - Other sample rates (e.g. real hardware 48 kHz changes the worklet period), browsers, or a",
        "    hidden/background tab (timer throttling).",
        "  - The host's own pattern timing beyond it driving transport/onClockTick; the onset tap is on",
        "    Foxy's orbit only.",
        "  - Long-run drift beyond this run's duration.",
    ]);
}

const reportForPrint = {
    tool: "tools/audio-probe.mjs",
    url: URL_TO_TEST,
    chrome: CHROME,
    cdpPort: PORT,
    args: {seconds: SECONDS, out: OUT_FILE, simulateFrozenSink: SIMULATE_FROZEN_SINK},
    startedAt: new Date().toISOString(),
};

let outcome = null;
try {
    outcome = await run();
    if (OUT_FILE && outcome.report) {
        await writeFile(OUT_FILE, JSON.stringify(outcome.report, null, 1));
        log(`wrote ${OUT_FILE}`);
    }
} catch (error) {
    reportForPrint.error = String(error?.stack ?? error);
    reportForPrint.endedAt = new Date().toISOString();
    if (OUT_FILE) {
        await writeFile(OUT_FILE, JSON.stringify(reportForPrint, null, 1)).catch(() => {});
    }
    outcome = {
        report: reportForPrint,
        analysis: null,
        gateFailed: false,
        failed: true,
    };
} finally {
    await cleanup();
}

printReport(outcome);
if (outcome.failed) {
    if (outcome.report?.error) console.error(`FAIL: ${outcome.report.error}`);
    else console.error(`FAIL: audio-probe checks failed (verdict: ${outcome.analysis?.verdict ?? "unknown"})`);
    process.exitCode = 1;
} else {
    console.log("PASS: Foxy audio timing probe");
}
