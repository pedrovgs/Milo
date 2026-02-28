import type { AgentEvent, ServerMessage } from "../domain/types.ts";
import { classifyEvent, isHistoryMessage } from "../domain/event-classifier.ts";
import { MessageQueue } from "../domain/message-queue.ts";

function logEvent(event: AgentEvent): void {
  const time = new Date(event.timestamp).toLocaleTimeString();
  const provider = event.provider ?? "unknown";
  const kind = event.kind ?? "unknown";
  console.log(
    `[stream] ${time} | ${provider}:${event.event} (${kind}) | session: ${event.session_id}`,
    event.data,
  );
}

export function connectToAgentEventStream(messageQueue: MessageQueue): void {
  const url = "ws://localhost:6271";
  const ws = new WebSocket(url);

  ws.addEventListener("open", () => {
    console.log("[stream] Connected to event stream");
  });

  ws.addEventListener("message", (e) => {
    try {
      const msg: ServerMessage = JSON.parse(e.data as string);

      if (isHistoryMessage(msg)) {
        console.log(`[stream] Received ${msg.events.length} history events`);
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
      console.error("[stream] Failed to parse message:", err);
    }
  });

  ws.addEventListener("close", () => {
    console.log("[stream] Disconnected, reconnecting in 3s...");
    setTimeout(() => connectToAgentEventStream(messageQueue), 3000);
  });

  ws.addEventListener("error", () => {
    // close event will fire after this, triggering reconnect
  });
}

// Backward-compatible alias while callers migrate.
export const connectToClaudeEventStream = connectToAgentEventStream;
