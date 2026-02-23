import type {
  ReminderConfig,
  CustomReminderConfig,
  MiloMessage,
  InitialConfig,
} from "./types.ts";
import { MessageQueue } from "./message-queue.ts";

const REMINDER_PREFIX = "\u{1F514} ";

const DEFAULT_REMINDERS: ReminderConfig[] = [
  {
    id: "reminder_call_it_day",
    message: "Time to call it a day! Save your work and relax.",
    type: "daily",
    value: 16,
    offset: 0,
    enabled: true,
    timerId: null,
  },
  {
    id: "reminder_rest",
    message: "Take some rest! Look away from the screen for 30 seconds.",
    type: "hourly",
    value: 60,
    offset: 15,
    enabled: true,
    timerId: null,
  },
  {
    id: "reminder_water",
    message: "Time to drink some water! Stay hydrated.",
    type: "hourly",
    value: 60,
    offset: 45,
    enabled: true,
    timerId: null,
  },
];

export function nextDailyAt(hour: number, now: Date = new Date()): Date {
  const next = new Date(now);
  next.setHours(hour, 0, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

export function nextIntervalAt(
  offsetMinutes: number,
  intervalMinutes: number,
  now: Date = new Date(),
): Date {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  const minutesSinceMidnight = (now.getTime() - startOfDay.getTime()) / 60000;

  let nextMinute = offsetMinutes;
  while (nextMinute <= minutesSinceMidnight) {
    nextMinute += intervalMinutes;
  }

  return new Date(startOfDay.getTime() + nextMinute * 60000);
}

export function getNextFireTime(reminder: ReminderConfig): Date {
  if (reminder.type === "daily") {
    return nextDailyAt(reminder.value);
  }
  return nextIntervalAt(reminder.offset, reminder.value);
}

export function getCustomNextFireTime(custom: CustomReminderConfig): Date {
  if (custom.repeat === 0) {
    return nextDailyAt(custom.hour);
  }
  return nextIntervalAt(custom.hour * 60, custom.repeat);
}

export function buildReminderMessage(message: string): MiloMessage {
  return {
    kind: "tool_activity",
    text: message,
    displayText: REMINDER_PREFIX + message,
    sessionName: "Milo",
    timestamp: Date.now(),
  };
}

export class ReminderManager {
  private readonly reminders: ReminderConfig[];
  private readonly customReminders: CustomReminderConfig[];

  constructor() {
    this.reminders = DEFAULT_REMINDERS.map((r) => ({ ...r }));
    this.customReminders = [];
  }

  applyConfig(config: InitialConfig): void {
    for (const saved of config.reminders) {
      const reminder = this.reminders.find((r) => r.id === saved.id);
      if (reminder) {
        reminder.enabled = saved.enabled;
        reminder.value = saved.value;
      }
    }

    for (const cr of config.custom_reminders) {
      this.customReminders.push({
        slot: cr.slot,
        message: cr.name,
        hour: cr.hour,
        repeat: cr.repeat,
        enabled: cr.enabled,
        timerId: null,
      });
    }
  }

  scheduleAll(queue: MessageQueue): void {
    for (const reminder of this.reminders) {
      this.scheduleReminder(reminder, queue);
    }
    for (const custom of this.customReminders) {
      this.scheduleCustomReminder(custom, queue);
    }
  }

  updateReminder(
    id: string,
    update: { enabled?: boolean; value?: number },
    queue: MessageQueue,
  ): void {
    const reminder = this.reminders.find((r) => r.id === id);
    if (!reminder) return;

    if (update.enabled !== undefined) {
      reminder.enabled = update.enabled;
    }
    if (update.value !== undefined) {
      reminder.value = update.value;
    }

    if (reminder.enabled) {
      this.scheduleReminder(reminder, queue);
    } else {
      this.cancelReminder(reminder);
    }
  }

  updateCustomReminder(
    slot: number,
    update: { enabled?: boolean; hour?: number; repeat?: number },
    queue: MessageQueue,
  ): void {
    const custom = this.customReminders.find((c) => c.slot === slot);
    if (!custom) return;

    if (update.enabled !== undefined) custom.enabled = update.enabled;
    if (update.hour !== undefined) custom.hour = update.hour;
    if (update.repeat !== undefined) custom.repeat = update.repeat;

    if (custom.enabled) {
      this.scheduleCustomReminder(custom, queue);
    } else {
      this.cancelCustomReminder(custom);
    }
  }

  renameCustomReminder(slot: number, name: string): void {
    const custom = this.customReminders.find((c) => c.slot === slot);
    if (custom) custom.message = name;
  }

  addCustomReminder(slot: number, name: string): void {
    this.customReminders.push({
      slot,
      message: name,
      hour: 9,
      repeat: 0,
      enabled: false,
      timerId: null,
    });
  }

  removeCustomReminder(slot: number): void {
    const idx = this.customReminders.findIndex((c) => c.slot === slot);
    if (idx !== -1) {
      this.cancelCustomReminder(this.customReminders[idx]);
      this.customReminders.splice(idx, 1);
    }
  }

  getReminders(): readonly ReminderConfig[] {
    return this.reminders;
  }

  getCustomReminders(): readonly CustomReminderConfig[] {
    return this.customReminders;
  }

  private scheduleReminder(
    reminder: ReminderConfig,
    queue: MessageQueue,
  ): void {
    this.cancelReminder(reminder);
    if (!reminder.enabled) return;

    const fireAt = getNextFireTime(reminder);
    const delay = Math.max(fireAt.getTime() - Date.now(), 1000);

    console.log(
      `[reminders] Scheduled "${reminder.message}" for ${fireAt.toLocaleTimeString()} (in ${Math.round(delay / 60000)}min)`,
    );

    reminder.timerId = setTimeout(() => {
      if (!reminder.enabled) return;
      queue.push(buildReminderMessage(reminder.message));
      this.scheduleReminder(reminder, queue);
    }, delay);
  }

  private cancelReminder(reminder: ReminderConfig): void {
    if (reminder.timerId !== null) {
      clearTimeout(reminder.timerId);
      reminder.timerId = null;
    }
  }

  private scheduleCustomReminder(
    custom: CustomReminderConfig,
    queue: MessageQueue,
  ): void {
    this.cancelCustomReminder(custom);
    if (!custom.enabled) return;

    const fireAt = getCustomNextFireTime(custom);
    const delay = Math.max(fireAt.getTime() - Date.now(), 1000);

    console.log(
      `[reminders] Scheduled custom ${custom.slot}: "${custom.message}" for ${fireAt.toLocaleTimeString()} (in ${Math.round(delay / 60000)}min)`,
    );

    custom.timerId = setTimeout(() => {
      if (!custom.enabled) return;
      queue.push(buildReminderMessage(custom.message));
      this.scheduleCustomReminder(custom, queue);
    }, delay);
  }

  private cancelCustomReminder(custom: CustomReminderConfig): void {
    if (custom.timerId !== null) {
      clearTimeout(custom.timerId);
      custom.timerId = null;
    }
  }
}
