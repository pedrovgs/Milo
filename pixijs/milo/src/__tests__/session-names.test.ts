import { describe, it, expect } from "vitest";
import { getSessionName } from "../session-names.ts";

describe("getSessionName", () => {
  it("returns a non-empty string for a session id", () => {
    const name = getSessionName("session-names-test-001");
    expect(name).toBeTruthy();
    expect(typeof name).toBe("string");
  });

  it("returns the same name for the same session id on repeated calls", () => {
    const first = getSessionName("session-names-test-stable-id");
    const second = getSessionName("session-names-test-stable-id");
    const third = getSessionName("session-names-test-stable-id");

    expect(first).toBe(second);
    expect(second).toBe(third);
  });

  it("assigns distinct names to distinct session ids", () => {
    const nameA = getSessionName("session-names-test-distinct-a");
    const nameB = getSessionName("session-names-test-distinct-b");
    const nameC = getSessionName("session-names-test-distinct-c");

    expect(nameA).not.toBe(nameB);
    expect(nameB).not.toBe(nameC);
    expect(nameA).not.toBe(nameC);
  });

  it("returns a name from the known funny names list", () => {
    const knownNames = [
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

    const name = getSessionName("session-names-test-known-names");
    expect(knownNames).toContain(name);
  });
});
