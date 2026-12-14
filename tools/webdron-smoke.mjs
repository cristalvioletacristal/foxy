#!/usr/bin/env node
/**
 * Smoke-test the Foxy webdron plugin in a real browser.
 *
 * Prerequisites:
 *   - webdron dev server running (default http://localhost:3000)
 *   - Chromium/Chrome installed (override with CHROME=/path/to/chrome)
 *
 * Usage:
 *   node tools/webdron-smoke.mjs
 *   WEBDRON_URL=http://localhost:3000/ node tools/webdron-smoke.mjs
 *
 * It launches headless Chromium, loads webdron, starts audio, plays/updates a
 * Foxy player, follows a tempo change, and exits non-zero on failure.
 */
import {spawn} from "node:child_process";
import {rm} from "node:fs/promises";
import {connect} from "node:net";

const URL_TO_TEST = process.env.WEBDRON_URL || "http://localhost:3000/";
const CHROME = process.env.CHROME || "chromium";
const PORT = Number(process.env.CDP_PORT || 9334);
const profile = `/tmp/foxy-webdron-smoke-${Date.now()}`;
// FOXY_SMOKE_SOUND=1 lets the run be heard, for checking what the smoke
// actually plays. It proves nothing extra: the smoke never claimed to prove
// audibility.
const SOUND = process.env.FOXY_SMOKE_SOUND === "1";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A stale browser from an interrupted run holds the CDP port, and a new run
// would silently attach to it: tabs pile up in the old browser (each one
// scheduling audio) while the new Chromium exits. Refuse instead.
function portInUse(port) {
    return new Promise((resolve) => {
        const socket = connect({host: "127.0.0.1", port});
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
        `FAIL: CDP port ${PORT} is already in use — a previous smoke run was interrupted.\n` +
            `      Kill it first: pkill -f 'remote-debugging-port=${PORT}'`,
    );
    process.exit(1);
}

const chrome = spawn(
    CHROME,
    [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        // The smoke plays the examples, and a headless browser renders to the
        // system audio device like any other: without this, a test run is
        // audible in the room. Muting the output does not stop the audio
        // clock, which is what the test actually measures — every assertion
        // here is about scheduling (events played, the clock advancing, the
        // phase arithmetic), never about sound, which is a human's job.
        ...(SOUND ? [] : ["--mute-audio"]),
        "--autoplay-policy=no-user-gesture-required",
        `--remote-debugging-port=${PORT}`,
        `--user-data-dir=${profile}`,
        "about:blank",
    ],
    // Detached, so the whole browser tree can be killed as one group. Without
    // this an interrupted run left the browser (and its audio service) behind.
    {stdio: ["ignore", "ignore", "ignore"], detached: true},
);

function killChrome() {
    try {
        process.kill(-chrome.pid, "SIGKILL");
    } catch {
        chrome.kill("SIGKILL");
    }
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.once(signal, () => {
        killChrome();
        process.exit(1);
    });
}

let ws;
const pending = new Map();
let nextId = 1;
const exceptions = [];
const foxyErrors = [];
const consoleLines = [];
// Every console error the page printed, not only Foxy's own. A line the
// editor refuses (a built-in name, a syntax error) is reported this way and
// never reaches the session, so this is the only place it can be caught.
const consoleErrors = [];
// The editor's own canvas throws these on a headless machine; they are
// webdron's noise, not the example's fault.
const IGNORED_CONSOLE_NOISE = ["regl", "hydra"];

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
        pending.set(id, {resolve, reject});
        setTimeout(() => {
            if (pending.has(id)) {
                pending.delete(id);
                reject(new Error(`timeout: ${method}`));
            }
        }, 30_000);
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
        throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
}

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

async function run() {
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
            if (payload.params.type === "error") {
                consoleErrors.push(text);
                if (!IGNORED_CONSOLE_NOISE.some((noise) => text.includes(noise))) {
                    if (text.includes("[foxy]")) foxyErrors.push(text);
                }
            }
            consoleLines.push(text);
        }
        if (payload.method === "Runtime.exceptionThrown") {
            const details = payload.params.exceptionDetails;
            exceptions.push(details.exception?.description ?? details.text);
        }
    });

    await send("Runtime.enable");
    await send("Page.enable");

    let foxyType = "undefined";
    for (let attempt = 0; attempt < 60 && foxyType !== "function"; attempt += 1) {
        foxyType = await evaluate("typeof window.foxy");
        if (foxyType !== "function") await sleep(250);
    }
    assert(foxyType === "function", "window.foxy was not installed");

    // Start audio the way a user would. A programmatic button.click() is not a
    // trusted gesture, so the AudioContext can stay suspended at currentTime 0
    // and nothing ever schedules. Dispatch a real key event through CDP to
    // unlock audio, then click the transport button for good measure.
    await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "a",
        code: "KeyA",
        windowsVirtualKeyCode: 65,
        nativeVirtualKeyCode: 65,
    });
    await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "a",
        code: "KeyA",
        windowsVirtualKeyCode: 65,
        nativeVirtualKeyCode: 65,
    });
    await evaluate(`(() => {
        const button = [...document.querySelectorAll("button")]
            .find((candidate) => /start|play|audio|sound/i.test(candidate.textContent || ""));
        if (button) button.click();
        return Boolean(button);
    })()`);

    // ADR 0005 anchors Foxy to the host's cycle grid, and that grid only exists
    // once the transport is running. Headless Chromium does not start webdron's
    // transport (evaluating a pattern registers it, but the cyclist never
    // starts), so the lock below can only be asserted when a browser does start
    // it. Without a transport Foxy must fall back to its own origin instead of
    // pretending to be locked.

    await evaluate(`p1.play("x.o-", {dur: 1})`);

    // New players start at the next bar and the session only initialises once
    // audio is running, so poll for readiness and for the first scheduled
    // event rather than guessing a wait.
    let status = {ready: false};
    for (let attempt = 0; attempt < 40; attempt += 1) {
        status = await evaluate("foxy.status()");
        if (status?.running && status.players[0]?.eventsPlayed > 0) break;
        await sleep(250);
    }

    assert(status.running, "session is not running");
    assert(status.ready === true, "status() does not report ready after init");
    assert(status.players.length === 1, `expected 1 player, got ${status.players.length}`);
    assert(status.players[0].name === "p1", "unexpected player name");
    assert(status.players[0].playing, "player did not start");

    // The re-lock surface: the policies are settable live, and a session that
    // has not moved its grid says so.
    const relockSurface = await evaluate(`({
        setRelock: typeof foxy.setRelock,
        voiceRelock: typeof foxy("p1").setRelock,
        relock: foxy.status().relock,
    })`);
    assert(relockSurface.setRelock === "function", "foxy.setRelock is missing");
    assert(relockSurface.voiceRelock === "function", "foxy(name).setRelock is missing");
    assert(relockSurface.relock === null, `a fresh session reports a re-lock: ${JSON.stringify(relockSurface)}`);

    const audio = await evaluate("foxy.audioStatus()");
    assert(audio, "foxy.audioStatus() is empty; the plugin did not bind an AudioContext");
    assert(audio.state === "running", `AudioContext is ${audio.state}, not running`);
    assert(
        Number.isInteger(audio.orbit) && audio.orbit >= 0,
        `Foxy did not route a superdough orbit (got ${audio.orbit})`,
    );

    // Headless Chromium may report a running context whose clock never
    // advances when no audio device exists. When it does advance, the player
    // must have emitted events; otherwise the audible check is left to a human.
    const schedulingVerified = status.players[0].eventsPlayed > 0;

    const reeval = await evaluate(`(() => {
        const before = foxy.session().players.size;
        p1.play("o.o.", {dur: 1});
        return {
            before,
            after: foxy.session().players.size,
            sameFacade: foxy("p1") === foxy("p1"),
        };
    })()`);
    assert(reeval.before === 1 && reeval.after === 1, "re-evaluation duplicated the player");
    assert(reeval.sameFacade, "foxy(name) is not memoized");
    const samePlayer = await evaluate(
        'foxy.player("p1") === foxy.session().player("p1")',
    );
    assert(samePlayer, "foxy.player(name) does not return the session player");

    // The helper form must accept options without losing the default "play"
    // synth (the old facade treated the play string as a synth name).
    await evaluate(`foxy.play("p1", "x.o-", {dur: 1/2})`);
    await sleep(100);
    const helperSynth = await evaluate(
        "foxy.status().players.find((player) => player.name === 'p1')?.synth",
    );
    assert(helperSynth === "play", `foxy.play lost the default synth: ${helperSynth}`);

    // The editor's per-voice globals must forward the whole voice API, not
    // only play/stop: a performer reaches for p1.setQuantise("bar") to make a
    // voice wait for the bar.
    const voiceApi = await evaluate(`(() => {
        const names = ["play", "stop", "reset", "hush", "setQuantise"];
        const missing = names.filter((name) => typeof p1[name] !== "function");
        const missingOnProxy = names.filter((name) => typeof foxy("p1")[name] !== "function");
        return {missing, missingOnProxy};
    })()`);
    assert(
        voiceApi.missing.length === 0,
        `p1 does not forward the voice API: ${JSON.stringify(voiceApi.missing)}`,
    );
    assert(
        voiceApi.missingOnProxy.length === 0,
        `foxy(name) does not forward the voice API: ${JSON.stringify(voiceApi.missingOnProxy)}`,
    );
    // The setting must reach the session's player, not just exist.
    const quantisePolicy = await evaluate(`(() => {
        p1.setQuantise("bar");
        const policy = foxy.session().player("p1").updateQuantise;
        p1.setQuantise("step");
        return policy;
    })()`);
    assert(
        quantisePolicy === "bar",
        `p1.setQuantise did not reach the player: ${quantisePolicy}`,
    );

    // The examples menu is the human test path: click a chip, press Ctrl+Enter.
    const foxyChips = await evaluate(
        `[...document.querySelectorAll(".chip")]
            .map((chip) => chip.textContent.trim())
            .filter((name) => name.startsWith("foxy"))`,
    );
    assert(
        foxyChips.length >= 3,
        `expected Foxy example chips, found ${JSON.stringify(foxyChips)}`,
    );
    // The teaching examples must be there: the characters, the grammar, the
    // update boundary, a time variable, the phase and the re-lock.
    for (const name of [
        "foxy characters",
        "foxy patterns",
        "foxy quantise",
        "foxy timevar",
        "foxy phase lock",
        "foxy relock",
    ]) {
        assert(
            foxyChips.some((chip) => chip === name || chip.startsWith(name)),
            `missing the "${name}" example chip: ${JSON.stringify(foxyChips)}`,
        );
    }
    // The editor's globals must reach the rest of Foxy's API, not only the
    // voices: a block that needs a time variable uses foxy.V.
    const apiReachable = await evaluate(
        `["V", "P", "TimeVar", "parsePlayString"].filter((name) => typeof foxy[name] !== "undefined").length`,
    );
    assert(apiReachable === 4, `foxy does not expose the Foxy API: ${apiReachable}/4`);

    // A pitched voice exercises the synth path (not just sample play strings).
    await evaluate(
        `p2.play("saw", [0, 0, 7, 5], {dur: 1/2, oct: 2, amp: 0.2, scale: "minor"})`,
    );
    await sleep(2500);
    const voices = await evaluate(
        "foxy.status().players.map((player) => [player.name, player.playing, player.eventsPlayed])",
    );
    const bass = voices.find(([name]) => name === "p2");
    assert(bass && bass[1], `pitched voice did not start: ${JSON.stringify(voices)}`);

    let tempo = null;
    const hasSetcps = await evaluate('typeof setcps === "function"');
    assert(hasSetcps, "webdron does not expose setcps(); cannot verify tempo sync");
    await evaluate("setcps(1)");
    await sleep(1200);
    tempo = await evaluate("foxy.status().bpm");
    assert(Math.abs(tempo - 240) < 1, `cps sync did not reach 240 bpm (got ${tempo})`);

    // ADR 0005: the Foxy clock is anchored to the host's cycle grid, so the
    // bar phase must match the transport's (a cycle is four beats).
    const phaseLock = await evaluate(`(() => {
        const transport = foxy.transportPosition();
        const clock = foxy.session()?.clock;
        if (!transport || !clock) return {error: "no transport or session"};
        const barBeats = clock.barLength();
        const hostBeat = ((transport.phase * barBeats) % barBeats + barBeats) % barBeats;
        const foxyBeat = ((clock.now() % barBeats) + barBeats) % barBeats;
        const raw = Math.abs(foxyBeat - hostBeat);
        return {
            running: transport.running,
            foxyOrigin: clock.origin,
            hostOrigin: transport.origin,
            // A bar apart is the same instant musically.
            phaseDeltaBeats: Math.min(raw, barBeats - raw),
        };
    })()`);
    assert(typeof phaseLock.running === "boolean", `bad transport state: ${JSON.stringify(phaseLock)}`);
    // The plugin reports the decision it actually took, so the fallback branch
    // asserts something real instead of inferring it from the host's state.
    const lockReport = await evaluate("foxy.phaseLock ?? null");
    assert(
        lockReport && typeof lockReport.locked === "boolean",
        `the plugin does not report its phase-lock decision: ${JSON.stringify(lockReport)}`,
    );
    assert(
        lockReport.locked ? Number.isFinite(lockReport.originAtLock) : lockReport.originAtLock === null,
        `the lock report is inconsistent: ${JSON.stringify(lockReport)}`,
    );
    phaseLock.locked = lockReport.locked;
    phaseLock.lockHostRunning = lockReport.hostRunning;
    if (lockReport.locked) {
        // Phase only: `transportPosition().origin` is cycle 0 *at the current
        // cps* and the smoke has already called setcps(1), so the host origin
        // legitimately differs from the origin Foxy locked to. The phase is
        // tempo-invariant, which is what the lock promises.
        assert(
            phaseLock.phaseDeltaBeats < 0.1,
            `Foxy and the host disagree about the bar phase: ${JSON.stringify(phaseLock)}`,
        );
        phaseLock.verified = "locked";
    } else {
        phaseLock.verified = lockReport.hostRunning
            ? "skipped (transport was running but its origin was unusable)"
            : "fallback (no running transport when the session was created)";
    }

    // The rest of this file calls Foxy through Runtime.evaluate, which skips
    // webdron's compiler. A user's code goes through it, and it rewrites
    // double-quoted strings into mini-notation unless the host says otherwise
    // — that is how `p1.play("x.o-x.o-")` once reached Foxy as a Pattern.
    // Run the real path: load an example chip and evaluate it with Ctrl+Shift+Enter.
    await evaluate(`foxy.hush()`);
    await sleep(500);
    // The chip inserts the example into the editor's CodeMirror instance. The
    // chip's handler needs `editor.cm`, which is set when the editor mounts —
    // on a cold start that is after the first paint, so a single early click
    // inserts nothing and the document stays empty. Click until the example
    // shows up in a pane.
    const chipFound = await evaluate(
        `(() => {
            const chip = [...document.querySelectorAll(".chip")]
                .find((candidate) => candidate.textContent.trim() === "foxy drums");
            if (!chip) return false;
            chip.click();
            return true;
        })()`,
    );
    assert(chipFound, "the foxy drums example chip was not found");
    let exampleText = "";
    for (let attempt = 0; attempt < 40; attempt += 1) {
        if (attempt > 0) {
            await evaluate(
                `(() => {
                    const chip = [...document.querySelectorAll(".chip")]
                        .find((candidate) => candidate.textContent.trim() === "foxy drums");
                    chip?.click();
                    return true;
                })()`,
            );
        }
        await sleep(250);
        exampleText = await evaluate(
            `[...document.querySelectorAll(".cm-content")]
                .map((pane) => pane.innerText || "")
                .find((text) => text.includes("p1.play")) || ""`,
        );
        if (exampleText.includes("p1.play")) break;
    }
    assert(
        exampleText.includes("p1.play"),
        `the example did not reach the editor (got ${JSON.stringify(exampleText.slice(0, 120))})`,
    );
    await evaluate(
        `[...document.querySelectorAll(".cm-content")]
            .find((pane) => (pane.innerText || "").includes("p1.play"))
            ?.focus()`,
    );
    await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
        nativeVirtualKeyCode: 13,
        modifiers: 10, // Ctrl + Shift: evaluate the whole document
    });
    await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "Enter",
        code: "Enter",
        windowsVirtualKeyCode: 13,
        nativeVirtualKeyCode: 13,
        modifiers: 10,
    });
    await sleep(2500);
    const compiled = await evaluate(
        "foxy.status().players.map((player) => [player.name, player.playing, player.eventsPlayed])",
    );
    assert(
        compiled.length > 0 && compiled.every(([, playing, played]) => playing && played > 0),
        `an evaluated example did not play through the compiler: ${JSON.stringify(compiled)}`,
    );

    // These facade methods also take voice-name strings. Evaluate them through
    // the editor/compiler path (not Runtime.evaluate) so a missing
    // registerPlainStringCall is caught before it keys a player as
    // "[object Object]" or makes only() hush everyone.
    await evaluate(`window.webdronSetCode('foxy.player("p1")')`);
    await sleep(250);
    const compiledNames = await evaluate(
        "foxy.status().players.map((player) => player.name).sort()",
    );
    assert(
        !compiledNames.includes("[object Object]"),
        `compiled foxy.player string became a player key: ${JSON.stringify(compiledNames)}`,
    );

    await evaluate(`window.webdronSetCode('foxy.only("p1")')`);
    await sleep(250);
    const onlyStatus = await evaluate(
        "Object.fromEntries(foxy.status().players.map((player) => [player.name, player.playing]))",
    );
    assert(
        onlyStatus.p1 === true && onlyStatus.p2 === false,
        `compiled foxy.only kept the wrong voices: ${JSON.stringify(onlyStatus)}`,
    );

    await evaluate(`window.webdronSetCode('foxy.stop("p1")')`);
    await sleep(250);
    const stoppedStatus = await evaluate(
        "Object.fromEntries(foxy.status().players.map((player) => [player.name, player.playing]))",
    );
    assert(
        stoppedStatus.p1 === false,
        `compiled foxy.stop did not stop p1: ${JSON.stringify(stoppedStatus)}`,
    );

    // Ctrl+. is webdron's stop-all, the same key FoxDot and Strudel use. It
    // must silence Foxy voices, not only the editor's patterns.
    await evaluate(`p1.play("x.o-", {dur: 1, quantise: false})`);
    await sleep(300);
    const beforeStop = await evaluate(
        "Object.fromEntries(foxy.status().players.map((player) => [player.name, player.playing]))",
    );
    assert(
        beforeStop.p1 === true,
        `p1 is not playing before the Ctrl+. test: ${JSON.stringify(beforeStop)}`,
    );
    await evaluate(
        `[...document.querySelectorAll(".cm-content")].find((pane) => pane.isContentEditable)?.focus()`,
    );
    for (const type of ["keyDown", "keyUp"]) {
        await send("Input.dispatchKeyEvent", {
            type,
            key: ".",
            code: "Period",
            windowsVirtualKeyCode: 190,
            nativeVirtualKeyCode: 190,
            modifiers: 2, // Ctrl
        });
    }
    await sleep(400);
    const afterStop = await evaluate(
        "foxy.status().players.map((player) => [player.name, player.playing])",
    );
    assert(
        afterStop.every(([, playing]) => playing === false),
        `Ctrl+. did not silence Foxy: ${JSON.stringify(afterStop)}`,
    );
    console.log("Ctrl+. silenced Foxy:", JSON.stringify(afterStop));

    assert(foxyErrors.length === 0, `[foxy] errors: ${foxyErrors.join("; ")}`);

    // A bad facade call must reach the session error channel, not disappear.
    // This is the last check that inspects `foxyErrors`, because it is expected
    // to add one console error after the assertion above.
    await evaluate(`foxy.play("p1", 123)`);
    await sleep(100);
    const lastError = await evaluate("foxy.status().lastError");
    assert(
        lastError && /non-empty synth name or play string/.test(lastError.message),
        `facade error did not reach status().lastError: ${JSON.stringify(lastError)}`,
    );
    assert(lastError.player === "p1", `facade error lost the player key: ${JSON.stringify(lastError)}`);

    // ── The phase lock, with the host transport actually running ──
    // The Foxy voice exists before the transport does — the case the owner
    // found by ear. Loading a webdron pattern and evaluating it starts the
    // transport; only then does the host have a grid to lock to.
    await evaluate(`p1.play("x...x...x...x...", {dur: 1/4})`);
    await sleep(500);
    await evaluate(`window.webdronSetCode('d1: sd(s("bd ~ ~ ~")).out()')`);
    await sleep(1500);

    const phaseProbe = `(() => {
        const transport = foxy.transportPosition();
        const clock = foxy.session()?.clock;
        const audio = foxy.audioStatus();
        if (!transport || !clock || !audio) return {error: "no transport or session"};
        // The host's grid in Foxy's terms: the host's placement origin and its
        // rate in beats per second.
        const reference = transport.cps * 4 * (audio.currentTime - transport.origin);
        const bar = clock.barLength();
        const raw = ((clock.now() - reference) % bar + bar) % bar;
        return {
            running: transport.running === true,
            locked: foxy.phaseLock?.locked === true,
            relocked: foxy.status().relock,
            deltaBeats: Math.min(raw, bar - raw),
            foxyBeat: Number(clock.now().toFixed(3)),
            foxyOrigin: Number(clock.origin.toFixed(3)),
            foxyBpm: Number(clock.bpm.toFixed(2)),
            hostOrigin: Number((transport.origin ?? NaN).toFixed(3)),
            hostCps: transport.cps,
            reference: Number(reference.toFixed(3)),
            audioTime: Number(audio.currentTime.toFixed(3)),
        };
    })()`;

    const lock = await evaluate(phaseProbe);
    assert(lock.running === true, `the host transport did not start: ${JSON.stringify(lock)}`);
    assert(lock.locked === true, `Foxy did not lock to the host grid: ${JSON.stringify(lock)}`);
    assert(lock.relocked, `the re-lock was not reported: ${JSON.stringify(lock)}`);
    assert(
        lock.deltaBeats < 0.1,
        `the grids are not aligned after the transport started: ${JSON.stringify(lock)}\n` +
            `      console: ${JSON.stringify(consoleLines.slice(-12))}`,
    );

    // A tempo change moves the host's grid. Foxy must follow it: the re-lock
    // used to copy the host's origin, which is a hundred seconds off after a
    // cps change — the owner heard that as a Foxy bar at a multiple of the
    // editor's cycle.
    await evaluate("setcps(2)");
    await sleep(1500);
    const afterTempo = await evaluate(phaseProbe);
    assert(
        afterTempo.deltaBeats < 0.1,
        `a tempo change broke the alignment: ${JSON.stringify(afterTempo)}`,
    );
    console.log("phase lock:", JSON.stringify({lock, afterTempo}));

    // The examples must actually run: they are a step-by-step demonstration,
    // and an example that does not work is worse than none. Each one is
    // loaded from its chip and evaluated through the real editor path.
    const runExample = async (name) => {
        // Start from an empty document: the chip *inserts* the example, so
        // whatever was in the editor before would be evaluated with it.
        await evaluate(`window.webdronSetCode("")`);
        await sleep(300);
        const found = await evaluate(`(() => {
            const chip = [...document.querySelectorAll(".chip")]
                .find((candidate) => candidate.textContent.trim() === ${JSON.stringify(name)});
            if (!chip) return false;
            chip.click();
            return true;
        })()`);
        assert(found, `the "${name}" example chip was not found`);
        await sleep(600);
        await evaluate(
            `[...document.querySelectorAll(".cm-content")]
                .find((pane) => (pane.innerText || "").length > 0)?.focus()`,
        );
        for (const type of ["keyDown", "keyUp"]) {
            await send("Input.dispatchKeyEvent", {
                type,
                key: "Enter",
                code: "Enter",
                windowsVirtualKeyCode: 13,
                nativeVirtualKeyCode: 13,
                modifiers: 10, // Ctrl + Shift: evaluate the whole document
            });
        }
        await sleep(2500);
    };

    // The session keeps its last error, so an example is blamed only when it
    // changes it: the error that is already there came from an earlier one.
    const readError = () => evaluate("foxy.session()?.status().lastError?.message ?? null");
    let previousError = await readError();

    await runExample("foxy relock");
    const relockState = await evaluate(`(() => {
        const session = foxy.session();
        const player = session?.player("p1");
        return {
            transport: foxy.transportPosition()?.running === true,
            policy: player?.relock ?? null,
            playing: player?.playing === true,
        };
    })()`);
    assert(relockState.transport === true, `the example did not start the transport: ${JSON.stringify(relockState)}`);
    assert(relockState.policy?.small === "join", `the example did not set the policy: ${JSON.stringify(relockState)}`);
    assert(relockState.playing === true, `the example did not play the voice: ${JSON.stringify(relockState)}`);
    const relockError = await readError();
    assert(
        relockError === previousError,
        `the "foxy relock" example left an error behind: ${relockError}\n` +
            `      console: ${JSON.stringify(consoleLines.slice(-8))}`,
    );
    previousError = relockError;

    // Every Foxy example must run. One of them had a line that did not exist
    // (`foxy.setQuantise`), and only running them found it.
    let previousConsoleErrors = consoleErrors.length;
    for (const name of foxyChips) {
        consoleLines.length = 0;
        await runExample(name);
        const error = await readError();
        if (error !== previousError) {
            previousError = error;
            assert(error === null, `the "${name}" example left an error behind: ${error}`);
        }
        // A line the editor refuses never reaches Foxy: it is a console error.
        const fresh = consoleErrors.slice(previousConsoleErrors);
        previousConsoleErrors = consoleErrors.length;
        assert(
            fresh.length === 0,
            `the "${name}" example printed an error: ${JSON.stringify(fresh.slice(0, 2))}`,
        );
    }

    // The page exceptions are checked last: the examples run after the other
    // checks, and an exception during one of them must fail the run too.
    assert(exceptions.length === 0, `page exceptions: ${exceptions.join("; ")}`);

    console.log(
        JSON.stringify(
            {
                url: URL_TO_TEST,
                players: status.players.length,
                reeval,
                examples: foxyChips,
                voices,
                audio,
                schedulingVerified,
                phaseLock,
                bpm: tempo ?? status.bpm,
                compiled,
                lastError,
                exceptions: exceptions.length,
            },
            null,
            2,
        ),
    );

    if (!schedulingVerified) {
        console.warn(
            "NOTE: headless Chromium's audio clock stalled, so audible scheduling was not verified.\n" +
                "      Play a Foxy example in the webdron editor with sound on to check the last mile.",
        );
    }
}

try {
    await run();
    console.log("PASS: webdron Foxy live-coding wiring");
} catch (error) {
    console.error("FAIL:", error?.message ?? error);
    process.exitCode = 1;
} finally {
    ws?.close();
    killChrome();
    // Every run used to leave its Chromium profile behind in /tmp (~2 MB per
    // run, and 97 of them had accumulated). Chromium has just been killed, so
    // a few retries are enough for the file handles to drop.
    await rm(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 100}).catch(() => {});
}
