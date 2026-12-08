// =====================================================================
// Aide de chaque champ : à quoi il sert, quoi y mettre, un exemple.
// Affichée par l'icône « ? » à côté du libellé (saisie et lecture).
// Règle maison : tout nouveau champ arrive avec son aide.
// =====================================================================

type H = Record<string, string>;

const SOLUTION: H = {
  name: "Le nom que tout le monde utilise pour cet outil. Ex. « Sage », « Esker », « Bob ».",
  code: "Code court facultatif, unique, pour retrouver la fiche vite. Ex. SAGE, ESK.",
  description: "Quelques mots libres si besoin. Ce qui compte est dans « À quoi elle sert ».",
  solutionType:
    "Comment l'outil se présente pour vous. Logiciel installé sur le poste : il s'ouvre depuis le bureau Windows (ex. Sage). Application en ligne d'un fournisseur : elle s'ouvre dans le navigateur et une société extérieure la fournit et l'héberge (ex. Esker, Eurodata), même si son adresse porte le nom de Dyneff. Progiciel installé sur nos serveurs : le logiciel d'un éditeur, installé chez nous et partagé par toute une équipe (ERP, gestion commerciale, paie), qu'il s'ouvre dans le navigateur ou par un programme. Application sur l'AS400 : elle tourne sur l'AS400, l'« écran vert » (ex. la gestion commerciale historique, les relances clients) ; l'AS400 lui-même est un serveur, que la DSI déclare dans l'infrastructure. Application développée par Dyneff : faite par nos équipes (ex. DynProject, DynIA). Site web : un site vitrine ou de commande, même réalisé par une agence. Fichier Excel ou Access : un fichier dont l'équipe ne peut pas se passer. Assistant IA : ChatGPT, Copilot, Claude. Équipement avec son logiciel : caisse, borne, terminal en station. Service géré par un prestataire : le prestataire fait tourner le service pour nous (ex. Darktrace). Brique technique ou traitement automatique : ce qui fait marcher les autres outils ou tourne sans utilisateur (AD, Entra ID, échanges de fichiers, ETL comme Talend, robot qui traite des factures, script planifié). Dans le doute, choisissez « Je ne sais pas » : la DSI complétera. Un serveur ou une VM n'est pas une solution : c'est de l'infrastructure.",
  parentSolution:
    "Facultatif. On recense l'application, pas ses modules : Gescom, pas « Gescom – gestion des contrats ». Ne remplissez ce champ que si un module doit vraiment être suivi à part.",
  editor: "La société qui édite ou fournit l'outil. Ex. Sage, Esker, Microsoft, ou l'agence qui a fait le site.",
  businessPurpose: "En une phrase, ce que l'outil permet de faire au métier. Ex. « Recevoir et valider les factures fournisseurs avant leur comptabilisation ».",
  status: "Où en est l'outil : en production, à remplacer (déprécié), arrêté. « En projet » est réservé à la DSI : un projet pas encore en service n'est pas à déclarer, la DSI l'ajoutera à sa mise en service.",
  plannedGoLive: "Date prévue de mise en service du projet (DSI).",
  otherNames:
    "Les autres noms sous lesquels on connaît l'outil, séparés par des virgules. Ex. pour Salesforce : « CRM, SF ». Ils servent à retrouver la fiche et à éviter les doublons.",
  allCompany: "Cochez si tout Dyneff s'en sert (ex. Elevo, les notes de frais) : inutile alors de lister chaque direction.",
  hostedApps:
    "Pour une plateforme qui porte beaucoup d'applications (ex. WinDev, l'AS400) : une ligne par application, avec « critique » si son arrêt bloque une activité, et qui l'utilise. Une seule fiche suffit pour la plateforme.",
  adoptedBy: "Qui a choisi et mis en place l'outil : la DSI, ou la direction elle-même (souvent un abonnement en ligne pris par l'équipe).",
  annualEstimate:
    "Ce que l'outil coûte par an, à peu près : un ordre de grandeur suffit. S'il change selon le volume, mettez le chiffre de la dernière année ; la DSI ajustera.",
  costKind: "Fixe : le même montant chaque année. Variable : selon le volume, le nombre de clients ou d'utilisateurs.",
  costNote: "Ce qui aide à comprendre le coût. Ex. « 2 € par contrat signé », « inclus dans le pack Microsoft ».",
  commitment: "Êtes-vous engagés pour une durée ? « Engagement terminé » : le contrat se renouvelle tout seul chaque année.",
  layer:
    "Où l'outil se place dans le travail de la direction : face aux clients (site, espace client), pour vendre (souscription), suivre les prospects et les clients (CRM, téléphonie), gérer le métier (ERP, facturation), échanger avec d'anciens systèmes (AS400, interfaces), la finance, les données ou les outils de travail de tous les jours (présentations, IA). Sert à dessiner la carte de la direction.",
  revenueImpact: "Ordre de grandeur du chiffre d'affaires qui ne se fait plus si l'outil s'arrête. Ex. le CRM : toutes les ventes de l'agence.",
  revenueNote: "Ce qui s'arrête concrètement. Ex. « plus de souscriptions en ligne », « plus de relances clients ».",
  switchDelay: "Le temps qu'il faudrait pour passer à un autre outil. Ex. un outil de présentation : moins d'un mois ; un ERP : plus d'un an.",
  noAlternativeKnown: "Cochez si vous ne connaissez pas d'autre outil qui ferait la même chose : la DSI fera la veille du marché.",
  hostedOn: "Les serveurs ou machines virtuelles sur lesquels l'outil tourne, si vous les connaissez. Sinon, laissez vide : la DSI complétera.",
  praExists: "Existe-t-il un plan pour remettre l'outil en marche s'il tombe (PRA) ? « Je ne sais pas » est une réponse utile.",
  criticality:
    "À quel point Dyneff dépend de cet outil, si demain il s'arrête. Vitale : l'activité ou la conformité s'arrête (encaissement, livraison, obligation réglementaire). Élevée : une activité importante est bloquée. Moyenne : on contourne, avec de la gêne. Faible : peu de conséquences. C'est la personne qui connaît bien l'outil qui en juge.",
  technology: "Facultatif. La technologie principale si on la connaît. Ex. « .NET + SQL Server », « Excel avec macros VBA ».",
  ownerService:
    "La direction qui gère l'outil et décide de son budget et de son remplacement. Exemple : le CRM est géré par la DSI mais utilisé par Gaz-Élec ; Sage est géré par la Direction financière. Dans le doute, laissez vide : la DSI complétera.",
  userServices: "Les directions ou départements qui s'en servent au quotidien. Votre direction est déjà proposée ; ajoutez les autres si vous les connaissez.",
  managedBy: "Qui fait vivre l'outil techniquement : la DSI, le service lui-même, ou un prestataire. « Ne sait pas » est une réponse utile : c'est un point à éclaircir.",
  funding: "Sur quel budget l'outil est payé. Les achats par carte bancaire ou note de frais sont souvent invisibles pour la DSI : c'est justement ce qu'on cherche.",
  contractEntity: "La société du groupe qui a signé le contrat (Dyneff SAS, Dyneff Retail, Dyneff España…).",
  userEntities: "Les sociétés du groupe dont les équipes utilisent l'outil.",
  costModel: "Comment l'outil est payé : abonnement annuel ou mensuel, licences achetées une fois plus une maintenance, développement interne, ou gratuit.",
  subscriptionAnnual: "Montant HT payé par an pour l'abonnement. Si vous connaissez le mensuel, multipliez par 12.",
  licensePurchase: "Prix HT payé à l'achat des licences. Il est réparti sur la durée d'amortissement pour calculer le coût annuel.",
  amortizationYears: "Sur combien d'années on répartit l'achat. 3 ans par défaut.",
  maintenanceAnnual: "Montant HT de la maintenance ou du support par an (TMA pour un développement interne).",
  otherAnnualCosts: "Tout le reste par an : hébergement, prestations, options, connecteurs.",
  contractEnd: "Date de fin de l'engagement en cours, si vous êtes engagés jusqu'à une date.",
  noticeMonths: "Combien de mois avant l'échéance il faut dénoncer le contrat pour ne pas être reconduit. La date limite est calculée.",
  tacitRenewal: "Cochez si le contrat se renouvelle tout seul quand on ne le dénonce pas.",
  licensesTotal: "Nombre total de licences ou de comptes payés.",
  licensesAdmin: "Parmi les licences, combien de profils administrateur.",
  licensesUser: "Parmi les licences, combien de profils utilisateur standard.",
  licensesReader: "Parmi les licences, combien de profils en lecture seule.",
  realUsersAdmin: "Combien d'administrateurs se servent réellement de l'outil (connexion récente).",
  realUsersUser: "Combien d'utilisateurs s'en servent réellement. Comparé aux licences, cela montre les licences payées pour rien.",
  realUsersReader: "Combien de lecteurs s'en servent réellement.",
  usersMeasuredAt: "Date à laquelle les utilisateurs réels ont été comptés.",
  hosting: "Où tourne l'outil : sur nos serveurs (on-premise), chez l'éditeur (SaaS), chez un hébergeur cloud, ou sur un poste / un partage de fichiers.",
  hostProvider: "Chez qui il est hébergé. Ex. « nos serveurs de Narbonne », « Azure », « l'éditeur ».",
  dataLocation: "Où sont stockées les données. Important pour le RGPD.",
  outageImpact: "Concrètement, que se passe-t-il si l'outil ne marche plus ? Ex. « Plus de factures déversées en compta, la clôture est bloquée ».",
  pra: "Ce qui est prévu pour redémarrer après un sinistre (plan de reprise d'activité). Ex. « Restauration des VM sur le second site depuis la sauvegarde de la nuit ».",
  rto: "Combien d'heures d'arrêt au maximum avant que ce soit grave (durée d'interruption maximale admissible).",
  rpo: "Combien d'heures de données on accepte de perdre au maximum (perte de données maximale admissible). 24 h = on peut perdre la journée.",
  backup: "Cochez si les données sont sauvegardées régulièrement.",
  lastPraTest: "Date du dernier essai réel de redémarrage. Un PRA jamais testé ne compte pas vraiment.",
  degradedMode: "Comment on fait si l'outil est en panne. Ex. « Saisie sur un tableur puis ressaisie », « Commandes par téléphone ».",
  vendorMonopoly: "Cochez si cet éditeur est pratiquement le seul à proposer ce service : on ne pourrait pas en changer facilement.",
  vendorRisk: "L'éditeur risque-t-il de disparaître, d'être racheté ou d'arrêter le produit ?",
  alternatives:
    "Si vous connaissez un autre outil qui pourrait le remplacer, indiquez-le ; sinon cochez « Je n'en connais pas » : la DSI fait la veille du marché, ce n'est pas à vous de faire une étude. Pour chaque solution, si vous le savez : coût, durée et difficulté de la bascule. Statut : Analysée (on garde l'outil actuel, mais l'alternative est étudiée), Envisagée (on se demande s'il faut y aller), À prioriser (c'est décidé, reste à savoir quand), En cours de déploiement, Déployée. Une solution écartée ne se saisit pas.",
  marketWatch: "Réservé à la DSI : les alternatives du marché trouvées par la veille (bouton « Veille du marché »), à relire avant de les ajouter aux solutions de rechange.",
  takeover:
    "Si l'éditeur ou la personne qui maintient l'outil disparaît, qui peut le reprendre ? À trancher (pas encore décidé, valeur par défaut), en interne, un prestataire, les deux, ou personne (impossible : dépendance totale).",
  takeoverSkills: "Les compétences qu'il faut pour le reprendre. Ex. « macros VBA, une seule personne connaît le fichier ».",
  codeOwnership: "À qui appartient le code : l'éditeur, Dyneff, le prestataire, open source.",
  dataExport: "Peut-on récupérer nos données, et sous quel format ? Ex. « Export CSV complet », « Base SQL ».",
  reversibility: "Cochez si le contrat oblige l'éditeur à nous rendre les données et à aider à la sortie.",
  contractUrl: "Lien vers le contrat : adresse SharePoint ou chemin réseau (\\\\serveur\\partage\\...).",
  contractRef: "Le numéro ou la référence du contrat.",
  vendorContact: "Le nom de notre interlocuteur chez l'éditeur.",
  vendorEmail: "Son adresse e-mail.",
  vendorPhone: "Son téléphone.",
  auth: "Comment les utilisateurs se connectent : compte Microsoft (SSO), compte Windows (AD), ou identifiants propres à l'outil.",
  mfa: "Cochez si la double authentification est obligatoire.",
  d: "Disponibilité : combien de temps l'outil peut être indisponible avant que ce soit grave. 1 Faible : plusieurs jours sans gêne réelle. 2 Moyen : une journée. 3 Fort : quelques heures (ex. facturation). 4 Très fort : aucune coupure acceptable (ex. encaissement en station).",
  i: "Intégrité : à quel point une donnée fausse, perdue ou modifiée serait grave. 1 Faible : sans conséquence. 2 Moyen : erreur corrigible. 3 Fort : erreur coûteuse (ex. montant de facture). 4 Très fort : conséquence légale ou financière lourde (ex. paie, déclarations fiscales).",
  c: "Confidentialité : à quel point une fuite des données serait grave. 1 Faible : données publiques. 2 Moyen : interne Dyneff. 3 Fort : données personnelles ou commerciales sensibles. 4 Très fort : données bancaires, santé, secrets d'affaires.",
  nis2: "Cochez si l'outil fait partie du périmètre de la directive NIS 2 (services essentiels de Dyneff).",
  goLive: "Date de mise en service.",
  decommission: "Date prévue d'arrêt, si un remplacement est décidé.",
  links: "Adresse web de la version utilisée tous les jours (production), si on y accède par un navigateur.",
  testUrl: "Adresse de la version de test. Il en existe toujours une : en avance sur la production, ou identique à elle pour reproduire un problème.",
  doc: "Lien vers la documentation ou la procédure dans DynAcademy.",
  regulatory:
    "Obligation légale ou réglementaire qui dépend de cet outil. Ex. pour Bob : « vérifications électriques annuelles des sites ». Si l'outil s'arrête, Dyneff n'est plus en conformité.",
};

const PROCESS: H = {
  name: "Un verbe et un objet. Ex. « Traiter une facture fournisseur », « Réceptionner la facture ».",
  level: "Processus : la chaîne complète. Activité : une étape de cette chaîne.",
  parent: "Pour une activité : le processus dont elle fait partie.",
  next: "L'activité qui vient juste après dans le déroulé du processus. Ex. « Comptabiliser la facture » vient après « Réceptionner la facture ».",
  order: "Numéro de l'étape dans le processus (1, 2, 3…). Rempli automatiquement si vous utilisez « Étape suivante ».",
  criticality: "Ce qui se passe pour Dyneff si cette activité est arrêtée (voir l'aide de la criticité des solutions).",
  rto: "Au bout de combien d'heures d'arrêt cette activité devient un vrai problème.",
  entity: "La société du groupe concernée, si l'activité est propre à une filiale.",
};

const INFRA: H = {
  name: "Le nom usuel du composant. Ex. « Cluster de virtualisation Narbonne », « srv-sage-01 ».",
  kind: "Ce que c'est : serveur, machine virtuelle, base de données, cluster, équipement réseau… Une VM est de l'infrastructure ; les outils qu'elle fait tourner sont des solutions.",
  env: "Production, recette, développement…",
  status: "En service, à décommissionner, arrêté.",
  hostname: "Le nom réseau complet. Ex. srv-sage-01.dyneff.local.",
  ip: "Adresse IP principale.",
  os: "Système et version. Ex. Windows Server 2019.",
  eos: "Date de fin de support de l'éditeur : après, plus de correctifs de sécurité.",
  exposed: "Cochez si le composant est joignable depuis Internet.",
  criticality: "Ce qui se passe si ce composant s'arrête (voir l'aide de la criticité des solutions).",
  cpuCores: "Nombre de cœurs physiques du serveur (ou du cluster entier).",
  ramGb: "Mémoire totale, en Go.",
  storageGb: "Espace disque utilisable, en Go.",
  cpuOvercommit: "Combien de vCPU on accepte d'allouer par cœur physique. Ex. 4 : un serveur de 32 cœurs peut porter 128 vCPU. Laisser vide pour 1 (aucune surallocation).",
  host: "Le serveur physique ou le cluster qui fait tourner cette machine virtuelle.",
  vcpu: "Nombre de processeurs virtuels donnés à la VM.",
  vramGb: "Mémoire donnée à la VM, en Go.",
  vdiskGb: "Taille des disques de la VM, en Go.",
  serial: "Numéro de série du constructeur, utile pour la garantie.",
  warrantyEnd: "Date de fin de la garantie ou du contrat de support matériel.",
  warrantyContract: "Lien vers le contrat de garantie ou de support.",
  gpuModel: "Nombre et modèle des cartes graphiques. Ex. « 4 × NVIDIA L40S ».",
  gpuMemGb: "Mémoire graphique totale, toutes cartes comprises. Ex. 4 cartes de 48 Go = 192.",
  location: "Où il est rangé. Ex. « DC1 · baie B3 · U12 ».",
  adminIp: "Adresse de la carte d'administration à distance (iDRAC chez Dell, iLO chez HPE).",
  inventoryNumber: "Numéro d'inventaire Dyneff collé sur le matériel.",
  hardwareType: "Le type choisi dans le catalogue du matériel à l'ajout.",
};

const DATA: H = {
  dbType: "Le moteur de la base, si vous le connaissez. Ex. HFSQL pour une application WinDev, DB2 pour l'AS400.",
  usedBy: "Les solutions qui lisent ou écrivent dans cette base.",
  name: "Le nom métier de la donnée. Ex. « Factures fournisseurs », « Données clients fioul ».",
  category: "Grande famille de données.",
  classification: "Niveau de sensibilité : public, interne, confidentiel, secret.",
  personal: "Cochez si la donnée permet d'identifier une personne (nom, adresse, téléphone, IBAN…).",
  format: "Sous quelle forme elle circule ou est stockée. Ex. « PDF + XML Factur-X ».",
  retention: "Combien de temps on doit ou on peut la garder. Ex. « 10 ans (obligation comptable) ».",
  treatment: "Le traitement correspondant dans le registre RGPD.",
};

const FLOW: H = {
  name: "Ce qui passe d'un outil à l'autre. Ex. « Factures validées Esker → Sage ».",
  source: "L'outil d'où partent les données.",
  target: "L'outil qui reçoit les données. Si la source s'arrête, la destination n'est plus alimentée : c'est ce qui crée les dépendances indirectes.",
  via: "L'outil intermédiaire s'il y en a un (n8n, ETL, serveur de fichiers…).",
  protocol: "Comment les données passent : API, fichier déposé, SFTP, base de données partagée…",
  port: "Port réseau, si on le connaît.",
  flowType: "Temps réel, par lots, manuel (ressaisie).",
  frequency: "À quelle fréquence. Ex. « toutes les nuits », « à chaque facture ».",
  encrypted: "Cochez si les données sont chiffrées pendant le transfert.",
  data: "Les données transportées par ce flux.",
  status: "En service, en projet, arrêté.",
  qualified: "Cochez quand le flux a été vérifié avec les équipes.",
};

const ACTOR: H = {
  name: "Nom de la direction, de l'équipe, de la personne ou de la société.",
  kind: "Direction, équipe, service, personne, ou société du groupe.",
  parent: "La direction ou l'équipe de rattachement.",
  email: "Adresse à prévenir en cas d'incident (une boîte d'équipe de préférence).",
  phone: "Téléphone à joindre en cas d'incident.",
  registration: "Numéro RCS (France) ou CIF (Espagne).",
  country: "Pays d'immatriculation.",
  ownership: "Pourcentage détenu par le groupe.",
  consolidation: "Mode de consolidation dans les comptes du groupe.",
};

const SITE: H = {
  name: "Nom du site. Ex. « Siège Montpellier », « Dépôt de Fos ».",
  kind: "Siège, agence, dépôt, station, datacenter…",
  city: "Ville.",
  country: "Pays.",
  count: "Pour un type de site répété (stations), combien il y en a.",
  praPcInternet: "En cas de PRA, combien de PC cyber préparés « Internet » il faut sur ce site.",
  praPcNetwork: "En cas de PRA, combien de PC cyber préparés « réseau » il faut sur ce site.",
  praLaptop: "En cas de PRA, combien de PC portables il faut sur ce site.",
  praPhone: "En cas de PRA, combien de téléphones il faut sur ce site.",
};

const VENDOR: H = {
  name: "Raison sociale du fournisseur ou prestataire.",
  services: "Ce qu'il fournit à Dyneff.",
  criticality: "Ce qui se passe si ce fournisseur fait défaut.",
  access: "Le fournisseur a-t-il un accès à notre SI (télémaintenance, comptes…) ? C'est un point clé pour la sécurité.",
  contractEnd: "Fin du contrat principal.",
  certifs: "Certifications de sécurité connues (ISO 27001, HDS, SOC 2…).",
  country: "Pays du fournisseur.",
};

const RISK: H = {
  name: "Le risque en une phrase. Ex. « Perte du fichier de rapprochement tenu par une seule personne ».",
  targets: "Les solutions, composants ou données concernés.",
  likelihood: "De 1 (peu probable) à 4 (presque certain).",
  impact: "De 1 (mineur) à 4 (critique).",
  treatment: "Ce qu'on décide : réduire, accepter, transférer, éviter.",
  controls: "Les mesures en place ou prévues.",
  residual: "Le niveau de risque qui reste après les mesures.",
  owner: "Qui suit ce risque.",
};

const DEVICE: H = {
  name: "Se compose tout seul (type – site – n° de série) si on le laisse vide. Ex. « PC portable – Narbonne – 5CG3410142 », « Lot de 10 PC portable – Siège ».",
  kind: "Le type de matériel. Les PC cyber sont préparés soit pour Internet, soit pour le réseau Dyneff.",
  status: "En stock : disponible. Attribué : remis à une personne. Réservé PRA : mis de côté pour le plan de reprise. En réparation. Réformé : sorti du parc.",
  quantity: "Pour un lot identique en stock (ex. 10 PC neufs). Laisser vide pour un matériel unique.",
  site: "Où se trouve le matériel.",
  assignedTo: "La personne qui a le matériel.",
  assignedArrival: "L'arrivée pour laquelle le matériel a été remis.",
  model: "Marque et modèle. Ex. « Dell Latitude 5440 ».",
  serial: "Numéro de série, sous le matériel ou sur le bon de livraison. Ex. 5CG3410142.",
  purchaseDate: "Date d'achat (facture).",
  warrantyEnd: "Fin de garantie du constructeur : DynMapSI prévient 3 mois avant.",
  inventoryNumber: "Numéro collé sur le matériel. Proposé automatiquement si un préfixe est réglé dans Paramètres → Types de matériel.",
  supplier: "Où le matériel a été acheté. Ex. « Dell », « Bechtle ».",
  purchasePrice: "Prix d'achat HT. Visible de la DSI seulement.",
  renewalDate: "Quand le remplacer. DynMapSI prévient 3 mois avant.",
  hostname: "Nom du poste sur le réseau. Ex. DYNWS914.",
  os: "Système installé.",
  bitlocker: "Le disque est-il chiffré ? Obligatoire pour un portable.",
  phoneNumber: "Numéro de la ligne. Ex. 06 12 34 56 78.",
  carrier: "Opérateur de la ligne.",
  imei: "Composer *#06# sur le téléphone pour l'afficher.",
  mdm: "Le téléphone est-il géré par Intune (effacement à distance possible) ?",
  ip: "Adresse IP fixe, s'il en a une.",
  ports: "Nombre de ports réseau.",
  firmware: "Version du logiciel embarqué (firmware).",
  eos: "Date après laquelle le constructeur ne publie plus de correctifs.",
  monetics: "Référence du contrat monétique (terminal de paiement, caisse).",
  rentalContract: "Référence du contrat de location ou de maintenance (imprimantes).",
  reformDate: "Date de sortie du parc.",
  reformReason: "Pourquoi il est sorti du parc. La raison « Vol ou perte » appelle une déclaration.",
};

const PROFILE: H = {
  name: "Le nom du profil. Ex. « Commercial terrain », « Comptable », « Chauffeur ».",
  devices: "Le matériel à fournir à chaque arrivée sur ce profil.",
  applications: "Les solutions auxquelles ouvrir un accès.",
  otherAccess: "Les autres accès à prévoir : dossiers partagés, badge, véhicule, carte carburant…",
  silaeJobs: "Les intitulés d'emploi de Silae qui correspondent à ce profil, séparés par des virgules. Ils servent à reconnaître le profil lors de l'import des arrivées.",
  handlers: "Pour chaque tâche, la personne qui s'en occupe et l'adresse où envoyer la demande. Ex. « Fournir le téléphone → Céline ». Ajoutez une ligne du même nom qu'un accès (ex. « Carte carburant ») pour l'envoyer à quelqu'un d'autre.",
  handlerDevices: "La personne ou l'équipe qui prépare le matériel. Ex. « Support informatique ».",
  handlerDevicesEmail: "Adresse à laquelle envoyer la demande de matériel.",
  handlerPhone: "La personne qui fournit le téléphone. Ex. « Céline ».",
  handlerPhoneEmail: "Adresse à laquelle envoyer la demande de téléphone.",
  handlerAccounts: "La personne ou l'équipe qui ouvre les comptes et les accès.",
  handlerAccountsEmail: "Adresse à laquelle envoyer la demande d'accès.",
};

const ARRIVAL: H = {
  name: "Prénom et nom de la personne qui arrive.",
  startDate: "Son premier jour.",
  profile: "Le profil de poste : il donne la liste du matériel et des accès à préparer.",
  job: "L'intitulé d'emploi tel qu'il vient de Silae.",
  team: "La direction ou l'équipe qu'elle rejoint.",
  site: "Le site où elle travaillera.",
  manager: "Son responsable, cité dans les demandes envoyées.",
  notes: "Ce qu'il faut savoir pour préparer l'arrivée. Ex. « télétravail la première semaine ».",
  origin: "Saisie à la main, ou importée depuis un export Silae.",
  status: "À préparer, en cours, prêt, arrivé. Passe à « Prêt » quand toutes les tâches sont faites.",
};

export const HELP: Record<string, H> = {
  application: SOLUTION,
  process: PROCESS,
  infra: INFRA,
  data: DATA,
  flow: FLOW,
  actor: ACTOR,
  site: SITE,
  vendor: VENDOR,
  risk: RISK,
  device: DEVICE,
  profile: PROFILE,
  arrival: ARRIVAL,
};

export const helpFor = (type: string, key: string): string | undefined => HELP[type]?.[key];
