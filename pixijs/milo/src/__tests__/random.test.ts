import { describe, it, expect } from "vitest";
import { createNoRepeatPicker } from "../random.ts";

describe("createNoRepeatPicker", () => {
  it("returns the only item when given a single-element array", () => {
    const pick = createNoRepeatPicker(["only"]);
    expect(pick()).toBe("only");
    expect(pick()).toBe("only");
    expect(pick()).toBe("only");
  });

  it("never returns the same item twice consecutively", () => {
    const items = ["a", "b", "c", "d", "e"];
    const pick = createNoRepeatPicker(items);

    let previous = pick();
    for (let i = 0; i < 200; i++) {
      const current = pick();
      expect(current).not.toBe(previous);
      previous = current;
    }
  });

  it("only returns items from the original array", () => {
    const items = [10, 20, 30];
    const pick = createNoRepeatPicker(items);

    for (let i = 0; i < 100; i++) {
      expect(items).toContain(pick());
    }
  });

  it("eventually returns every item in a multi-element array", () => {
    const items = ["x", "y", "z"];
    const pick = createNoRepeatPicker(items);
    const seen = new Set<string>();

    for (let i = 0; i < 100; i++) {
      seen.add(pick());
    }

    expect(seen).toEqual(new Set(items));
  });

  it("works with a two-element array alternating picks", () => {
    const pick = createNoRepeatPicker(["heads", "tails"]);

    const first = pick();
    const second = pick();
    const third = pick();

    expect(first).not.toBe(second);
    expect(second).not.toBe(third);
  });

  it("returns undefined when given an empty array", () => {
    const pick = createNoRepeatPicker<string>([]);
    expect(pick()).toBeUndefined();
  });

  it("maintains independent state across multiple pickers", () => {
    const pickerA = createNoRepeatPicker(["a", "b"]);
    const pickerB = createNoRepeatPicker(["a", "b"]);

    const a1 = pickerA();
    const b1 = pickerB();

    expect(["a", "b"]).toContain(a1);
    expect(["a", "b"]).toContain(b1);

    const a2 = pickerA();
    expect(a2).not.toBe(a1);

    const b2 = pickerB();
    expect(b2).not.toBe(b1);
  });
});
