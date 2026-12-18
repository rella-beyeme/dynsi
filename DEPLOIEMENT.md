# Déployer DynMapSI — de GitHub au serveur Ubuntu

Ce guide va du code sur votre poste à DynMapSI ouvert en HTTPS, en une heure environ.
Chaque étape se termine par un **contrôle** : ne passez à la suivante que s'il est bon.

| Étape | Où | Durée |
|---|---|---|
| 0. Prérequis | — | à vérifier avant |
| 1. Mettre le code sur GitHub | votre poste | 10 min |
| 2. Préparer le serveur (Docker, Caddy, pare-feu) | serveur | 15 min |
| 3. Récupérer le code sur le serveur | serveur + GitHub | 5 min |
| 4. Configurer `.env` | serveur | 5 min |
| 5. Brancher la connexion (Active Directory et/ou Entra ID) | AD / portail Entra | 10 min |
| 6. Construire et démarrer | serveur | 5 min |
| 7. HTTPS avec Caddy | serveur | 5 min |
| 8. Premier accès et sauvegardes | navigateur + serveur | 5 min |

Dans les commandes, remplacez ce qui est entre `<…>` :
`<compte>` = votre compte ou organisation GitHub, `dynmapsi.dyneff.fr` = le nom choisi pour l'application.

---

## 0. Prérequis

- **Serveur** : Ubuntu Server 22.04, 24.04 ou 26.04 LTS (64 bits), 2 vCPU, **4 Go de RAM** (la construction du front en a besoin), 20 Go de disque, un compte avec `sudo`.
- **Nom DNS** : `dynmapsi.dyneff.fr` doit pointer vers l'adresse IP du serveur (DNS interne ou public).
- **Flux sortants autorisés depuis le serveur** :
  - `github.com` (port 22 pour SSH, ou 443) ;
  - `download.docker.com`, `registry-1.docker.io`, `auth.docker.io`, `production.cloudflare.docker.com` (images Docker) ;
  - `registry.npmjs.org` (dépendances, pendant la construction) ;
  - `dl.cloudsmith.io` (installation de Caddy) ;
  - `login.microsoftonline.com` si vous utilisez Entra ID ;
  - le contrôleur de domaine sur le **port 636** si vous utilisez l'AD.
- **Pour la connexion**, au moins l'un des deux :
  - *Active Directory* : un compte de service en lecture et le certificat de l'autorité interne (étape 5A). C'est **le plus rapide** si le compte existe déjà ;
  - *Entra ID* : un compte autorisé à créer une inscription d'application dans le portail Entra (étape 5B).

> Sans nom DNS ni HTTPS, vous pouvez quand même faire un **test rapide en HTTP** avec l'AD : voir l'encadré de l'étape 4.

---

## 1. Mettre le code sur GitHub (depuis votre poste)

### 1.1 Créer un dépôt vide

Sur <https://github.com/new> :
- **Repository name** : `dynsi`
- **Private** (obligatoire : le dépôt décrit votre SI)
- Ne cochez **rien** d'autre : pas de README, pas de .gitignore, pas de licence (le dépôt doit être vide).

### 1.2 Pousser le code

Décompressez `dynsi-git.zip`. Il contient déjà un dépôt Git avec un premier commit propre, sans aucun secret.
Ouvrez un terminal (Git Bash ou PowerShell sous Windows) **dans le dossier `dynsi`**, puis :

```bash
git status                      # doit afficher : On branch main, nothing to commit
git remote add origin https://github.com/<compte>/dynsi.git
git push -u origin main
```

Sous Windows, une fenêtre de connexion GitHub s'ouvre au premier `push` : connectez-vous dans le navigateur.
Si Git demande un mot de passe en ligne de commande, utilisez un **jeton** (*Settings → Developer settings → Personal access tokens*), jamais votre mot de passe GitHub.

Pour que les commits portent votre nom (facultatif) :

```bash
git config user.name "Prénom Nom"
git config user.email "vous@dyneff.fr"
git commit --amend --reset-author --no-edit && git push --force-with-lease
```

**Contrôle** : sur GitHub, le dépôt affiche `README.md`, `DEPLOIEMENT.md`, `backend/`, `frontend/`, `scripts/`… et **aucun** fichier `.env`.

---

## 2. Préparer le serveur Ubuntu

Connectez-vous au serveur en SSH, puis :

### 2.1 Système à jour et fuseau horaire

```bash
sudo apt update && sudo apt -y upgrade
sudo timedatectl set-timezone Europe/Paris
sudo apt -y install git curl openssl
```

### 2.2 Docker (dépôt officiel)

```bash
# Clé et dépôt Docker
sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update

# Installation
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Utiliser Docker sans sudo (puis se déconnecter / reconnecter, ou :)
sudo usermod -aG docker $USER
newgrp docker
```

**Contrôle** :

```bash
docker run --rm hello-world     # affiche « Hello from Docker! »
docker compose version          # affiche une version 2.x ou plus
```

> **Proxy d'entreprise ?** Si `hello-world` échoue avec un délai dépassé, Docker doit passer par le proxy :
> ```bash
> sudo mkdir -p /etc/systemd/system/docker.service.d
> sudo tee /etc/systemd/system/docker.service.d/proxy.conf <<EOF
> [Service]
> Environment="HTTP_PROXY=http://proxy.dyneff.local:8080"
> Environment="HTTPS_PROXY=http://proxy.dyneff.local:8080"
> Environment="NO_PROXY=localhost,127.0.0.1,.dyneff.local"
> EOF
> sudo systemctl daemon-reload && sudo systemctl restart docker
> ```
> Pour la construction des images (téléchargement npm), ajoutez aussi le proxy dans `~/.docker/config.json` :
> `{"proxies":{"default":{"httpProxy":"http://proxy.dyneff.local:8080","httpsProxy":"http://proxy.dyneff.local:8080","noProxy":"localhost,127.0.0.1,.dyneff.local"}}}`

### 2.3 Caddy (reverse proxy HTTPS)

```bash
sudo apt install --yes debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg
sudo chmod o+r /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install caddy
```

> Si Caddy est **déjà installé** sur ce serveur (ex. VM dynproject), sautez cette étape : vous ajouterez simplement un bloc à son `Caddyfile` existant (étape 7).

### 2.4 Pare-feu

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status
```

Le port de l'application (8083) n'est **pas** ouvert : il n'écoute que sur `127.0.0.1`, derrière Caddy.

---

## 3. Récupérer le code sur le serveur

Le dépôt est privé : le serveur reçoit une **clé de déploiement** en lecture seule, valable pour ce seul dépôt.

```bash
# 1. Clé SSH dédiée, sans phrase de passe (le serveur doit pouvoir faire « git pull » seul)
ssh-keygen -t ed25519 -C "dynsi-deploy@$(hostname)" -f ~/.ssh/dynsi_deploy -N ""
cat ~/.ssh/dynsi_deploy.pub
```

Copiez la ligne affichée, puis sur GitHub : dépôt `dynsi` → **Settings → Deploy keys → Add deploy key** :
titre `serveur DynMapSI`, collez la clé, **ne cochez pas** *Allow write access*.

```bash
# 2. Raccourci SSH qui utilise cette clé
cat >> ~/.ssh/config <<'EOF'
Host github-dynsi
  HostName github.com
  User git
  IdentityFile ~/.ssh/dynsi_deploy
  IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config
ssh -T github-dynsi            # répondre « yes » ; message attendu : « successfully authenticated »

# 3. Clonage dans /opt/dynsi
sudo mkdir -p /opt/dynsi && sudo chown $USER: /opt/dynsi
git clone github-dynsi:<compte>/dynsi.git /opt/dynsi
cd /opt/dynsi
```

> Le port 22 sortant est bloqué ? Utilisez SSH sur le port 443 : ajoutez `Port 443` et remplacez `HostName github.com` par `HostName ssh.github.com` dans le bloc ci-dessus.

**Contrôle** : `ls /opt/dynsi` affiche `DEPLOIEMENT.md  README.md  backend  frontend  scripts …`

---

## 4. Configurer `.env`

```bash
cd /opt/dynsi
./scripts/install.sh
```

Ce premier passage crée `.env` (lisible par vous seul) avec un mot de passe de base et un secret de session **générés au hasard**, puis s'arrête. Ouvrez-le :

```bash
nano .env
```

Renseignez au minimum :

| Variable | Valeur |
|---|---|
| `PUBLIC_URL` | l'adresse **exacte** tapée dans le navigateur, sans `/` final : `https://dynmapsi.dyneff.fr` |
| Connexion | le bloc **Active Directory** (5A) et/ou **Entra ID** (5B) |

Laissez le reste par défaut. En particulier :
- `SEED_DEMO=false` (sinon chargement de données fictives) ;
- `DEV_LOGIN=false` (de toute façon refusé en production).

Pour n'utiliser **que** Entra ID, videz `LDAP_URL=`. Pour n'utiliser **que** l'AD, laissez les trois `ENTRA_…` vides.

Enregistrez avec `Ctrl+O`, `Entrée`, puis quittez avec `Ctrl+X`.

> **Test rapide en HTTP, sans DNS ni Caddy** (AD uniquement, à ne pas laisser en place) :
> ```
> PUBLIC_URL=http://<IP du serveur>:8083
> HTTP_BIND=0.0.0.0
> TRUST_PROXY=1
> ```
> puis `sudo ufw allow 8083/tcp`. Une fois Caddy en place, remettez `PUBLIC_URL=https://…`, `HTTP_BIND=127.0.0.1`, `TRUST_PROXY=2`, puis `sudo ufw delete allow 8083/tcp` et `./scripts/install.sh`.

---

## 5. Brancher la connexion

### 5A. Active Directory (LDAPS)

1. **Compte de service** : un utilisateur AD standard, sans droits particuliers (la lecture de l'annuaire suffit), mot de passe qui n'expire pas. Exemple : `svc-dynsi`.
2. **Groupes** : créez `GG_DynMapSI_Admin`, `GG_DynMapSI_Contributeur`, `GG_DynMapSI_Metier`, `GG_DynMapSI_Declarant`, `GG_DynMapSI_Lecteur` ; mettez-vous dans `GG_DynMapSI_Admin`. Les groupes imbriqués sont pris en compte.
3. **Certificat de l'autorité interne** (pour vérifier le certificat du contrôleur de domaine). Sur un poste Windows du domaine, dans PowerShell :
   ```powershell
   certutil -ca.cert ca-interne.cer
   ```
   *(Ou depuis `certlm.msc` → Autorités de certification racines de confiance → l'AC interne → Exporter, format « X.509 encodé en base 64 ».)*
   Copiez le fichier sur le serveur (ex. `scp ca-interne.cer <utilisateur>@<serveur>:/opt/dynsi/certs/`), puis :
   ```bash
   cd /opt/dynsi/certs
   # .cer binaire (DER) → PEM ; s'il est déjà en base 64, renommez-le simplement en ca-interne.pem
   openssl x509 -inform der -in ca-interne.cer -out ca-interne.pem 2>/dev/null || cp ca-interne.cer ca-interne.pem
   chmod 644 ca-interne.pem
   ```
4. **Contrôle** depuis le serveur :
   ```bash
   openssl s_client -connect dc01.dyneff.local:636 -CAfile /opt/dynsi/certs/ca-interne.pem </dev/null 2>/dev/null | grep "Verify return code"
   # attendu : Verify return code: 0 (ok)
   ```
5. Dans `.env` :
   ```
   LDAP_URL=ldaps://dc01.dyneff.local:636
   LDAP_BASE_DN=DC=dyneff,DC=local
   LDAP_BIND_DN=CN=svc-dynsi,OU=Comptes de service,DC=dyneff,DC=local
   LDAP_BIND_PASSWORD=<mot de passe du compte de service>
   LDAP_DOMAIN=DYNEFF
   LDAP_GROUP_ADMIN=CN=GG_DynMapSI_Admin,OU=Groupes,DC=dyneff,DC=local
   …  (les autres groupes, avec leur DN exact)
   ```
   Pour obtenir le DN exact d'un compte ou d'un groupe, dans PowerShell : `(Get-ADGroup GG_DynMapSI_Admin).DistinguishedName`.

### 5B. Microsoft Entra ID (SSO)

Portail <https://entra.microsoft.com> → **Applications → Inscriptions d'applications → Nouvelle inscription** :

1. Nom `DynMapSI`, *Comptes dans cet annuaire d'organisation uniquement*.
   URI de redirection, plateforme **Web** : `https://dynmapsi.dyneff.fr/auth/entra/callback` (exactement `PUBLIC_URL` + `/auth/entra/callback`).
2. Page **Vue d'ensemble** : copiez *ID d'application (client)* → `ENTRA_CLIENT_ID`, et *ID de l'annuaire (locataire)* → `ENTRA_TENANT_ID`.
3. **Certificats et secrets → Nouveau secret client** (24 mois) : copiez la **Valeur** (pas l'ID) → `ENTRA_CLIENT_SECRET`. Notez la date d'expiration dans votre agenda.
4. **Rôles d'application → Créer un rôle**, cinq fois, *Membres autorisés : Utilisateurs/Groupes* :
   `DynMapSI.Admin`, `DynMapSI.Editor`, `DynMapSI.Business`, `DynMapSI.Declarant`, `DynMapSI.Reader` (nom d'affichage libre, **valeur exacte**).
5. **Applications d'entreprise → DynMapSI → Utilisateurs et groupes → Ajouter** : affectez-vous le rôle `DynMapSI.Admin`, puis les groupes aux autres rôles.
   Dans **Propriétés**, mettez *Affectation requise* à **Oui** pour réserver l'accès aux personnes affectées.

> Entra ID exige une adresse **https** : il ne fonctionne pas avec le test rapide en HTTP.
> L'API doit pouvoir joindre `login.microsoftonline.com` **directement** : si le serveur ne sort que par un proxy, commencez par l'AD.

---

## 6. Construire et démarrer

```bash
cd /opt/dynsi
./scripts/install.sh
```

Ce second passage :
1. contrôle `.env` : secrets, `PUBLIC_URL`, au moins une méthode de connexion, certificat LDAPS présent ;
2. construit les images, en 3 à 6 minutes la première fois ;
3. démarre la base, l'API et le front ;
4. attend que l'application réponde.

**Contrôle** : la dernière ligne indique `✔ DynMapSI répond sur http://127.0.0.1:8083`, et :

```bash
docker compose ps        # db, backend et frontend « Up … (healthy) »
docker compose logs backend | head -20
# attendu : migrations appliquées, organigramme et référentiel de départ chargés,
# puis « [DynMapSI] API sur le port 3001 — Entra ID : oui/non, AD : oui/non »
```

Les conteneurs redémarrent seuls après un redémarrage du serveur (`restart: unless-stopped`).

---

## 7. HTTPS avec Caddy

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.origine    # sauvegarde
sudo nano /etc/caddy/Caddyfile
```

Collez le bloc correspondant à votre cas (modèles complets dans `deploy/Caddyfile.example`) :

| Cas | Quand | Bloc |
|---|---|---|
| **A** | nom public, serveur joignable depuis Internet sur 80/443 | certificat Let's Encrypt automatique |
| **B** | serveur interne, certificat fourni par la DSI | `tls /etc/caddy/certs/dynsi.crt /etc/caddy/certs/dynsi.key` |
| **C** | test interne | `tls internal` (alerte navigateur) |

Exemple, cas A :

```caddy
dynmapsi.dyneff.fr {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8083
}
```

Si le fichier contenait la page d'exemple par défaut (`:80 { root * /usr/share/caddy … }`), supprimez ce bloc. Puis :

```bash
caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
sudo journalctl -u caddy --since "5 min ago" | tail -20     # pas d'erreur de certificat
```

**Contrôle** : `curl -sI https://dynmapsi.dyneff.fr | head -1` affiche `HTTP/2 200`.

---

## 8. Premier accès et sauvegardes

1. Ouvrez **https://dynmapsi.dyneff.fr** et connectez-vous. **La première personne connectée devient administratrice** si aucun administrateur n'existe encore.
2. Vérifiez **Paramètres → Utilisateurs** et **Journal d'audit** : votre connexion y figure.
3. Le **Tableau de bord** affiche les 21 fiches « à confirmer » du référentiel de départ.
4. **Reprendre l'atelier** fait dans la démonstration : *Paramètres → Reprendre un export de la démonstration*, avec le fichier ou le texte exporté depuis la démo.
5. **Sauvegarde quotidienne à 2 h 30**, avec 14 jours conservés :
   ```bash
   cd /opt/dynsi && mkdir -p backups
   (crontab -l 2>/dev/null; echo "30 2 * * * /opt/dynsi/scripts/backup.sh >> /opt/dynsi/backups/backup.log 2>&1") | crontab -
   ./scripts/backup.sh       # essai immédiat
   ```
   Copiez régulièrement `backups/` **hors du serveur** (partage réseau, sauvegarde de la VM).
   Gardez aussi une copie de `.env` dans un coffre-fort de mots de passe : sans lui, une sauvegarde de la base ne suffit pas à tout reconstruire.

---

## Comptes locaux, super administrateur et comptes de test

En plus de Microsoft et de l'AD, DynMapSI gère ses propres comptes : **e-mail + mot de passe**. Le mot de passe est haché (jamais stocké en clair) et le compte se verrouille 15 minutes après 5 erreurs. Le même formulaire de connexion accepte un e-mail de compte DynMapSI ou un identifiant Windows.

**Premier super administrateur** (sur le serveur, dans `/opt/dynsi`) :

```bash
docker compose exec backend node src/cli.js superadmin prenom.nom@dyneff.fr "Prénom Nom"
```

Le mot de passe provisoire s'affiche **une seule fois**. À la première connexion, DynMapSI demande d'en choisir un nouveau : 12 caractères minimum et 3 types de caractères parmi minuscules, majuscules, chiffres et symboles.

**Comptes de test**, un par rôle, `test.<rôle>@dynmapsi.local` :

```bash
docker compose exec backend node src/cli.js comptes-test          # 9 comptes : un par rôle, plus un déclarant infra, dev et support
docker compose exec backend node src/cli.js desactiver-tests      # après les tests
```

**Mot de passe perdu** :
- les comptes se réinitialisent dans *Paramètres → Utilisateurs → Modifier → Nouveau mot de passe provisoire* ;
- si plus personne ne peut se connecter : `docker compose exec backend node src/cli.js reinitialiser prenom.nom@dyneff.fr`.

| Rôle | Peut |
|---|---|
| Super administrateur | Tout, dont gérer les comptes administrateurs |
| Administrateur | Tout, dont créer et réinitialiser les comptes non administrateurs |
| Contributeur (DSI) | Modifier tout le référentiel, valider les déclarations, relire les modifications des déclarants, lancer la veille du marché |
| Contributeur métier | Processus, acteurs, données et leurs liens ; dessiner |
| Déclarant | Tableau de bord et référentiel des solutions, toujours. Il ajoute et modifie des fiches : chaque modification s'applique, passe au journal et est relue par la DSI. Plus les **périmètres** que l'administrateur lui ouvre (voir ci-dessous). Jamais les coûts ni les contrats. |
| Invité | **Rien.** C'est le rôle de toute personne qui se connecte sans accès préparé : elle voit seulement une page d'attente, où elle peut préciser son besoin. Les administrateurs sont prévenus (tableau de bord et Paramètres) et lui donnent un rôle. |

Pages par rôle : Journal d'audit et Paramètres pour les administrateurs ; Découverte, Capacité, Parc & PRA et Arrivées pour la DSI (et les déclarants qui en ont le périmètre) ; Coûts, Conformité, Risques et Fournisseurs pour la DSI et les contributeurs métier. Le serveur applique les mêmes règles : un invité ne reçoit aucune donnée, un contributeur métier ne reçoit ni le parc, ni les arrivées, ni la découverte.

**Préparer l'accès avant la première connexion.** Dans *Paramètres → Accès préparés → Préparer des accès*, saisissez une ou plusieurs adresses e-mail Microsoft, le rôle, le rattachement et, pour un déclarant, ses pages et droits.
- **À sa première connexion** (Microsoft ou AD), la personne reçoit ce rôle et ces périmètres, figés. L'adresse est reconnue par son e-mail ou par son identifiant de connexion.
- **Si elle s'est déjà connectée,** son compte est mis à jour tout de suite.
- **Le bouton « Prévenir »** ouvre la messagerie avec un texte prêt à envoyer.
- **Droits :** seul un super administrateur prépare un accès administrateur. Chaque préparation, retrait et application passe au journal.
- **Sans préparation,** la personne entre comme **invité, sans aucun accès** : elle voit une page d'attente et l'administrateur est prévenu. Il lui donne un rôle dans la liste ; ce rôle est figé.

**Droits des déclarants, page par page.** Ils se règlent dans *Paramètres → Utilisateurs*, bouton « Modifier » : rattachement (direction ou département), rôle, puis « Pages et droits », rangés comme le menu de l'application. Chaque page se règle sur « Aucun », « Consulter » ou « Modifier » ; les vues calculées (Qui utilise quoi ?, Cartographie, Coûts & dépendances, Conformité NIS 2, Risques) seulement sur « Aucun » ou « Consulter ». L'encart « Il verra » montre le menu de la personne.

| Rubrique | Pages |
|---|---|
| Cartographier | Référentiel SI (toujours au moins en consultation), Bases de données, Qui utilise quoi ?, Cartographie et carte d'une direction, Studio de schémas |
| Piloter | Coûts & dépendances (coûts de sa direction seulement), Conformité NIS 2, Risques, Fournisseurs |
| Infrastructure | Capacité des serveurs, Parc & PRA, Arrivées |
| Administrer | Journal d'audit et Paramètres : administrateurs seulement |

Les modèles cochent les bonnes pages d'un clic :

| Modèle | Ce qu'il ouvre |
|---|---|
| Référent métier | Référentiel SI |
| Équipe infra | Qui utilise quoi ?, Cartographie et Studio en lecture ; Capacité des serveurs, Parc & PRA en modification |
| Équipe développement | Qui utilise quoi ?, Cartographie en lecture ; Studio et Bases de données en modification ; Capacité en lecture |
| Support / arrivées | Arrivées en modification ; Parc & PRA en lecture |
| Manager | Qui utilise quoi ?, Cartographie, Studio, Conformité NIS 2 et Risques en lecture |

Les anciens périmètres sont repris sans perte : « Pilotage » devient Conformité + Risques, « Cartographie » ouvre aussi Qui utilise quoi ? et le Studio, « Flux et interfaces » devient Bases de données.

Le serveur applique ces droits. Il n'envoie au déclarant que les données de ses périmètres, et refuse toute modification hors périmètre.

Avec Microsoft ou l'AD, le modèle peut venir de l'annuaire :

- rôle d'application `DynMapSI.Infra`, `DynMapSI.Dev`, `DynMapSI.Support` ou `DynMapSI.Manager` ;
- ou groupe AD `LDAP_GROUP_INFRA`, `LDAP_GROUP_DEV`, `LDAP_GROUP_SUPPORT` ou `LDAP_GROUP_MANAGER`.

Les périmètres cochés à la main s'y ajoutent et ne sont pas effacés à la connexion suivante.

L'ancien rôle « Équipe infrastructure » est converti automatiquement en déclarant avec le modèle « Équipe infra » (migration `005_perimetres.sql`).

Chaque création de compte, réinitialisation, changement de mot de passe, erreur et verrouillage est inscrit au journal d'audit.

## Mise à jour du 16 décembre 2026 (points 85 à 112 : Détail, Rémi, Services Support)

- **Collecte** :
  - l'essentiel devient : qui l'utilise, son coût et sa dépendance (criticité, demandée dès l'étape Coût) ; la solution de repli est facultative ;
  - le nom d'une solution ne change plus après sa déclaration, sauf par un administrateur ; l'ancien nom reste trouvable (« Anciens noms ou autres noms ») ;
  - nouveau type « Plateforme publique (service de l'État) » : les questions sans objet sont masquées ; coût « à l'acte » (prix × nombre par an) ; « Sans licence » ;
  - « Payée par » : « Refacturée par une autre direction » (non comptée deux fois dans Coûts) ; coût réparti par société ou par direction ;
  - questions et aides revues : qui en répond, qui administre, engagement, nommage (Gescom plutôt qu'AS400, SharePoint et Excel par fonction), criticité, sécurité des sites externes, fréquence d'utilisation, échéance réglementaire (reprise dans Conformité) ;
  - réseaux commerciaux (Détail, Retail, Wholesale) en un clic dans « Qui l'utilise » ;
  - accueil du déclarant : objectif et date limite de la collecte, outils communs déjà recensés, vérification rapide (« ma direction l'utilise aussi »), demande d'accès pour un collègue, validée par un administrateur dans Accès préparés ;
  - effectif des sociétés et coût par salarié et par mois dans Coûts.
- **Référentiel** : étiquettes, filtre par étiquette, regroupement de fiches sous une solution mère (DSI).
- **Carte par périmètre** (ex-« Carte d'une direction ») : plusieurs directions, services, sociétés ou étiquettes ; liens hors périmètre résumés ; « Créer un schéma » en fait une copie modifiable.
- Migration 013 (demandes d'accès des référents). Organigramme de décembre 2026 vérifié : même structure que le référentiel en place.

## Mise à jour du 15 décembre 2026 (lots 2, 3 et 4)

- **Suivi de la collecte (lot 2)** :
  - Référentiel : onglets « Solutions métier », « Outils IT (DSI) », « Toutes » et « À compléter par la DSI » (fiches de la collecte sans hébergement, sécurité ou PRA). Le classement se règle sur la fiche (champ DSI « Classement dans le référentiel ») ; vide, il est déduit (socle IT, sécurité, brique technique) ;
  - bilan de la collecte par direction sur le tableau de bord, en CSV ou à imprimer ;
  - Parc & PRA et Arrivées masqués pour tous ; données gardées, réaffichables dans Paramètres → Pages affichées.
- **Schémas (lot 3)** : la page s'appelle « Schémas ». Un schéma est privé ; son propriétaire le partage (personnes, direction ou département, équipe, tout le monde ; consultation ou modification), le transfère ou le supprime. Les administrateurs ne voient pas les schémas des autres ; ils réattribuent ceux des comptes désactivés (Paramètres → Schémas à réattribuer).
  **À la mise à jour, les schémas publiés redeviennent privés à leur auteur** (migration 011). Prévenez les auteurs de repartager ce qu'ils veulent.
- **Schémas d'infrastructure (lot 4)** : l'éditeur de plans d'Atlas, repris dans DynMapSI (plan par site, liaisons avec ports, IP, VLAN, page Adressage, blocs, liens vers un autre site, export et import draw.io, PDF). Réservés aux personnes qui ont accès à la page Infrastructure. Chaque équipement ajouté sur un plan devient une fiche du référentiel ; les liaisons comptent dans l'analyse d'impact.
- **Copie de secours chiffrée hors du serveur** : voir ci-dessous.

### Copie de secours chiffrée (points 55 et 72)

Elle contient toute la base, schémas d'infrastructure compris. Elle est chiffrée pour une clé dont seule la partie publique est sur le serveur : une copie volée ne se lit pas sans la clé privée.

1. **Sur un poste de confiance** (pas sur le serveur), créez la paire de clés ; la phrase de passe est demandée :
   ```bash
   ./scripts/copie-secours.sh cle
   ```
   Rangez `dynmapsi-secours-prive.pem` et sa phrase de passe dans le coffre-fort des personnes autorisées. Ne l'envoyez pas par e-mail.
2. **Sur le serveur**, déposez seulement la clé publique et réglez la destination :
   ```bash
   mkdir -p /opt/dynsi/secours && chmod 700 /opt/dynsi/secours
   # copier dynmapsi-secours-public.pem dans /opt/dynsi/secours/
   nano /opt/dynsi/.env     # SECOURS_CLE_PUBLIQUE, SECOURS_DEST (partage réseau monté), SECOURS_JOURS
   ./scripts/copie-secours.sh faire     # essai
   ./scripts/copie-secours.sh etat
   (crontab -l 2>/dev/null; echo "0 3 * * * /opt/dynsi/scripts/copie-secours.sh faire >> /opt/dynsi/backups/secours.log 2>&1") | crontab -
   ```
3. **Pour relire une copie** (poste qui détient la clé privée) : `./scripts/copie-secours.sh lire dynmapsi_secours_AAAA-MM-JJ_HHMM.tar dynmapsi-secours-prive.pem`, puis `./scripts/restore.sh` avec le fichier obtenu. Une copie altérée est refusée.

## Mise à jour du 15 décembre 2026 (lots 0 et 1)

- **Coûts et indicateurs (lot 0)** : les fiches « À valider » comptent dans les coûts et les tableaux de bord, marquées « non validée ». Audit des indicateurs corrigé (« Je ne sais pas », PRA déclaré, sociétés du groupe en conformité).
- **Formulaire de collecte (lot 1)** :
  - « Qui l'utilise » propose directions, départements et sociétés du groupe ; les fiches déjà remplies sont reprises telles quelles ;
  - plusieurs sociétés titulaires, coût par société avec total calculé, « Tout cocher » par groupe de filiales ;
  - « Payée par » : « Chaque société paie sa part » ; « Éditeur » et « Prestataire ou intermédiaire » séparés ;
  - durées d'arrêt et de perte en heures ou en jours, conservation des données ;
  - déclarant : l'essentiel et le coût, puis les autres étapes repliées « si vous savez » ; la reprise, la sécurité et les liens sont complétés par la DSI.
- **Correctif** : les applications portées par une plateforme (WinDev, AS400) sont de nouveau enregistrées ; le serveur les refusait.

## Mise à jour du 8 décembre 2026 (retours des cellules et de Gaz-Élec)

Rien à faire à la main : `./scripts/update.sh` applique la migration `010_collecte.sql` puis, une seule fois au démarrage, la liste des directions et départements.

- **Directions et départements :** 17 directions et 45 départements, d'après l'organigramme de novembre 2026 (liste validée le 8 décembre). Les équipes « Direction X » sont fusionnées dans leur direction, les agences de détail regroupées, les filiales deviennent des sociétés utilisatrices ; toutes les fiches, liens et rattachements suivent. Le journal d'audit l'indique (« Directions et départements »).
- **Processus et flux :** masqués pour tout le monde, données gardées en base. « Données » devient « Bases de données ».
- **Rattachement des utilisateurs :** à régler dans *Paramètres → Utilisateurs* pour chaque déclarant. Il sert à pré-remplir sa direction, à lui montrer le coût des outils de sa direction et l'avancement de la collecte.
- **Collecte :** l'échéance et la revue « toujours utilisé ? » se règlent dans *Paramètres → Collecte*.
- **Après la mise à jour :** repasser Sébastien en Déclarant avec le modèle Manager, et vérifier le rattachement des déclarants.

## Passage à DynMapSI (mise à jour du 2 décembre 2026)

La mise à jour s'applique comme les autres (`./scripts/update.sh`). La base est convertie toute seule au démarrage (migration `004_dynmapsi.sql`) :

- **Types de solution :** les anciens types sont renommés en mots du métier, et une fiche peut maintenant en avoir plusieurs.
- **Criticité :** si elle était vide, elle est déduite de l'ancien « niveau de dépendance ».
- **Solutions de rechange :**
  - « Alternatives connues » devient une solution de rechange au statut « Analysée » ;
  - les statuts deviennent Analysée, Envisagée, À prioriser, En cours de déploiement, Déployée ;
  - les solutions « Écartées » disparaissent.
- **Reprise possible :** si elle était vide, elle passe à « À trancher ».
- **Schémas du Studio :** les schémas existants restent visibles de tous. Les nouveaux sont des brouillons personnels jusqu'à leur publication.

Trois réglages sont à ajouter dans `.env`. Après les avoir ajoutés, lancez `./scripts/update.sh`.

```bash
cd /opt/dynsi
nano .env
#   NEW_USER_ROLE=guest                    # toute personne connectée sans accès préparé est invitée (aucun accès)
#   PUBLIC_URL=https://dynmapsi.dyneff.fr  # quand le nom DNS existera (sinon garder l'adresse actuelle)
#   PROBE_TOKEN=<openssl rand -hex 32>     # seulement si vous installez les sondes (scripts/sonde/README.md)
./scripts/update.sh
```

Les autres réglages sont facultatifs :

- **Veille du marché :** `AI_URL`, `AI_KEY` et `AI_MODEL` désignent un service compatible OpenAI, par exemple le futur serveur IA interne. Sans eux, le bouton « Veille du marché » prépare la demande à copier.
- **Accès des équipes infra, dev et support :** ce sont des déclarants avec des périmètres (voir « Comptes locaux, super administrateur et comptes de test »).

Ce qui est renommé pour les utilisateurs :

- l'écran et les documents ;
- les rôles Entra `DynMapSI.*` et les groupes AD `GG_DynMapSI_*` ;
- l'adresse `dynmapsi.dyneff.fr`.

Ce qui ne change pas sur le serveur :

- le dossier `/opt/dynsi` ;
- le projet Docker et le volume de données ;
- la base de données.

## Mettre à jour

Sur votre poste, après une modification : `git add -A && git commit -m "…" && git push`.
Sur le serveur :

```bash
cd /opt/dynsi && ./scripts/update.sh
```

Le script :
1. sauvegarde la base ;
2. récupère le code (`git pull`) ;
3. reconstruit les images, redémarre et vérifie que l'application répond.

Les évolutions de la base s'appliquent toutes seules au démarrage.

## Tester avant la mise en production (décision du 15 décembre 2026)

Chaque lot passe par trois niveaux de test avant la production.

| Niveau | Où | Ce qu'on y teste |
|---|---|---|
| 1. Version de test | Lien claude.ai envoyé avec le lot | Écrans et formulaires, avec des données de démonstration gardées dans le navigateur |
| 2. Vos données dans la version de test | Même lien | Les vrais chiffres : Paramètres → Données → « Télécharger les données » en production, puis « Importer un fichier » dans la version de test. Rien ne part en ligne |
| 3. Recette | `https://dynmapsi-recette.dyneff.fr` | Droits, connexion Microsoft, filtrage par le serveur, avec une copie de la vraie base |

### Installer la recette (une fois)

Prérequis côté infrastructure :
- un nom DNS `dynmapsi-recette.dyneff.fr` vers l'adresse du serveur ;
- l'URI de redirection `https://dynmapsi-recette.dyneff.fr/auth/entra/callback` ajoutée à l'inscription Entra ID.

```bash
cd /opt/dynsi && ./scripts/recette.sh installer
```

Le script crée `/opt/dynsi-recette` (port 8084), copie la configuration avec de nouveaux secrets, coupe les connecteurs (vCenter, Intune, Darktrace, IA, sondes), copie la base de production et affiche le bloc à ajouter au `Caddyfile`. Un bandeau « Recette » s'affiche sur chaque page.

### Tester un lot en recette, puis le passer en production

Sur le poste (cmd), une ligne à la fois :

```
cd %USERPROFILE%\Documents\dynsi-maj
git fetch %USERPROFILE%\Downloads\<lot>.bundle main
git checkout -B recette
git read-tree -u --reset FETCH_HEAD
git commit -m "<lot> (recette)"
git push -f origin recette
```

Sur le serveur : `./scripts/recette.sh mettre-a-jour`. Pour repartir des données du jour : `./scripts/recette.sh rafraichir`.

Une fois la recette validée, sur le poste :

```
git checkout main
git merge --ff-only recette
git push
```

Puis sur le serveur : `./scripts/update.sh`, comme d'habitude.

| Besoin | Commande (dans `/opt/dynsi`) |
|---|---|
| Version et date des données de la recette | `./scripts/recette.sh etat` |
| Arrêter la recette (données gardées) | `./scripts/recette.sh arreter` |
| Supprimer la recette | `./scripts/recette.sh supprimer` |

## Commandes utiles

| Besoin | Commande (dans `/opt/dynsi`) |
|---|---|
| État + dernières lignes de l'API | `./scripts/status.sh` |
| Journaux en direct | `docker compose logs -f backend` |
| Redémarrer après une modification de `.env` | `./scripts/install.sh` |
| Arrêter / démarrer | `docker compose stop` / `docker compose start` |
| Sauvegarder maintenant | `./scripts/backup.sh` |
| Copie de secours chiffrée hors du serveur | `./scripts/copie-secours.sh faire` |
| Restaurer | `./scripts/restore.sh backups/dynsi_AAAA-MM-JJ_HHMM.dump` |
| Console SQL | `docker compose exec db psql -U dynsi dynsi` |
| Place disque Docker | `docker system df` |

## Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| « Origine refusée : l'adresse ouverte… ne correspond pas à PUBLIC_URL » | Le navigateur n'utilise pas exactement `PUBLIC_URL` (http au lieu de https, IP au lieu du nom, `/` final) | Corriger `PUBLIC_URL`, puis `./scripts/install.sh` |
| On revient sans cesse à l'écran de connexion | `PUBLIC_URL` en `https://` mais accès en `http://`, ou `TRUST_PROXY` faux | Accéder par l'adresse https ; `TRUST_PROXY=2` derrière Caddy, `1` sans Caddy |
| Entra : `AADSTS50011` (redirect URI mismatch) | L'URI de redirection de l'inscription ne correspond pas | Mettre exactement `PUBLIC_URL/auth/entra/callback` |
| Entra : `AADSTS7000215` (secret invalide) | Secret copié par son ID, ou expiré | Copier la **Valeur** d'un nouveau secret dans `ENTRA_CLIENT_SECRET` |
| Une personne voit « Votre accès est en attente » | Elle s'est connectée sans accès préparé : elle est invitée | Paramètres → Demandes d'accès : accepter l'accès proposé |
| AD : « Annuaire AD injoignable » | Nom DNS, port 636 ou certificat | `docker compose exec backend getent hosts dc01.dyneff.local` ; test `openssl s_client` de l'étape 5A ; `certs/ca-interne.pem` présent |
| AD : identifiants refusés alors qu'ils sont bons | Compte de service ou `LDAP_BASE_DN` incorrects | Vérifier `LDAP_BIND_DN` / `LDAP_BIND_PASSWORD` ; voir `docker compose logs backend` |
| AD : connexion OK mais « aucun droit » | L'utilisateur n'est dans aucun groupe `GG_DynMapSI_*` | L'ajouter au groupe (DN exact dans `.env`) |
| `install.sh` s'arrête sur « Aucune méthode de connexion » | `LOCAL_AUTH=false` et blocs AD et Entra incomplets | Remettre `LOCAL_AUTH=true` ou compléter l'AD ou Entra |
| « Compte verrouillé après plusieurs erreurs » | 5 mots de passe faux | Attendre 15 min, ou *Nouveau mot de passe* dans Paramètres |
| Construction bloquée sur `npm ci` ou téléchargement d'image | Accès Internet ou proxy | Voir l'encadré proxy de l'étape 2.2 |
| Caddy : erreur de certificat Let's Encrypt | Serveur non joignable depuis Internet | Utiliser le cas B (certificat interne) ou C |
| Caddy : `502 Bad Gateway` | DynMapSI arrêté ou pas encore prêt | `./scripts/status.sh` |
| Le port 8083 est déjà pris | Autre application | Changer `HTTP_PORT` dans `.env` **et** dans le `Caddyfile` |

## Sécurité, en bref

- `.env` (droits 600) et `certs/` ne sont jamais versionnés. Les mots de passe AD et Microsoft ne passent jamais par la base ; ceux des comptes locaux y sont seulement hachés (scrypt, sel aléatoire).
- La base n'est joignable que par l'API (réseau Docker interne) ; le front n'écoute que sur `127.0.0.1`, derrière Caddy en HTTPS.
- Chaque connexion, modification, export, reprise de données et changement de droits est tracé dans le journal d'audit, non modifiable.
- À faire : renouveler le secret Entra avant son expiration, et tester une restauration une fois par trimestre (`./scripts/restore.sh` sur un serveur de test).
