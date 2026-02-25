import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const LABEL = "com.pedrogomez.milo.event-server";
const PLIST_NAME = `${LABEL}.plist`;
const SERVICE_ENV_KEYS = [
  "CLAUDE_EVENT_PORT",
  "MILO_EVENT_PROVIDERS",
  "CODEX_SESSIONS_DIR",
  "CODEX_POLL_MS",
] as const;

function getLaunchAgentsDir(): string {
  const home = process.env.HOME || process.env.USERPROFILE || "~";
  return path.join(home, "Library", "LaunchAgents");
}

function getPlistPath(): string {
  return path.join(getLaunchAgentsDir(), PLIST_NAME);
}

function getLogDir(): string {
  const home = process.env.HOME || process.env.USERPROFILE || "~";
  return path.join(home, "Library", "Logs", "Milo");
}

function getNodePath(): string {
  try {
    return execSync("which node", { encoding: "utf-8" }).trim();
  } catch {
    return "/usr/local/bin/node";
  }
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function getServiceEnvVars(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const key of SERVICE_ENV_KEYS) {
    const value = process.env[key];
    if (value && value.trim().length > 0) {
      vars[key] = value.trim();
    }
  }
  return vars;
}

function buildEnvironmentVariablesXml(vars: Record<string, string>): string {
  const entries = Object.entries(vars);
  if (entries.length === 0) return "";

  const xml = entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([key, value]) =>
        `    <key>${escapeXml(key)}</key>\n    <string>${escapeXml(value)}</string>`,
    )
    .join("\n");

  return `  <key>EnvironmentVariables</key>\n  <dict>\n${xml}\n  </dict>\n`;
}

function buildPlist(): string {
  const nodePath = getNodePath();
  const serverScript = path.resolve(__dirname, "server.js");
  const logDir = getLogDir();
  const envVars = getServiceEnvVars();
  const envXml = buildEnvironmentVariablesXml(envVars);

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${nodePath}</string>
    <string>${serverScript}</string>
  </array>
${envXml}  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${logDir}/stdout.log</string>
  <key>StandardErrorPath</key>
  <string>${logDir}/stderr.log</string>
</dict>
</plist>
`;
}

function install(): void {
  const plistPath = getPlistPath();
  const logDir = getLogDir();
  const launchAgentsDir = getLaunchAgentsDir();

  // Unload first if already loaded
  if (fs.existsSync(plistPath)) {
    try {
      execSync(`launchctl unload "${plistPath}"`, { stdio: "ignore" });
    } catch {
      // Not loaded, ignore
    }
  }

  // Ensure directories exist
  if (!fs.existsSync(launchAgentsDir)) {
    fs.mkdirSync(launchAgentsDir, { recursive: true });
  }
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  // Write plist
  const plist = buildPlist();
  fs.writeFileSync(plistPath, plist);

  // Load the agent
  execSync(`launchctl load "${plistPath}"`);

  console.log(`Service installed and started.`);
  console.log(`  Plist: ${plistPath}`);
  console.log(`  Logs:  ${logDir}/`);
  const envVars = getServiceEnvVars();
  if (Object.keys(envVars).length > 0) {
    console.log("  Env:");
    for (const [key, value] of Object.entries(envVars).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      console.log(`    ${key}=${value}`);
    }
  }
  console.log(`The event server will now start automatically at login.`);
}

function uninstall(): void {
  const plistPath = getPlistPath();

  if (!fs.existsSync(plistPath)) {
    console.log("Service is not installed.");
    return;
  }

  try {
    execSync(`launchctl unload "${plistPath}"`);
  } catch {
    // Already unloaded
  }

  fs.unlinkSync(plistPath);

  console.log(`Service uninstalled.`);
  console.log(`  Removed: ${plistPath}`);
}

function status(): void {
  const plistPath = getPlistPath();

  if (!fs.existsSync(plistPath)) {
    console.log("Service is not installed.");
    return;
  }

  try {
    const output = execSync(`launchctl list "${LABEL}" 2>&1`, {
      encoding: "utf-8",
    });
    console.log(`Service is installed and loaded.`);
    console.log(output);
  } catch {
    console.log(`Service is installed but not loaded.`);
    console.log(`  Plist: ${plistPath}`);
  }
}

// CLI
const action = process.argv[2] || "install";

switch (action) {
  case "install":
    install();
    break;
  case "uninstall":
    uninstall();
    break;
  case "status":
    status();
    break;
  default:
    console.log("Usage: node service.js [install|uninstall|status]");
    process.exit(1);
}
