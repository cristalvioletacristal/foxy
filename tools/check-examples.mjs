#!/usr/bin/env node
/**
 * Check that the patch series carries the examples in `examples/` unchanged.
 *
 * The examples live in the repository, where they can be read, reviewed and
 * edited like any other text. The webdron patch series has to carry the same
 * files, so this compares the two: a copy in the patch that has drifted from
 * the repository is a bug in the example, not a style question.
 */
import {readFileSync, readdirSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {dirname, join} from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const examples = join(root, "examples");
const patch = join(root, "patches/webdron/0004-feat-website-add-Foxy-editor-examples.patch");

const patchText = readFileSync(patch, "utf8");
const files = readdirSync(examples).filter((name) => name.endsWith(".txt")).sort();

let failures = 0;
for (const name of files) {
    const wanted = readFileSync(join(examples, name), "utf8");
    const header = `+++ b/packages/website/examples/${name}`;
    const start = patchText.indexOf(header);
    if (start < 0) {
        console.error(`missing from the patch: ${name}`);
        failures += 1;
        continue;
    }
    const bodyStart = patchText.indexOf("\n", start) + 1;
    const bodyEnd = patchText.indexOf("\ndiff --git", bodyStart);
    const body = patchText.slice(bodyStart, bodyEnd < 0 ? undefined : bodyEnd);
    const inPatch = body
        .split("\n")
        .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
        .map((line) => line.slice(1))
        .join("\n");
    if (inPatch !== wanted.replace(/\n$/, "")) {
        console.error(`the patch and examples/ disagree: ${name}`);
        failures += 1;
    }
}

if (failures > 0) {
    console.error(`\n${failures} example(s) out of sync — regenerate the patch from examples/`);
    process.exitCode = 1;
} else {
    console.log(`the patch carries all ${files.length} examples unchanged`);
}
