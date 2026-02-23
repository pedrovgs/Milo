import { listen } from "@tauri-apps/api/event";
import { createNoRepeatPicker } from "../random.ts";

const BARK_FILES = [
  "assets/sounds/bark1.wav",
  "assets/sounds/bark2.wav",
  "assets/sounds/bark3.wav",
  "assets/sounds/bark4.wav",
  "assets/sounds/bark5.wav",
];

const audioElements: HTMLAudioElement[] = BARK_FILES.map((src) => {
  const audio = new Audio(src);
  audio.preload = "auto";
  audio.volume = 0.2;
  return audio;
});

const pickBark = createNoRepeatPicker(audioElements);

let isMuted = false;

listen<boolean>("mute-toggled", (e) => {
  isMuted = e.payload;
});

export function setMuted(value: boolean): void {
  isMuted = value;
}

export function playRandomBark(): void {
  if (isMuted) return;
  const audio = pickBark();
  audio.currentTime = 0;
  audio.play().catch(() => {});
}
