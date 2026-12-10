#!/usr/bin/env bash
set -euo pipefail

# Automated Ubuntu 22.04/24.04 Setup Script for a 2 GB RAM AWS Lightsail Instance
echo "=== 1. Adding 2 GB Swap File (prevents Vite build OOM on 2 GB RAM) ==="
if [ ! -f /swapfile ]; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "=== 2. Installing Node.js 20, PostgreSQL, Nginx, and PM2 ==="
sudo apt-get update -y
sudo apt-get install -y curl git nginx postgresql postgresql-contrib
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo npm install -g pm2

echo "=== 3. Creating PostgreSQL Database & User ==="
DB_PASS="${1:-ChangeThisStrongPostgresPassword!}"
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='mcq_user'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE USER mcq_user WITH PASSWORD '${DB_PASS}';"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='mcq_bank'" | grep -q 1 || \
  sudo -u postgres psql -c "CREATE DATABASE mcq_bank OWNER mcq_user;"

echo "=== 4. Tuning PostgreSQL for 2 GB RAM Lightsail ==="
PG_CONF=$(sudo -u postgres psql -t -P format=unaligned -c 'SHOW config_file;')
sudo sed -i "s/^#*shared_buffers.*/shared_buffers = 256MB/" "$PG_CONF"
sudo sed -i "s/^#*work_mem.*/work_mem = 4MB/" "$PG_CONF"
sudo sed -i "s/^#*max_connections.*/max_connections = 50/" "$PG_CONF"
sudo systemctl restart postgresql

echo "=== Setup Complete! ==="
echo "Next steps inside your mcq-platform directory:"
echo "  1. cp .env.example .env && nano .env  (set DATABASE_URL with your DB password & JWT_SECRET)"
echo "  2. npm run install:all && npm run build"
echo "  3. pm2 start server/index.js --name mcq-platform && pm2 save && pm2 startup"
echo "  4. Copy deploy/nginx.conf to /etc/nginx/sites-available/mcq-platform and reload nginx"
