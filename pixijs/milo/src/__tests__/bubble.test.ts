import { describe, it, expect, vi } from "vitest";

vi.mock("../bark-audio.ts", () => ({
  playRandomBark: vi.fn(),
}));

const { stripMarkdown } = await import("../bubble.ts");

describe("stripMarkdown", () => {
  it("returns plain text unchanged", () => {
    expect(stripMarkdown("Hello world")).toBe("Hello world");
  });

  it("removes inline code backticks", () => {
    expect(stripMarkdown("Use `console.log` here")).toBe(
      "Use console.log here",
    );
  });

  it("removes code blocks", () => {
    const input = "Before\n```js\nconst x = 1;\n```\nAfter";
    expect(stripMarkdown(input)).toBe("Before After");
  });

  it("removes bold markers", () => {
    expect(stripMarkdown("This is **bold** text")).toBe("This is bold text");
  });

  it("removes italic markers", () => {
    expect(stripMarkdown("This is *italic* text")).toBe("This is italic text");
  });

  it("removes bold+italic markers", () => {
    expect(stripMarkdown("This is ***strong*** text")).toBe(
      "This is strong text",
    );
  });

  it("removes underscore bold and italic markers", () => {
    expect(stripMarkdown("Use __bold__ and _italic_")).toBe(
      "Use bold and italic",
    );
  });

  it("removes headings", () => {
    expect(stripMarkdown("# Title\n## Subtitle\nBody")).toBe(
      "Title Subtitle Body",
    );
  });

  it("removes links and keeps link text", () => {
    expect(stripMarkdown("Click [here](https://example.com) now")).toBe(
      "Click here now",
    );
  });

  it("removes image syntax leaving alt text with leading bang", () => {
    // The link regex fires before the image regex, stripping [alt](url) but
    // leaving the leading "!" character. This documents the current behavior.
    expect(stripMarkdown("See ![logo](https://example.com/logo.png)")).toBe(
      "See !logo",
    );
  });

  it("removes unordered list markers", () => {
    expect(stripMarkdown("- Item one\n- Item two")).toBe("Item one Item two");
  });

  it("removes ordered list markers", () => {
    expect(stripMarkdown("1. First\n2. Second")).toBe("First Second");
  });

  it("removes horizontal rules", () => {
    expect(stripMarkdown("Above\n---\nBelow")).toBe("Above Below");
  });

  it("removes blockquote markers", () => {
    expect(stripMarkdown("> Quoted text")).toBe("Quoted text");
  });

  it("collapses multiple newlines into spaces", () => {
    expect(stripMarkdown("Line one\n\n\nLine two")).toBe("Line one Line two");
  });

  it("trims leading and trailing whitespace", () => {
    expect(stripMarkdown("  hello  ")).toBe("hello");
  });

  it("handles a complex markdown document", () => {
    const input = [
      "# Summary",
      "",
      "I updated the **configuration** file.",
      "",
      "- Changed `port` to 8080",
      "- Added [docs](https://example.com)",
      "",
      "> Note: this is important",
      "",
      "```",
      "const x = 1;",
      "```",
    ].join("\n");

    const result = stripMarkdown(input);

    expect(result).not.toContain("#");
    expect(result).not.toContain("**");
    expect(result).not.toContain("`");
    expect(result).not.toContain("[docs]");
    expect(result).not.toContain(">");
    expect(result).toContain("Summary");
    expect(result).toContain("configuration");
    expect(result).toContain("port");
    expect(result).toContain("docs");
  });

  it("returns empty string for empty input", () => {
    expect(stripMarkdown("")).toBe("");
  });

  it("handles markdown with only code blocks", () => {
    expect(stripMarkdown("```\ncode only\n```")).toBe("");
  });
});
