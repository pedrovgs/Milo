import { beforeAll, describe, it, expect } from "vitest";
import { MessageQueue } from "../domain/message-queue.ts";
import type { AgentEvent, MiloMessage } from "../domain/types.ts";

let classifyEventFn: (event: AgentEvent) => MiloMessage | null;

function classifyEvent(event: AgentEvent): MiloMessage | null {
  if (!classifyEventFn) {
    throw new Error("classifyEvent not initialized");
  }
  return classifyEventFn(event);
}

beforeAll(async () => {
  Object.defineProperty(globalThis, "navigator", {
    value: { language: "en-US" },
    configurable: true,
  });

  const classifier = await import("../domain/event-classifier.ts");
  classifyEventFn = classifier.classifyEvent;
});

function makeEvent(
  event: string,
  data: Record<string, unknown> = {},
  overrides: Partial<AgentEvent> = {},
): AgentEvent {
  return {
    event,
    timestamp: Date.now(),
    session_id: `test-session-${event}`,
    data,
    ...overrides,
  };
}

describe("classifyEvent", () => {
  it("classifies SessionStart as task_started", () => {
    const result = classifyEvent(makeEvent("SessionStart"));

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("task_started");
    expect(result!.text).toBeNull();
  });

  it("classifies TaskCompleted as task_completed", () => {
    const result = classifyEvent(
      makeEvent("TaskCompleted", { assistant_message: "All done!" }),
    );

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("task_completed");
    expect(result!.text).toBe("All done!");
  });

  it("classifies Stop as task_completed", () => {
    const result = classifyEvent(
      makeEvent("Stop", { message: "Stopped by user" }),
    );

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("task_completed");
    expect(result!.text).toBe("Stopped by user");
  });

  it("classifies TaskCompleted with no message as task_completed with null text", () => {
    const result = classifyEvent(makeEvent("TaskCompleted"));

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("task_completed");
    expect(result!.text).toBeNull();
  });

  it("classifies SessionEnd as user_canceled", () => {
    const result = classifyEvent(makeEvent("SessionEnd"));

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("user_canceled");
    expect(result!.text).toBeNull();
  });

  it("classifies PreToolUse with a known tool as tool_activity", () => {
    const knownTools = [
      "Edit",
      "Write",
      "Bash",
      "Task",
      "WebSearch",
      "WebFetch",
    ];

    for (const tool of knownTools) {
      const result = classifyEvent(
        makeEvent("PreToolUse", { tool_name: tool }),
      );

      expect(result).not.toBeNull();
      expect(result!.kind).toBe("tool_activity");
      expect(result!.text).toBeTruthy();
    }
  });

  it("returns null for PreToolUse with an unknown tool", () => {
    const result = classifyEvent(
      makeEvent("PreToolUse", { tool_name: "UnknownTool" }),
    );

    expect(result).toBeNull();
  });

  it("returns null for PreToolUse without a tool name", () => {
    const result = classifyEvent(makeEvent("PreToolUse"));

    expect(result).toBeNull();
  });

  it("returns null for UserPromptSubmit", () => {
    expect(classifyEvent(makeEvent("UserPromptSubmit"))).toBeNull();
  });

  it("returns null for Notification", () => {
    expect(classifyEvent(makeEvent("Notification"))).toBeNull();
  });

  it("returns null for unknown event types", () => {
    expect(classifyEvent(makeEvent("SomeOtherEvent"))).toBeNull();
  });

  it("includes session name and timestamp in the result", () => {
    const event = makeEvent("SessionStart");
    const result = classifyEvent(event);

    expect(result).not.toBeNull();
    expect(result!.sessionName).toBeTruthy();
    expect(result!.timestamp).toBe(event.timestamp);
  });

  it("includes displayText with session name prefix", () => {
    const event = makeEvent("SessionStart");
    const result = classifyEvent(event);

    expect(result).not.toBeNull();
    expect(result!.displayText).toContain(result!.sessionName);
  });

  it("enriches Edit tool activity with file path context", () => {
    const result = classifyEvent(
      makeEvent("PreToolUse", {
        tool_name: "Edit",
        tool_input: { file_path: "/home/user/project/src/main.ts" },
      }),
    );

    expect(result).not.toBeNull();
    expect(result!.text).toContain("src/main.ts");
  });

  it("enriches Bash tool activity with command context", () => {
    const result = classifyEvent(
      makeEvent("PreToolUse", {
        tool_name: "Bash",
        tool_input: { command: "npm install" },
      }),
    );

    expect(result).not.toBeNull();
    expect(result!.text).toContain("npm install");
  });

  it("truncates long Bash commands in context", () => {
    const longCommand =
      "very-long-command-name --with-many-flags --and-more-flags --keep-going";
    const result = classifyEvent(
      makeEvent("PreToolUse", {
        tool_name: "Bash",
        tool_input: { command: longCommand },
      }),
    );

    expect(result).not.toBeNull();
    expect(result!.text!.length).toBeLessThan(longCommand.length + 50);
    expect(result!.text).toContain("...");
  });

  it("extracts hostname from WebFetch tool context", () => {
    const result = classifyEvent(
      makeEvent("PreToolUse", {
        tool_name: "WebFetch",
        tool_input: { url: "https://docs.example.com/api/v2" },
      }),
    );

    expect(result).not.toBeNull();
    expect(result!.text).toContain("docs.example.com");
  });

  it("extracts Bash command before pipe or &&", () => {
    const result = classifyEvent(
      makeEvent("PreToolUse", {
        tool_name: "Bash",
        tool_input: { command: "git status && git diff" },
      }),
    );

    expect(result).not.toBeNull();
    expect(result!.text).toContain("git status");
  });

  it("prefers assistant_message over message in TaskCompleted", () => {
    const result = classifyEvent(
      makeEvent("TaskCompleted", {
        assistant_message: "primary text",
        message: "fallback text",
      }),
    );

    expect(result).not.toBeNull();
    expect(result!.text).toBe("primary text");
  });

  it("classifies codex session_start kind", () => {
    const result = classifyEvent(
      makeEvent(
        "task_started",
        {},
        { provider: "codex", kind: "session_start" },
      ),
    );

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("task_started");
    expect(result!.text).toBeNull();
  });

  it("classifies codex task_completed using last_agent_message", () => {
    const result = classifyEvent(
      makeEvent(
        "task_complete",
        { last_agent_message: "Codex done" },
        { provider: "codex", kind: "task_completed" },
      ),
    );

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("task_completed");
    expect(result!.text).toBe("Codex done");
  });

  it("classifies codex exec_command as Bash tool activity", () => {
    const result = classifyEvent(
      makeEvent(
        "function_call",
        { tool_name: "exec_command", tool_input: { cmd: "npm test" } },
        { provider: "codex", kind: "tool_start" },
      ),
    );

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("tool_activity");
    expect(result!.text).toContain("npm test");
  });

  it("classifies codex web_search_end as tool activity", () => {
    const result = classifyEvent(
      makeEvent(
        "web_search_end",
        { query: "latest tauri window flags" },
        { provider: "codex", kind: "web_search_end" },
      ),
    );

    expect(result).not.toBeNull();
    expect(result!.kind).toBe("tool_activity");
    expect(result!.text).toContain("tauri");
  });
});

describe("MessageQueue", () => {
  function makeMiloMessage(kind: string = "task_started"): MiloMessage {
    return {
      kind: kind as MiloMessage["kind"],
      text: null,
      displayText: "[TestSession]\nHello!",
      sessionName: "TestSession",
      timestamp: Date.now(),
    };
  }

  it("starts empty", () => {
    const queue = new MessageQueue();
    expect(queue.length).toBe(0);
  });

  it("increments length on push", () => {
    const queue = new MessageQueue();

    queue.push(makeMiloMessage());
    expect(queue.length).toBe(1);

    queue.push(makeMiloMessage());
    expect(queue.length).toBe(2);
  });

  it("returns items in FIFO order via shift", () => {
    const queue = new MessageQueue();
    const first = makeMiloMessage("task_started");
    const second = makeMiloMessage("task_completed");

    queue.push(first);
    queue.push(second);

    expect(queue.shift()).toBe(first);
    expect(queue.shift()).toBe(second);
  });

  it("returns undefined when shifting from an empty queue", () => {
    const queue = new MessageQueue();
    expect(queue.shift()).toBeUndefined();
  });

  it("decrements length on shift", () => {
    const queue = new MessageQueue();
    queue.push(makeMiloMessage());
    queue.push(makeMiloMessage());

    queue.shift();
    expect(queue.length).toBe(1);

    queue.shift();
    expect(queue.length).toBe(0);
  });

  it("notifies listeners when a message is pushed", () => {
    const queue = new MessageQueue();
    const received: MiloMessage[] = [];
    queue.onMessage((msg) => received.push(msg));

    const msg = makeMiloMessage();
    queue.push(msg);

    expect(received).toHaveLength(1);
    expect(received[0]).toBe(msg);
  });

  it("notifies multiple listeners", () => {
    const queue = new MessageQueue();
    let countA = 0;
    let countB = 0;
    queue.onMessage(() => countA++);
    queue.onMessage(() => countB++);

    queue.push(makeMiloMessage());

    expect(countA).toBe(1);
    expect(countB).toBe(1);
  });

  it("does not notify listeners on shift", () => {
    const queue = new MessageQueue();
    let notified = false;
    queue.push(makeMiloMessage());

    queue.onMessage(() => {
      notified = true;
    });
    queue.shift();

    expect(notified).toBe(false);
  });
});
