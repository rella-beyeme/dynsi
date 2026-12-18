#!/usr/bin/env bash
# =====================================================================
# DynMapSI — copie de secours chiffrée, hors du serveur (points 55 et 72)
#
# La copie contient toute la base : fiches, schémas applicatifs et schémas
# d'infrastructure (plans réseau, adresses IP). Elle est chiffrée avec une
# clé publique : le serveur sait chiffrer, mais seules les personnes qui
# détiennent la clé privée (hors du serveur) peuvent la lire.
#
#   ./scripts/copie-secours.sh cle               crée la paire de clés (sur un poste de confiance)
#   ./scripts/copie-secours.sh faire [x.dump]    sauvegarde, chiffre et dépose la copie
#   ./scripts/copie-secours.sh etat              copies présentes à destination
#   ./scripts/copie-secours.sh lire <copie>      déchiffre une copie (clé privée requise)
#
# Réglages dans .env :
#   SECOURS_CLE_PUBLIQUE=/opt/dynsi/secours/dynmapsi-secours-public.pem
#   SECOURS_DEST=/mnt/secours-dynsi          (dossier d'un partage réseau monté)
#           ou  SECOURS_DEST=compte@serveur:/chemin   (copie par scp, clé SSH)
#   SECOURS_JOURS=30                         (durée de conservation à destination)
# =====================================================================
here="$PWD"   # _lib.sh se place à la racine de DynMapSI : les chemins donnés restent relatifs au dossier d'appel
source "$(dirname "$0")/_lib.sh"
umask 077
abs() { case "$1" in /*) printf '%s' "$1" ;; *) printf '%s/%s' "$here" "$1" ;; esac; }

cmd="${1:-aide}"
pub="$(envval SECOURS_CLE_PUBLIQUE)"; pub="${pub:-$ROOT/secours/dynmapsi-secours-public.pem}"
dest="$(envval SECOURS_DEST)"
keep="$(envval SECOURS_JOURS)"; keep="${keep:-30}"
work=""
cleanup() { if [ -n "$work" ]; then rm -rf "$work"; fi; }
trap cleanup EXIT
tmpdir() { work="$(mktemp -d)"; chmod 700 "$work"; }

case "$cmd" in
  cle)
    out="$(abs "${2:-.}")"
    priv="$out/dynmapsi-secours-prive.pem"; pubout="$out/dynmapsi-secours-public.pem"
    [ -e "$priv" ] && { err "$priv existe déjà : rien n'est écrasé."; exit 1; }
    step "Clé privée (protégée par une phrase de passe, demandée deux fois)"
    openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -aes-256-cbc -out "$priv"
    openssl pkey -in "$priv" -pubout -out "$pubout"
    chmod 600 "$priv"; chmod 644 "$pubout"
    ok "Clé privée : $priv"
    ok "Clé publique : $pubout"
    echo
    warn "La clé privée et sa phrase de passe ne vont PAS sur le serveur : coffre-fort des personnes autorisées."
    echo "  Sur le serveur, ne déposez que la clé publique, puis indiquez son chemin dans .env :"
    echo "    SECOURS_CLE_PUBLIQUE=$ROOT/secours/dynmapsi-secours-public.pem"
    ;;

  faire)
    [ -f "$pub" ] || { err "Clé publique introuvable : $pub (voir « cle » et SECOURS_CLE_PUBLIQUE dans .env)"; exit 1; }
    [ -n "$dest" ] || { err "Destination non réglée : SECOURS_DEST dans .env (partage réseau monté ou compte@serveur:/chemin)"; exit 1; }
    tmpdir
    stamp="$(date +%F_%H%M)"
    if [ -n "${2:-}" ]; then
      src="$(abs "$2")"
      [ -s "$src" ] || { err "Sauvegarde introuvable ou vide : $2"; exit 1; }
      cp "$src" "$work/base.dump"
    else
      need_docker
      docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$work/base.dump"
      [ -s "$work/base.dump" ] || { err "Sauvegarde vide : la base tourne-t-elle ? (docker compose ps)"; exit 1; }
    fi
    # Clé de chiffrement propre à cette copie, elle-même chiffrée avec la clé publique
    openssl rand -hex 32 > "$work/k"
    sha="$(sha256sum "$work/base.dump" | cut -d' ' -f1)"
    openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in "$work/base.dump" -out "$work/base.enc" -pass "file:$work/k"
    { cat "$work/k"; echo "$sha"; } > "$work/secret"
    openssl pkeyutl -encrypt -pubin -inkey "$pub" -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in "$work/secret" -out "$work/cle.enc"
    printf 'DynMapSI copie de secours\nformat: 1\ndate: %s\nempreinte du chiffré: %s\n' "$stamp" "$(sha256sum "$work/base.enc" | cut -d' ' -f1)" > "$work/LISEZMOI.txt"
    rm -f "$work/k" "$work/secret" "$work/base.dump"
    name="dynmapsi_secours_${stamp}.tar"
    tar -C "$work" -cf "$work/$name" LISEZMOI.txt cle.enc base.enc
    if [[ "$dest" == *:* ]]; then
      scp -q -o BatchMode=yes "$work/$name" "$dest/" || { err "Copie vers $dest impossible (clé SSH, droits, réseau ?)"; exit 1; }
    else
      [ -d "$dest" ] || { err "Dossier de destination absent : $dest (partage réseau monté ?)"; exit 1; }
      cp "$work/$name" "$dest/$name"
      find "$dest" -maxdepth 1 -name 'dynmapsi_secours_*.tar' -mtime +"$keep" -print -delete | sed 's/^/  supprimée : /'
    fi
    ok "Copie de secours chiffrée déposée : $dest/$name ($(du -h "$work/$name" | cut -f1))"
    ;;

  etat)
    [ -n "$dest" ] || { err "SECOURS_DEST non réglé dans .env"; exit 1; }
    if [[ "$dest" == *:* ]]; then ssh -o BatchMode=yes "${dest%%:*}" "ls -lt '${dest#*:}'/dynmapsi_secours_*.tar | head -10"
    else
      found="$(find "$dest" -maxdepth 1 -name 'dynmapsi_secours_*.tar' -printf '%TY-%Tm-%Td %TH:%TM  %s octets  %f\n' | sort -r | head -10)"
      if [ -n "$found" ]; then echo "$found"; else warn "Aucune copie dans $dest"; fi
    fi
    ;;

  lire)
    copy="$(abs "${2:-}")"; priv="$(abs "${3:-dynmapsi-secours-prive.pem}")"
    [ -n "${2:-}" ] && [ -f "$copy" ] || { err "Usage : ./scripts/copie-secours.sh lire dynmapsi_secours_AAAA-MM-JJ_HHMM.tar [clé privée]"; exit 1; }
    [ -f "$priv" ] || { err "Clé privée introuvable : $priv"; exit 1; }
    tmpdir
    tar -C "$work" -xf "$copy" cle.enc base.enc
    openssl pkeyutl -decrypt -inkey "$priv" -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -in "$work/cle.enc" -out "$work/secret"
    head -1 "$work/secret" > "$work/k"
    want="$(sed -n 2p "$work/secret")"
    out="$here/$(basename "$copy" .tar).dump"
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$work/base.enc" -out "$out" -pass "file:$work/k"
    got="$(sha256sum "$out" | cut -d' ' -f1)"
    [ "$got" = "$want" ] || { rm -f "$out"; err "Copie altérée : l'empreinte ne correspond pas."; exit 1; }
    chmod 600 "$out"
    ok "Copie déchiffrée et vérifiée : $out"
    echo "  Pour la restaurer sur un serveur DynMapSI : ./scripts/restore.sh $out"
    ;;

  *)
    sed -n '3,21p' "$0" | sed 's/^# \{0,1\}//'
    ;;
esac
