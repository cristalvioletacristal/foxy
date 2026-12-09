/**
 * FoxDot play-string parser.
 *
 *   "x-o-"          four characters
 *   "x(xo)-"        `()` laces the group against the outer sequence
 *   "x[--]o"        `[]` packs several hits into one step
 *   "x{-o}"         `{}` chooses one value at random per step
 *   "x<xo>-"        `<>` layers a pattern (laced, like `()`)
 *   "|x2|"          sample reference: character `x`, sample 2
 *   "x.o."          `.` is a rest (whitespace also works)
 *
 * The output is a Pattern. Groups keep their own tagged classes so the player
 * can decide how to turn them into events.
 */

import {GeneratorPattern, Pattern, PGroup, PRand, setPlayStringParser} from "./pattern.js";

export class PlayStringError extends Error {
    constructor(message, input, position) {
        super(`${message} in ${JSON.stringify(input)} at position ${position}`);
        this.name = "PlayStringError";
        this.input = input;
        this.position = position;
    }
}

/** A `[]` group: several values that share one outer step. */
export class SubSequence {
    constructor(data) {
        this.data = data;
        this.kind = "sub";
    }

    get length() {
        return this.data.length;
    }

    [Symbol.iterator]() {
        return this.data[Symbol.iterator]();
    }

    toString() {
        return `SubSequence(${this.data.map(String).join(", ")})`;
    }
}

/** A `|x2|` reference: play sample `sample` for character `char`. */
export class SampleRef {
    constructor(char, sample) {
        this.char = char;
        this.sample = sample;
        this.kind = "sample";
    }

    toString() {
        return `SampleRef(${this.char}, ${this.sample})`;
    }
}

const CLOSERS = new Set([")", "]", "}", ">", "|", "<"]);

function findClosing(text, start, open, close) {
    let depth = 0;
    for (let i = start; i < text.length; i += 1) {
        if (text[i] === open) depth += 1;
        else if (text[i] === close) {
            if (depth === 0) return i;
            depth -= 1;
        }
    }
    throw new PlayStringError(`Missing closing ${JSON.stringify(close)}`, text, start);
}

/** Used for `|...|`, where the opening and closing character are the same. */
function findNext(text, start, char) {
    const index = text.indexOf(char, start);
    if (index === -1) throw new PlayStringError(`Missing closing ${JSON.stringify(char)}`, text, start);
    return index;
}

function toSample(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
        throw new PlayStringError(`Sample index must be numeric, got ${JSON.stringify(value)}`, String(value), 0);
    }
    return Math.trunc(numeric);
}

export function feed(text, options = {}) {
    const items = [];
    let layerPattern = false;
    let containsNest = false;
    let i = 0;

    while (i < text.length) {
        const char = text[i];

        if (char === "(") {
            const end = findClosing(text, i + 1, "(", ")");
            const inner = text.slice(i + 1, end);
            const parsed = feed(inner, options);
            if (parsed.items.length === 0) throw new PlayStringError("Empty () group", text, i);
            // An array is converted to a nested Pattern by the Pattern constructor.
            items.push(parsed.items);
            i = end + 1;
            layerPattern = false;
            containsNest = true;
            continue;
        }

        if (char === "[") {
            const end = findClosing(text, i + 1, "[", "]");
            const inner = text.slice(i + 1, end);
            const parsed = feed(inner, options);
            if (parsed.items.length === 0) throw new PlayStringError("Empty [] group", text, i);
            items.push(new SubSequence(parsed.items));
            i = end + 1;
            layerPattern = false;
            containsNest = true;
            continue;
        }

        if (char === "{") {
            const end = findClosing(text, i + 1, "{", "}");
            const inner = text.slice(i + 1, end);
            const parsed = feed(inner, options);
            if (parsed.items.length === 0) throw new PlayStringError("Empty {} group", text, i);
            items.push(new PRand(parsed.items, {rng: options.rng}));
            i = end + 1;
            layerPattern = false;
            containsNest = true;
            continue;
        }

        if (char === "<") {
            const end = findClosing(text, i + 1, "<", ">");
            const inner = text.slice(i + 1, end);
            const parsed = feed(inner, options);
            if (parsed.items.length === 0) throw new PlayStringError("Empty <> group", text, i);
            if (layerPattern && items.length > 0) {
                const previous = items[items.length - 1];
                const left = previous instanceof Pattern ? previous : new Pattern([previous]);
                items[items.length - 1] = left.zip(new Pattern(parsed.items));
            } else {
                items.push(new Pattern(parsed.items));
                layerPattern = true;
            }
            i = end + 1;
            containsNest = true;
            continue;
        }

        if (char === "|") {
            const end = findNext(text, i + 1, "|");
            const inner = text.slice(i + 1, end);
            const parsed = feed(inner, options);
            if (parsed.items.length !== 2) {
                throw new PlayStringError("|| must contain a character and a sample number", text, i);
            }
            items.push(new SampleRef(parsed.items[0], toSample(parsed.items[1])));
            i = end + 1;
            layerPattern = false;
            containsNest = true;
            continue;
        }

        if (CLOSERS.has(char)) {
            throw new PlayStringError(`Unmatched closing ${JSON.stringify(char)}`, text, i);
        }

        items.push(char);
        layerPattern = false;

        i += 1;
    }

    return {items, containsNest};
}

export function parsePlayString(text, options = {}) {
    if (typeof text !== "string") throw new TypeError("parsePlayString expects a string");
    let items = feed(text, options).items;
    // FoxDot unwraps a group that is the whole play string: "(xo)" and "<xo>"
    // both become a plain two-character pattern, and nested empty groups
    // collapse the same way.
    while (items.length === 1 && Array.isArray(items[0])) items = items[0];
    if (items.length === 1 && items[0] instanceof Pattern) return items[0];
    return new Pattern(items);
}

/** Register with P() without creating an ESM cycle. */
setPlayStringParser(parsePlayString);

/** FoxDot's `P*[...]`: a random value on every access. */
export function randomPattern(values, options) {
    return new PRand(values, options);
}
