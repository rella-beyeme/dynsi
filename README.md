# DynMapSI — cartographie du SI Dyneff

Référentiel structuré du SI, cartographie guidée par question (que se passe-t-il si un élément tombe, avec quoi est-il en relation, par où passe une donnée, comment un processus est outillé), studio de schémas sur **Excalidraw** relié au référentiel, découverte automatique, conformité NIS 2, risques, fournisseurs, et le recensement **DynMap** intégré : fiche Solution complète (coûts, licences, PRA, dépendance, sortie), tableau « Coûts & dépendances » et circuit déclaration → validation.

## Solutions

Une **solution** est tout ce qui rend un service au métier : logiciel ou progiciel, SaaS, plateforme ou middleware, service managé, développement interne, site web, fichier Excel ou Access critique, no-code, IA, matériel métier. Une solution peut faire partie d'une autre (module d'ERP, site rattaché à une plateforme).

La fiche reprend les blocs de DynMap : identité, organisation (service propriétaire et services utilisateurs pris dans l'organigramme, société titulaire du contrat et sociétés utilisatrices), coût (abonnement ou licence amortie + maintenance), échéance et préavis, licences achetées et utilisateurs réels, hébergement et PRA, dépendance, marché, reprise, contrat et solutions de rechange. Elle calcule le coût mensuel, le coût par utilisateur réel, le taux d'usage des licences, la date limite de dénonciation, la complétude (les 10 questions DynMap, 10 % chacune) et un score de risque de dépendance sur 100 (mêmes pondérations que DynMap).

L'organigramme de novembre 2026 (17 directions, 82 équipes) et les 33 sociétés du groupe (organigramme juridique du 09/06/2026, Espagne comprise) sont chargés une fois au premier démarrage (`SEED_ORG=true` par défaut), puis vivent dans le référentiel comme acteurs : modifiables et historisés.

Successeur de DynDraw : le dessin n'est plus la base de données. Chaque forme du Studio porte l'identifiant de l'objet qu'elle représente ; un renommage, une suppression ou un lien dessiné mais non déclaré est signalé.

> **Nom** : l'outil s'appelle **DynMapSI**. Il réunit le prototype DynMap (recensement des applications, coûts, dépendance) et la cartographie dynCarto. Il s'installe à côté du prototype DynMap sans le toucher (projet Docker `dynsi`, volume `dynsi_data`, port 8083) ; une fois les données reprises, le prototype peut être arrêté.

## Recensement : « Qui utilise quoi ? »

- **Vue d'ensemble** : une ligne par solution, une colonne par direction. ★ propriétaire, ● utilise directement, ○ en dépend sans l'utiliser (un outil qu'elle utilise est alimenté par celui-ci, ou en dépend). Un clic sur une case vide indique que la direction utilise l'outil.
- **Fiche par direction** : les outils utilisés, ceux dont la direction dépend sans le savoir, l'ajout rapide d'un outil cité (existant ou nouveau), les questions d'entretien ; imprimable pour l'atelier.
- **Référentiel de départ** (`SEED_STARTER=true`) : les outils déjà cités par la DSI (Sage, Esker, Gescom, Anael, Bob, Microsoft 365, Entra ID, AD, Darktrace, n8n, DynProject, DynMapSI, DynIA) et des fonctions à outiller (caisse des stations, cartes carburant…), toutes « À valider ». Aucun coût ni contrat n'est pré-rempli.
- **Aide** : chaque champ a un « ? » qui explique quoi y mettre, avec un exemple (`frontend/src/model/help.ts`). Règle : tout nouveau champ arrive avec son aide.
- **Reprise de la démonstration** : ce qui a été saisi dans la démo s'exporte (Paramètres) puis se reprend dans la version installée (Paramètres → Reprendre un export, réservé aux administrateurs, tracé au journal).

## Depuis la revue du 2 décembre 2026

- **Déclarants :**
  - ils ne voient que le référentiel des solutions, avec un filtre par direction ;
  - ils ajoutent des fiches et complètent les fiches existantes ;
  - chaque modification s'applique, passe au journal et apparaît à la DSI « à relire ». La DSI peut leur poser une question, à laquelle ils répondent depuis le référentiel.
- **Fiche Solution :**
  - les types de solution sont en mots du métier, et plusieurs cases peuvent être cochées ;
  - la criticité, à 4 niveaux, est dans la section Dépendance ;
  - le domaine fonctionnel est remplacé par la direction propriétaire ;
  - les solutions de rechange ont de nouveaux statuts, et « Reprise possible » a une valeur « À trancher » ;
  - il y a un lien production et un lien test, et la documentation pointe vers DynAcademy.
- **Cartographie :**
  - nouvelle question « De quoi un service dépend-il ? » ;
  - les dépendances indirectes sont en orange ;
  - le tableau de bord signale les outils critiques isolés et les fiches incomplètes.
- **Studio :**
  - brouillons personnels, puis publication ;
  - zoom limité à 100 % ;
  - lecture seule pour ceux qui ne dessinent pas ;
  - une flèche entre deux étapes de processus devient un lien « puis ».
- **Veille du marché (DSI) :** alternatives à une solution, via le serveur IA s'il est configuré.
- **Déclarants à périmètres :**
  - l'administrateur ouvre à chaque déclarant la cartographie, les flux et interfaces, l'infrastructure, le parc & PRA ou les arrivées, en consultation ou en modification ;
  - quatre modèles (référent métier, équipe infra, équipe dev, support) ;
  - le serveur n'envoie que les données des périmètres ouverts, et jamais les coûts ni les contrats.
- **Infrastructure (DSI et déclarants ayant ce périmètre) :**
  - capacité des serveurs : serveur physique, VM et solutions, avec ce qui reste ;
  - parc matériel et besoins PRA par site ;
  - arrivées : profil de poste, matériel pris dans le stock, demandes envoyées à la bonne personne, import Silae en CSV.
- **Sondes de découverte :** scripts Windows et Linux, voir `scripts/sonde/README.md`.

## Socle

- **Stack** : PostgreSQL 16 · API Node.js/Express · front React (Vite) servi par nginx · Docker Compose
- **Connexion** : SSO Microsoft Entra ID **et** Active Directory local (LDAPS), au choix sur l'écran de connexion
- **Connexion** : Microsoft Entra ID (SSO), Active Directory (LDAPS) et comptes locaux DynMapSI (e-mail + mot de passe haché par scrypt, à changer à la première connexion, verrouillage après 5 erreurs)
- **Droits** : Super administrateur, Administrateur, Contributeur, Contributeur métier, Déclarant, Invité (aucun accès), attribués à partir des groupes AD, des rôles Entra ou à la main pour les comptes locaux
- **Studio** : Excalidraw `0.18.0-9c2e462` (build de la branche principale du 24/11/2026, plus récent que la version stable 0.18.1), épinglé à cette version exacte

| Rôle | Peut faire |
|---|---|
| Administrateur | Tout, plus utilisateurs et droits (hors comptes administrateurs), comptes locaux, champs personnalisés, journal complet et export |
| Super administrateur | Tout, y compris créer, modifier et réinitialiser les comptes administrateurs |
| Contributeur | Créer et modifier tous les objets, liens, évaluations, schémas ; valider une version de schéma et les déclarations |
| Contributeur métier | Couche métier uniquement : processus, acteurs, données, et leurs liens ; dessiner |
| Déclarant | Déclarer les solutions de son service (fiche « À valider »), les modifier ou les retirer tant que la DSI ne les a pas validées ; consulter le reste |
| Invité | Rien : page d'attente après une première connexion sans accès préparé ; l'administrateur est prévenu |

## Traçabilité (ISO 27001)

- **Journal d'audit en ajout seul** : connexions, échecs, refus, créations, modifications (avant/après), suppressions, liens, évaluations, validations, exports et changements de droits. Un trigger PostgreSQL refuse toute modification ou suppression, y compris en SQL direct.
- **Versions de schémas immuables** : chaque version est numérotée par le serveur et scellée par une empreinte SHA-256 ; seul son statut peut évoluer (Brouillon → Validée → Obsolète). La suppression d'un schéma est logique : ses versions restent consultables.
- **Aucun mot de passe stocké** : il est vérifié par l'AD (bind LDAPS) ou par Microsoft.
- **Sessions** côté serveur dans PostgreSQL (cookie `HttpOnly`, `Secure`, `SameSite=Lax`, identifiant renouvelé à la connexion) ; droits relus en base à chaque requête (un compte désactivé est coupé immédiatement).
- Protection CSRF (en-tête dédié + contrôle d'origine), 10 tentatives AD par 15 minutes, champs validés par liste blanche, requêtes SQL paramétrées, CSP stricte posée par nginx, export CSV protégé contre l'injection de formules, conteneur API sans root.

## Installation

**Toute la procédure, pas à pas, est dans [DEPLOIEMENT.md](DEPLOIEMENT.md)** : GitHub, serveur Ubuntu, Docker, configuration, connexion, HTTPS, sauvegardes, mises à jour, dépannage.

En résumé, sur un serveur Ubuntu avec Docker :

```bash
git clone git@github-dynsi:<compte>/dynsi.git /opt/dynsi && cd /opt/dynsi
./scripts/install.sh      # 1er passage : crée .env avec des secrets générés
nano .env                 # PUBLIC_URL + Entra ID et/ou Active Directory
./scripts/install.sh      # 2e passage : contrôle la configuration, construit et démarre
```

**Premier administrateur** : la première personne qui se connecte devient administratrice si aucun admin n'existe encore. Ensuite, les rôles viennent des groupes ; un admin peut figer un rôle à la main dans *Paramètres → Utilisateurs & droits*.

**Contenu au premier démarrage** : référentiels (NIS 2 article 21, référentiel interne d'exemple), organigramme et sociétés du groupe, référentiel de départ (outils déjà cités, tous « À valider »). `SEED_DEMO=true` charge à la place un jeu **fictif** complet, à réserver à un environnement de test.

## Configurer Entra ID (SSO Microsoft)

1. Portail Entra → **Inscriptions d'applications** → **Nouvelle inscription** : nom `DynMapSI`, comptes de cet annuaire uniquement.
2. **URI de redirection** (plateforme *Web*) : `https://dynmapsi.dyneff.fr/auth/entra/callback`.
3. **Certificats et secrets** → nouveau secret client → `ENTRA_CLIENT_SECRET` (noter la date d'expiration).
4. *ID d'application (client)* et *ID de l'annuaire (locataire)* → `ENTRA_CLIENT_ID` et `ENTRA_TENANT_ID`.
5. **Rôles d'application** → quatre rôles (type *Utilisateurs/Groupes*) : `DynMapSI.Admin`, `DynMapSI.Editor`, `DynMapSI.Business`, `DynMapSI.Declarant`, `DynMapSI.Reader`.
6. **Applications d'entreprise** → DynMapSI → **Utilisateurs et groupes** : affecter les groupes aux rôles. Activer *Affectation requise* pour réserver l'accès.

La connexion utilise le flux *authorization code* avec PKCE, contrôle de `state`, `nonce` et du locataire. Les rôles d'application sont préférables aux groupes ; pour utiliser des groupes, activez la revendication *groups* et mettez leurs ID d'objet dans `ENTRA_ADMIN`, `ENTRA_EDITOR`, `ENTRA_BUSINESS`, `ENTRA_DECLARANT`, `ENTRA_READER`.

## Configurer l'Active Directory local

1. Compte de service sans droits particuliers (lecture de l'annuaire) : `LDAP_BIND_DN` / `LDAP_BIND_PASSWORD`.
2. Groupes `GG_DynMapSI_Admin`, `GG_DynMapSI_Contributeur`, `GG_DynMapSI_Metier`, `GG_DynMapSI_Declarant`, `GG_DynMapSI_Lecteur` ; renseigner leurs DN complets. Les groupes imbriqués sont pris en compte.
3. **LDAPS (636)** avec le certificat de l'AC interne dans `certs/`. Ne désactivez `LDAP_TLS_VERIFY` que pour un test ponctuel.
4. Les utilisateurs saisissent `identifiant`, `DYNEFF\identifiant` ou `identifiant@dyneff.local`. Un compte AD désactivé est refusé.

Une personne qui se connecte par Microsoft puis par l'AD apparaît sur deux lignes dans *Utilisateurs & droits* (une par source) ; ses droits viennent des groupes dans les deux cas.

## Connecteurs de découverte

Chaque source configurée est collectée toutes les `CONNECTOR_INTERVAL_HOURS` heures, et à la demande depuis la page *Découverte*. Les éléments arrivent dans la file « À qualifier » ; rien n'entre dans le référentiel sans validation humaine. Les éléments absents du référentiel sont signalés (VM orpheline, shadow IT, équipement inconnu).

| Source | Variables | Ce qui remonte |
|---|---|---|
| vCenter (API REST vSphere 7+) | `VCENTER_*` (compte lecture seule) | VM, état, ressources |
| Intune via Microsoft Graph | `GRAPH_CLIENT_ID/SECRET` (permission application `DeviceManagementManagedDevices.Read.All`) | Logiciels installés et nombre de postes |
| Darktrace | `DARKTRACE_*` (jetons API) | Équipements observés sur le réseau |
| n8n | `N8N_URL`, `N8N_API_KEY` | Workflows (traitements de données) |
| Active Directory | `AD_COMPUTERS_DISCOVERY=true` | Serveurs déclarés, dernière connexion (> 90 jours = orpheline), OS obsolètes |

Ces connecteurs suivent la documentation des éditeurs mais n'ont pas pu être testés contre vos instances : à valider source par source à la mise en service (l'erreur éventuelle s'affiche sur la carte de la source). Talend et le scan SNMP ne sont pas encore branchés.

## Exploitation

| Action | Commande |
|---|---|
| État et dernières erreurs | `./scripts/status.sh` |
| Sauvegarde (rétention 14 jours) | `./scripts/backup.sh` |
| Restauration | `./scripts/restore.sh backups/dynsi_AAAA-MM-JJ_HHMM.dump` |
| Mise à jour (sauvegarde + `git pull` + reconstruction) | `./scripts/update.sh` |
| Journaux en direct | `docker compose logs -f backend` |

Les évolutions du schéma se font en ajoutant `backend/migrations/00X_….sql` : appliqué automatiquement au démarrage, une seule fois.

## Développement local

```bash
# PostgreSQL local, puis :
cd backend && npm install && DEV_LOGIN=true SEED_DEMO=true POSTGRES_HOST=localhost POSTGRES_PASSWORD=… node src/server.js
cd frontend && npm install && npm run dev        # http://localhost:8080 (relais /api et /auth vers :3001)
npm run build:demo                               # version autonome sans serveur (données dans le navigateur)
```

`DEV_LOGIN=true` affiche quatre boutons de connexion de démonstration ; ils sont refusés quand `NODE_ENV=production`.

## Arborescence

```
DEPLOIEMENT.md              guide de mise en production pas à pas
scripts/                    install, update, backup, restore, status
deploy/Caddyfile.example    reverse proxy HTTPS
certs/                      certificat de l'AC interne pour LDAPS (non versionné)
backend/
  migrations/001_schema.sql   tables, triggers d'immutabilité (audit, versions)
  migrations/002_declarant.sql rôle Déclarant
  seed/org.json               organigramme et sociétés du groupe
  seed/starter.json           référentiel de départ (outils cités, « À valider »)
  src/auth/                   entra.js (MSAL, PKCE), ldap.js (LDAPS, groupes imbriqués), routes.js
  src/routes/data.js          référentiel, liens, conformité, découverte, Studio
  src/routes/admin.js         utilisateurs, journal d'audit et export
  src/connectors/             vCenter, Graph, Darktrace, n8n, AD
frontend/
  src/model/                  types, schéma de champs, moteur de graphe (vues, impact), store
  src/model/solution.ts       calculs de la fiche Solution (coûts, préavis, complétude, risque)
  src/model/org.ts            organigramme et sociétés du groupe
  src/model/help.ts           aide « ? » de chaque champ
  src/pages/                  Tableau de bord, Référentiel, Qui utilise quoi, Cartographie, Studio, Découverte, Coûts & dépendances, Conformité, Risques, Fournisseurs, Journal, Paramètres
  nginx.conf                  relais API + CSP
docker-compose.yml, .env.example
```
