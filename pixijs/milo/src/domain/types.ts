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

export interface ClaudeEvent {
  event: string;
  timestamp: number;
  session_id: string;
  data: Record<string, unknown>;
}

export interface HistoryMessage {
  type: "history";
  events: ClaudeEvent[];
}

export type ServerMessage = ClaudeEvent | HistoryMessage;

export type ReminderType = "daily" | "hourly";

export interface ReminderConfig {
  id: string;
  message: string;
  type: ReminderType;
  value: number;
  offset: number;
  enabled: boolean;
  timerId: ReturnType<typeof setTimeout> | null;
}

export interface CustomReminderConfig {
  slot: number;
  message: string;
  hour: number;
  repeat: number;
  enabled: boolean;
  timerId: ReturnType<typeof setTimeout> | null;
}

export interface InitialConfig {
  reminders: { id: string; enabled: boolean; value: number }[];
  custom_reminders: {
    slot: number;
    name: string;
    hour: number;
    repeat: number;
    enabled: boolean;
  }[];
}

export interface MiloConfig {
  muted: boolean;
  size_factor: number;
  reminders: { id: string; enabled: boolean; value: number }[];
  custom_reminders: {
    slot: number;
    name: string;
    hour: number;
    repeat: number;
    enabled: boolean;
  }[];
}
