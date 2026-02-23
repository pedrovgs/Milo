import { describe, it, expect } from "vitest";
import { truncateText, shortPath } from "../domain/text.ts";

describe("truncateText", () => {
  it("returns text unchanged when shorter than max length", () => {
    expect(truncateText("hello", 10)).toBe("hello");
  });

  it("returns text unchanged when exactly max length", () => {
    expect(truncateText("hello", 5)).toBe("hello");
  });

  it("truncates and appends ellipsis when text exceeds max length", () => {
    expect(truncateText("hello world", 8)).toBe("hello...");
  });

  it("handles very short max length", () => {
    expect(truncateText("hello world", 4)).toBe("h...");
  });

  it("handles empty string", () => {
    expect(truncateText("", 10)).toBe("");
  });
});

describe("shortPath", () => {
  it("returns the last two path segments", () => {
    expect(shortPath("/home/user/project/src/main.ts")).toBe("src/main.ts");
  });

  it("returns just the filename when there is only one segment", () => {
    expect(shortPath("main.ts")).toBe("main.ts");
  });

  it("returns the last two segments for a two-segment path", () => {
    expect(shortPath("src/main.ts")).toBe("src/main.ts");
  });

  it("handles deeply nested paths by returning only the last two", () => {
    expect(shortPath("/a/b/c/d/e/f.ts")).toBe("e/f.ts");
  });
});
