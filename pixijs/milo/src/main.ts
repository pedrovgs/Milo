import { Application, Sprite, Texture } from "pixi.js";
import {
  MessageQueue,
  MiloMessage,
  MiloMessageKind,
  connectToClaudeEventStream,
} from "./events.ts";
import { SpeechBubble } from "./bubble.ts";
import {
  IDLE_ANIMATIONS,
  AnimationState,
  preloadAllAnimations,
} from "./animations.ts";
import { createNoRepeatPicker } from "./random.ts";
import { locale } from "./i18n/index.ts";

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

  const animations = await preloadAllAnimations();
  const character = createCharacter(app, animations);

  const padding = 16;
  const bgH = character.height + padding * 2;
  const canvas = document.createElement("canvas");
  canvas.width = app.screen.width * 0.75;
  canvas.height = bgH;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, canvas.width, 0);
  grad.addColorStop(0, "rgba(0, 0, 0, 0)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0.2)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(0, 0, canvas.width, canvas.height, 20);
  ctx.fill();
  const bg = new Sprite(Texture.from(canvas));
  bg.position.set(app.screen.width * 0.25, app.screen.height - bgH);
  app.stage.addChildAt(bg, 0);
  const bubble = createBubble(app, character);
  const messageQueue = new MessageQueue();

  const animState = new AnimationState(
    animations,
    character,
    animations.get(IDLE_ANIMATIONS[0])!,
    () => {
      if (animState.barking && bubble.isVisible) {
        bubble.hide();
      }

      const msg = messageQueue.shift();
      if (msg) {
        logMessage("Barking for", msg, messageQueue.length);
        bubble.show(msg.displayText);
        return "bark";
      }
      return "idle";
    },
  );

  app.ticker.add(() => {
    animState.tick(performance.now());
    bubble.update();
  });

  messageQueue.onMessage((msg) => {
    logMessage("Queued", msg, messageQueue.length);
  });

  connectToClaudeEventStream(messageQueue);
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
