import { createNoRepeatPicker } from "../random.ts";
import { getSessionName } from "../session-names.ts";
import { locale } from "../i18n/index.ts";
import { shortPath, truncateText } from "./text.ts";
import type {
  AgentEvent,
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
      const fp =
        (input.file_path as string | undefined) ??
        (input.path as string | undefined) ??
        (input.filepath as string | undefined);
      return fp ? shortPath(fp) : null;
    }
    case "Bash": {
      const cmd =
        (input.command as string | undefined) ??
        (input.cmd as string | undefined);
      if (!cmd) return null;
      const first = cmd.split("&&")[0].split("|")[0].trim();
      return truncateText(first, 40);
    }
    case "Task": {
      const desc =
        (input.description as string | undefined) ??
        (input.prompt as string | undefined);
      return desc ?? null;
    }
    case "WebSearch": {
      const query =
        (input.query as string | undefined) ?? (input.q as string | undefined);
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

function mapLegacyEventName(eventName: string): string {
  switch (eventName) {
    case "SessionStart":
    case "task_started":
      return "session_start";
    case "SessionEnd":
      return "session_end";
    case "UserPromptSubmit":
      return "user_prompt";
    case "Notification":
    case "agent_message":
      return "assistant_message";
    case "PreToolUse":
    case "exec_command_begin":
      return "tool_start";
    case "PostToolUse":
    case "PostToolUseFailure":
    case "exec_command_end":
      return "tool_end";
    case "TaskCompleted":
    case "task_complete":
    case "task_completed":
    case "Stop":
      return "task_completed";
    case "web_search_begin":
      return "web_search_start";
    case "web_search_end":
      return "web_search_end";
    default:
      return "unknown";
  }
}

function getEventKind(event: AgentEvent): string {
  return event.kind ?? mapLegacyEventName(event.event);
}

function mapToolName(
  toolName: string | undefined,
  event: AgentEvent,
): string | null {
  if (toolName && toolMessages()[toolName]) {
    return toolName;
  }

  const lower = (toolName ?? "").toLowerCase();
  switch (lower) {
    case "exec_command":
    case "write_stdin":
      return "Bash";
    case "apply_patch":
      return "Edit";
    case "update_plan":
    case "request_user_input":
    case "multi_tool_use.parallel":
      return "Task";
    case "websearch":
    case "web_search":
      return "WebSearch";
    case "webfetch":
    case "web_fetch":
      return "WebFetch";
    default: {
      const kind = getEventKind(event);
      if (kind === "web_search_start" || kind === "web_search_end") {
        return "WebSearch";
      }
      return null;
    }
  }
}

function classifyWebSearchActivity(
  event: AgentEvent,
  sessionName: string,
): MiloMessage | null {
  const messages = toolMessages().WebSearch;
  if (!messages) return null;

  const base = pickToolMessage(messages);
  const query = event.data.query as string | undefined;
  const text = query ? `${base}\n${truncateText(query, 40)}` : base;
  return buildMessage("tool_activity", text, sessionName, event.timestamp);
}

export function classifyEvent(event: AgentEvent): MiloMessage | null {
  const sessionName = getSessionName(event.session_id);
  const kind = getEventKind(event);

  switch (kind) {
    case "user_prompt":
    case "assistant_message":
      return null;
    case "session_start":
      return buildMessage("task_started", null, sessionName, event.timestamp);
    case "tool_start":
      return classifyToolUse(event, sessionName);
    case "web_search_start":
    case "web_search_end":
      return classifyWebSearchActivity(event, sessionName);
    case "task_completed":
    case "task_interrupted":
      return buildMessage(
        "task_completed",
        extractAssistantText(event.data),
        sessionName,
        event.timestamp,
      );
    case "session_end":
      return buildMessage("user_canceled", null, sessionName, event.timestamp);
    default:
      return null;
  }
}

function classifyToolUse(
  event: AgentEvent,
  sessionName: string,
): MiloMessage | null {
  const rawToolName = event.data.tool_name as string | undefined;
  const mappedToolName = mapToolName(rawToolName, event);
  const messages = mappedToolName ? toolMessages()[mappedToolName] : null;
  if (!messages) return null;

  const base = pickToolMessage(messages);
  const context = mappedToolName
    ? extractToolContext(mappedToolName, event.data)
    : null;
  const text = context ? `${base}\n${context}` : base;

  return buildMessage("tool_activity", text, sessionName, event.timestamp);
}

function extractAssistantText(data: Record<string, unknown>): string | null {
  return (
    (data.last_agent_message as string | undefined) ??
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
