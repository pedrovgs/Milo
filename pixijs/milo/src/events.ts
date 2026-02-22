import { createNoRepeatPicker } from "./random.ts";
import { getSessionName } from "./session-names.ts";

export interface ClaudeEvent {
  event: string;
  timestamp: number;
  session_id: string;
  data: Record<string, unknown>;
}

interface HistoryMessage {
  type: "history";
  events: ClaudeEvent[];
}

type ServerMessage = ClaudeEvent | HistoryMessage;

export type MiloMessageKind =
  | "user_prompt"
  | "task_started"
  | "task_completed"
  | "user_canceled"
  | "tool_activity";

export interface MiloMessage {
  kind: MiloMessageKind;
  text: string | null;
  displayText: string;
  sessionName: string;
  timestamp: number;
}

const TOOL_MESSAGES: Record<string, string[]> = {
  Edit: [
    "Editing code... ✏️",
    "Tweaking some code! 🔧",
    "Making changes... 📝",
    "Fixing things up! 🛠️",
    "Code surgery! 🩺",
    "Adjusting the code... ⚙️",
    "Patching it up! 🩹",
    "Refining the code... 💎",
    "Quick edit! ✨",
    "Modifying source... 🔨",
  ],
  Write: [
    "Writing a file... 📝",
    "Creating something new! 🆕",
    "Crafting a file... 🎨",
    "Putting pen to paper! 🖊️",
    "New file incoming! 📄",
    "Building from scratch! 🏗️",
    "Writing it out... ✍️",
    "Generating code... 💡",
    "Fresh file! 🌟",
    "Composing a file... 🎵",
  ],
  Bash: [
    "Running a command... 💻",
    "Executing something! ⚡",
    "Terminal time! 🖥️",
    "Running the thing... 🏃",
    "Shell magic! 🪄",
    "Crunching commands... 🔥",
    "In the terminal! ⌨️",
    "Processing... 🔄",
    "Command go! 🚀",
    "Running stuff... 🎯",
  ],
  Task: [
    "Delegating work... 🤝",
    "Calling for backup! 📞",
    "Teamwork time! 👥",
    "Sending a helper! 🦸",
    "Getting help... 🙋",
    "Spawning an agent! 🤖",
    "Tag team! 🏷️",
    "Bringing in a friend! 🐕",
    "Multi-tasking! 🎪",
    "Assigning a task... 📋",
  ],
  WebSearch: [
    "Searching the web... 🔎",
    "Googling it! 🌍",
    "Looking it up... 🧐",
    "Research time! 📚",
    "Hunting for answers... 🕵️",
    "Browsing around... 🔍",
    "Fact-checking! ✅",
    "On the hunt! 🎯",
    "Searching... 🌐",
    "Finding out... 💭",
  ],
  WebFetch: [
    "Browsing the web... 🌐",
    "Fetching a page! 📥",
    "Reading a website... 👀",
    "Grabbing some info... 🎣",
    "Loading a page... 📡",
    "Checking a link... 🔗",
    "Web surfing! 🏄",
    "Downloading info... ⬇️",
    "Visiting a site... 🏠",
    "Pulling data... 📊",
  ],
};

const toolMessagePickers = new Map<string[], () => string>();
function pickToolMessage(messages: string[]): string {
  let picker = toolMessagePickers.get(messages);
  if (!picker) {
    picker = createNoRepeatPicker(messages);
    toolMessagePickers.set(messages, picker);
  }
  return picker();
}

function shortPath(filePath: string): string {
  const parts = filePath.split("/");
  return parts.length > 1
    ? parts.slice(-2).join("/")
    : parts[parts.length - 1];
}

function truncateText(text: string, maxLength: number): string {
  return text.length > maxLength ? text.slice(0, maxLength - 3) + "..." : text;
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

function isHistoryMessage(msg: ServerMessage): msg is HistoryMessage {
  return "type" in msg && msg.type === "history";
}

const DISPLAY_TEXT_BY_KIND: Partial<Record<MiloMessageKind, string>> = {
  task_started: "Hello! 👋",
  task_completed: "All done! ✅",
  user_canceled: "Bye bye! 🐾",
};

function buildDisplayText(
  kind: MiloMessageKind,
  text: string | null,
  sessionName: string,
): string {
  const prefix = `[${sessionName}]\n`;
  const body = text ?? DISPLAY_TEXT_BY_KIND[kind] ?? "";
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
  const messages = toolName ? TOOL_MESSAGES[toolName] : null;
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

function logEvent(event: ClaudeEvent): void {
  const time = new Date(event.timestamp).toLocaleTimeString();
  console.log(
    `[claude] ${time} | ${event.event} | session: ${event.session_id}`,
    event.data,
  );
}

export class MessageQueue {
  private queue: MiloMessage[] = [];
  private listeners: Array<(msg: MiloMessage) => void> = [];

  push(msg: MiloMessage): void {
    this.queue.push(msg);
    for (const listener of this.listeners) {
      listener(msg);
    }
  }

  onMessage(listener: (msg: MiloMessage) => void): void {
    this.listeners.push(listener);
  }

  get length(): number {
    return this.queue.length;
  }

  shift(): MiloMessage | undefined {
    return this.queue.shift();
  }
}

export function connectToClaudeEventStream(messageQueue: MessageQueue): void {
  const url = "ws://localhost:6271";
  const ws = new WebSocket(url);

  ws.addEventListener("open", () => {
    console.log("[claude] Connected to event stream");
  });

  ws.addEventListener("message", (e) => {
    try {
      const msg: ServerMessage = JSON.parse(e.data as string);

      if (isHistoryMessage(msg)) {
        console.log(`[claude] Received ${msg.events.length} history events`);
        for (const event of msg.events) {
          logEvent(event);
        }
      } else {
        logEvent(msg);
        const miloMsg = classifyEvent(msg);
        if (miloMsg) {
          messageQueue.push(miloMsg);
        }
      }
    } catch (err) {
      console.error("[claude] Failed to parse message:", err);
    }
  });

  ws.addEventListener("close", () => {
    console.log("[claude] Disconnected, reconnecting in 3s...");
    setTimeout(() => connectToClaudeEventStream(messageQueue), 3000);
  });

  ws.addEventListener("error", () => {
    // close event will fire after this, triggering reconnect
  });
}
