#!/bin/bash
# Kring server install (Ubuntu 22.04/24.04, Arm or x86). Safe to run again: it updates instead.
set -euo pipefail
REPO="${KRING_REPO:-https://github.com/deliusjrpit-dotcom/kring.git}"
APP=/opt/kring/app
git config --global --add safe.directory "$APP" || true
echo "== Kring install started $(date)"

# 1. Swap (helps the AI on small servers)
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 2. Firewall: Oracle's Ubuntu images only allow SSH, open web ports
if command -v iptables >/dev/null; then
  for p in 80 443; do iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport $p -j ACCEPT; done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || true
fi

# 3. Node.js 22
if ! node -v 2>/dev/null | grep -qE '^v(2[2-9]|[3-9][0-9])'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# 4. App code
id kring >/dev/null 2>&1 || useradd -r -m -d /opt/kring -s /usr/sbin/nologin kring
if [ -d "$APP/.git" ]; then git -C "$APP" pull --ff-only; else git clone "$REPO" "$APP"; fi
cd "$APP"
npm ci --omit=dev --omit=optional

# 5. AI Guardian (Python)
[ -d /opt/kring/venv ] || python3 -m venv /opt/kring/venv
/opt/kring/venv/bin/pip install --upgrade pip
/opt/kring/venv/bin/pip install nudenet onnxruntime tokenizers fastapi uvicorn python-multipart numpy
/opt/kring/venv/bin/python ai/download_models.py

# 6. Settings
IP=$(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')
DOMAIN="${KRING_DOMAIN:-$(echo "$IP" | tr . -).sslip.io}"
if [ ! -f .env ]; then
  cat > .env <<ENV
OWNER_EMAIL=
CONTACT_EMAIL=
APP_URL=https://$DOMAIN
DOMAIN=$DOMAIN
FFMPEG=ffmpeg
FFPROBE=ffprobe
AI_URL=http://127.0.0.1:8000
LLM_URL=http://127.0.0.1:11434
LLM_MODEL=mistral
ENV
fi
mkdir -p data && chown -R kring:kring /opt/kring

# 7. Services
cat > /etc/systemd/system/kring-ai.service <<UNIT
[Unit]
Description=Kring AI Guardian
After=network.target
[Service]
User=kring
WorkingDirectory=$APP/ai
ExecStart=/opt/kring/venv/bin/uvicorn app:app --host 127.0.0.1 --port 8000
Restart=always
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/kring.service <<UNIT
[Unit]
Description=Kring
After=network.target kring-ai.service
[Service]
User=kring
WorkingDirectory=$APP
Environment=NODE_ENV=production PORT=3000
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning server.js
Restart=always
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now kring-ai kring
systemctl restart kring-ai kring

# 8. HTTPS with Caddy (free certificate, automatic)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update && apt-get install -y caddy
fi
cat > /etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	encode zstd gzip
	request_body {
		max_size 320MB
	}
	reverse_proxy 127.0.0.1:3000
}
CADDY
systemctl restart caddy

# 9. AI team model (Mistral) – big download, runs last
if ! command -v ollama >/dev/null; then curl -fsSL https://ollama.com/install.sh | sh; fi
systemctl enable --now ollama || true
sleep 5; ollama pull "$(grep ^LLM_MODEL= .env | cut -d= -f2 || echo mistral)" || true

# 10. Update helper: run "sudo kring-update" later to get the newest version
cat > /usr/local/bin/kring-update <<'UPD'
#!/bin/bash
set -e
cd /opt/kring/app && sudo -u kring git pull --ff-only && npm ci --omit=dev --omit=optional && chown -R kring:kring /opt/kring && systemctl restart kring kring-ai && echo "Kring updated"
UPD
chmod +x /usr/local/bin/kring-update
echo "== Kring ready: https://$DOMAIN  ($(date))"
