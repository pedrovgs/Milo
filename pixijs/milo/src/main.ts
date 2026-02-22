import { Application, Sprite } from "pixi.js";
import {
  MessageQueue,
  MiloMessage,
  connectToClaudeEventStream,
} from "./events.ts";
import { SpeechBubble } from "./bubble.ts";
import {
  IDLE_ANIMATIONS,
  AnimationState,
  preloadAllAnimations,
} from "./animations.ts";
import { createNoRepeatPicker } from "./random.ts";

const GREETINGS = [
  "Hi! 👋",
  "Hey there! 😄",
  "Woof woof! 🐶",
  "Hello, friend! 🤗",
  "Ready to work! 💪",
  "What's up? 🎉",
  "Hiya! 🐾",
  "Let's go! 🚀",
  "Hey hey! ✨",
  "Howdy! 🤠",
];

(async () => {
  const app = new Application();
  await app.init({
    backgroundAlpha: 0,
    resizeTo: window,
    preference: "webgl",
  });
  document.getElementById("pixi-container")!.appendChild(app.canvas);

  const animations = await preloadAllAnimations();

  const firstTextures = animations.get(IDLE_ANIMATIONS[0])!;
  const character = new Sprite(firstTextures[0]);
  character.anchor.set(0.5, 1);
  character.position.set(
    app.screen.width - (character.width * 0.5) / 2,
    app.screen.height,
  );
  character.scale.set(0.5);
  app.stage.addChild(character);

  const bubble = new SpeechBubble();
  bubble.container.position.set(
    character.x - 90,
    character.y - character.height * character.scale.y - 100,
  );
  app.stage.addChild(bubble.container);
  const pickGreeting = createNoRepeatPicker(GREETINGS);
  bubble.show(pickGreeting());

  const animState = new AnimationState(animations, character, firstTextures);
  const messageQueue = new MessageQueue();

  app.ticker.add(() => {
    const now = performance.now();

    if (animState.pausing) {
      if (!animState.isPauseOver(now)) return;
      animState.clearPause();

      if (animState.barking && bubble.isVisible) {
        bubble.hide();
      }

      if (messageQueue.length > 0) {
        const msg = messageQueue.shift()!;
        logBarkMessage(msg, messageQueue.length);
        animState.startBark();
        showBubbleForMessage(bubble, msg);
      } else {
        animState.startIdle();
      }
      return;
    }

    animState.advanceFrame(now);
    bubble.update();
  });

  messageQueue.onMessage((msg) => {
    logQueuedMessage(msg, messageQueue.length);
  });

  connectToClaudeEventStream(messageQueue);
})();

function showBubbleForMessage(bubble: SpeechBubble, msg: MiloMessage): void {
  if (msg.raw.event === "SessionStart") {
    bubble.show("Hello! 👋");
  } else if (msg.raw.event === "SessionEnd") {
    bubble.show("Bye bye! 🐾");
  } else if (msg.text) {
    bubble.show(msg.text);
  } else if (msg.kind === "task_completed") {
    bubble.show("All done! ✅");
  }
}

function logBarkMessage(msg: MiloMessage, remaining: number): void {
  const preview = msg.text
    ? msg.text.length > 80
      ? msg.text.slice(0, 80) + "..."
      : msg.text
    : "(no text)";
  console.log(
    `%c[milo] Barking for ${msg.kind}: ${preview} (remaining: ${remaining})`,
    "color: #ff8a65; font-weight: bold",
  );
}

function logQueuedMessage(msg: MiloMessage, queueLength: number): void {
  const preview = msg.text
    ? msg.text.length > 100
      ? msg.text.slice(0, 100) + "..."
      : msg.text
    : "(no text)";
  const color =
    msg.kind === "user_prompt"
      ? "color: #81c784; font-weight: bold"
      : msg.kind === "task_started"
        ? "color: #ce93d8; font-weight: bold"
        : msg.kind === "task_completed"
          ? "color: #4fc3f7; font-weight: bold"
          : msg.kind === "tool_activity"
            ? "color: #e0e0e0; font-weight: bold"
            : "color: #ffb74d; font-weight: bold";
  console.log(
    `%c[milo] Queued ${msg.kind}: ${preview} (queue: ${queueLength})`,
    color,
  );
}
