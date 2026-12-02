#!/usr/bin/env bash
# =====================================================================
# DynMapSI — sauvegarde de la base (format pg_dump compressé)
#   ./scripts/backup.sh            → backups/dynsi_AAAA-MM-JJ_HHMM.dump
#   RETENTION_DAYS=30 ./scripts/backup.sh
# =====================================================================
source "$(dirname "$0")/_lib.sh"
mkdir -p backups && chmod 700 backups
file="backups/dynsi_$(date +%F_%H%M).dump"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$file"
[ -s "$file" ] || { rm -f "$file"; err "Sauvegarde vide : la base tourne-t-elle ? (docker compose ps)"; exit 1; }
chmod 600 "$file"
ok "Sauvegarde : $file ($(du -h "$file" | cut -f1))"
find backups -name 'dynsi_*.dump' -mtime +"${RETENTION_DAYS:-14}" -print -delete | sed 's/^/  supprimée : /'
