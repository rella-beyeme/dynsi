#!/usr/bin/env bash
# =====================================================================
# DynMapSI — première installation (ou relance après modification du .env)
#   ./scripts/install.sh
# =====================================================================
source "$(dirname "$0")/_lib.sh"

step "1. Vérification de Docker"
need_docker; ok "Docker $(docker version --format '{{.Server.Version}}') et $(docker compose version --short | sed 's/^/Compose /')"

step "2. Fichier de configuration .env"
if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -hex 32)|" .env
  ok ".env créé avec un mot de passe de base et un secret de session générés au hasard."
  warn "Complétez maintenant .env : PUBLIC_URL, puis Entra ID et/ou l'AD (voir DEPLOIEMENT.md, étape 5)."
  warn "Ensuite relancez :  ./scripts/install.sh"
  exit 0
fi
chmod 600 .env
problems=0
[ -n "$(envval POSTGRES_PASSWORD)" ] || { err "POSTGRES_PASSWORD est vide"; problems=1; }
[ "$(envval SESSION_SECRET | wc -c)" -gt 32 ] || { err "SESSION_SECRET doit faire au moins 32 caractères (openssl rand -hex 32)"; problems=1; }
url="$(envval PUBLIC_URL)"
case "$url" in
  https://*) ok "Adresse : $url" ;;
  http://*)  warn "Adresse en http ($url) : à réserver aux tests. Entra ID exige https." ;;
  *)         err "PUBLIC_URL manquante ou invalide"; problems=1 ;;
esac
[ "${url%/}" = "$url" ] || { err "PUBLIC_URL ne doit pas finir par « / »"; problems=1; }
entra=0; ldap=0; local=1
[ "$(envval LOCAL_AUTH)" = "false" ] && local=0
[ $local = 1 ] && ok "Comptes locaux DynMapSI activés (e-mail + mot de passe)"
[ -n "$(envval ENTRA_TENANT_ID)" ] && [ -n "$(envval ENTRA_CLIENT_ID)" ] && [ -n "$(envval ENTRA_CLIENT_SECRET)" ] && entra=1
[ -n "$(envval LDAP_URL)" ] && [ -n "$(envval LDAP_BASE_DN)" ] && ldap=1
[ $entra = 1 ] && ok "Connexion Microsoft Entra ID configurée"
if [ $ldap = 1 ]; then
  ok "Connexion Active Directory configurée ($(envval LDAP_URL))"
  [ -n "$(envval LDAP_BIND_PASSWORD)" ] || warn "LDAP_BIND_PASSWORD est vide : la connexion AD échouera"
  if [[ "$(envval LDAP_URL)" == ldaps://* ]] && [ ! -f certs/ca-interne.pem ] && [ "$(envval LDAP_TLS_VERIFY)" != "false" ]; then
    warn "certs/ca-interne.pem absent : la vérification du certificat LDAPS échouera (DEPLOIEMENT.md, étape 5)"
  fi
fi
[ $entra = 1 ] || [ $ldap = 1 ] || [ $local = 1 ] || { err "Aucune méthode de connexion : comptes locaux, Entra ID et/ou AD dans .env"; problems=1; }
[ "$(envval SEED_DEMO)" = "true" ] && warn "SEED_DEMO=true : des données fictives seront chargées"
[ $problems = 0 ] || { err "Corrigez .env puis relancez ce script."; exit 1; }

step "3. Construction et démarrage (première fois : 3 à 6 minutes)"
docker compose up -d --build
wait_healthy

step "4. Terminé"
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
cat <<TXT

Prochaines étapes :
  • Créez votre compte super administrateur (mot de passe provisoire affiché une fois) :
      docker compose exec backend node src/cli.js superadmin prenom.nom@dyneff.fr "Prénom Nom"
  • Comptes de test, un par rôle :  docker compose exec backend node src/cli.js comptes-test
  • Ouvrez $url et connectez-vous.
  • Planifiez la sauvegarde quotidienne :  (crontab -l 2>/dev/null; echo "30 2 * * * $ROOT/scripts/backup.sh >> $ROOT/backups/backup.log 2>&1") | crontab -
  • Mise à jour plus tard :  ./scripts/update.sh
TXT
