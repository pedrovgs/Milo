import { Application, Sprite, Texture } from "pixi.js";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { MessageQueue } from "./domain/message-queue.ts";
import type {
  MiloMessage,
  MiloMessageKind,
  MiloConfig,
} from "./domain/types.ts";
import { SpeechBubble } from "./bubble.ts";
import {
  IDLE_ANIMATIONS,
  AnimationState,
  preloadAllAnimations,
} from "./animations.ts";
import { createNoRepeatPicker } from "./random.ts";
import { locale } from "./i18n/index.ts";
import { connectToClaudeEventStream } from "./infrastructure/claude-event-stream.ts";
import { startReminders } from "./infrastructure/tauri-reminders.ts";
import { setMuted } from "./infrastructure/bark-audio.ts";

const LOG_COLORS: Record<MiloMessageKind, string> = {
  user_prompt: "color: #81c784; font-weight: bold",
  task_started: "color: #ce93d8; font-weight: bold",
  task_completed: "color: #4fc3f7; font-weight: bold",
  tool_activity: "color: #e0e0e0; font-weight: bold",
  user_canceled: "color: #ffb74d; font-weight: bold",
};

function truncateForLog(text: string | null, maxLength: number): string {
  if (!text) return "(no text)";
  return text.length > maxLength ? text.slice(0, maxLength) + "..." : text;
}

function logMessage(label: string, msg: MiloMessage, queueSize: number): void {
  const preview = truncateForLog(msg.text, 80);
  console.log(
    `%c[milo] ${label} ${msg.kind}: ${preview} (queue: ${queueSize})`,
    LOG_COLORS[msg.kind],
  );
}

let sizeFactor = 1.0;

(async () => {
  const app = new Application();
  await app.init({
    backgroundAlpha: 0,
    resizeTo: window,
    preference: "webgl",
    resolution: window.devicePixelRatio || 2,
    autoDensity: true,
  });
  document.getElementById("pixi-container")!.appendChild(app.canvas);
  const appWindow = getCurrentWindow();
  const setDragActive = (active: boolean) =>
    invoke("set_drag_active", { active }).catch((error) => {
      console.error("[milo] Failed to set drag active state:", error);
    });

  let positionLocked = true;
  const updateDragCursor = () => {
    const cursor = positionLocked ? "default" : "grab";
    document.body.style.cursor = cursor;
    app.canvas.style.cursor = cursor;
  };
  updateDragCursor();

  listen<boolean>("position-lock-changed", (e) => {
    positionLocked = e.payload;
    if (positionLocked) {
      void setDragActive(false);
    }
    console.log(
      `[milo] position lock: ${positionLocked ? "locked (click-through)" : "unlocked (draggable)"}`,
    );
    updateDragCursor();
  });
  app.canvas.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (!positionLocked) {
      app.canvas.style.cursor = "grabbing";
      void setDragActive(true);
      void appWindow.startDragging().catch((error) => {
        console.error("[milo] Failed to start dragging:", error);
      });
    }
  });
  app.canvas.addEventListener("pointerup", () => {
    void setDragActive(false);
  });
  app.canvas.addEventListener("pointercancel", () => {
    void setDragActive(false);
  });
  window.addEventListener("pointerup", () => {
    void setDragActive(false);
    if (!positionLocked) {
      app.canvas.style.cursor = "grab";
    }
  });
  window.addEventListener("blur", () => {
    void setDragActive(false);
  });

  const animations = await preloadAllAnimations();
  const character = createCharacter(app, animations);
  const bubble = createBubble(app, character);
  const messageQueue = new MessageQueue();

  function layout(): void {
    const charScale = 0.5 * sizeFactor;
    character.scale.set(charScale);
    character.position.set(
      app.screen.width - character.width / 2,
      app.screen.height,
    );

    bubble.setBaseScale(sizeFactor);
    bubble.container.position.set(
      character.x - 90 * sizeFactor,
      character.y - character.height * character.scale.y - 100 * sizeFactor,
    );

    const bounds = character.getBounds();
    void invoke("set_sprite_hit_zone", {
      zone: {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
      },
    }).catch((error) => {
      console.error("[milo] Failed to update sprite hit zone:", error);
    });
  }

  listen<number>("size-changed", (e) => {
    sizeFactor = e.payload;
    setTimeout(layout, 100);
  });

  const animState = new AnimationState(
    animations,
    character,
    animations.get(IDLE_ANIMATIONS[0])!,
    () => (messageQueue.length > 0 ? "bark" : "idle"),
  );

  const MESSAGE_INTERVAL_MS = 1500;
  let nextDisplayAt = 0;

  app.ticker.add(() => {
    const now = performance.now();
    animState.tick(now);

    if (now >= nextDisplayAt && messageQueue.length > 0) {
      const msg = messageQueue.shift()!;
      logMessage("Showing", msg, messageQueue.length);
      bubble.show(msg.displayText);
      nextDisplayAt = now + MESSAGE_INTERVAL_MS;
    }

    if (messageQueue.length === 0 && bubble.isVisible && bubble.canHide) {
      bubble.hide();
    }

    bubble.update();
  });

  const config = await invoke<MiloConfig>("get_config");
  sizeFactor = config.size_factor;
  layout();
  setMuted(config.muted);

  connectToClaudeEventStream(messageQueue);
  startReminders(messageQueue, config);
})();

function createCharacter(
  app: Application,
  animations: Map<string, Texture[]>,
): Sprite {
  const firstTextures = animations.get(IDLE_ANIMATIONS[0])!;
  const character = new Sprite(firstTextures[0]);
  character.anchor.set(0.5, 1);
  character.position.set(
    app.screen.width - (character.width * 0.5) / 2,
    app.screen.height,
  );
  character.scale.set(0.5);
  app.stage.addChild(character);
  return character;
}

function createBubble(app: Application, character: Sprite): SpeechBubble {
  const bubble = new SpeechBubble();
  bubble.container.position.set(
    character.x - 90,
    character.y - character.height * character.scale.y - 100,
  );
  app.stage.addChild(bubble.container);

  const pickGreeting = createNoRepeatPicker(locale().greetings);
  bubble.show(pickGreeting());

  return bubble;
}
