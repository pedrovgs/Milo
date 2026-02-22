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
  timestamp: number;
  raw: ClaudeEvent;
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

import { createNoRepeatPicker } from "./random.ts";

const toolMessagePickers = new Map<string[], () => string>();
function pickRandom(arr: string[]): string {
  let picker = toolMessagePickers.get(arr);
  if (!picker) {
    picker = createNoRepeatPicker(arr);
    toolMessagePickers.set(arr, picker);
  }
  return picker();
}

/** Extract a short filename from a full path. */
function shortPath(filePath: string): string {
  const parts = filePath.split("/");
  return parts.length > 1 ? parts.slice(-2).join("/") : parts[parts.length - 1];
}

/** Extract context from tool_input to enrich the random message. */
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
      return first.length > 40 ? first.slice(0, 34) + "..." : first;
    }
    case "Task": {
      const desc = input.description as string | undefined;
      return desc ?? null;
    }
    case "WebSearch": {
      const query = input.query as string | undefined;
      return query
        ? query.length > 40
          ? query.slice(0, 34) + "..."
          : query
        : null;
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

export function classifyEvent(event: ClaudeEvent): MiloMessage | null {
  switch (event.event) {
    case "UserPromptSubmit":
      return null;
    case "SessionStart":
      return {
        kind: "task_started",
        text: null,
        timestamp: event.timestamp,
        raw: event,
      };
    case "Notification":
      return null;
    case "PreToolUse": {
      const toolName = event.data.tool_name as string | undefined;
      const messages = toolName ? TOOL_MESSAGES[toolName] : null;
      if (!messages) return null;
      const base = pickRandom(messages);
      const context = toolName
        ? extractToolContext(toolName, event.data)
        : null;
      const friendlyText = context ? `${base}\n${context}` : base;
      return {
        kind: "tool_activity",
        text: friendlyText,
        timestamp: event.timestamp,
        raw: event,
      };
    }
    case "TaskCompleted":
    case "Stop":
      return {
        kind: "task_completed",
        text:
          (event.data.assistant_message as string) ??
          (event.data.message as string) ??
          null,
        timestamp: event.timestamp,
        raw: event,
      };
    case "SessionEnd":
      return {
        kind: "user_canceled",
        text: null,
        timestamp: event.timestamp,
        raw: event,
      };
    default:
      return null;
  }
}

function logEvent(event: ClaudeEvent): void {
  const time = new Date(event.timestamp).toLocaleTimeString();
  console.log(
    `[claude] ${time} | ${event.event} | session: ${event.session_id}`,
    event.data,
  );
}

/** Events that lock the queue to a session */
const SESSION_LOCK_KINDS: Set<MiloMessageKind> = new Set([
  "task_started",
  "user_prompt",
]);

/** Events that release the session lock */
const SESSION_UNLOCK_KINDS: Set<MiloMessageKind> = new Set([
  "task_completed",
  "user_canceled",
]);

export class MessageQueue {
  private queue: MiloMessage[] = [];
  private listeners: Array<(msg: MiloMessage) => void> = [];
  private activeSessionId: string | null = null;

  push(msg: MiloMessage): void {
    const sessionId = msg.raw.session_id;

    // A new session start always takes over — "latest session wins"
    if (SESSION_LOCK_KINDS.has(msg.kind)) {
      if (this.activeSessionId && sessionId !== this.activeSessionId) {
        console.log(
          `[milo] New session ${sessionId} takes over (was ${this.activeSessionId}, clearing ${this.queue.length} queued)`,
        );
        this.queue.length = 0;
      }
      this.activeSessionId = sessionId;
      console.log(`[milo] Locked to session ${sessionId}`);
    }

    // Drop events from other sessions while locked
    if (this.activeSessionId && sessionId !== this.activeSessionId) {
      return;
    }

    // Unlock on terminal events
    if (SESSION_UNLOCK_KINDS.has(msg.kind)) {
      console.log(
        `[milo] Session ${sessionId} completed, will unlock after drain`,
      );
    }

    this.queue.push(msg);
    console.log(`[milo] Queue size: ${this.queue.length} (+1)`);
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
    const msg = this.queue.shift();
    if (msg) {
      console.log(`[milo] Queue size: ${this.queue.length} (-1)`);
    }
    if (this.queue.length === 0 && this.activeSessionId) {
      console.log(
        `[milo] Queue empty, unlocked from session ${this.activeSessionId}`,
      );
      this.activeSessionId = null;
    }
    return msg;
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
