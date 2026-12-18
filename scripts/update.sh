#!/usr/bin/env bash
# =====================================================================
# DynMapSI — mise à jour : sauvegarde, récupération du code, reconstruction
#   ./scripts/update.sh
# =====================================================================
source "$(dirname "$0")/_lib.sh"
need_docker

step "1. Sauvegarde avant mise à jour"
"$ROOT/scripts/backup.sh"

step "2. Récupération du code"
before="$(git rev-parse --short HEAD)"
git pull --ff-only
after="$(git rev-parse --short HEAD)"
if [ "$before" = "$after" ]; then ok "Déjà à jour ($after)"; else ok "$before → $after"; git --no-pager log --oneline "$before..$after" | head -20; fi

# Heure de retour affichée par la page de maintenance de Caddy pendant la reconstruction
mkdir -p "$ROOT/deploy/maintenance"
printf '{"end":"%s"}\n' "$(date -u -d '+10 min' +%FT%TZ)" > "$ROOT/deploy/maintenance/info.json"

step "3. Reconstruction et redémarrage"
docker compose up -d --build
wait_healthy
docker image prune -f >/dev/null && ok "Anciennes images supprimées"
