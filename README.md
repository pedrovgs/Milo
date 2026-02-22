# Milo

Milo is a desktop pet companion for [Claude Code](https://docs.anthropic.com/en/docs/claude-code). It sits as a transparent overlay in the bottom-right corner of your screen and reacts to Claude Code activity in real time — barking, showing speech bubbles, and playing sounds as Claude edits files, runs commands, searches the web, and more.

```
┌──────────────┐  stdin/JSON  ┌──────────┐  HTTP POST  ┌──────────────┐  WebSocket  ┌──────────────────┐
│  Claude Code  │ ──────────▶ │  hook.js  │ ──────────▶ │  server.js   │ ──────────▶ │  Milo (Tauri +   │
│  (any event)  │             │           │             │  :6271       │             │  PixiJS overlay)  │
└──────────────┘             └──────────┘             └──────────────┘             └──────────────────┘
```

## Project Structure

```
milo/
├── claude/                  # Claude Code event stream server
│   ├── src/
│   │   ├── types.ts         # Event types and payload interfaces
│   │   ├── hook.ts          # Hook handler — reads stdin, POSTs to server
│   │   ├── server.ts        # WebSocket + HTTP server (port 6271)
│   │   └── install.ts       # Installs/uninstalls hooks in Claude settings
│   └── bin/                 # CLI entry points
├── pixijs/
│   ├── art/                 # Source animation frames
│   └── milo/                # Tauri v2 + PixiJS desktop app
│       ├── src/
│       │   ├── main.ts      # App entry, animation loop, message queue
│       │   ├── animations.ts # Animation state machine (idle/bark)
│       │   ├── bubble.ts    # Speech bubble overlay
│       │   ├── events.ts    # WebSocket client for Claude events
│       │   ├── bark-audio.ts # Bark sound effects
│       │   └── random.ts    # No-repeat random picker utility
│       ├── public/assets/   # Animation frames + sound files
│       └── src-tauri/       # Tauri v2 Rust backend
│           ├── src/lib.rs   # Window setup (transparent, click-through)
│           └── tauri.conf.json
└── tools/
    └── sprite-extractor/    # Extracts animation frames from video files
```

## Prerequisites

- **Node.js** >= 20
- **Rust** stable >= 1.77.2 (`rustup default stable`)
- **npm**

## Getting Started

### 1. Set up the Claude event server

```bash
cd claude
npm install
npm run build
npm run install-hooks
npm start
```

This registers Claude Code hooks that forward all lifecycle events to a local WebSocket server on port 6271. See [`claude/README.md`](claude/README.md) for full details.

### 2. Run Milo in development mode

```bash
cd pixijs/milo
npm install
npm run tauri:dev
```

This starts the Vite dev server (port 8080) and opens the Tauri window — a transparent, frameless overlay pinned to the bottom-right of your screen. Changes to the TypeScript/PixiJS code hot-reload automatically.

### 3. Build the production app

```bash
cd pixijs/milo
npm run tauri:build
```

Output:
- `src-tauri/target/release/bundle/macos/Milo.app`
- `src-tauri/target/release/bundle/dmg/Milo_0.1.0_aarch64.dmg`

### 4. Run the built app

```bash
open pixijs/milo/src-tauri/target/release/bundle/macos/Milo.app
```

## How It Works

1. **Claude Code** fires hook events (session start, tool use, task complete, etc.) which are piped to `hook.js` via stdin.
2. **The event server** (`claude/`) receives these via HTTP POST, stores them in a ring buffer, and broadcasts them over WebSocket.
3. **Milo** (`pixijs/milo/`) connects to the WebSocket stream, classifies each event, queues a message, and triggers:
   - A **bark animation** (randomly chosen, no repeats)
   - A **speech bubble** with context about what Claude is doing
   - A **bark sound effect** (randomly chosen, no repeats)
4. Between events, Milo plays **idle animations** in a loop.

## Tauri Window Configuration

The desktop overlay is configured as:
- **Transparent** background (no visible window chrome)
- **Frameless** (no title bar or decorations)
- **Always on top** of other windows
- **Click-through** enabled (clicks pass through transparent areas)
- **Hidden from Dock/taskbar**
- **Positioned** at the bottom-right corner of the screen

## Available Scripts

| Directory | Command | Description |
|-----------|---------|-------------|
| `claude/` | `npm start` | Start the event stream server |
| `claude/` | `npm run install-hooks` | Register hooks in Claude Code settings |
| `claude/` | `npm run uninstall-hooks` | Remove hooks from Claude Code settings |
| `pixijs/milo/` | `npm run tauri:dev` | Development mode with hot reload |
| `pixijs/milo/` | `npm run tauri:build` | Build the production `.app` bundle |
| `pixijs/milo/` | `npm run dev` | Run PixiJS frontend only (browser) |

## License

Apache License 2.0 — see [LICENSE](LICENSE).
