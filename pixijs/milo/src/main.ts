import { Application, Assets, Sprite, Texture } from "pixi.js";

interface ClaudeEvent {
  event: string;
  timestamp: number;
  session_id: string;
  data: Record<string, unknown>;
}

interface HistoryMessage {
  type: "history";
  events: ClaudeEvent[];
}

type ServerMessage = ClaudeEvent | HistoryMessage;

function isHistoryMessage(msg: ServerMessage): msg is HistoryMessage {
  return "type" in msg && msg.type === "history";
}

function logEvent(event: ClaudeEvent): void {
  const time = new Date(event.timestamp).toLocaleTimeString();
  console.log(
    `[claude] ${time} | ${event.event} | session: ${event.session_id}`,
    event.data
  );
}

function connectToClaudeEventStream(onEvent: (event: ClaudeEvent) => void): void {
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
        onEvent(msg);
      }
    } catch (err) {
      console.error("[claude] Failed to parse message:", err);
    }
  });

  ws.addEventListener("close", () => {
    console.log("[claude] Disconnected, reconnecting in 3s...");
    setTimeout(() => connectToClaudeEventStream(onEvent), 3000);
  });

  ws.addEventListener("error", () => {
    // close event will fire after this, triggering reconnect
  });
}

const IDLE_ANIMATIONS = ["idle1", "idle2", "idle3", "idle4", "idle5"];
const FRAMES_PER_ANIMATION = 145;
const FRAME_DURATION_MS = 42;

async function loadAnimationTextures(name: string): Promise<Texture[]> {
  const textures: Texture[] = [];
  for (let i = 1; i <= FRAMES_PER_ANIMATION; i++) {
    const frameNum = String(i).padStart(3, "0");
    const texture = await Assets.load(`/assets/${name}/${name}-frame-${frameNum}.png`);
    textures.push(texture);
  }
  return textures;
}

(async () => {
  const app = new Application();
  await app.init({ backgroundAlpha: 0, resizeTo: window });
  document.getElementById("pixi-container")!.appendChild(app.canvas);

  // Preload all idle animation textures
  const idleAnimations: Map<string, Texture[]> = new Map();
  for (const name of IDLE_ANIMATIONS) {
    const textures = await loadAnimationTextures(name);
    idleAnimations.set(name, textures);
  }

  // Create the character sprite with the first frame of the first animation
  const firstTextures = idleAnimations.get(IDLE_ANIMATIONS[0])!;
  const character = new Sprite(firstTextures[0]);
  character.anchor.set(0.5, 1);
  character.position.set(app.screen.width / 2, app.screen.height);
  character.scale.set(0.5);
  app.stage.addChild(character);

  // Animation state
  let currentFrameIndex = 0;
  let currentTextures = firstTextures;
  let lastFrameTime = 0;
  let pausing = false;
  let pauseUntil = 0;
  const PAUSE_BETWEEN_ANIMATIONS_MS = 800;

  function pickRandomIdleAnimation(): Texture[] {
    const name = IDLE_ANIMATIONS[Math.floor(Math.random() * IDLE_ANIMATIONS.length)];
    return idleAnimations.get(name)!;
  }

  // Animation loop
  app.ticker.add(() => {
    const now = performance.now();

    if (pausing) {
      if (now >= pauseUntil) {
        pausing = false;
        currentTextures = pickRandomIdleAnimation();
        currentFrameIndex = 0;
        character.texture = currentTextures[0];
        lastFrameTime = now;
      }
      return;
    }

    if (now - lastFrameTime >= FRAME_DURATION_MS) {
      lastFrameTime = now;
      currentFrameIndex++;

      if (currentFrameIndex >= currentTextures.length) {
        // Animation finished — pause before picking next
        pausing = true;
        pauseUntil = now + PAUSE_BETWEEN_ANIMATIONS_MS;
        return;
      }

      character.texture = currentTextures[currentFrameIndex];
    }
  });

  connectToClaudeEventStream(() => {
    // Placeholder for future event-driven behavior
  });
})();
