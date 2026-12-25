#!/usr/bin/env bash
set -euo pipefail

# Runs ON YOUR LAPTOP to build SpotiFree and deploy it over SSH to your Raspberry Pi 4B.
# Usage: ./scripts/deploy-to-pi.sh <pi-user>@<pi-host>
# Example: ./scripts/deploy-to-pi.sh pi@spotifree.local

if [ $# -lt 1 ]; then
  echo "Usage: $0 <pi-user>@<pi-host>"
  echo "Example: $0 pi@spotifree.local"
  exit 1
fi

TARGET="$1"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE_DIR="~/spotifree"

echo "==> [1/3] Building SpotiFree production bundle on laptop..."
cd "${ROOT_DIR}"
pnpm run build

echo "==> [2/3] Copying dist/, server/, server.mjs, and setup-pi.sh to ${TARGET}:${REMOTE_DIR}..."
ssh "${TARGET}" "mkdir -p ${REMOTE_DIR}/scripts"
tar -C "${ROOT_DIR}" -czf - dist server server.mjs package.json scripts/setup-pi.sh \
  | ssh "${TARGET}" "tar -C ${REMOTE_DIR} -xzf -"

echo "==> [3/3] Running Pi setup & starting systemd service..."
ssh -t "${TARGET}" "chmod +x ${REMOTE_DIR}/scripts/setup-pi.sh && bash ${REMOTE_DIR}/scripts/setup-pi.sh"
