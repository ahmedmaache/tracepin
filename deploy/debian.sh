#!/bin/bash
# Fresh Debian 12 installation. Run as root. No inbound ports opened.
set -euo pipefail
source /etc/os-release
[[ $EUID == 0 && $ID == debian && $VERSION_ID == 12 && -d /run/systemd/system ]] || { echo 'Requires Debian 12 with systemd and root.'; exit 1; }
base=/opt/tracepin
unit=/etc/systemd/system/tracepin.service
for target in "$base" /var/lib/tracepin "$unit" /etc/tracepin.env; do
  if [[ -e $target || -L $target ]]; then echo "Already exists: $target"; exit 1; fi
done
if getent passwd tracepin || getent group tracepin || systemctl cat tracepin.service >/dev/null 2>&1; then echo 'Tracepin already configured'; exit 1; fi
case $(dpkg --print-architecture) in
 amd64) arch=x64; hash=4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb ;;
 arm64) arch=arm64; hash=6e51a2ada00f0011cc266f65d98922b403d7ad88f809ca2aa615a5fe1ce6e86c ;;
 *) echo 'Requires amd64 or arm64'; exit 1 ;;
esac
umask 022
apt-get update
apt-get install -y --no-install-recommends ca-certificates git curl xz-utils openssl iproute2
listeners=$(ss -H -ltn '( sport = :3000 or sport = :3100 )')
[[ -z $listeners ]] || { echo 'Port 3000 or 3100 already occupied'; exit 1; }
tmp=$(mktemp -d)
cd "$tmp"
curl -fsSL "https://nodejs.org/dist/v24.22.3/node-v24.22.3-linux-$arch.tar.xz" -o node.tar.xz
echo "$hash  node.tar.xz" | sha256sum -c -
install -d "$base/node"
tar -xJf node.tar.xz --strip-components=1 -C "$base/node"
unlink node.tar.xz
cd "$base"
rmdir "$tmp"
export PATH="$base/node/bin:/usr/bin:/bin"
npm install -g --ignore-scripts pnpm@11.25.0
/usr/sbin/useradd --system --create-home --home-dir /var/lib/tracepin --shell /usr/sbin/nologin tracepin
install -d -o tracepin -g tracepin "$base/app"
cd "$base/app"
as_app() { /usr/sbin/runuser -u tracepin -- env -i HOME=/var/lib/tracepin PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 "$@"; }
as_app git clone --no-checkout https://github.com/ahmedmaache/tracepin.git .
as_app git checkout --detach 0aac63f303b9dbf79f0562b9d7c976c1efd73010
as_app pnpm install --frozen-lockfile
as_app pnpm build
cd "$base"
cat > "$unit" <<'UNIT'
[Unit]
Description=Tracepin private workspace
After=network.target
[Service]
User=tracepin
Group=tracepin
WorkingDirectory=/opt/tracepin/app
Environment=PATH=/opt/tracepin/node/bin:/usr/bin:/bin
Environment=DATA_DIR=/var/lib/tracepin/data
Environment=SEED_DEMO=false
Environment=WEB_HOST=127.0.0.1
Environment=API_HOST=127.0.0.1
EnvironmentFile=/etc/tracepin.env
ExecStart=/opt/tracepin/node/bin/node scripts/run.mjs start
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/tracepin
[Install]
WantedBy=multi-user.target
UNIT
umask 077
password=$(openssl rand -hex 24)
printf 'DASHBOARD_PASSWORD=%s\n' "$password" > /etc/tracepin.env
systemctl daemon-reload
systemctl enable --now tracepin.service
for i in {1..60}; do
  if curl -fsS --max-time 2 http://127.0.0.1:3100/health >/dev/null 2>&1 &&
     [[ $(curl -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/reports) == 401 ]] &&
     printf 'user = "owner:%s"\n' "$password" | curl --config - -fsS --max-time 3 http://127.0.0.1:3000/api/reports >/dev/null; then
    echo 'Tracepin verified on loopback. Login as owner using the password in /etc/tracepin.env.'
    exit 0
  fi
  sleep 2
done
echo 'Check journalctl -u tracepin.service for startup errors.' >&2
exit 1
