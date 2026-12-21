#!/usr/bin/env bash
# Takes the newest code from GitHub and restarts. Your data and deploy/.env stay.
set -euo pipefail
cd "$(dirname "$0")"
bash backup.sh
git -C .. pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
echo "Updated."
