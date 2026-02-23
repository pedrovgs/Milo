import type { ClaudeEvent, ServerMessage } from "../domain/types.ts";
import { classifyEvent, isHistoryMessage } from "../domain/event-classifier.ts";
import { MessageQueue } from "../domain/message-queue.ts";

function logEvent(event: ClaudeEvent): void {
  const time = new Date(event.timestamp).toLocaleTimeString();
  console.log(
    `[claude] ${time} | ${event.event} | session: ${event.session_id}`,
    event.data,
  );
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
