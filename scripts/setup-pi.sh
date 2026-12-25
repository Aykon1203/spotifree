#!/usr/bin/env bash
set -euo pipefail

# Runs ON the Raspberry Pi 4B to install Node.js 22 (if missing),
# create ~/Music, and install & start the spotifree systemd auto-start service.

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="${USER:-$(whoami)}"
HOME_DIR="$(eval echo "~${RUN_USER}")"
MUSIC_DIR="${MUSIC_DIR:-${HOME_DIR}/Music}"
PORT="${PORT:-4173}"

echo "==> [1/4] Checking Node.js installation..."
if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  echo "Installing Node.js 22 LTS (ARM64)..."
  sudo apt-get update -y
  sudo apt-get install -y ca-certificates curl gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "Node.js version: $(node -v)"

echo "==> [2/4] Ensuring music folder exists at ${MUSIC_DIR} & installing speaker drivers..."
mkdir -p "${MUSIC_DIR}"
cd "${APP_DIR}"
if [ -f "${APP_DIR}/package.json" ]; then
  npm install --omit=dev --no-audit --no-fund
fi

echo "==> [3/4] Installing systemd auto-start service (spotifree.service)..."
NODE_BIN="$(command -v node)"
sudo tee /etc/systemd/system/spotifree.service >/dev/null <<EOF
[Unit]
Description=SpotiFree Music NAS & PWA Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${RUN_USER}
WorkingDirectory=${APP_DIR}
Environment=PORT=${PORT}
Environment=HOST=0.0.0.0
Environment=MUSIC_DIR=${MUSIC_DIR}
ExecStart=${NODE_BIN} ${APP_DIR}/server.mjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

echo "==> [4/4] Enabling and starting spotifree.service..."
sudo systemctl daemon-reload
sudo systemctl enable spotifree.service
sudo systemctl restart spotifree.service
sleep 1
sudo systemctl status spotifree.service --no-pager -l || true

PI_IP="$(hostname -I | awk '{print $1}')"
echo ""
echo "======================================================"
echo "  SpotiFree is LIVE on your Raspberry Pi!"
echo "======================================================"
echo "  Open on Laptop/Phone: http://$(hostname).local:${PORT}"
if [ -n "${PI_IP}" ]; then
  echo "  Or by IP Address    : http://${PI_IP}:${PORT}"
fi
echo "  Music Folder on SD  : ${MUSIC_DIR}"
echo "  Auto-starts on boot : YES (sudo systemctl status spotifree)"
echo "======================================================"
