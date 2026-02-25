import assert from "node:assert/strict";
import test from "node:test";
import {
  createCodexLineState,
  parseCodexJsonLine,
} from "../providers/codex.js";

test("maps task lifecycle events", () => {
  const state = createCodexLineState();

  const start = parseCodexJsonLine(
    JSON.stringify({
      timestamp: "2026-02-25T13:45:30.051Z",
      type: "event_msg",
      payload: {
        type: "task_started",
        turn_id: "turn-123",
      },
    }),
    state,
  );

  if (!start) throw new Error("expected task_started event");
  assert.equal(start.provider, "codex");
  assert.equal(start.kind, "session_start");
  assert.equal(start.event, "task_started");
  assert.equal(start.session_id, "turn-123");

  const complete = parseCodexJsonLine(
    JSON.stringify({
      timestamp: "2026-02-25T13:45:40.051Z",
      type: "event_msg",
      payload: {
        type: "task_complete",
        turn_id: "turn-123",
      },
    }),
    state,
  );

  if (!complete) throw new Error("expected task_complete event");
  assert.equal(complete.kind, "task_completed");
  assert.equal(complete.session_id, "turn-123");
  assert.equal(state.currentTurnId, null);
});

test("maps function call begin/end and keeps tool name continuity", () => {
  const state = createCodexLineState();
  state.currentTurnId = "turn-xyz";

  const functionCall = parseCodexJsonLine(
    JSON.stringify({
      timestamp: "2026-02-25T13:45:35.000Z",
      type: "response_item",
      payload: {
        type: "function_call",
        call_id: "call-1",
        name: "exec_command",
        arguments: '{"cmd":"pwd"}',
      },
    }),
    state,
  );

  if (!functionCall) throw new Error("expected function_call event");
  assert.equal(functionCall.kind, "tool_start");
  assert.equal(functionCall.session_id, "turn-xyz");
  assert.equal(functionCall.data.tool_name, "exec_command");
  assert.deepEqual(functionCall.data.tool_input, { cmd: "pwd" });

  const functionCallOutput = parseCodexJsonLine(
    JSON.stringify({
      timestamp: "2026-02-25T13:45:36.000Z",
      type: "response_item",
      payload: {
        type: "function_call_output",
        call_id: "call-1",
        output: { output: "ok" },
      },
    }),
    state,
  );

  if (!functionCallOutput) throw new Error("expected function_call_output event");
  assert.equal(functionCallOutput.kind, "tool_end");
  assert.equal(functionCallOutput.data.tool_name, "exec_command");
  assert.equal(state.activeToolCalls.size, 0);
});

test("ignores malformed and unsupported lines", () => {
  const state = createCodexLineState();

  const badJson = parseCodexJsonLine("{", state);
  assert.equal(badJson, null);

  const unsupported = parseCodexJsonLine(
    JSON.stringify({
      timestamp: "2026-02-25T13:45:35.000Z",
      type: "event_msg",
      payload: {
        type: "token_count",
      },
    }),
    state,
  );
  assert.equal(unsupported, null);
});
