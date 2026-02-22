import { Assets, Sprite, Texture } from "pixi.js";
import { createNoRepeatPicker } from "./random.ts";

export const IDLE_ANIMATIONS = ["idle1", "idle2", "idle3", "idle4", "idle5"];
export const BARK_ANIMATIONS = ["bark1", "bark2", "bark3"];
const FRAMES_PER_ANIMATION = 145;
const FRAME_DURATION_MS = 42;
const PAUSE_BETWEEN_ANIMATIONS_MS = 800;
const BARK_PAUSE_MS = 200;

export async function loadAnimationTextures(name: string): Promise<Texture[]> {
  const textures: Texture[] = [];
  for (let i = 1; i <= FRAMES_PER_ANIMATION; i++) {
    const frameNum = String(i).padStart(3, "0");
    const texture = await Assets.load(
      `assets/${name}/${name}-frame-${frameNum}.png`,
    );
    textures.push(texture);
  }
  return textures;
}

export async function preloadAllAnimations(): Promise<Map<string, Texture[]>> {
  const animations = new Map<string, Texture[]>();
  for (const name of [...IDLE_ANIMATIONS, ...BARK_ANIMATIONS]) {
    const textures = await loadAnimationTextures(name);
    animations.set(name, textures);
  }
  return animations;
}

export type CycleCompleteCallback = () => "bark" | "idle";

export class AnimationState {
  private currentFrameIndex = 0;
  private currentTextures: Texture[];
  private lastFrameTime = 0;
  private currentFrameDuration = FRAME_DURATION_MS;
  private pausing = false;
  private pauseUntil = 0;
  private _barking = false;
  private onCycleComplete: CycleCompleteCallback;

  private readonly animations: Map<string, Texture[]>;
  private readonly character: Sprite;
  private readonly pickIdleName: () => string;
  private readonly pickBarkName: () => string;

  constructor(
    animations: Map<string, Texture[]>,
    character: Sprite,
    initialTextures: Texture[],
    onCycleComplete: CycleCompleteCallback,
  ) {
    this.animations = animations;
    this.character = character;
    this.currentTextures = initialTextures;
    this.onCycleComplete = onCycleComplete;
    this.pickIdleName = createNoRepeatPicker(IDLE_ANIMATIONS);
    this.pickBarkName = createNoRepeatPicker(BARK_ANIMATIONS);
  }

  get barking(): boolean {
    return this._barking;
  }

  tick(now: number): void {
    if (this.pausing) {
      if (now < this.pauseUntil) return;
      this.transitionToNextCycle();
      return;
    }
    this.advanceFrame(now);
  }

  private transitionToNextCycle(): void {
    this.pausing = false;
    const next = this.onCycleComplete();
    if (next === "bark") {
      this.playBark();
    } else {
      this.playIdle();
    }
  }

  private playBark(): void {
    this._barking = true;
    this.playAnimation(this.animations.get(this.pickBarkName())!);
  }

  private playIdle(): void {
    this._barking = false;
    this.playAnimation(this.animations.get(this.pickIdleName())!);
  }

  private advanceFrame(now: number): void {
    if (now - this.lastFrameTime < this.currentFrameDuration) return;

    this.lastFrameTime = now;
    this.currentFrameIndex++;

    if (this.currentFrameIndex >= this.currentTextures.length) {
      this.pausing = true;
      this.pauseUntil =
        now + (this._barking ? BARK_PAUSE_MS : PAUSE_BETWEEN_ANIMATIONS_MS);
      return;
    }

    this.character.texture = this.currentTextures[this.currentFrameIndex];
  }

  private playAnimation(textures: Texture[]): void {
    this.currentTextures = textures;
    this.currentFrameIndex = 0;
    this.currentFrameDuration = this.randomFrameDuration();
    this.character.texture = textures[0];
    this.lastFrameTime = performance.now();
    this.pausing = false;
  }

  private randomFrameDuration(): number {
    const speed = 0.75 + Math.random() * 0.5;
    return Math.round(FRAME_DURATION_MS / speed);
  }
}
