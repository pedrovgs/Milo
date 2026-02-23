import { createNoRepeatPicker } from "../random.ts";
import { getSessionName } from "../session-names.ts";
import { locale } from "../i18n/index.ts";
import { shortPath, truncateText } from "./text.ts";
import type {
  ClaudeEvent,
  MiloMessage,
  MiloMessageKind,
  ServerMessage,
  HistoryMessage,
} from "./types.ts";

function toolMessages(): Record<string, string[]> {
  return locale().toolMessages;
}

const toolMessagePickers = new Map<string[], () => string>();
function pickToolMessage(messages: string[]): string {
  let picker = toolMessagePickers.get(messages);
  if (!picker) {
    picker = createNoRepeatPicker(messages);
    toolMessagePickers.set(messages, picker);
  }
  return picker();
}

function extractToolContext(
  toolName: string,
  data: Record<string, unknown>,
): string | null {
  const input = data.tool_input as Record<string, unknown> | undefined;
  if (!input) return null;

  switch (toolName) {
    case "Edit":
    case "Write": {
      const fp = input.file_path as string | undefined;
      return fp ? shortPath(fp) : null;
    }
    case "Bash": {
      const cmd = input.command as string | undefined;
      if (!cmd) return null;
      const first = cmd.split("&&")[0].split("|")[0].trim();
      return truncateText(first, 40);
    }
    case "Task": {
      const desc = input.description as string | undefined;
      return desc ?? null;
    }
    case "WebSearch": {
      const query = input.query as string | undefined;
      return query ? truncateText(query, 40) : null;
    }
    case "WebFetch": {
      const url = input.url as string | undefined;
      if (!url) return null;
      try {
        return new URL(url).hostname;
      } catch {
        return null;
      }
    }
    default:
      return null;
  }
}

export function isHistoryMessage(msg: ServerMessage): msg is HistoryMessage {
  return "type" in msg && msg.type === "history";
}

function displayTextByKind(): Partial<Record<MiloMessageKind, string>> {
  const strings = locale();
  return {
    task_started: strings.sessionStart,
    task_completed: strings.taskCompleted,
    user_canceled: strings.sessionEnd,
  };
}

function buildDisplayText(
  kind: MiloMessageKind,
  text: string | null,
  sessionName: string,
): string {
  const prefix = `[${sessionName}]\n`;
  const body = text ?? displayTextByKind()[kind] ?? "";
  return `${prefix}${body}`;
}

export function classifyEvent(event: ClaudeEvent): MiloMessage | null {
  const sessionName = getSessionName(event.session_id);

  switch (event.event) {
    case "UserPromptSubmit":
    case "Notification":
      return null;
    case "SessionStart":
      return buildMessage("task_started", null, sessionName, event.timestamp);
    case "PreToolUse":
      return classifyToolUse(event, sessionName);
    case "TaskCompleted":
    case "Stop":
      return buildMessage(
        "task_completed",
        extractAssistantText(event.data),
        sessionName,
        event.timestamp,
      );
    case "SessionEnd":
      return buildMessage("user_canceled", null, sessionName, event.timestamp);
    default:
      return null;
  }
}

function classifyToolUse(
  event: ClaudeEvent,
  sessionName: string,
): MiloMessage | null {
  const toolName = event.data.tool_name as string | undefined;
  const messages = toolName ? toolMessages()[toolName] : null;
  if (!messages) return null;

  const base = pickToolMessage(messages);
  const context = toolName ? extractToolContext(toolName, event.data) : null;
  const text = context ? `${base}\n${context}` : base;

  return buildMessage("tool_activity", text, sessionName, event.timestamp);
}

function extractAssistantText(data: Record<string, unknown>): string | null {
  return (
    (data.assistant_message as string | undefined) ??
    (data.message as string | undefined) ??
    null
  );
}

function buildMessage(
  kind: MiloMessageKind,
  text: string | null,
  sessionName: string,
  timestamp: number,
): MiloMessage {
  return {
    kind,
    text,
    displayText: buildDisplayText(kind, text, sessionName),
    sessionName,
    timestamp,
  };
}
