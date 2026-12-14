/**
 * A FoxDot-style player.
 *
 * `p1.play("pads", [0, 2, 4], {dur: 0.5})` replaces `p1 >> pads([0,2,4], dur=0.5)`.
 * The player owns the pattern cursor and emits plain event objects to a sink.
 * It never touches WebAudio or the network.
 *
 * A player can be started and then updated in place. Updating a playing player
 * keeps its timing (`nextBeat`) and keeps the pattern cursor where it is, so a
 * re-evaluation continues the pattern instead of restarting it — the same
 * behaviour as FoxDot, whose cursor is an absolute step counter. Only an update
 * quantised to an aligned boundary (`bar`, `beat`, `true`, a beat number)
 * restarts the cursor at step 0.
 */

import {GeneratorPattern, Pattern, PGroup, asPattern} from "./patterns/pattern.js";
import {parsePlayString, SampleRef, SubSequence} from "./patterns/playstring.js";
import {Scale, midi, midiToFreq, rootToMidi} from "./scale.js";
import {getDefaultClock} from "./clock.js";
import {isPlainObject} from "./internal.js";
import {TimeVar} from "./timevar.js";

const EPSILON = 1e-9;

function isPattern(value) {
    return value instanceof Pattern || value instanceof GeneratorPattern;
}

/**
 * An aligned quantisation swaps the pattern on a boundary, from its first
 * step. A step-quantised update continues the pattern where it is. `true` is
 * the same as "bar" (`_quantiseBeat`).
 */
function isAlignedQuantise(quantise) {
    if (quantise === true) return true;
    if (quantise === "bar" || quantise === "beat") return true;
    return typeof quantise === "number" && Number.isFinite(quantise);
}

/** Validate a quantisation policy. The accepted set is `_quantiseBeat`'s. */
function assertQuantise(policy) {
    if (policy === true || policy === false) return policy;
    if (policy === "now" || policy === "step" || policy === "beat" || policy === "bar") {
        return policy;
    }
    if (typeof policy === "number" && Number.isFinite(policy)) return policy;
    throw new TypeError(
        `quantise must be "now"|"step"|"beat"|"bar"|true|false|<beat>, got ${JSON.stringify(policy)}`,
    );
}

function resolve(value, step, beat) {
    if (value instanceof TimeVar) return value.now(beat);
    // A PGroup is already the whole simultaneity; indexing it would drop notes.
    if (value instanceof PGroup) return value;
    if (isPattern(value)) {
        const picked = value.getitem(step);
        return picked instanceof TimeVar ? picked.now(beat) : picked;
    }
    return value;
}

function asOption(value, {arrayAsPattern = true} = {}) {
    if (value instanceof Pattern || value instanceof TimeVar) return value;
    if (Array.isArray(value) && arrayAsPattern) return new Pattern(value);
    return value;
}

function asDefaultDuration(synth) {
    return synth === "play" ? 0.5 : 1;
}

function asDefaultSustain(synth) {
    return synth === "play" ? 0.5 : 1;
}

const CORE_OPTIONS = new Set([
    "dur",
    "sus",
    "amp",
    "oct",
    "root",
    "scale",
    "rate",
    "pan",
    "sample",
    "delay",
]);

/**
 * The options that are policies rather than sound.
 *
 * `quantise` says where *this* update is heard; `update-quantise` is the
 * sticky policy for later ones. The `relock-*` options are the voice's
 * re-lock policy: when it joins a new grid, whether it keeps its place in
 * the pattern, and what a sub-bar correction does (ADR 0006).
 */
const POLICY_OPTIONS = new Set([
    "quantise",
    "update-quantise",
    "relock",
    "relock-small",
    "relock-when",
    "relock-phase",
]);

/** Turn a play() call into a definition that can be installed now or staged. */
function buildDefinition(synth, value, options) {
    const parsedOptions = {};
    for (const [key, option] of Object.entries(options)) {
        // These are policies, not sound options: they are read by the player
        // and never reach the sink.
        if (POLICY_OPTIONS.has(key)) continue;
        parsedOptions[key] = asOption(option, {arrayAsPattern: key !== "scale"});
    }
    return {
        synth,
        value: synth === "play" && typeof value === "string" ? parsePlayString(value) : asPattern(value),
        options: parsedOptions,
    };
}

export class Player {
    constructor(
        name = "p1",
        {clock = getDefaultClock(), scheduler = null, defaultQuantise, updateQuantise} = {},
    ) {
        this.name = String(name);
        this.clock = clock;
        this.scheduler = scheduler;
        this.synth = null;
        this.value = null;
        this.options = {};
        this.step = 0;
        this.nextBeat = 0;
        this.playing = false;
        this.stopping = false;
        this.eventsPlayed = 0;
        // This player's own re-lock policy (when it joins a new grid, what it
        // plays when it joins). Null means the session default applies.
        this.relock = null;
        this.pending = null;
        this.errored = null;
        // Raw players keep the historical "start now" default. A session sets
        // these to "bar"/"step" for FoxDot-style live behaviour.
        this.defaultQuantise = defaultQuantise;
        this.updateQuantise = updateQuantise;
        if (scheduler) scheduler.add(this);
    }

    /**
     * Choose when a re-evaluation of this player is heard.
     *
     * - `"step"` (the default, and FoxDot's behaviour): the new pattern is
     *   heard at the next step, mid-bar if the step is mid-bar.
     * - `"bar"`, `"beat"` or a beat number: the new pattern is heard on that
     *   boundary, and restarts from the first step of the pattern.
     * - `"now"` / `false`: as soon as possible.
     *
     * The setting is sticky: it applies to every later re-evaluation of this
     * player until it is changed again.
     */
    setQuantise(policy) {
        this.updateQuantise = assertQuantise(policy);
        return this;
    }

    /**
     * The duration of the step this player would emit next, in beats.
     *
     * A step that is later than its own length has overlapped the step after
     * it, so it is dropped rather than played late. The scheduler judges that
     * per step, from the duration it has already resolved, so this method is
     * only for callers that need the length of the next step.
     */
    currentStepDuration() {
        return this._duration(this.step, this.nextBeat);
    }

    /**
     * Move this player onto a new grid.
     *
     * `target` is the beat the next step should land on. `null` means the
     * player keeps its beat number: when the clock's origin moves, the beat
     * numbers stay and the audio time moves with the grid (ADR 0006) — that is
     * the small correction.
     *
     * A staged update carries an absolute beat too, so it moves with the
     * player.
     */
    /**
     * This player's re-lock policy, merged into the given one.
     *
     * `when`: "bar" | "step" | "now" — when the voice joins a new grid.
     * `phase`: "preserve" | "restart" — whether it keeps its place in the
     * pattern or starts it again.
     * `small`: "shift" | "join" — what a sub-bar correction does.
     */
    setRelock(policy) {
        this.relock = {...(this.relock ?? {}), ...(policy ?? {})};
        return this.relock;
    }

    rebase({target = null, restart = false} = {}) {
        if (target === null) return this;
        const delta = target - this.nextBeat;
        this.nextBeat = target;
        if (restart) this.step = 0;
        if (this.pending) this.pending.atBeat += delta;
        return this;
    }

    /**
     * Start or update this player.
     *
     * A stopped player starts at the quantise boundary (default: now for a raw
     * player, next bar inside a session). A playing player is updated in place:
     * its timing is preserved and the pattern cursor continues, so the new
     * pattern is indexed by the absolute step counter, as in FoxDot. Only an
     * update quantised to an aligned boundary restarts the cursor at step 0.
     *
     * @param {string} synth  synth/sample-player name, e.g. "pads" or "play"
     * @param {*} value       number, array, Pattern, PGroup, or play string
     * @param {object} options dur/sus/amp/oct/root/scale/rate/pan/sample/delay,
     *                         plus the policy options `quantise` (where this
     *                         update is heard), `update-quantise` (the sticky
     *                         policy for later ones) and `relock-small`,
     *                         `relock-when`, `relock-phase` (the voice's
     *                         re-lock policy),
     *                         plus `quantise`: "now"|"step"|"beat"|"bar"|<beat>
     */
    play(synth, value = 0, options = {}) {
        if (typeof synth !== "string" || synth.length === 0) {
            throw new TypeError("Player.play() needs a non-empty synth name");
        }
        if (isPlainObject(value)) {
            throw new TypeError(
                `Player.play(synth, value, options) received an options object as the pattern. ` +
                    `Pass the pattern as the second argument, or use session.voice(name).play(pattern, options) for drums.`,
            );
        }
        // The policy options are read here, like `quantise`: they are merged
        // into the voice's own and never reach the sink.
        if (options["update-quantise"] !== undefined) {
            this.setQuantise(options["update-quantise"]);
        }
        // The re-lock policy, written either flat (`relock-small`) or nested
        // (`relock: {small}`). Both are policies; neither reaches the sink.
        if (options["relock-small"] !== undefined) this.setRelock({small: options["relock-small"]});
        if (options["relock-when"] !== undefined) this.setRelock({when: options["relock-when"]});
        if (options["relock-phase"] !== undefined) this.setRelock({phase: options["relock-phase"]});
        if (options.relock !== undefined && typeof options.relock === "object") {
            this.setRelock(options.relock);
        }
        const definition = buildDefinition(synth, value, options);
        const quantise =
            options.quantise !== undefined
                ? options.quantise
                : this.playing
                  ? this.updateQuantise
                  : this.defaultQuantise;

        if (!this.playing) {
            const at = this._quantiseBeat(quantise, true);
            this._install(definition);
            this.step = 0;
            this.nextBeat = Math.max(at, this.clock.now());
            this.playing = true;
            this.stopping = false;
            this.pending = null;
            this.errored = null;
            this.eventsPlayed = 0;
            if (this.scheduler && !this.scheduler.players.has(this)) this.scheduler.add(this);
            return this;
        }

        // An update cancels a pending graceful stop: the performer redefined the
        // voice, which means it should keep playing.
        this.stopping = false;
        const at = this._quantiseBeat(quantise, false);
        const restart = isAlignedQuantise(quantise);
        if (at <= this.nextBeat + EPSILON) {
            this._install(definition);
            // The cursor only restarts for an aligned swap. A step-quantised
            // update continues the pattern, like FoxDot's absolute counter.
            if (restart) this.step = 0;
            this.pending = null;
        } else {
            this.pending = {...definition, atBeat: at, restart};
        }
        return this;
    }

    _install(definition) {
        this.synth = definition.synth;
        this.value = definition.value;
        this.options = definition.options;
    }

    _quantiseBeat(quantise, starting) {
        const policy = quantise ?? (starting ? "now" : "step");
        if (policy === false || policy === "now") return -Infinity;
        if (typeof policy === "number" && Number.isFinite(policy)) return policy;
        if (policy === "bar" || policy === true) return this.clock.nextBar();
        if (policy === "beat") return this.clock.nextAt(1);
        if (policy === "step") return starting ? Math.max(this.nextBeat, this.clock.now()) : this.nextBeat;
        throw new TypeError("quantise must be 'now', 'step', 'beat', 'bar', false, or a beat number");
    }

    /**
     * Stop before the next step is emitted. A graceful stop cancels any staged
     * update: "stop" must not be silently overridden by an earlier edit.
     */
    stop() {
        if (!this.playing) return this;
        this.stopping = true;
        this.pending = null;
        return this;
    }

    /**
     * Stop scheduling after an error without erasing the definition or timing.
     * The session uses this so `status()` still shows what the voice was, while
     * the player is removed from the scheduler.
     */
    quarantine(error) {
        this.playing = false;
        this.stopping = false;
        this.pending = null;
        this.errored = error ?? this.errored;
        return this;
    }

    reset() {
        this.synth = null;
        this.value = null;
        this.options = {};
        this.step = 0;
        this.nextBeat = this.clock.now();
        this.playing = false;
        this.stopping = false;
        this.pending = null;
        this.errored = null;
        this.eventsPlayed = 0;
        return this;
    }

    /** Silence now, cancelling any staged update. */
    hush() {
        return this.reset();
    }

    _option(name, step, beat, fallback) {
        const value = this.options[name];
        if (value === undefined || value === null) return fallback;
        const resolved = resolve(value, step, beat);
        return resolved === undefined || resolved === null ? fallback : resolved;
    }

    _duration(step, beat) {
        const fallback = asDefaultDuration(this.synth);
        const value = Number(this._option("dur", step, beat, fallback));
        return Number.isFinite(value) && value > 0 ? value : fallback;
    }

    _scale(step, beat) {
        const value = this._option("scale", step, beat, Scale.default);
        return Scale.get(value).values();
    }

    _root(step, beat) {
        const value = this._option("root", step, beat, 0);
        return typeof value === "string" ? rootToMidi(value) : Number(value) || 0;
    }

    /**
     * @param {number} beat The beat of the event.
     * @param {number} step The pattern step of the event.
     * @param {number} [dur] The already-resolved duration. Pass it when the
     *   caller has resolved it, so a generator duration is drawn once per step
     *   instead of once per use.
     */
    _baseEvent(beat, step, dur = undefined) {
        const duration = dur === undefined ? this._duration(step, beat) : dur;
        const sus = Number(this._option("sus", step, beat, asDefaultSustain(this.synth)));
        const scale = this._scale(step, beat);
        const root = this._root(step, beat);
        const oct = Number(this._option("oct", step, beat, 5));
        const delay = Number(this._option("delay", step, beat, 0)) || 0;
        const event = {
            player: this.name,
            synth: this.synth,
            beat,
            seconds: this.clock.beatsToSeconds(beat),
            dur: duration,
            sus: Number.isFinite(sus) && sus > 0 ? sus : asDefaultSustain(this.synth),
            amp: Number(this._option("amp", step, beat, 1)),
            degree: 0,
            oct,
            root,
            scale,
            midinote: null,
            freq: null,
            rate: Number(this._option("rate", step, beat, 1)),
            pan: Number(this._option("pan", step, beat, 0)),
            sample: Number(this._option("sample", step, beat, 0)) || 0,
            delay,
            step,
        };
        // Effects and other backend options are passed through, resolved per
        // event, so a sink can interpret `room`, `verb`, `lpf`, and friends.
        for (const [key, value] of Object.entries(this.options)) {
            if (CORE_OPTIONS.has(key)) continue;
            event[key] = resolve(value, step, beat);
        }
        return event;
    }

    _withPitch(event, degree) {
        if (this.synth === "play") {
            event.degree = degree;
            event.midinote = null;
            event.freq = null;
            return event;
        }
        event.degree = degree;
        if (typeof degree === "number" && Number.isFinite(degree)) {
            event.midinote = midi(event.scale, event.oct, degree, event.root);
            event.freq = midiToFreq(event.midinote);
        }
        return event;
    }

    _expand(value, template, beat, out) {
        // `.` is Foxy's silence step (FoxDot spells this as whitespace, which
        // remains accepted). It occupies a step but emits no sample event.
        // `-` is NOT a rest here: the sink decides what a character means, and
        // superdough's sample bank maps `-` to a closed hat.
        if (typeof value === "string" && (value === "." || value.trim() === "")) return;

        if (value instanceof SampleRef) {
            const event = {...template};
            event.sample = value.sample;
            out.push(this._withPitch(event, value.char));
            return;
        }

        if (value instanceof SubSequence) {
            // `[]` packs several hits into one step; spread them over `sus`.
            const parts = value.data;
            const span = template.sus / Math.max(1, parts.length);
            parts.forEach((part, index) => {
                const event = {...template};
                event.delay = template.delay + index * span;
                event.dur = span;
                event.sus = span;
                event.seconds = this.clock.beatsToSeconds(event.beat + event.delay);
                this._expand(part, event, beat, out);
            });
            return;
        }

        if (value instanceof PGroup) {
            for (const part of value.data) {
                if (part instanceof SampleRef) {
                    const event = {...template, sample: part.sample};
                    out.push(this._withPitch(event, part.char));
                } else if (part instanceof PGroup || part instanceof SubSequence) {
                    this._expand(part, {...template}, beat, out);
                } else if (part instanceof GeneratorPattern) {
                    this._expand(part.getitem(), {...template}, beat, out);
                } else {
                    out.push(this._withPitch({...template}, part));
                }
            }
            return;
        }

        if (value instanceof GeneratorPattern) {
            this._expand(value.getitem(), template, beat, out);
            return;
        }

        out.push(this._withPitch({...template}, value));
    }

    /**
     * Build the event(s) for one pattern step.
     *
     * @param {number} beat The beat of the step.
     * @param {number} step The pattern step.
     * @param {number} [dur] The already-resolved duration, so a generator
     *   duration is drawn once per step.
     */
    eventsFor(beat, step, dur = undefined) {
        const template = this._baseEvent(beat, step, dur);
        const value = resolve(this.value, step, beat);
        const out = [];
        this._expand(value, template, beat, out);
        return out;
    }

    /**
     * Emit every step whose beat is at or before `horizonBeat`.
     * Called by Scheduler. Steps older than `notBefore` are skipped so a late
     * scheduler never replays musical history. With `stepThreshold`, the
     * lateness of a step is judged against its own duration instead.
     */
    /**
     * Emit events until `horizonBeat`.
     *
     * @param {number} horizonBeat The last beat to schedule.
     * @param {(event: object) => void} sink Where the events go.
     * @param {number} [notBefore] Steps before this beat are history.
     * @param {(dur: number) => number} [stepThreshold] A per-step threshold:
     *   a step is skipped when it is later than the beat this returns. It
     *   lets a step be late by less than its own length, which is evaluated
     *   per step, with that step's own duration.
     */
    advanceUntil(horizonBeat, sink, notBefore = -Infinity, stepThreshold = null) {
        if (!this.playing) return this;
        if (this.stopping) {
            this.playing = false;
            this.stopping = false;
            this.pending = null;
            return this;
        }

        const applyPending = () => {
            if (!this.pending || this.nextBeat < this.pending.atBeat - EPSILON) return;
            const pending = this.pending;
            this.pending = null;
            this._install(pending);
            if (pending.restart) this.step = 0;
        };

        applyPending();

        // Steps older than the caller's threshold are history, whether this is
        // a fresh player or one resuming after a pause. Emitting them now
        // would schedule a burst of stale notes. With a per-step threshold the
        // lateness is judged against each step's own duration, so a step that
        // is later than its own length is dropped and the next one still
        // sounds.
        let guard = 0;
        while (this.playing && this.nextBeat <= horizonBeat + EPSILON) {
            applyPending();
            const dur = this._duration(this.step, this.nextBeat);
            const tooLate = stepThreshold
                ? this.nextBeat < stepThreshold(dur) - EPSILON
                : this.nextBeat < notBefore - EPSILON;
            if (tooLate) {
                this.nextBeat += dur;
                this.step += 1;
                guard += 1;
                if (guard > 100_000) throw new Error(`Player ${this.name} scheduled too many events`);
                continue;
            }
            const events = this.eventsFor(this.nextBeat, this.step, dur);
            for (const event of events) {
                sink(event);
                this.eventsPlayed += 1;
            }
            this.nextBeat += dur;
            this.step += 1;
            guard += 1;
            if (guard > 100_000) throw new Error(`Player ${this.name} scheduled too many events`);
        }
        return this;
    }
}

/** Create a named player and optionally attach it to a scheduler. */
export function player(name, options) {
    return new Player(name, options);
}
