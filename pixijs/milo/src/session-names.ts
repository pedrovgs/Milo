import { createNoRepeatPicker } from "./random.ts";

const FUNNY_NAMES = [
  "Biscuit",
  "Noodle",
  "Pretzel",
  "Muffin",
  "Pickle",
  "Waffle",
  "Nugget",
  "Turnip",
  "Sprocket",
  "Pebble",
  "Coconut",
  "Truffle",
  "Pistachio",
  "Crouton",
  "Dumpling",
  "Walnut",
  "Gizmo",
  "Acorn",
  "Pudding",
  "Baguette",
];

const pickName = createNoRepeatPicker(FUNNY_NAMES);
const sessionNames = new Map<string, string>();

export function getSessionName(sessionId: string): string {
  let name = sessionNames.get(sessionId);
  if (!name) {
    name = pickName();
    sessionNames.set(sessionId, name);
  }
  return name;
}
