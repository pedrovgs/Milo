import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import {
  AgentEvent,
  DEFAULT_CONFIG,
  ProviderName,
  ServerConfig,
} from "./types.js";
import { mapClaudeHookPayload } from "./providers/claude.js";
import { CodexSessionTailer } from "./providers/codex.js";

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

function parseProviders(value: string | undefined): ProviderName[] {
  if (!value) return DEFAULT_CONFIG.providers;

  const requested = value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

  if (requested.includes("both")) return ["claude", "codex"];

  const providers: ProviderName[] = [];
  if (requested.includes("claude")) providers.push("claude");
  if (requested.includes("codex")) providers.push("codex");
  return providers.length > 0 ? providers : DEFAULT_CONFIG.providers;
}

class EventServer {
  private config: ServerConfig;
  private history: AgentEvent[] = [];
  private wss!: WebSocketServer;
  private httpServer!: http.Server;
  private codexTailer: CodexSessionTailer | null = null;
  private enabledProviders = new Set<ProviderName>();

  constructor(config: Partial<ServerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.enabledProviders = new Set(this.config.providers);
  }

  start(): void {
    this.httpServer = http.createServer((req, res) => {
      this.handleHttp(req, res);
    });

    this.wss = new WebSocketServer({ server: this.httpServer });

    if (this.enabledProviders.has("codex")) {
      this.codexTailer = new CodexSessionTailer({
        sessionsDir: this.config.codexSessionsDir,
        pollMs: this.config.codexPollMs,
        onEvent: (event) => this.pushEvent(event),
      });
      this.codexTailer.start();
      console.log(
        `[codex] Session tailer started (${this.config.codexSessionsDir})`,
      );
    }

    this.wss.on("connection", (ws) => {
      console.log(
        `[ws] Client connected (total: ${this.wss.clients.size})`
      );

      if (this.config.sendHistoryOnConnect && this.history.length > 0) {
        ws.send(
          JSON.stringify({
            type: "history",
            events: this.history,
          })
        );
      }

      ws.on("close", () => {
        console.log(
          `[ws] Client disconnected (total: ${this.wss.clients.size})`
        );
      });
    });

    this.httpServer.listen(this.config.port, () => {
      console.log(`[server] Milo Event Stream running on port ${this.config.port}`);
      console.log(`[server] HTTP:  http://localhost:${this.config.port}`);
      console.log(`[server] WS:    ws://localhost:${this.config.port}`);
      console.log(
        `[server] Providers: ${Array.from(this.enabledProviders).join(", ")}`,
      );
    });
  }

  private handleHttp(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): void {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          clients: this.wss.clients.size,
          events: this.history.length,
          uptime: process.uptime(),
          providers: Array.from(this.enabledProviders),
        })
      );
      return;
    }

    if (req.method === "GET" && req.url?.startsWith("/events/history")) {
      const url = new globalThis.URL(req.url, `http://localhost:${this.config.port}`);
      const limit = parseInt(url.searchParams.get("limit") || "100", 10);
      const events = this.history.slice(-limit);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ events }));
      return;
    }

    if (req.method === "POST" && req.url === "/events") {
      let body = "";
      req.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on("end", () => {
        try {
          const payload = JSON.parse(body);
          if (!this.enabledProviders.has("claude")) {
            res.writeHead(202, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, ignored: true }));
            return;
          }

          const event = mapClaudeHookPayload(payload);
          this.pushEvent(event);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        } catch (err) {
          console.error("[server] Failed to parse event:", err);
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Invalid JSON" }));
        }
      });
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  }

  private pushEvent(event: AgentEvent): void {
    this.history.push(event);
    if (this.history.length > this.config.historySize) {
      this.history.shift();
    }

    const message = JSON.stringify(event);
    console.log(
      `[event] ${event.provider}:${event.event} (${event.kind}, session: ${event.session_id})`,
    );

    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }
}

// CLI entry point
const port = parsePositiveInt(
  process.env.CLAUDE_EVENT_PORT,
  DEFAULT_CONFIG.port,
);
const providers = parseProviders(process.env.MILO_EVENT_PROVIDERS);
const codexSessionsDir =
  process.env.CODEX_SESSIONS_DIR || DEFAULT_CONFIG.codexSessionsDir;
const codexPollMs = parsePositiveInt(
  process.env.CODEX_POLL_MS,
  DEFAULT_CONFIG.codexPollMs,
);
const server = new EventServer({
  port,
  providers,
  codexSessionsDir,
  codexPollMs,
});
server.start();
