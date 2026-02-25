import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { AgentEvent } from "../types.js";
import { CodexSessionTailer } from "../providers/codex.js";

function twoDigit(value: number): string {
  return String(value).padStart(2, "0");
}

function buildTodaySessionDir(root: string): string {
  const now = new Date();
  return path.join(
    root,
    String(now.getFullYear()),
    twoDigit(now.getMonth() + 1),
    twoDigit(now.getDate()),
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(
  condition: () => boolean,
  timeoutMs: number,
): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (condition()) return;
    await sleep(20);
  }
  throw new Error(`Timed out waiting after ${timeoutMs}ms`);
}

test("codex tailer emits only appended events", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "milo-codex-"));
  const sessionsDir = buildTodaySessionDir(tempRoot);
  const sessionFile = path.join(sessionsDir, "rollout-test.jsonl");
  await fs.mkdir(sessionsDir, { recursive: true });

  const preExistingLine =
    JSON.stringify({
      timestamp: "2026-02-25T00:00:00.000Z",
      type: "event_msg",
      payload: {
        type: "task_started",
        turn_id: "old-turn",
      },
    }) + "\n";
  await fs.writeFile(sessionFile, preExistingLine, "utf8");

  const received: AgentEvent[] = [];
  const tailer = new CodexSessionTailer({
    sessionsDir: tempRoot,
    pollMs: 25,
    onEvent: (event) => received.push(event),
  });

  try {
    tailer.start();
    await sleep(120);
    assert.equal(received.length, 0);

    const appendedLine =
      JSON.stringify({
        timestamp: "2026-02-25T00:00:01.000Z",
        type: "event_msg",
        payload: {
          type: "task_started",
          turn_id: "live-turn",
        },
      }) + "\n";
    await fs.appendFile(sessionFile, appendedLine, "utf8");

    await waitFor(() => received.length === 1, 1200);
    assert.equal(received[0].provider, "codex");
    assert.equal(received[0].event, "task_started");
    assert.equal(received[0].kind, "session_start");
    assert.equal(received[0].session_id, "live-turn");
  } finally {
    tailer.stop();
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
