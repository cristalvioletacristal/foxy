/**
 * FoxDot-style patterns for JavaScript.
 *
 * The important FoxDot behaviours preserved here:
 * - a Pattern is an infinite, modular stream;
 * - a nested Pattern is *laced*: it consumes one value per outer cycle;
 * - a PGroup sits inside a Pattern as one simultaneous value (a chord);
 * - arithmetic laces by the LCM of the raw data lengths, not expanded lengths.
 *
 * JavaScript cannot overload operators, so arithmetic is method-based.
 */

const EMPTY = Symbol("EmptyItem");
export {EMPTY};

let playStringParser = null;

/** Registered by ./playstring.js to avoid an ESM cycle. */
export function setPlayStringParser(parser) {
    playStringParser = parser;
}

export function mod(n, m) {
    return ((n % m) + m) % m;
}

export function gcd(a, b) {
    a = Math.abs(a);
    b = Math.abs(b);
    while (b) [a, b] = [b, a % b];
    return a || 1;
}

export function lcm(a, b) {
    return Math.abs(a * b) / gcd(a, b);
}

export function modi(values, index) {
    const data = values instanceof Pattern ? values.data : values;
    return data[mod(index, data.length)];
}

function isLaced(value) {
    return value instanceof Pattern && !(value instanceof PGroup);
}

function convertNested(value) {
    if (value instanceof Pattern || value instanceof GeneratorPattern) return value;
    if (Array.isArray(value)) return new Pattern(value);
    if (typeof value === "string" && value.length > 1) {
        return playStringParser ? playStringParser(value) : new Pattern([...value]);
    }
    return value;
}

function normalizeData(data) {
    if (data === undefined) return [];
    if (data instanceof Pattern && !(data instanceof PGroup)) return data.data.slice();
    const seq = Array.isArray(data) ? data : [data];
    return seq.map(convertNested);
}

/**
 * A single value drawn at random each time it is accessed.
 * PRand is a generator, not a laced pattern. Seed it for tests.
 */
export class GeneratorPattern {
    constructor(data) {
        this.data = data instanceof Pattern ? data.data.slice() : [...data];
    }

    getitem() {
        throw new Error("GeneratorPattern subclasses must implement getitem()");
    }

    copy() {
        return new this.constructor(this.data);
    }

    get length() {
        return 1;
    }
}

export function makeRng(seed) {
    if (typeof seed === "function") return seed;
    if (seed === undefined || seed === null) return Math.random;
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export class PRand extends GeneratorPattern {
    constructor(data, {rng} = {}) {
        super(data);
        this.rng = makeRng(rng);
    }

    getitem() {
        return this.data[Math.floor(this.rng() * this.data.length)];
    }

    copy() {
        return new PRand(this.data, {rng: this.rng});
    }

    toString() {
        return `PRand(${this.data.map((v) => String(v)).join(", ")})`;
    }
}

export class Pattern {
    constructor(data) {
        this.data = normalizeData(data);
    }

    /** Raw data length; nested patterns count as one item. */
    get rawLength() {
        return this.data.length;
    }

    /** Expanded length, matching FoxDot's `len(Pattern)`. */
    get length() {
        let result = 1;
        let count = 0;
        for (const item of this.data) {
            if (item === EMPTY) continue;
            if (isLaced(item)) result = lcm(result, item.length);
            count += 1;
        }
        return result * count;
    }

    new(data) {
        return new this.constructor(data);
    }

    copy() {
        return this.new(this.data.slice());
    }

    getitem(key, getGenerator = false) {
        if (key instanceof Pattern) {
            return this.new(key.data.map((item) => this.getitem(item)));
        }
        if (Array.isArray(key)) {
            return this.new(key.map((item) => this.getitem(item)));
        }
        if (key === undefined || key === null) key = 0;
        if (this.data.length === 0) {
            throw new RangeError("Cannot index an empty Pattern");
        }
        const n = Math.trunc(Number(key));
        if (!Number.isFinite(n)) throw new TypeError(`Pattern index must be finite, got ${key}`);
        const index = mod(n, this.data.length);
        let value = this.data[index];
        if (isLaced(value)) {
            const cycle = Math.floor(n / this.data.length);
            value = value.getitem(cycle, getGenerator);
        } else if (value instanceof GeneratorPattern && !getGenerator) {
            const cycle = Math.floor(n / this.data.length);
            value = value.getitem(cycle);
        }
        return value;
    }

    at(index) {
        return this.getitem(index);
    }

    values(count = this.length) {
        const out = [];
        for (let i = 0; i < count; i += 1) out.push(this.getitem(i));
        return out;
    }

    getslice(start, stop, step = 1) {
        start = start ?? 0;
        stop = stop ?? this.length;
        step = step ?? 1;
        if (stop < start) stop += this.data.length;
        const out = [];
        for (let i = start; i < stop; i += step) out.push(this.getitem(i));
        return this.new(out);
    }

    slice(start, stop, step) {
        return this.getslice(start, stop, step);
    }

    [Symbol.iterator]() {
        const length = this.length;
        let index = 0;
        return {
            next: () => {
                if (index >= length) return {value: undefined, done: true};
                return {value: this.getitem(index++), done: false};
            },
        };
    }

    // Arithmetic ---------------------------------------------------------

    add(other) {
        return patternOp(this, other, (a, b) => a + b);
    }

    sub(other) {
        return patternOp(this, other, (a, b) => a - b);
    }

    mul(other) {
        return patternOp(this, other, (a, b) => a * b);
    }

    div(other) {
        return patternOp(this, other, (a, b) => (b === 0 ? 0 : a / b));
    }

    floorDiv(other) {
        return patternOp(this, other, (a, b) => (b === 0 ? 0 : Math.floor(a / b)));
    }

    mod(other) {
        return patternOp(this, other, (a, b) => (b === 0 ? 0 : mod(a, b)));
    }

    pow(other) {
        return patternOp(this, other, (a, b) => a ** b);
    }

    // Composition --------------------------------------------------------

    pipe(other) {
        const right = asPattern(other);
        return new Pattern(this.data.concat(right.data));
    }

    /** Alias used by tests and by users coming from FoxDot's `|`. */
    concat(other) {
        return this.pipe(other);
    }

    zip(other) {
        const right = asPattern(other);
        const size = lcm(this.length, right.length);
        const out = [];
        for (let i = 0; i < size; i += 1) {
            const a = this.getitem(i, true);
            const b = right.getitem(i, true);
            if (a instanceof PGroup && b instanceof PGroup) {
                out.push(new PGroup(a.data.concat(b.data)));
            } else if (a instanceof PGroup) {
                out.push(new PGroup(a.data.concat([b])));
            } else if (b instanceof PGroup) {
                out.push(new PGroup([a].concat(b.data)));
            } else {
                out.push(new PGroup([a, b]));
            }
        }
        return new Pattern(out);
    }

    // Transformations ----------------------------------------------------

    mirror() {
        const out = [];
        for (let i = this.data.length - 1; i >= 0; i -= 1) {
            const value = this.data[i];
            out.push(value && typeof value.mirror === "function" ? value.mirror() : value);
        }
        return this.new(out);
    }

    rotate(n = 1) {
        if (this.data.length === 0) return this.copy();
        const shift = mod(Math.trunc(n), this.data.length);
        return this.new(this.data.slice(shift).concat(this.data.slice(0, shift)));
    }

    palindrome(a = 0, b = undefined) {
        a = Math.trunc(a);
        if (a < 0) {
            b = a;
            a = 0;
        }
        return this.pipe(this.mirror().getslice(a, b));
    }

    stutter(n = 2) {
        const counts = asPattern(n);
        const size = Math.max(this.data.length, counts.data.length);
        const out = [];
        for (let i = 0; i < size; i += 1) {
            const times = Math.max(0, Math.trunc(counts.data[mod(i, counts.data.length)]));
            const value = this.data[mod(i, this.data.length)];
            for (let j = 0; j < times; j += 1) out.push(value);
        }
        return this.new(out);
    }

    every(n, method, ...args) {
        const repeated = this.loop(n - 1);
        if (typeof this[method] !== "function") {
            throw new TypeError(`Unknown Pattern method: ${method}`);
        }
        return repeated.pipe(this[method](...args));
    }

    loop(n, transform = null) {
        if (!Number.isInteger(n) || n <= 0) throw new RangeError("loop() needs a positive integer");
        // FoxDot aliases `new` and `values`, so without a transform the list
        // doubles each pass: loop(3) on two values yields eight values.
        let values = this.values();
        let out = values;
        for (let i = 0; i < n - 1; i += 1) {
            if (transform) values = values.map(transform);
            out = out.concat(values);
            if (!transform) values = out;
        }
        return this.new(out);
    }

    trim(size) {
        const out = [];
        for (let i = 0; i < Math.min(this.length, size); i += 1) out.push(this.getitem(i));
        return this.new(out);
    }

    shuffle(rng = Math.random, n = 1) {
        const random = makeRng(rng);
        let data = this.data.slice();
        const out = [];
        for (let i = 0; i < n; i += 1) {
            data = data.slice();
            for (let j = data.length - 1; j > 0; j -= 1) {
                const k = Math.floor(random() * (j + 1));
                [data[j], data[k]] = [data[k], data[j]];
            }
            out.push(...data);
        }
        return this.new(out);
    }

    replace(sub, repl) {
        const swap = (value) => {
            if (value instanceof Pattern) return value.replace(sub, repl);
            return value === sub ? repl : value;
        };
        return this.new(this.data.map(swap));
    }

    map(fn) {
        return this.new(this.data.map((value) => (value instanceof Pattern ? value.map(fn) : fn(value))));
    }

    asGroup() {
        return new PGroup(this.data.slice());
    }

    toString() {
        const style = this instanceof PGroup ? ["P(", ")"] : ["P[", "]"];
        return `${style[0]}${this.data.map((v) => String(v)).join(", ")}${style[1]}`;
    }
}

export class PGroup extends Pattern {
    constructor(data) {
        const seq = data instanceof Pattern ? data.data.slice() : Array.isArray(data) ? data.slice() : [data];
        // FoxDot converts lists inside a group into laced Patterns; nested
        // groups require an explicit PGroup/tuple.
        const nested = seq.map((value) => (Array.isArray(value) ? new Pattern(value) : value));

        // FoxDot turns a PGroup containing Patterns into a Pattern of PGroups.
        if (nested.some((value) => isLaced(value))) {
            const length = nested.reduce((acc, value) => (isLaced(value) ? lcm(acc, value.length) : acc), 1);
            const rows = [];
            for (let i = 0; i < length; i += 1) {
                rows.push(
                    new PGroup(nested.map((value) => (isLaced(value) ? value.getitem(i) : value))),
                );
            }
            return new Pattern(rows);
        }

        super(nested);
    }

    /** PGroup's expanded length is its raw length. */
    get length() {
        return this.data.length;
    }

    new(data) {
        return new PGroup(data);
    }
}

function asPattern(value) {
    if (value instanceof Pattern) return value;
    if (value instanceof GeneratorPattern) return new Pattern([value]);
    if (Array.isArray(value)) return new Pattern(value);
    return new Pattern([value]);
}

function patternOp(a, b, fn) {
    const aGroup = a instanceof PGroup;
    const bGroup = b instanceof PGroup;
    // Mixed PGroup/Pattern arithmetic is a Pattern whose items are groups.
    // FoxDot achieves this by converting the group to a one-item Pattern.
    if (aGroup && b instanceof Pattern) {
        return patternOp(new Pattern([a]), b, fn);
    }
    if (bGroup && a instanceof Pattern) {
        return patternOp(a, new Pattern([b]), fn);
    }
    const group = aGroup || bGroup;
    const Cls = group ? PGroup : Pattern;
    const left = a instanceof Pattern ? a : new Cls([a]);
    const right = b instanceof Pattern ? b : new Cls([b]);
    const size = lcm(left.data.length, right.data.length);
    const out = [];
    for (let i = 0; i < size; i += 1) {
        const x = left.data[i % left.data.length];
        const y = right.data[i % right.data.length];
        out.push(applyOp(x, y, fn));
    }
    return new Cls(out);
}

function applyOp(a, b, fn) {
    if (a instanceof Pattern || b instanceof Pattern) return patternOp(a, b, fn);
    return fn(a, b);
}

// Free-function forms, useful when you want prefix style.
export const add = (a, b) => patternOp(a, b, (x, y) => x + y);
export const sub = (a, b) => patternOp(a, b, (x, y) => x - y);
export const mul = (a, b) => patternOp(a, b, (x, y) => x * y);
export const div = (a, b) => patternOp(a, b, (x, y) => (y === 0 ? 0 : x / y));
export const floorDiv = (a, b) => patternOp(a, b, (x, y) => (y === 0 ? 0 : Math.floor(x / y)));
export const pow = (a, b) => patternOp(a, b, (x, y) => x ** y);
export const pipe = (a, b) => asPattern(a).pipe(b);
export const zip = (a, b) => asPattern(a).zip(b);

/**
 * P([0, 1, 2]) -> Pattern
 * P(0, 2, 4)   -> PGroup (simultaneous)
 * P("x-o-")    -> parsed play string
 */
export function P(...args) {
    if (args.length === 1) {
        const value = args[0];
        if (Array.isArray(value)) return new Pattern(value);
        if (value instanceof Pattern || value instanceof GeneratorPattern) return value;
        if (typeof value === "string") {
            return playStringParser ? playStringParser(value) : new Pattern(value);
        }
        return new Pattern([value]);
    }
    if (args.length === 0) return new Pattern();
    return new PGroup(args);
}

export function asStream(value) {
    return value instanceof Pattern ? value : new Pattern(value);
}

export {asPattern};
