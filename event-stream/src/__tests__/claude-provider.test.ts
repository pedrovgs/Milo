import assert from "node:assert/strict";
import test from "node:test";
import { mapClaudeHookPayload } from "../providers/claude.js";

test("maps PreToolUse to tool_start", () => {
  const event = mapClaudeHookPayload(
    {
      hook_event_name: "PreToolUse",
      session_id: "session-1",
      tool_name: "Bash",
    },
    123,
  );

  assert.equal(event.provider, "claude");
  assert.equal(event.kind, "tool_start");
  assert.equal(event.event, "PreToolUse");
  assert.equal(event.session_id, "session-1");
  assert.equal(event.timestamp, 123);
});

test("maps Stop to task_interrupted", () => {
  const event = mapClaudeHookPayload(
    {
      hook_event_name: "Stop",
      session_id: "session-2",
    },
    456,
  );

  assert.equal(event.kind, "task_interrupted");
  assert.equal(event.event, "Stop");
  assert.equal(event.session_id, "session-2");
});

test("falls back unknown values for malformed payloads", () => {
  const event = mapClaudeHookPayload({}, 789);
  assert.equal(event.kind, "unknown");
  assert.equal(event.event, "unknown");
  assert.equal(event.session_id, "unknown");
});
