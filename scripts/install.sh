#!/usr/bin/env bash
set -euo pipefail

BOLD='\033[1m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

MILO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"

info()  { echo -e "${BOLD}==> $1${NC}"; }
ok()    { echo -e "${GREEN}  ✔ $1${NC}"; }
warn()  { echo -e "${YELLOW}  ⚠ $1${NC}"; }
fail()  { echo -e "${RED}  ✘ $1${NC}"; exit 1; }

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

# ── Claude Event Server ───────────────────────────────────────
info "Setting up Claude event server..."

cd "$MILO_ROOT/claude"
npm install --silent
npm run build
ok "Event server built"

info "Installing Claude Code hooks..."
echo "1" | npm run install-hooks
ok "Hooks installed (global)"

info "Installing event server as login service..."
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
echo "  Just open Milo and start using Claude Code:"
echo ""
echo "    open /Applications/Milo.app"
echo ""
echo "  Useful commands:"
echo ""
echo "    Service status:     cd $MILO_ROOT/claude && npm run service-status"
echo "    Stop service:       cd $MILO_ROOT/claude && npm run uninstall-service"
echo "    Server logs:        ~/Library/Logs/Milo/"
echo ""
