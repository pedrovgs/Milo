// Hook handler: reads stdin JSON from Claude Code, POSTs to the event server.
// Must always exit 0 to never block Claude Code.

const PORT = process.env.CLAUDE_EVENT_PORT || "6271";
const ENDPOINT = `http://localhost:${PORT}/events`;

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
