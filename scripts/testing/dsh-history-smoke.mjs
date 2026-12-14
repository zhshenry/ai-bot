import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { dshHistoryFixture } from "../../server/testing/dsh-history-fixture.ts";

export async function smokeDshHistory(worker) {
  const fixture = dshHistoryFixture(), before = readFileSync(fixture.file);
  try {
    const output = await new Promise((resolve, reject) => {
      const child = execFile(process.execPath, [worker], { cwd: fixture.home,
        env: { ...process.env, ...fixture.environment, ELECTRON_RUN_AS_NODE: "1" }, timeout: 15_000, maxBuffer: 1024 * 1024,
      }, (error, stdout) => error ? reject(error) : resolve(stdout));
      child.stdin.end(JSON.stringify({ entry: fixture.cli, root: join(fixture.home, "sessions"), compression: "zstd", query: { application: "deepseek", action: "read", threadId: "dsh-original" } }));
    });
    const data = JSON.parse(output);
    assert.equal(data.ok, true); assert.equal(data.result.source, "saved-native-log");
    assert.equal(data.result.thread.model, "original-provider/original-model");
    assert.equal(data.result.thread.title, "Renamed DSH chat");
    assert.equal(data.result.turns[0].messages[0].text, "Original reply");
    assert(!JSON.stringify(data).includes("PRIVATE REASONING")); assert.deepEqual(readFileSync(fixture.file), before);
    return { readOnly: true, titleAndOriginalModel: true, noReasoning: true };
  } finally { rmSync(fixture.home, { recursive: true, force: true }); }
}
