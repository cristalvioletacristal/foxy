/**
 * Time-varying values, modelled on FoxDot's TimeVar.
 *
 * A TimeVar picks a value from its sequence according to musical time:
 *
 *   const cutoff = V([200, 800], 4);   // 4 beats per value
 *   cutoff.now();                      // value at the current clock beat
 *
 * `linvar` and `expvar` interpolate toward the next value instead of jumping.
 */

import {Pattern, asPattern, mod} from "./patterns/pattern.js";
import {getDefaultClock} from "./clock.js";

function beatNow(clock) {
    return clock.now();
}

export class TimeVar {
    constructor(values, dur = undefined, {clock = getDefaultClock(), start = 0, bpm = null, seconds = false} = {}) {
        this.clock = clock;
        this.start = Number(start) || 0;
        this.bpm = bpm;
        this.seconds = Boolean(seconds);
        this.values = asPattern(values);
        this.dur = dur === undefined ? asPattern([clock.barLength()]) : asPattern(dur);
        this.nextTime = 0;
        this.prevTime = 0;
        this.nextIndex = 0;
        this.currentIndex = 0;
        this.proportion = 0;
        this.currentValue = undefined;
        this.nextValue = undefined;
        this.parent = null;
        this.fn = null;
    }

    getCurrentTime(beat) {
        if (this.seconds) return this.clock.timestamp - this.start;
        const now = beat === undefined || beat === null ? beatNow(this.clock) : Number(beat);
        const scaled = this.bpm === null ? now : now * (this.bpm / this.clock.bpm);
        return scaled - this.start;
    }

    getCurrentIndex(beat) {
        const time = this.getCurrentTime(beat);
        let guard = 0;
        while (time >= this.nextTime) {
            const nextDur = Number(this.dur.getitem(this.nextIndex));
            if (!(nextDur > 0) || !Number.isFinite(nextDur)) {
                throw new RangeError(`TimeVar durations must be positive and finite, got ${nextDur}`);
            }
            this.prevTime = this.nextTime;
            this.nextTime += nextDur;
            this.nextIndex += 1;
            guard += 1;
            if (guard > 1_000_000) throw new RangeError("TimeVar index did not converge");
            if (this.nextTime >= time) break;
        }
        const span = this.nextTime - this.prevTime;
        this.proportion = span === 0 ? 1 : (time - this.prevTime) / span;
        this.currentIndex = this.nextIndex - 1;
        return this.currentIndex;
    }

    /** Index of the value, relative to the raw value sequence. */
    current() {
        return this.getCurrentIndex();
    }

    now(beat) {
        const index = this.getCurrentIndex(beat);
        this.currentValue = this.values.getitem(index);
        return this.currentValue;
    }

    update(values, dur) {
        this.values = asPattern(values);
        if (dur !== undefined) this.dur = asPattern(dur);
        return this;
    }

    copy() {
        const copy = new this.constructor(this.values, this.dur, {
            clock: this.clock,
            start: this.start,
            bpm: this.bpm,
            seconds: this.seconds,
        });
        return copy;
    }

    add(other) {
        return this.op(other, (a, b) => a + b);
    }

    sub(other) {
        return this.op(other, (a, b) => a - b);
    }

    mul(other) {
        return this.op(other, (a, b) => a * b);
    }

    div(other) {
        return this.op(other, (a, b) => (b === 0 ? 0 : a / b));
    }

    floorDiv(other) {
        return this.op(other, (a, b) => (b === 0 ? 0 : Math.floor(a / b)));
    }

    mod(other) {
        return this.op(other, (a, b) => (b === 0 ? 0 : mod(a, b)));
    }

    pow(other) {
        return this.op(other, (a, b) => a ** b);
    }

    op(other, fn) {
        return new ChildTimeVar(this, other, fn);
    }

    toString() {
        return `TimeVar(${this.values}, ${this.dur})`;
    }
}

export class ChildTimeVar extends TimeVar {
    constructor(parent, other, fn) {
        super([0], 1, {clock: parent.clock});
        this.parent = parent;
        this.other = other;
        this.fn = fn;
    }

    now(beat) {
        const left = this.parent.now(beat);
        const right = this.other instanceof TimeVar ? this.other.now(beat) : this.other;
        this.currentValue = this.fn(left, right);
        return this.currentValue;
    }
}

export class linvar extends TimeVar {
    now(beat) {
        const index = this.getCurrentIndex(beat);
        const current = this.values.getitem(index);
        const next = this.values.getitem(index + 1);
        const p = this.proportion;
        return current * (1 - p) + next * p;
    }
}

export class expvar extends linvar {
    now(beat) {
        const index = this.getCurrentIndex(beat);
        const current = this.values.getitem(index);
        const next = this.values.getitem(index + 1);
        const p = this.proportion ** 2;
        return current * (1 - p) + next * p;
    }
}

export class sinvar extends linvar {
    now(beat) {
        const index = this.getCurrentIndex(beat);
        const current = this.values.getitem(index);
        const next = this.values.getitem(index + 1);
        const direction = current > next ? 1 : 0;
        const x = this.proportion * 90 + direction * 270;
        const p = Math.sin((x * Math.PI) / 180) + direction;
        return current * (1 - p) + next * p;
    }
}

const registry = new Map();

/** Create a TimeVar; also the registry for named vars. */
export function V(values, dur, options) {
    return new TimeVar(values, dur, options);
}

V.lin = (values, dur, options) => new linvar(values, dur, options);
V.exp = (values, dur, options) => new expvar(values, dur, options);
V.sin = (values, dur, options) => new sinvar(values, dur, options);
V.set = (name, variable) => {
    registry.set(name, variable);
    return variable;
};
V.get = (name) => {
    if (!registry.has(name)) throw new ReferenceError(`No TimeVar named ${JSON.stringify(name)}`);
    return registry.get(name);
};
V.has = (name) => registry.has(name);
V.delete = (name) => registry.delete(name);
V.clear = () => registry.clear();

export {Pattern};
