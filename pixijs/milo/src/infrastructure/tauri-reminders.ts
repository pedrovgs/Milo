import { listen } from "@tauri-apps/api/event";
import type { InitialConfig } from "../domain/types.ts";
import { ReminderManager } from "../domain/reminder-scheduler.ts";
import { MessageQueue } from "../domain/message-queue.ts";

export function startReminders(
  queue: MessageQueue,
  config?: InitialConfig,
): void {
  const manager = new ReminderManager();

  if (config) {
    manager.applyConfig(config);
  }

  manager.scheduleAll(queue);

  listen<{ id: string; enabled?: boolean; value?: number }>(
    "reminder-config",
    (e) => {
      const { id, enabled, value } = e.payload;
      console.log(
        `[reminders] Config update for ${id}: enabled=${enabled}, value=${value}`,
      );
      manager.updateReminder(id, { enabled, value }, queue);
    },
  );

  listen<{ slot: number; enabled?: boolean; hour?: number; repeat?: number }>(
    "custom-reminder-config",
    (e) => {
      const { slot, enabled, hour, repeat } = e.payload;
      console.log(
        `[reminders] Custom config update for slot ${slot}: enabled=${enabled}, hour=${hour}, repeat=${repeat}`,
      );
      manager.updateCustomReminder(slot, { enabled, hour, repeat }, queue);
    },
  );

  listen<{ slot: number; name: string }>("custom-reminder-name", (e) => {
    const { slot, name } = e.payload;
    console.log(`[reminders] Custom ${slot} renamed to "${name}"`);
    manager.renameCustomReminder(slot, name);
  });

  listen<{ slot: number; name: string }>("custom-reminder-added", (e) => {
    const { slot, name } = e.payload;
    console.log(`[reminders] Added custom reminder ${slot}: "${name}"`);
    manager.addCustomReminder(slot, name);
  });

  listen<{ slot: number }>("custom-reminder-removed", (e) => {
    console.log(`[reminders] Removed custom reminder ${e.payload.slot}`);
    manager.removeCustomReminder(e.payload.slot);
  });
}
