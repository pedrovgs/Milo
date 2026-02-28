#!/usr/bin/env bash
set -euo pipefail

BOLD='\033[1m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

MILO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROVIDERS_RAW="${MILO_EVENT_PROVIDERS:-both}"
CODEX_SESSIONS_DIR="${CODEX_SESSIONS_DIR:-$HOME/.codex/sessions}"
CODEX_POLL_MS="${CODEX_POLL_MS:-2000}"

info()  { echo -e "${BOLD}==> $1${NC}"; }
ok()    { echo -e "${GREEN}  ✔ $1${NC}"; }
warn()  { echo -e "${YELLOW}  ⚠ $1${NC}"; }
fail()  { echo -e "${RED}  ✘ $1${NC}"; exit 1; }

usage() {
  cat <<EOF
Usage: ./scripts/install.sh [options]

Options:
  --provider, --providers <claude|codex|both|comma-list>
      Event providers to enable (default: both)
  --codex-sessions-dir <path>
      Codex session root directory (default: ~/.codex/sessions)
  --codex-poll-ms <milliseconds>
      Codex session polling interval in ms (default: 2000)
  -h, --help
      Show this help
EOF
}

normalize_providers() {
  local raw
  raw="$(echo "$1" | tr '[:upper:]' '[:lower:]' | tr -d ' ')"

  if [[ "$raw" == "both" ]]; then
    echo "claude,codex"
    return
  fi

  local include_claude=0
  local include_codex=0
  IFS=',' read -r -a parts <<< "$raw"
  for part in "${parts[@]}"; do
    case "$part" in
      claude) include_claude=1 ;;
      codex) include_codex=1 ;;
      "") ;;
      *) fail "Invalid provider '$part'. Use claude, codex, or both." ;;
    esac
  done

  if [[ "$include_claude" -eq 0 && "$include_codex" -eq 0 ]]; then
    fail "At least one provider must be selected."
  fi

  if [[ "$include_claude" -eq 1 && "$include_codex" -eq 1 ]]; then
    echo "claude,codex"
  elif [[ "$include_claude" -eq 1 ]]; then
    echo "claude"
  else
    echo "codex"
  fi
}

provider_enabled() {
  local target="$1"
  [[ ",${PROVIDERS}," == *",${target},"* ]]
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --provider|--providers)
      [[ $# -ge 2 ]] || fail "Missing value for $1"
      PROVIDERS_RAW="$2"
      shift 2
      ;;
    --codex-sessions-dir)
      [[ $# -ge 2 ]] || fail "Missing value for $1"
      CODEX_SESSIONS_DIR="$2"
      shift 2
      ;;
    --codex-poll-ms)
      [[ $# -ge 2 ]] || fail "Missing value for $1"
      CODEX_POLL_MS="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      fail "Unknown option: $1"
      ;;
  esac
done

PROVIDERS="$(normalize_providers "$PROVIDERS_RAW")"

# ── Prerequisites ─────────────────────────────────────────────
info "Checking prerequisites..."

command -v node  >/dev/null 2>&1 || fail "Node.js is required. Install it from https://nodejs.org"
command -v npm   >/dev/null 2>&1 || fail "npm is required. It ships with Node.js."
command -v rustc >/dev/null 2>&1 || fail "Rust is required. Install it from https://rustup.rs"
command -v cargo >/dev/null 2>&1 || fail "Cargo is required. Install it from https://rustup.rs"

NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
if [ "$NODE_MAJOR" -lt 20 ]; then
  fail "Node.js >= 20 is required (found v$(node -v))"
fi

ok "Node.js $(node -v)"
ok "npm $(npm -v)"
ok "Rust $(rustc --version | awk '{print $2}')"
ok "Providers: $PROVIDERS"
if provider_enabled codex; then
  ok "Codex sessions dir: $CODEX_SESSIONS_DIR"
fi

# ── Milo Event Server ─────────────────────────────────────────
info "Setting up Milo event server..."

cd "$MILO_ROOT/event-stream"
npm install --silent
npm run build
ok "Event server built"

if provider_enabled claude; then
  info "Installing Claude Code hooks..."
  echo "1" | npm run install-hooks
  ok "Hooks installed (global)"
else
  warn "Skipping Claude hook installation (provider does not include claude)"
fi

if provider_enabled codex; then
  info "Checking Codex session directory..."
  if [ -d "$CODEX_SESSIONS_DIR" ]; then
    ok "Found Codex sessions at $CODEX_SESSIONS_DIR"
  else
    warn "Codex session directory not found at $CODEX_SESSIONS_DIR (events will appear after Codex creates sessions)"
  fi
fi

info "Installing event server as login service..."
MILO_EVENT_PROVIDERS="$PROVIDERS" \
CODEX_SESSIONS_DIR="$CODEX_SESSIONS_DIR" \
CODEX_POLL_MS="$CODEX_POLL_MS" \
  npm run install-service
ok "Launch agent installed (starts at login)"

# ── Milo Desktop App ─────────────────────────────────────────
info "Building Milo desktop app..."

cd "$MILO_ROOT/pixijs/milo"
npm install --silent
npm run tauri:build
ok "Milo app built"

# ── Install to /Applications (macOS) ─────────────────────────
if [[ "$OSTYPE" == darwin* ]]; then
  APP_SRC="$MILO_ROOT/pixijs/milo/src-tauri/target/release/bundle/macos/Milo.app"
  APP_DST="/Applications/Milo.app"

  if [ -d "$APP_SRC" ]; then
    info "Installing Milo.app to /Applications..."
    if [ -d "$APP_DST" ]; then
      rm -rf "$APP_DST"
    fi
    cp -R "$APP_SRC" "$APP_DST"
    ok "Milo.app installed to /Applications"
  else
    warn "Built app not found at $APP_SRC — skipping /Applications install"
  fi
fi

# ── Done ──────────────────────────────────────────────────────
echo ""
info "Installation complete!"
echo ""
echo "  The event server starts automatically at login."
echo "  Enabled providers: $PROVIDERS"
echo "  Just open Milo and start coding:"
echo ""
echo "    open /Applications/Milo.app"
echo ""
echo "  Useful commands:"
echo ""
echo "    Service status:     cd $MILO_ROOT/event-stream && npm run service-status"
echo "    Stop service:       cd $MILO_ROOT/event-stream && npm run uninstall-service"
echo "    Server logs:        ~/Library/Logs/Milo/"
echo ""
