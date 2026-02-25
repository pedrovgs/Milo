import type { AgentEvent, AgentEventKind } from "../types.js";

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function mapClaudeKind(sourceEvent: string): AgentEventKind {
  switch (sourceEvent) {
    case "SessionStart":
      return "session_start";
    case "SessionEnd":
      return "session_end";
    case "UserPromptSubmit":
      return "user_prompt";
    case "PreToolUse":
      return "tool_start";
    case "PostToolUse":
    case "PostToolUseFailure":
      return "tool_end";
    case "TaskCompleted":
      return "task_completed";
    case "Stop":
      return "task_interrupted";
    case "Notification":
      return "assistant_message";
    default:
      return "unknown";
  }
}

export function mapClaudeHookPayload(
  payload: Record<string, unknown>,
  timestamp: number = Date.now(),
): AgentEvent {
  const sourceEvent = asString(payload.hook_event_name) ?? "unknown";
  return {
    provider: "claude",
    kind: mapClaudeKind(sourceEvent),
    event: sourceEvent,
    timestamp,
    session_id: asString(payload.session_id) ?? "unknown",
    data: payload,
  };
}
