// Hook handler: reads stdin JSON from Claude Code, POSTs to the event server.
// Must always exit 0 to never block Claude Code.

import * as fs from "node:fs";
import * as readline from "node:readline";

const PORT = process.env.CLAUDE_EVENT_PORT || "6271";
const ENDPOINT = `http://localhost:${PORT}/events`;
const DEBUG_LOG = "/tmp/milo-hook-debug.log";

function debug(msg: string): void {
  try {
    fs.appendFileSync(DEBUG_LOG, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {
    // ignore
  }
}

/**
 * Read the transcript JSONL file and extract the last assistant text message.
 * This is how we get Claude's actual response — the hook events don't include it.
 */
async function extractLastAssistantMessage(
  transcriptPath: string
): Promise<string | null> {
  try {
    const stream = fs.createReadStream(transcriptPath, { encoding: "utf-8" });
    const rl = readline.createInterface({ input: stream });

    let lastAssistantText: string | null = null;

    for await (const line of rl) {
      if (!line.trim()) continue;
      try {
        const entry = JSON.parse(line);
        if (entry.type !== "assistant") continue;

        const content = entry.message?.content;
        if (typeof content === "string" && content.trim()) {
          lastAssistantText = content.trim();
        } else if (Array.isArray(content)) {
          // Find the last text block in this message
          for (let i = content.length - 1; i >= 0; i--) {
            const block = content[i];
            if (
              block &&
              typeof block === "object" &&
              block.type === "text" &&
              typeof block.text === "string" &&
              block.text.trim()
            ) {
              lastAssistantText = block.text.trim();
              break;
            }
          }
        }
      } catch {
        // Skip malformed lines
      }
    }

    return lastAssistantText;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }

  const input = Buffer.concat(chunks).toString("utf-8").trim();
  if (!input) {
    return;
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(input);
  } catch {
    return;
  }

  // For Stop events, enrich the payload with Claude's actual response text
  const eventName = payload.hook_event_name as string | undefined;
  const transcriptPath = payload.transcript_path as string | undefined;

  debug(`Event: ${eventName}, transcript_path: ${transcriptPath ?? "MISSING"}`);

  if (eventName === "Stop" && transcriptPath) {
    debug(`Reading transcript: ${transcriptPath}`);
    const exists = fs.existsSync(transcriptPath);
    debug(`Transcript exists: ${exists}`);
    const assistantMessage = await extractLastAssistantMessage(transcriptPath);
    debug(`Extracted assistant message: ${assistantMessage ? assistantMessage.slice(0, 200) : "NULL"}`);
    if (assistantMessage) {
      payload.assistant_message = assistantMessage;
    }
  }

  try {
    await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(2000),
    });
  } catch {
    // Server down or timeout — silently ignore
  }
}

main().catch(() => {
  // Never fail
  process.exit(0);
});
