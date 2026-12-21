#!/usr/bin/env bash
# Puts Dakghor on a fresh Ubuntu server (22.04 or 24.04, x86 or ARM). Run it again any time: it keeps your data.
#   curl -fsSL https://raw.githubusercontent.com/NEXTGENALVA2/Alvas/main/deploy/install.sh | sudo bash
#   (with your own domain:  ... | sudo DOMAIN=app.your-shop.com bash)
set -euo pipefail
REPO=${REPO:-https://github.com/NEXTGENALVA2/Alvas.git}
DIR=${DIR:-/opt/dakghor}
say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }

say "Updating the system and installing Docker"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl ca-certificates openssl iptables-persistent >/dev/null || apt-get install -y -qq git curl ca-certificates openssl >/dev/null
command -v docker >/dev/null || curl -fsSL https://get.docker.com | sh >/dev/null

# Small free servers run out of memory while building; 4 GB of swap prevents that.
if ! swapon --show | grep -q /swapfile; then
  say "Adding 4 GB of swap"
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Oracle's Ubuntu images block web traffic inside the server too, not only in the cloud console.
say "Opening ports 80 and 443"
for p in 80 443; do iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT; done
iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || iptables -I INPUT 1 -p udp --dport 443 -j ACCEPT
command -v netfilter-persistent >/dev/null && netfilter-persistent save >/dev/null 2>&1 || true

say "Getting the code"
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull --ff-only; else git clone --depth 1 "$REPO" "$DIR"; fi
cd "$DIR/deploy"

if [ ! -f .env ]; then
  say "Writing deploy/.env with new secret keys"
  IP=$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)
  # No domain yet: sslip.io gives this IP a free name that https works with.
  DOMAIN=${DOMAIN:-$(echo "$IP" | tr . -).sslip.io}
  cat > .env <<ENV
# Made by install.sh on $(date -u +%F). Keep it secret; back it up somewhere safe.
DOMAIN=$DOMAIN
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -hex 32)
SHOW_DEMO_LOGIN=false
STORAGE_DRIVER=local
STORAGE_LIMIT_MB=2048

# Fill these in yourself when you have them, then run: sudo bash $DIR/deploy/update.sh
# ANTHROPIC_API_KEY=
# OPENAI_API_KEY=
# SMTP_HOST=smtp.gmail.com
# SMTP_PORT=587
# SMTP_USER=
# SMTP_PASS=
# MAIL_FROM=
# META_APP_ID=
# META_APP_SECRET=
# META_VERIFY_TOKEN=
# CHANNELS_LIVE=false
ENV
  chmod 600 .env
fi
DOMAIN=$(grep ^DOMAIN= .env | cut -d= -f2)

say "Building and starting (the first time takes 10 to 20 minutes)"
docker compose up -d --build
docker image prune -f >/dev/null

say "Daily backup at 03:00 (kept 14 days in $DIR/backups)"
echo "0 3 * * * root bash $DIR/deploy/backup.sh >> /var/log/dakghor-backup.log 2>&1" > /etc/cron.d/dakghor-backup

say "Waiting for the site"
for i in $(seq 90); do curl -fsS "https://$DOMAIN/health" >/dev/null 2>&1 && break; sleep 5; done
if curl -fsS "https://$DOMAIN/health" >/dev/null 2>&1; then
  say "Done. Open https://$DOMAIN"
  echo "First time: open the link and sign up your shop. That login becomes the owner."
else
  echo "The site is not answering on https://$DOMAIN yet. Check: ports 80/443 open in the cloud console, then: sudo docker compose -f $DIR/deploy/docker-compose.yml logs --tail 50"
fi
