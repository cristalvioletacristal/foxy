import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {dirname, join} from "node:path";

// The examples live in `examples/`, where they can be read and reviewed; the
// webdron patch series carries the same files. If the two drift, the editor
// shows an example that differs from the one in the repository.
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("the examples", () => {
    it("are carried unchanged by the patch series", () => {
        const output = execFileSync(process.execPath, [join(root, "tools/check-examples.mjs")], {
            encoding: "utf8",
        });
        assert.match(output, /the patch carries all \d+ examples unchanged/);
    });
});
