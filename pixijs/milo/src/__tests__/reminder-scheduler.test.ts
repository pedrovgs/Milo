import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  nextDailyAt,
  nextIntervalAt,
  getNextFireTime,
  getCustomNextFireTime,
  buildReminderMessage,
  ReminderManager,
} from "../domain/reminder-scheduler.ts";
import { MessageQueue } from "../domain/message-queue.ts";
import type { ReminderConfig, CustomReminderConfig } from "../domain/types.ts";

describe("nextDailyAt", () => {
  it("returns today if the target hour is still ahead", () => {
    const now = new Date(2026, 1, 23, 10, 0, 0);
    const result = nextDailyAt(16, now);

    expect(result.getHours()).toBe(16);
    expect(result.getMinutes()).toBe(0);
    expect(result.getDate()).toBe(now.getDate());
  });

  it("returns tomorrow if the target hour has passed", () => {
    const now = new Date(2026, 1, 23, 18, 0, 0);
    const result = nextDailyAt(16, now);

    expect(result.getHours()).toBe(16);
    expect(result.getDate()).toBe(24);
  });

  it("returns tomorrow if exactly at the target hour", () => {
    const now = new Date(2026, 1, 23, 16, 0, 0, 0);
    const result = nextDailyAt(16, now);

    expect(result.getDate()).toBe(24);
  });

  it("handles midnight as target hour", () => {
    const now = new Date(2026, 1, 23, 0, 30, 0);
    const result = nextDailyAt(0, now);

    expect(result.getHours()).toBe(0);
    expect(result.getDate()).toBe(24);
  });
});

describe("nextIntervalAt", () => {
  it("returns the next interval occurrence after current time", () => {
    const now = new Date(2026, 1, 23, 1, 30, 0);
    const result = nextIntervalAt(15, 60, now);

    expect(result.getHours()).toBe(2);
    expect(result.getMinutes()).toBe(15);
  });

  it("returns the first occurrence when before any have fired", () => {
    const now = new Date(2026, 1, 23, 0, 5, 0);
    const result = nextIntervalAt(15, 60, now);

    expect(result.getHours()).toBe(0);
    expect(result.getMinutes()).toBe(15);
  });

  it("skips past occurrences that already happened", () => {
    const now = new Date(2026, 1, 23, 3, 20, 0);
    const result = nextIntervalAt(15, 60, now);

    expect(result.getHours()).toBe(4);
    expect(result.getMinutes()).toBe(15);
  });

  it("handles offset of 0", () => {
    const now = new Date(2026, 1, 23, 2, 10, 0);
    const result = nextIntervalAt(0, 60, now);

    expect(result.getHours()).toBe(3);
    expect(result.getMinutes()).toBe(0);
  });
});

describe("getNextFireTime", () => {
  it("delegates to nextDailyAt for daily reminders", () => {
    const reminder: ReminderConfig = {
      id: "test",
      message: "test",
      type: "daily",
      value: 16,
      offset: 0,
      enabled: true,
      timerId: null,
    };

    const result = getNextFireTime(reminder);
    expect(result.getHours()).toBe(16);
    expect(result.getMinutes()).toBe(0);
  });

  it("delegates to nextIntervalAt for hourly reminders", () => {
    const reminder: ReminderConfig = {
      id: "test",
      message: "test",
      type: "hourly",
      value: 60,
      offset: 15,
      enabled: true,
      timerId: null,
    };

    const result = getNextFireTime(reminder);
    expect(result.getMinutes()).toBe(15);
  });
});

describe("getCustomNextFireTime", () => {
  it("uses nextDailyAt when repeat is 0 (daily mode)", () => {
    const custom: CustomReminderConfig = {
      slot: 1,
      message: "test",
      hour: 9,
      repeat: 0,
      enabled: true,
      timerId: null,
    };

    const result = getCustomNextFireTime(custom);
    expect(result.getHours()).toBe(9);
  });

  it("uses nextIntervalAt when repeat is non-zero", () => {
    const custom: CustomReminderConfig = {
      slot: 1,
      message: "test",
      hour: 2,
      repeat: 120,
      enabled: true,
      timerId: null,
    };

    const result = getCustomNextFireTime(custom);
    expect(result).toBeInstanceOf(Date);
    expect(result.getTime()).toBeGreaterThan(Date.now());
  });
});

describe("buildReminderMessage", () => {
  it("creates a MiloMessage with bell prefix in displayText", () => {
    const msg = buildReminderMessage("Take a break!");

    expect(msg.kind).toBe("tool_activity");
    expect(msg.text).toBe("Take a break!");
    expect(msg.displayText).toBe("\u{1F514} Take a break!");
    expect(msg.sessionName).toBe("Milo");
    expect(msg.timestamp).toBeGreaterThan(0);
  });

  it("preserves the original message in the text field", () => {
    const msg = buildReminderMessage("Drink water");

    expect(msg.text).toBe("Drink water");
    expect(msg.displayText).toContain("Drink water");
    expect(msg.displayText).toMatch(/^\u{1F514} /u);
  });
});

describe("ReminderManager", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("creates with default built-in reminders", () => {
    const manager = new ReminderManager();
    const reminders = manager.getReminders();

    expect(reminders.length).toBe(3);
    expect(reminders[0].id).toBe("reminder_call_it_day");
    expect(reminders[1].id).toBe("reminder_rest");
    expect(reminders[2].id).toBe("reminder_water");
  });

  it("starts with no custom reminders", () => {
    const manager = new ReminderManager();
    expect(manager.getCustomReminders().length).toBe(0);
  });

  it("applies config to update built-in reminder states", () => {
    const manager = new ReminderManager();
    manager.applyConfig({
      reminders: [{ id: "reminder_rest", enabled: false, value: 90 }],
      custom_reminders: [],
    });

    const rest = manager.getReminders().find((r) => r.id === "reminder_rest");
    expect(rest!.enabled).toBe(false);
    expect(rest!.value).toBe(90);
  });

  it("restores custom reminders from config", () => {
    const manager = new ReminderManager();
    manager.applyConfig({
      reminders: [],
      custom_reminders: [
        { slot: 1, name: "Stretch", hour: 10, repeat: 60, enabled: true },
      ],
    });

    const customs = manager.getCustomReminders();
    expect(customs.length).toBe(1);
    expect(customs[0].message).toBe("Stretch");
    expect(customs[0].slot).toBe(1);
  });

  it("adds a custom reminder", () => {
    const manager = new ReminderManager();
    manager.addCustomReminder(5, "Stand up");

    const customs = manager.getCustomReminders();
    expect(customs.length).toBe(1);
    expect(customs[0].slot).toBe(5);
    expect(customs[0].message).toBe("Stand up");
    expect(customs[0].enabled).toBe(false);
  });

  it("removes a custom reminder", () => {
    const manager = new ReminderManager();
    manager.addCustomReminder(1, "A");
    manager.addCustomReminder(2, "B");

    manager.removeCustomReminder(1);

    const customs = manager.getCustomReminders();
    expect(customs.length).toBe(1);
    expect(customs[0].slot).toBe(2);
  });

  it("renames a custom reminder", () => {
    const manager = new ReminderManager();
    manager.addCustomReminder(1, "Old name");

    manager.renameCustomReminder(1, "New name");

    expect(manager.getCustomReminders()[0].message).toBe("New name");
  });

  it("does nothing when renaming a non-existent slot", () => {
    const manager = new ReminderManager();
    manager.renameCustomReminder(999, "Whatever");
    expect(manager.getCustomReminders().length).toBe(0);
  });

  it("does nothing when removing a non-existent slot", () => {
    const manager = new ReminderManager();
    manager.addCustomReminder(1, "Keep me");

    manager.removeCustomReminder(999);

    expect(manager.getCustomReminders().length).toBe(1);
  });

  it("schedules reminders and fires them after the delay", () => {
    vi.setSystemTime(new Date(2026, 1, 23, 15, 44, 0));
    const manager = new ReminderManager();
    const queue = new MessageQueue();

    manager.applyConfig({
      reminders: [
        { id: "reminder_call_it_day", enabled: false, value: 16 },
        { id: "reminder_water", enabled: false, value: 60 },
      ],
      custom_reminders: [],
    });

    manager.scheduleAll(queue);

    expect(queue.length).toBe(0);

    vi.advanceTimersByTime(32 * 60 * 1000);

    expect(queue.length).toBe(1);
    expect(queue.shift()!.displayText).toContain(
      "Take some rest! Look away from the screen",
    );
  });

  it("disabling a reminder prevents it from firing", () => {
    vi.setSystemTime(new Date(2026, 1, 23, 15, 0, 0));
    const manager = new ReminderManager();
    const queue = new MessageQueue();

    manager.applyConfig({
      reminders: [
        { id: "reminder_call_it_day", enabled: false, value: 16 },
        { id: "reminder_rest", enabled: false, value: 60 },
        { id: "reminder_water", enabled: false, value: 60 },
      ],
      custom_reminders: [],
    });

    manager.scheduleAll(queue);

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(queue.length).toBe(0);
  });

  it("updateReminder enables a previously disabled reminder", () => {
    vi.setSystemTime(new Date(2026, 1, 23, 15, 50, 0));
    const manager = new ReminderManager();
    const queue = new MessageQueue();

    manager.applyConfig({
      reminders: [
        { id: "reminder_call_it_day", enabled: false, value: 16 },
        { id: "reminder_rest", enabled: false, value: 60 },
        { id: "reminder_water", enabled: false, value: 60 },
      ],
      custom_reminders: [],
    });
    manager.scheduleAll(queue);

    manager.updateReminder("reminder_call_it_day", { enabled: true }, queue);

    vi.advanceTimersByTime(11 * 60 * 1000);
    expect(queue.length).toBe(1);
  });

  it("updateReminder does nothing for an unknown reminder id", () => {
    const manager = new ReminderManager();
    const queue = new MessageQueue();
    manager.updateReminder("nonexistent", { enabled: true }, queue);
    expect(queue.length).toBe(0);
  });

  it("updateCustomReminder does nothing for unknown slot", () => {
    const manager = new ReminderManager();
    const queue = new MessageQueue();
    manager.updateCustomReminder(999, { enabled: true }, queue);
    expect(queue.length).toBe(0);
  });
});
