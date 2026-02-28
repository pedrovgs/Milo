import fsp from "node:fs/promises";
import path from "node:path";
import type { AgentEvent, AgentEventKind } from "../types.js";

interface CodexSessionTailerOptions {
  sessionsDir: string;
  pollMs: number;
  onEvent: (event: AgentEvent) => void;
}

interface CodexFileState {
  offset: number;
  remainder: string;
  lineState: CodexLineState;
}

export interface CodexLineState {
  currentTurnId: string | null;
  activeToolCalls: Map<string, string>;
}

interface ParsedCodexLine {
  timestamp: number;
  type: string;
  payload: Record<string, unknown>;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function parseTimestamp(value: unknown): number {
  const raw = asString(value);
  if (!raw) return Date.now();
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function truncate(value: string, maxLength: number = 500): string {
  return value.length > maxLength ? value.slice(0, maxLength) + "..." : value;
}

function parseJsonString(
  value: unknown,
): Record<string, unknown> | string | null {
  const source = asString(value);
  if (!source) return null;
  try {
    const parsed: unknown = JSON.parse(source);
    return asRecord(parsed) ?? source;
  } catch {
    return source;
  }
}

function buildCodexEvent(
  kind: AgentEventKind,
  event: string,
  sessionId: string,
  timestamp: number,
  data: Record<string, unknown>,
): AgentEvent {
  return {
    provider: "codex",
    kind,
    event,
    session_id: sessionId,
    timestamp,
    data,
  };
}

function resolveTurnId(
  payload: Record<string, unknown>,
  state: CodexLineState,
): string {
  return asString(payload.turn_id) ?? state.currentTurnId ?? "unknown";
}

function mapEventMsg(
  payload: Record<string, unknown>,
  timestamp: number,
  state: CodexLineState,
): AgentEvent | null {
  const eventType = asString(payload.type);
  if (!eventType) return null;

  if (eventType === "task_started") {
    state.currentTurnId = asString(payload.turn_id) ?? state.currentTurnId;
    const turnId = state.currentTurnId ?? "unknown";
    return buildCodexEvent(
      "session_start",
      eventType,
      turnId,
      timestamp,
      { turn_id: turnId },
    );
  }

  if (eventType === "task_complete") {
    const turnId = resolveTurnId(payload, state);
    if (turnId !== "unknown") {
      state.currentTurnId = null;
    }
    return buildCodexEvent("task_completed", eventType, turnId, timestamp, {
      turn_id: turnId,
      last_agent_message: asString(payload.last_agent_message),
    });
  }

  if (eventType === "user_message") {
    return buildCodexEvent(
      "user_prompt",
      eventType,
      resolveTurnId(payload, state),
      timestamp,
      {
        message: asString(payload.message),
        images: payload.images,
      },
    );
  }

  if (eventType === "agent_message") {
    return buildCodexEvent(
      "assistant_message",
      eventType,
      resolveTurnId(payload, state),
      timestamp,
      {
        message: asString(payload.message),
      },
    );
  }

  if (eventType === "web_search_begin") {
    return buildCodexEvent(
      "web_search_start",
      eventType,
      resolveTurnId(payload, state),
      timestamp,
      {
        call_id: asString(payload.call_id),
      },
    );
  }

  if (eventType === "web_search_end") {
    return buildCodexEvent(
      "web_search_end",
      eventType,
      resolveTurnId(payload, state),
      timestamp,
      {
        call_id: asString(payload.call_id),
        query: asString(payload.query),
        action: payload.action,
      },
    );
  }

  if (eventType === "exec_command_begin") {
    const command = Array.isArray(payload.command)
      ? payload.command.filter((value): value is string => typeof value === "string")
      : [];
    return buildCodexEvent(
      "tool_start",
      eventType,
      resolveTurnId(payload, state),
      timestamp,
      {
        call_id: asString(payload.call_id),
        tool_name: "exec_command",
        tool_input: {
          command: command.join(" "),
          cwd: asString(payload.cwd),
        },
      },
    );
  }

  if (eventType === "exec_command_end") {
    const command = Array.isArray(payload.command)
      ? payload.command.filter((value): value is string => typeof value === "string")
      : [];
    return buildCodexEvent(
      "tool_end",
      eventType,
      resolveTurnId(payload, state),
      timestamp,
      {
        call_id: asString(payload.call_id),
        tool_name: "exec_command",
        tool_output_preview: truncate(
          asString(payload.formatted_output) ??
            asString(payload.aggregated_output) ??
            "",
        ),
        tool_input: {
          command: command.join(" "),
          cwd: asString(payload.cwd),
        },
      },
    );
  }

  return null;
}

function mapResponseItem(
  payload: Record<string, unknown>,
  timestamp: number,
  state: CodexLineState,
): AgentEvent | null {
  const responseType = asString(payload.type);
  if (!responseType) return null;

  if (responseType === "function_call") {
    const callId = asString(payload.call_id);
    const toolName = asString(payload.name) ?? "unknown";
    if (callId) {
      state.activeToolCalls.set(callId, toolName);
    }

    const parsedArgs = parseJsonString(payload.arguments);
    const toolInput = asRecord(parsedArgs) ?? { raw: parsedArgs };
    const data: Record<string, unknown> = {
      call_id: callId,
      tool_name: toolName,
      tool_input: toolInput,
    };

    return buildCodexEvent(
      "tool_start",
      responseType,
      state.currentTurnId ?? "unknown",
      timestamp,
      data,
    );
  }

  if (responseType === "function_call_output") {
    const callId = asString(payload.call_id);
    const toolName = callId ? state.activeToolCalls.get(callId) : null;
    if (callId) {
      state.activeToolCalls.delete(callId);
    }

    const outputRecord = asRecord(payload.output);
    const outputPreview = asString(outputRecord?.output);
    const data: Record<string, unknown> = {
      call_id: callId,
      tool_name: toolName ?? "unknown",
      tool_output_preview: outputPreview ? truncate(outputPreview) : null,
    };

    return buildCodexEvent(
      "tool_end",
      responseType,
      state.currentTurnId ?? "unknown",
      timestamp,
      data,
    );
  }

  return null;
}

function parseLine(line: string): ParsedCodexLine | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  const record = asRecord(parsed);
  if (!record) return null;
  const type = asString(record.type);
  const payload = asRecord(record.payload);
  if (!type || !payload) return null;
  return {
    timestamp: parseTimestamp(record.timestamp),
    type,
    payload,
  };
}

export function createCodexLineState(): CodexLineState {
  return {
    currentTurnId: null,
    activeToolCalls: new Map<string, string>(),
  };
}

export function parseCodexJsonLine(
  line: string,
  state: CodexLineState,
): AgentEvent | null {
  const parsed = parseLine(line);
  if (!parsed) return null;

  if (parsed.type === "event_msg") {
    return mapEventMsg(parsed.payload, parsed.timestamp, state);
  }

  if (parsed.type === "response_item") {
    return mapResponseItem(parsed.payload, parsed.timestamp, state);
  }

  return null;
}

function twoDigit(value: number): string {
  return String(value).padStart(2, "0");
}

function recentDateDirs(root: string): string[] {
  const now = new Date();
  const dirs: string[] = [];
  for (let dayOffset = 0; dayOffset < 2; dayOffset++) {
    const date = new Date(now);
    date.setDate(now.getDate() - dayOffset);
    dirs.push(
      path.join(
        root,
        String(date.getFullYear()),
        twoDigit(date.getMonth() + 1),
        twoDigit(date.getDate()),
      ),
    );
  }
  return dirs;
}

async function listJsonlFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  for (const dir of recentDateDirs(root)) {
    try {
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile() && entry.name.endsWith(".jsonl")) {
          files.push(path.join(dir, entry.name));
        }
      }
    } catch {
      // Ignore missing directories.
    }
  }
  return files;
}

async function readAppendedBytes(
  filePath: string,
  fromOffset: number,
  toOffset: number,
): Promise<string> {
  const bytesToRead = toOffset - fromOffset;
  if (bytesToRead <= 0) return "";

  const handle = await fsp.open(filePath, "r");
  try {
    const buffer = Buffer.alloc(bytesToRead);
    await handle.read(buffer, 0, bytesToRead, fromOffset);
    return buffer.toString("utf8");
  } finally {
    await handle.close();
  }
}

export class CodexSessionTailer {
  private readonly options: CodexSessionTailerOptions;
  private timer: NodeJS.Timeout | null = null;
  private readonly states = new Map<string, CodexFileState>();
  private pollInFlight = false;

  constructor(options: CodexSessionTailerOptions) {
    this.options = options;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.poll();
    }, this.options.pollMs);
    void this.poll();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  private async poll(): Promise<void> {
    if (this.pollInFlight) return;
    this.pollInFlight = true;
    try {
      const files = await listJsonlFiles(this.options.sessionsDir);
      for (const filePath of files) {
        await this.pollFile(filePath);
      }
    } catch (error) {
      console.error("[codex] Tailer poll failed:", error);
    } finally {
      this.pollInFlight = false;
    }
  }

  private async pollFile(filePath: string): Promise<void> {
    let fileState = this.states.get(filePath);
    if (!fileState) {
      const stat = await fsp.stat(filePath);
      fileState = {
        offset: stat.size,
        remainder: "",
        lineState: createCodexLineState(),
      };
      this.states.set(filePath, fileState);
      return;
    }

    const stat = await fsp.stat(filePath);
    if (stat.size < fileState.offset) {
      fileState.offset = 0;
      fileState.remainder = "";
      fileState.lineState = createCodexLineState();
    }
    if (stat.size === fileState.offset) return;

    const appended = await readAppendedBytes(filePath, fileState.offset, stat.size);
    fileState.offset = stat.size;
    const combined = fileState.remainder + appended;
    const lines = combined.split("\n");
    fileState.remainder = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const event = parseCodexJsonLine(trimmed, fileState.lineState);
      if (event) {
        this.options.onEvent(event);
      }
    }
  }
}
