// All 18 Claude Code hook event names
export const HOOK_EVENTS = [
  "SessionStart",
  "SessionEnd",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionRequest",
  "Notification",
  "Stop",
  "SubagentStart",
  "SubagentStop",
  "TaskCompleted",
  "TeammateIdle",
  "PreCompact",
  "ConfigChange",
  "WorktreeCreate",
  "WorktreeRemove",
] as const;

export type HookEventName = (typeof HOOK_EVENTS)[number];

// Universal base fields present in every hook payload
export interface HookBasePayload {
  session_id: string;
  transcript_path?: string;
  cwd?: string;
  permission_mode?: string;
  hook_event_name: string;
}

// Tool-related event payloads
export interface ToolUsePayload extends HookBasePayload {
  tool_name?: string;
  tool_input?: Record<string, unknown>;
}

export interface PostToolUsePayload extends ToolUsePayload {
  tool_output?: string;
}

// Subagent event payloads
export interface SubagentPayload extends HookBasePayload {
  subagent_id?: string;
  subagent_type?: string;
}

// Notification payload
export interface NotificationPayload extends HookBasePayload {
  title?: string;
  message?: string;
}

// Generic payload for events without extra fields
export type HookPayload = HookBasePayload & Record<string, unknown>;

// WebSocket message envelope
export interface ClaudeEvent {
  event: string;
  timestamp: number;
  session_id: string;
  data: Record<string, unknown>;
}

// Server configuration
export interface ServerConfig {
  port: number;
  historySize: number;
  sendHistoryOnConnect: boolean;
}

export const DEFAULT_CONFIG: ServerConfig = {
  port: 6271,
  historySize: 100,
  sendHistoryOnConnect: true,
};
