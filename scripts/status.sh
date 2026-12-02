#!/usr/bin/env bash
# DynMapSI — état des services et dernières erreurs :  ./scripts/status.sh
source "$(dirname "$0")/_lib.sh"
need_docker
docker compose ps --format 'table {{.Service}}\t{{.Status}}\t{{.Ports}}'
echo
wait_healthy || true
echo; echo "Dernières lignes de l'API :"
docker compose logs --tail=15 backend
