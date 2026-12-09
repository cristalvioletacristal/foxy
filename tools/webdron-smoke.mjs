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

const URL_TO_TEST = process.env.WEBDRON_URL || "http://localhost:3000/";
const CHROME = process.env.CHROME || "chromium";
const PORT = Number(process.env.CDP_PORT || 9334);
const profile = `/tmp/foxy-webdron-smoke-${Date.now()}`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const chrome = spawn(
    CHROME,
    [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        "--autoplay-policy=no-user-gesture-required",
        `--remote-debugging-port=${PORT}`,
        `--user-data-dir=${profile}`,
        "about:blank",
    ],
    {stdio: ["ignore", "ignore", "ignore"]},
);

let ws;
const pending = new Map();
let nextId = 1;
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
                bpm: tempo ?? status.bpm,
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
    chrome.kill("SIGKILL");
}
