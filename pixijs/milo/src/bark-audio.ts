import { createNoRepeatPicker } from "./random.ts";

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

export function playRandomBark(): void {
  const audio = pickBark();
  audio.currentTime = 0;
  audio.play().catch(() => {});
}
