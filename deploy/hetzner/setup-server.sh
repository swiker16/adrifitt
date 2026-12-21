#!/usr/bin/env bash
# Prepara un servidor nuevo de Hetzner Cloud (Ubuntu 24.04) para AdriFitt. Se ejecuta UNA vez, como root:
#   ssh root@IP 'bash -s' < deploy/hetzner/setup-server.sh
# Instala Docker y las actualizaciones de seguridad automáticas, crea el usuario "adrifitt" (con tu misma clave SSH),
# cierra el acceso SSH con contraseña y como root, añade 2 GB de swap y programa la copia diaria de la base de datos.
set -euo pipefail

if [[ $EUID -ne 0 ]]; then echo "Ejecútalo como root" >&2; exit 1; fi
if [[ ! -s /root/.ssh/authorized_keys ]]; then
  echo "root no tiene clave SSH: crea el servidor con tu clave SSH antes de cerrar el acceso con contraseña" >&2
  exit 1
fi

# If this very session logged in with a password, the SSH key doesn't work yet: closing password access
# would lock you out. (sshd logs how each login was accepted.)
if journalctl -u ssh -u sshd --since "-15 min" 2>/dev/null | grep -q "Accepted password for root"; then
  if ! journalctl -u ssh -u sshd --since "-15 min" 2>/dev/null | grep -q "Accepted publickey for root"; then
    echo "Has entrado con contraseña, no con tu clave SSH: si cerrase el acceso con contraseña te quedarías fuera." >&2
    echo "Sube tu clave pública a /root/.ssh/authorized_keys, comprueba que 'ssh root@IP' entra sin contraseña" >&2
    echo "y vuelve a lanzar el script." >&2
    exit 1
  fi
fi

export DEBIAN_FRONTEND=noninteractive
timedatectl set-timezone Europe/Madrid
apt-get update -q
apt-get upgrade -y -q
apt-get install -y -q ca-certificates curl git unattended-upgrades fail2ban

# Actualizaciones de seguridad automáticas (reinicia de madrugada si alguna lo necesita).
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
cat > /etc/apt/apt.conf.d/52adrifitt-reboot <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";
CONF

# Docker (repositorio oficial).
if ! command -v docker > /dev/null; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q
  apt-get install -y -q docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker

# Usuario de trabajo con la misma clave SSH que root.
if ! id adrifitt > /dev/null 2>&1; then
  useradd --create-home --shell /bin/bash --groups docker,sudo adrifitt
  passwd -d adrifitt > /dev/null
  echo 'adrifitt ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/adrifitt
  chmod 440 /etc/sudoers.d/adrifitt
fi
install -d -m 700 -o adrifitt -g adrifitt /home/adrifitt/.ssh
install -m 600 -o adrifitt -g adrifitt /root/.ssh/authorized_keys /home/adrifitt/.ssh/authorized_keys

# SSH solo con clave y sin root.
cat > /etc/ssh/sshd_config.d/10-adrifitt.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
CONF
systemctl reload ssh

# 2 GB de swap: margen para las builds de Maven y Angular.
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile > /dev/null
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# Copias de la base de datos cada noche a las 03:15 (hora de Madrid).
install -d -m 700 -o adrifitt -g adrifitt /var/backups/adrifitt
echo '15 3 * * * adrifitt /home/adrifitt/adrifitt/deploy/hetzner/backup.sh >> /var/backups/adrifitt/backup.log 2>&1' \
  > /etc/cron.d/adrifitt-backup

echo
echo "Servidor listo. A partir de ahora entra con: ssh adrifitt@$(hostname -I | awk '{print $1}')"
echo "Siguiente paso: README.md, «4. Bajar el código y configurar»."
