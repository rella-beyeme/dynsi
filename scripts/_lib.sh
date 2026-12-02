# Fonctions communes aux scripts DynMapSI (sourcé, pas exécuté)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ok()   { printf '\033[32m✔\033[0m %s\n' "$*"; }
warn() { printf '\033[33m!\033[0m %s\n' "$*"; }
err()  { printf '\033[31m✘\033[0m %s\n' "$*" >&2; }
step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

# Valeur d'une variable du fichier .env (sans l'exporter)
envval() { { grep -E "^$1=" .env 2>/dev/null || true; } | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' ; }

need_docker() {
  command -v docker >/dev/null || { err "Docker n'est pas installé (DEPLOIEMENT.md, étape 2)."; exit 1; }
  docker compose version >/dev/null 2>&1 || { err "Le plugin « docker compose » manque (DEPLOIEMENT.md, étape 2)."; exit 1; }
  docker info >/dev/null 2>&1 || { err "Docker ne répond pas : utilisateur absent du groupe docker ? (sudo usermod -aG docker \$USER puis se reconnecter)"; exit 1; }
}

# Attend que l'application réponde sur /healthz (front nginx → API)
wait_healthy() {
  local port; port="$(envval HTTP_PORT)"; port="${port:-8083}"
  local bind; bind="$(envval HTTP_BIND)"; bind="${bind:-127.0.0.1}"; [ "$bind" = "0.0.0.0" ] && bind=127.0.0.1
  printf 'Attente du démarrage'
  for _ in $(seq 1 60); do
    if curl -fsS "http://$bind:$port/healthz" >/dev/null 2>&1; then echo; ok "DynMapSI répond sur http://$bind:$port"; return 0; fi
    printf '.'; sleep 3
  done
  echo; err "DynMapSI ne répond pas après 3 minutes. Voir : docker compose logs --tail=80 backend"; return 1
}
