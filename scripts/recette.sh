#!/usr/bin/env bash
# =====================================================================
# DynMapSI — copie de recette, à côté de la production, sur le même serveur
#
#   ./scripts/recette.sh installer [nom]   crée la recette (par défaut dynmapsi-recette.dyneff.fr)
#   ./scripts/recette.sh rafraichir        recopie les données de la production dans la recette
#   ./scripts/recette.sh mettre-a-jour [branche]
#                                          installe le code à tester (branche « recette » par défaut)
#   ./scripts/recette.sh etat              version, date des données, adresse
#   ./scripts/recette.sh arreter           arrête la recette (les données sont gardées)
#   ./scripts/recette.sh supprimer         supprime la recette et ses données
#
# À lancer depuis le dossier de la production (/opt/dynsi). La recette vit dans
# /opt/dynsi-recette (variable RECETTE_DIR), sur le port 8084 (RECETTE_PORT), avec
# sa propre base, ses propres images Docker et un bandeau « Recette » sur chaque page.
# Les connecteurs (vCenter, Intune, Darktrace, IA, sondes) y sont coupés.
# =====================================================================
source "$(dirname "$0")/_lib.sh"
need_docker

PROD="$ROOT"
RDIR="${RECETTE_DIR:-$(dirname "$PROD")/dynsi-recette}"
RPORT="${RECETTE_PORT:-8084}"
PROJECT="dynsi-recette"
OVERRIDE=".recette.compose.yml"

# docker compose de la recette (projet, images et volume distincts de la production)
rc() { (cd "$RDIR" && docker compose -p "$PROJECT" -f docker-compose.yml -f "$OVERRIDE" "$@"); }

# Remplace (ou ajoute) une variable dans le .env de la recette
setenv() {
  local k="$1" v="$2" f="$RDIR/.env"
  if grep -qE "^$k=" "$f"; then
    local tmp; tmp="$(mktemp)"
    awk -v k="$k" -v v="$v" 'BEGIN{FS=OFS="="} $1==k{print k"="v; next} {print}' "$f" > "$tmp" && cat "$tmp" > "$f" && rm -f "$tmp"
  else
    printf '%s=%s\n' "$k" "$v" >> "$f"
  fi
}
renv() { { grep -E "^$1=" "$RDIR/.env" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

write_override() {
  cat > "$RDIR/$OVERRIDE" <<'YAML'
# Généré par scripts/recette.sh : images distinctes de la production
services:
  backend:
    image: dynsi-recette-backend
  frontend:
    image: dynsi-recette-frontend
YAML
}

wait_recette() {
  printf 'Attente du démarrage de la recette'
  for _ in $(seq 1 60); do
    if curl -fsS "http://127.0.0.1:$RPORT/healthz" >/dev/null 2>&1; then echo; ok "La recette répond sur http://127.0.0.1:$RPORT"; return 0; fi
    printf '.'; sleep 3
  done
  echo; err "La recette ne répond pas après 3 minutes. Voir : ./scripts/recette.sh etat"; return 1
}

need_recette() { [ -f "$RDIR/.env" ] || { err "Pas de recette dans $RDIR : lancez d'abord ./scripts/recette.sh installer"; exit 1; }; }

label_now() { setenv INSTANCE_LABEL "\"Recette : copie des données du $(date +%d/%m/%Y) — rien de ce qui est fait ici n'arrive en production\""; }

cmd_installer() {
  local name="${1:-dynmapsi-recette.dyneff.fr}"
  [ -e "$RDIR" ] && { err "$RDIR existe déjà. Pour repartir de zéro : ./scripts/recette.sh supprimer"; exit 1; }
  [ -f "$PROD/.env" ] || { err "Pas de .env dans $PROD : lancez ce script depuis le dossier de la production"; exit 1; }

  step "1. Copie du code"
  git clone --quiet "$PROD" "$RDIR"
  git -C "$RDIR" remote set-url origin "$(git -C "$PROD" remote get-url origin)"
  ok "Code copié dans $RDIR"

  step "2. Configuration de la recette"
  install -m 600 "$PROD/.env" "$RDIR/.env"
  setenv PUBLIC_URL "https://$name"
  setenv HTTP_PORT "$RPORT"
  setenv HTTP_BIND "127.0.0.1"
  setenv SESSION_SECRET "$(openssl rand -hex 32)"
  setenv POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  setenv SEED_DEMO false
  setenv SEED_STARTER false
  # Connecteurs coupés : la recette ne doit ni interroger ni écrire dans les outils de production
  for k in PROBE_TOKEN VCENTER_URL GRAPH_CLIENT_ID GRAPH_CLIENT_SECRET DARKTRACE_URL DARKTRACE_PUBLIC_TOKEN DARKTRACE_PRIVATE_TOKEN AI_URL AI_KEY SECOURS_DEST; do setenv "$k" ""; done
  setenv AD_COMPUTERS_DISCOVERY false
  label_now
  write_override
  ok "Configuration écrite ($RDIR/.env, droits 600)"

  step "3. Construction et démarrage"
  rc up -d --build
  wait_recette

  step "4. Données de la production"
  cmd_rafraichir_inner

  step "Reste à faire par l'infrastructure"
  cat <<TXT
  1. DNS : $name → l'adresse IP de ce serveur.
  2. Caddy (/etc/caddy/Caddyfile), puis : sudo systemctl reload caddy
       $name {
           tls internal
           encode zstd gzip
           reverse_proxy 127.0.0.1:$RPORT
       }
     (même choix de certificat que la production : voir deploy/Caddyfile.example)
  3. Entra ID, inscription de l'application → Authentification → ajouter l'URI de redirection :
       https://$name/auth/entra/callback
TXT
}

# Copie de la base de production dans la recette (la production n'est pas modifiée)
cmd_rafraichir_inner() {
  local tmp; tmp="$(mktemp)"
  (cd "$PROD" && docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc') > "$tmp"
  [ -s "$tmp" ] || { rm -f "$tmp"; err "Copie vide : la base de production tourne-t-elle ?"; exit 1; }
  ok "Données de production copiées ($(du -h "$tmp" | cut -f1))"
  rc stop backend >/dev/null
  rc exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' < "$tmp" || warn "pg_restore a signalé des avertissements (souvent sans gravité)"
  rm -f "$tmp"
  label_now
  rc up -d backend >/dev/null
  wait_recette
  ok "Recette rafraîchie avec les données du $(date '+%d/%m/%Y %H:%M')"
}

cmd_rafraichir() {
  need_recette
  warn "Toutes les données de la recette seront remplacées par celles de la production."
  read -r -p "Tapez RAFRAICHIR pour confirmer : " a
  [ "$a" = "RAFRAICHIR" ] || { echo "Abandon."; exit 1; }
  cmd_rafraichir_inner
}

cmd_mettre_a_jour() {
  need_recette
  local br="${1:-recette}"
  step "Code à tester : branche $br"
  git -C "$RDIR" fetch --quiet origin
  if ! git -C "$RDIR" rev-parse --verify --quiet "origin/$br" >/dev/null; then
    err "La branche « $br » n'existe pas sur GitHub. Poussez-la d'abord depuis le poste (voir DEPLOIEMENT.md, Recette)."
    exit 1
  fi
  local before; before="$(git -C "$RDIR" rev-parse --short HEAD)"
  git -C "$RDIR" checkout --quiet -B "$br" "origin/$br"
  local after; after="$(git -C "$RDIR" rev-parse --short HEAD)"
  if [ "$before" = "$after" ]; then ok "Déjà à jour ($after)"; else ok "$before → $after"; git -C "$RDIR" --no-pager log --oneline "$before..$after" | head -20; fi
  write_override
  rc up -d --build
  wait_recette
  docker image prune -f >/dev/null || true
}

cmd_etat() {
  need_recette
  echo "Dossier   : $RDIR"
  echo "Adresse   : $(renv PUBLIC_URL)  (port local $RPORT)"
  echo "Code      : $(git -C "$RDIR" rev-parse --abbrev-ref HEAD) @ $(git -C "$RDIR" log -1 --format='%h %s')"
  echo "Bandeau   : $(renv INSTANCE_LABEL)"
  rc ps
}

cmd_arreter() { need_recette; rc stop; ok "Recette arrêtée (données gardées). Relance : ./scripts/recette.sh mettre-a-jour"; }

cmd_supprimer() {
  need_recette
  warn "La recette ($RDIR) et toutes ses données seront supprimées. La production n'est pas touchée."
  read -r -p "Tapez SUPPRIMER pour confirmer : " a
  [ "$a" = "SUPPRIMER" ] || { echo "Abandon."; exit 1; }
  rc down -v
  docker image rm dynsi-recette-backend dynsi-recette-frontend >/dev/null 2>&1 || true
  rm -rf "$RDIR"
  ok "Recette supprimée. Pensez à retirer son bloc du Caddyfile."
}

case "${1:-}" in
  installer) shift; cmd_installer "$@" ;;
  rafraichir) cmd_rafraichir ;;
  mettre-a-jour) shift; cmd_mettre_a_jour "$@" ;;
  etat) cmd_etat ;;
  arreter) cmd_arreter ;;
  supprimer) cmd_supprimer ;;
  *) sed -n '3,12p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
