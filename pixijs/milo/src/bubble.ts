import { Container, Graphics, Text, TextStyle } from "pixi.js";
import { playRandomBark } from "./infrastructure/bark-audio.ts";
import { stripMarkdown } from "./domain/text.ts";

export { stripMarkdown } from "./domain/text.ts";

const BUBBLE_MAX_WIDTH = 400;
const BUBBLE_PADDING = 16;
const BUBBLE_RADIUS = 14;
const BUBBLE_TAIL_SIZE = 12;
const BUBBLE_ANIM_DURATION_MS = 250;
const TYPEWRITER_CHAR_MS = 30;
const MAX_DISPLAY_CHARS = 300;
const MIN_DISPLAY_AFTER_TYPING_MS = 6000;
const BUBBLE_FILL = { color: 0xffffff, alpha: 0.95 };
const BUBBLE_STROKE = { color: 0x333333, width: 2 };

export class SpeechBubble {
  readonly container: Container;
  private bg: Graphics;
  private label: Text;
  private animStart = 0;
  private animating: "in" | "out" | null = null;
  private _visible = false;
  private fullText = "";
  private typewriterStart = 0;
  private typing = false;
  private typingDoneAt = 0;
  private baseScale = 1;

  constructor() {
    this.container = new Container();
    this.container.visible = false;
    this.container.scale.set(0);

    this.bg = new Graphics();
    this.container.addChild(this.bg);

    this.label = new Text({
      text: "",
      style: new TextStyle({
        fontFamily: "'Comic Sans MS', 'Comic Sans', 'Chalkboard SE', cursive",
        fontSize: 15,
        fontWeight: "bold",
        fill: 0x222222,
        wordWrap: true,
        wordWrapWidth: BUBBLE_MAX_WIDTH - BUBBLE_PADDING * 2,
        lineHeight: 20,
      }),
    });
    this.label.position.set(BUBBLE_PADDING, BUBBLE_PADDING);
    this.container.addChild(this.label);
  }

  setBaseScale(scale: number): void {
    this.baseScale = scale;
    if (this._visible && !this.animating) {
      this.container.scale.set(scale);
    }
  }

  show(text: string): void {
    this.fullText = this.prepareDisplayText(text);
    this.layoutBubble();
    if (this._visible) {
      this.typing = true;
      this.typingDoneAt = 0;
      this.typewriterStart = performance.now();
    } else {
      this.startShowAnimation();
    }
    playRandomBark();
  }

  private prepareDisplayText(text: string): string {
    const clean = stripMarkdown(text);
    return clean.length > MAX_DISPLAY_CHARS
      ? clean.slice(0, MAX_DISPLAY_CHARS - 3) + "..."
      : clean;
  }

  private layoutBubble(): void {
    this.label.text = this.fullText;
    const textWidth = Math.min(
      this.label.width,
      BUBBLE_MAX_WIDTH - BUBBLE_PADDING * 2,
    );
    const textHeight = this.label.height;
    this.label.text = "";

    const w = textWidth + BUBBLE_PADDING * 2;
    const h = textHeight + BUBBLE_PADDING * 2;
    this.drawBubble(w, h);
    this.container.pivot.set(w + BUBBLE_TAIL_SIZE, h / 2);
  }

  private startShowAnimation(): void {
    const now = performance.now();
    this.container.visible = true;
    this._visible = true;
    this.animStart = now;
    this.animating = "in";
    this.typing = true;
    this.typingDoneAt = 0;
    this.typewriterStart = now + BUBBLE_ANIM_DURATION_MS;
  }

  hide(): void {
    if (!this._visible || this.animating === "out") return;
    this.startDismissAnimation();
  }

  get isVisible(): boolean {
    return this._visible;
  }

  get canHide(): boolean {
    return (
      !this.typing &&
      (this.typingDoneAt === 0 ||
        performance.now() - this.typingDoneAt >= MIN_DISPLAY_AFTER_TYPING_MS)
    );
  }

  update(): void {
    this.advanceTypewriter();
    this.advanceAnimation();
  }

  private advanceTypewriter(): void {
    if (!this.typing) return;
    const now = performance.now();
    const elapsed = now - this.typewriterStart;
    if (elapsed <= 0) return;

    const chars = Math.min(
      Math.floor(elapsed / TYPEWRITER_CHAR_MS),
      this.fullText.length,
    );
    this.label.text = this.fullText.slice(0, chars);
    if (chars >= this.fullText.length) {
      this.typing = false;
      this.typingDoneAt = now;
    }
  }

  private startDismissAnimation(): void {
    this.animStart = performance.now();
    this.animating = "out";
  }

  private advanceAnimation(): void {
    if (!this.animating) return;

    const elapsed = performance.now() - this.animStart;
    const t = Math.min(elapsed / BUBBLE_ANIM_DURATION_MS, 1);

    if (this.animating === "in") {
      const ease =
        t < 1 ? 1 - Math.pow(1 - t, 3) * Math.cos(t * Math.PI * 0.5) : 1;
      this.container.scale.set(ease * this.baseScale);
      this.container.alpha = t;
      if (t >= 1) this.animating = null;
    } else {
      const ease = 1 - t * t;
      this.container.scale.set(ease * this.baseScale);
      this.container.alpha = ease;
      if (t >= 1) {
        this.container.visible = false;
        this.container.scale.set(0);
        this._visible = false;
        this.animating = null;
        this.typing = false;
      }
    }
  }

  private drawBubble(w: number, h: number): void {
    this.bg.clear();

    this.bg.roundRect(0, 0, w, h, BUBBLE_RADIUS);
    this.bg.fill(BUBBLE_FILL);
    this.bg.stroke(BUBBLE_STROKE);

    const tailY = h / 2;
    this.bg.moveTo(w, tailY - BUBBLE_TAIL_SIZE);
    this.bg.lineTo(w + BUBBLE_TAIL_SIZE, tailY);
    this.bg.lineTo(w, tailY + BUBBLE_TAIL_SIZE);
    this.bg.closePath();
    this.bg.fill(BUBBLE_FILL);
    this.bg.stroke(BUBBLE_STROKE);

    this.bg.rect(
      w - 2,
      tailY - BUBBLE_TAIL_SIZE + 1,
      4,
      BUBBLE_TAIL_SIZE * 2 - 2,
    );
    this.bg.fill(BUBBLE_FILL);
  }
}
