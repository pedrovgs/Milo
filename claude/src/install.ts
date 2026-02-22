import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { HOOK_EVENTS } from "./types.js";

const HOOK_SCRIPT = path.resolve(__dirname, "hook.js");

interface HookEntry {
  type: "command";
  command: string;
}

interface HookMatcher {
  matcher: string;
  hooks: HookEntry[];
}

interface Settings {
  hooks?: Record<string, HookMatcher[]>;
  [key: string]: unknown;
}

function getGlobalSettingsPath(): string {
  return path.join(
    process.env.HOME || process.env.USERPROFILE || "~",
    ".claude",
    "settings.json"
  );
}

function getProjectSettingsPath(): string {
  return path.join(process.cwd(), ".claude", "settings.json");
}

function readSettings(filePath: string): Settings {
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(content);
  } catch {
    return {};
  }
}

function writeSettings(filePath: string, settings: Settings): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(settings, null, 2) + "\n");
}

function buildHookCommand(): string {
  return `node ${HOOK_SCRIPT}`;
}

function installHooks(settingsPath: string): void {
  const settings = readSettings(settingsPath);
  const command = buildHookCommand();

  if (!settings.hooks) {
    settings.hooks = {};
  }

  for (const event of HOOK_EVENTS) {
    const hookEntry: HookMatcher = {
      matcher: "",
      hooks: [{ type: "command", command }],
    };

    const existing = settings.hooks[event];
    if (existing) {
      // Check if our hook is already installed
      const alreadyInstalled = existing.some((m) =>
        m.hooks.some((h) => h.command.includes("hook.js"))
      );
      if (alreadyInstalled) {
        // Update the command path in case it changed
        for (const matcher of existing) {
          for (const hook of matcher.hooks) {
            if (hook.command.includes("hook.js")) {
              hook.command = command;
            }
          }
        }
        continue;
      }
      existing.push(hookEntry);
    } else {
      settings.hooks[event] = [hookEntry];
    }
  }

  writeSettings(settingsPath, settings);
  console.log(`Hooks installed to: ${settingsPath}`);
  console.log(`Hook command: ${command}`);
  console.log(`Events registered: ${HOOK_EVENTS.length}`);
}

function uninstallHooks(settingsPath: string): void {
  const settings = readSettings(settingsPath);

  if (!settings.hooks) {
    console.log("No hooks found in settings.");
    return;
  }

  let removed = 0;
  for (const event of HOOK_EVENTS) {
    const matchers = settings.hooks[event];
    if (!matchers) continue;

    settings.hooks[event] = matchers.filter(
      (m) => !m.hooks.some((h) => h.command.includes("hook.js"))
    );

    if (settings.hooks[event].length === 0) {
      delete settings.hooks[event];
    }

    removed++;
  }

  if (Object.keys(settings.hooks).length === 0) {
    delete settings.hooks;
  }

  writeSettings(settingsPath, settings);
  console.log(`Hooks removed from: ${settingsPath}`);
  console.log(`Events cleaned: ${removed}`);
}

async function askQuestion(question: string, options: string[]): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const prompt = `${question}\n${options.map((o, i) => `  ${i + 1}. ${o}`).join("\n")}\n> `;

  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      const idx = parseInt(answer, 10) - 1;
      if (idx >= 0 && idx < options.length) {
        resolve(options[idx]);
      } else {
        resolve(options[0]);
      }
    });
  });
}

async function main(): Promise<void> {
  const action = process.argv[2] || "install";

  if (action !== "install" && action !== "uninstall") {
    console.log("Usage: node install.js [install|uninstall]");
    process.exit(1);
  }

  const choice = await askQuestion(
    `Where should hooks be ${action}ed?`,
    [
      `Global (~/.claude/settings.json)`,
      `Project (.claude/settings.json)`,
    ]
  );

  const settingsPath = choice.startsWith("Global")
    ? getGlobalSettingsPath()
    : getProjectSettingsPath();

  if (action === "install") {
    installHooks(settingsPath);
  } else {
    uninstallHooks(settingsPath);
  }
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
