import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { ClaudeEvent, DEFAULT_CONFIG, ServerConfig } from "./types.js";

class EventServer {
  private config: ServerConfig;
  private history: ClaudeEvent[] = [];
  private wss!: WebSocketServer;
  private httpServer!: http.Server;

  constructor(config: Partial<ServerConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  start(): void {
    this.httpServer = http.createServer((req, res) => {
      this.handleHttp(req, res);
    });

    this.wss = new WebSocketServer({ server: this.httpServer });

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
      console.log(`[server] Claude Event Stream running on port ${this.config.port}`);
      console.log(`[server] HTTP:  http://localhost:${this.config.port}`);
      console.log(`[server] WS:    ws://localhost:${this.config.port}`);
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
          const event = this.createEvent(payload);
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

  private createEvent(payload: Record<string, unknown>): ClaudeEvent {
    return {
      event: (payload.hook_event_name as string) || "unknown",
      timestamp: Date.now(),
      session_id: (payload.session_id as string) || "unknown",
      data: payload,
    };
  }

  private pushEvent(event: ClaudeEvent): void {
    this.history.push(event);
    if (this.history.length > this.config.historySize) {
      this.history.shift();
    }

    const message = JSON.stringify(event);
    console.log(`[event] ${event.event} (session: ${event.session_id})`);

    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }
}

// CLI entry point
const port = parseInt(process.env.CLAUDE_EVENT_PORT || "6271", 10);
const server = new EventServer({ port });
server.start();
