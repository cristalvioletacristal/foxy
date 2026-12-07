import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

import {GeneratorPattern, PGroup, Pattern} from "../src/patterns/pattern.js";
import {SubSequence} from "../src/patterns/playstring.js";

export const fixtures = JSON.parse(
    readFileSync(fileURLToPath(new URL("../tools/fixtures/foxdot-fixtures.json", import.meta.url)), "utf8"),
);

/** Convert a Foxy value to the same shape as the Python fixture serializer. */
export function jser(value) {
    if (value instanceof SubSequence) {
        return {type: "PGroupPrime", kind: "PGroupPlus", data: value.data.map(jser)};
    }
    if (value instanceof PGroup) {
        return {type: "PGroup", data: value.data.map(jser)};
    }
    if (value instanceof Pattern) {
        return {type: "Pattern", data: value.data.map(jser)};
    }
    if (value instanceof GeneratorPattern) {
        return {type: value.constructor.name, data: value.data.map(jser)};
    }
    return value;
}

export function clockAt(getSeconds) {
    // A clock whose `time` provider can be moved by the test.
    return {now: () => (getSeconds() * 120) / 60};
}
