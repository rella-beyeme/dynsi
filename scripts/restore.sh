#!/usr/bin/env bash
# =====================================================================
# DynMapSI — restauration d'une sauvegarde (remplace TOUTES les données)
#   ./scripts/restore.sh backups/dynsi_2026-12-02_0230.dump
# =====================================================================
source "$(dirname "$0")/_lib.sh"
file="${1:-}"
[ -f "$file" ] || { err "Usage : ./scripts/restore.sh backups/dynsi_AAAA-MM-JJ_HHMM.dump"; ls -1t backups/*.dump 2>/dev/null | head -5; exit 1; }
warn "Toutes les données actuelles seront remplacées par $file."
read -r -p "Tapez RESTAURER pour confirmer : " answer
[ "$answer" = "RESTAURER" ] || { echo "Abandon."; exit 1; }
"$ROOT/scripts/backup.sh"   # filet de sécurité : sauvegarde de l'état actuel
docker compose stop backend
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$file"
docker compose start backend
wait_healthy
ok "Restauration terminée"
