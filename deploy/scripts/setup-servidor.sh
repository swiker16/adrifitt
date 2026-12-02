#!/usr/bin/env bash
# Prepares a fresh Hetzner server (Ubuntu 24.04) for AdriFitt. Run ONCE as root:
#   ssh root@IP 'bash -s' < deploy/scripts/setup-servidor.sh
# What it does:
#   - user "adrifit" (sudo + docker) with the same SSH key as root
#   - SSH only with keys, root cannot log in (checked before closing anything, so you are not locked out)
#   - firewall (ufw): only SSH, 80 and 443; fail2ban against SSH brute force
#   - automatic security updates (reboot at 04:30 if one needs it)
#   - 2 GB swap, Spanish time zone, Docker + Compose, nightly backup cron
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Ejecútalo como root." >&2; exit 1; }
USER_NAME=adrifit
BASE=/opt/adrifit
log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }

[[ -s /root/.ssh/authorized_keys ]] || { echo "root no tiene clave SSH (/root/.ssh/authorized_keys). Crea el servidor con tu clave SSH." >&2; exit 1; }

log "Actualizando el sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get -y -q -o Dpkg::Options::=--force-confold upgrade
apt-get -y -q install ca-certificates curl git ufw fail2ban unattended-upgrades openssl cron

log "Zona horaria Europe/Madrid"
timedatectl set-timezone Europe/Madrid

log "Usuario $USER_NAME"
if ! id "$USER_NAME" &>/dev/null; then
  adduser --disabled-password --gecos "AdriFitt" "$USER_NAME"
fi
install -d -m 700 -o "$USER_NAME" -g "$USER_NAME" "/home/$USER_NAME/.ssh"
install -m 600 -o "$USER_NAME" -g "$USER_NAME" /root/.ssh/authorized_keys "/home/$USER_NAME/.ssh/authorized_keys"
echo "$USER_NAME ALL=(ALL) NOPASSWD:ALL" > "/etc/sudoers.d/90-$USER_NAME"
chmod 440 "/etc/sudoers.d/90-$USER_NAME"
visudo -cf "/etc/sudoers.d/90-$USER_NAME" >/dev/null

log "SSH: solo con clave y sin root"
cat > /etc/ssh/sshd_config.d/99-adrifit.conf <<'CONF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
PubkeyAuthentication yes
MaxAuthTries 4
X11Forwarding no
CONF
sshd -t
systemctl reload ssh

log "Cortafuegos: SSH, 80 y 443"
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable
systemctl enable --now fail2ban

log "Actualizaciones de seguridad automáticas"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
CONF
cat > /etc/apt/apt.conf.d/52adrifit-upgrades <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
Unattended-Upgrade::Remove-Unused-Dependencies "true";
CONF

log "Swap de 2 GB"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
echo 'vm.swappiness=10' > /etc/sysctl.d/90-adrifit.conf
sysctl -q --system

log "Docker"
if ! command -v docker &>/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
mkdir -p /etc/docker
cat > /etc/docker/daemon.json <<'CONF'
{
  "log-driver": "local",
  "log-opts": { "max-size": "10m", "max-file": "5" }
}
CONF
systemctl restart docker
usermod -aG docker "$USER_NAME"

log "Carpetas en $BASE"
install -d -o "$USER_NAME" -g "$USER_NAME" "$BASE" "$BASE/backups" "$BASE/migracion"
chmod 700 "$BASE/backups" "$BASE/migracion"

log "Copia de seguridad cada noche a las 03:30"
cat > /etc/cron.d/adrifit-backup <<CONF
# AdriFitt: database + files to Object Storage (deploy/scripts/backup.sh). Log in $BASE/backups/backup.log
30 3 * * * $USER_NAME [ -x $BASE/app/deploy/scripts/backup.sh ] && $BASE/app/deploy/scripts/backup.sh >> $BASE/backups/backup.log 2>&1
CONF
chmod 644 /etc/cron.d/adrifit-backup

log "Listo. Desde ahora entra con:  ssh $USER_NAME@$(curl -fsS -4 -m 5 https://ifconfig.me 2>/dev/null || hostname -I | cut -d' ' -f1)"
echo "   (root ya no puede entrar por SSH). Siguiente paso: clonar el repo en $BASE/app (ver deploy/README.md)."
