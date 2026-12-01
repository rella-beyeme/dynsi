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
    "Ce qu'est l'outil. Une solution rend un service au métier : logiciel, SaaS, site web, fichier Excel critique… Un serveur ou une VM n'est PAS une solution : c'est de l'infrastructure, qui héberge des solutions.",
  parentSolution:
    "Facultatif. On recense l'application, pas ses modules : Gescom, pas « Gescom – gestion des contrats ». Ne remplissez ce champ que si un module doit vraiment être suivi à part.",
  editor: "La société qui édite ou fournit l'outil. Ex. Sage, Esker, Microsoft, ou l'agence qui a fait le site.",
  businessPurpose: "En une phrase, ce que l'outil permet de faire au métier. Ex. « Recevoir et valider les factures fournisseurs avant leur comptabilisation ».",
  status: "Où en est l'outil : en étude, en production, à remplacer (déprécié), arrêté.",
  criticality:
    "Ce qui se passe pour Dyneff si l'outil s'arrête. Vitale : l'activité ou la conformité s'arrête (encaissement, livraison, obligation réglementaire). Élevée : une activité importante est bloquée. Moyenne : on contourne avec de la gêne. Faible : peu de conséquences.",
  domain: "Le grand domaine métier de l'outil, pour regrouper les fiches.",
  technology: "Facultatif. La technologie principale si on la connaît. Ex. « .NET + SQL Server », « Excel avec macros VBA ».",
  ownerService:
    "Le service qui est responsable de l'outil côté métier : il décide de son usage, de son budget et de son remplacement. Ex. la Comptabilité pour Sage.",
  userServices: "Tous les services qui s'en servent au quotidien, y compris en dehors du service propriétaire.",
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
  contractEnd: "Date de fin de la période en cours du contrat.",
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
  dependency:
    "À quel point on dépend de cet outil pour travailler, si demain il tombe en panne ou disparaît. Forte : on ne peut pas travailler sans. Moyenne : on peut tenir un moment en mode dégradé. Faible : on s'en passe facilement. C'est la personne qui connaît bien l'outil qui en juge.",
  canWorkWithout: "En cas de panne, l'équipe peut-elle continuer son travail ? Oui, en partie, ou non.",
  degradedMode: "Comment on fait si l'outil est en panne. Ex. « Saisie sur un tableur puis ressaisie », « Commandes par téléphone ».",
  maxOutage: "Combien de temps l'équipe peut tenir sans l'outil. Ex. « 1 jour », « 2 semaines ».",
  vendorMonopoly: "Cochez si cet éditeur est pratiquement le seul à proposer ce service : on ne pourrait pas en changer facilement.",
  knownAlternatives: "Les autres produits qui pourraient le remplacer, même sans étude détaillée.",
  vendorRisk: "L'éditeur risque-t-il de disparaître, d'être racheté ou d'arrêter le produit ?",
  alternatives: "Les solutions de remplacement étudiées, avec leur coût, la durée et la difficulté de la bascule. Elles servent au calcul du risque de dépendance.",
  takeover: "Si l'éditeur ou la personne qui maintient l'outil disparaît, qui peut le reprendre ? En interne, un prestataire, les deux, ou personne.",
  takeoverSkills: "Les compétences qu'il faut pour le reprendre. Ex. « macros VBA, une seule personne connaît le fichier ».",
  codeOwnership: "À qui appartient le code : l'éditeur, Dyneff, le prestataire, open source.",
  dataExport: "Peut-on récupérer nos données, et sous quel format ? Ex. « Export CSV complet », « Base SQL ».",
  reversibility: "Cochez si le contrat oblige l'éditeur à nous rendre les données et à aider à la sortie.",
  sourceEscrow: "Cochez si le code source est déposé chez un tiers, récupérable si l'éditeur disparaît.",
  contractUrl: "Lien vers le contrat : adresse SharePoint ou chemin réseau (\\\\serveur\\partage\\...).",
  contractRef: "Le numéro ou la référence du contrat.",
  vendorContact: "Le nom de notre interlocuteur chez l'éditeur.",
  vendorEmail: "Son adresse e-mail.",
  vendorPhone: "Son téléphone.",
  auth: "Comment les utilisateurs se connectent : compte Microsoft (SSO), compte Windows (AD), ou identifiants propres à l'outil.",
  mfa: "Cochez si la double authentification est obligatoire.",
  d: "Disponibilité : à quel point l'outil doit être accessible sans interruption.",
  i: "Intégrité : à quel point une donnée fausse ou modifiée serait grave.",
  c: "Confidentialité : à quel point une fuite des données serait grave.",
  nis2: "Cochez si l'outil fait partie du périmètre de la directive NIS 2 (services essentiels de Dyneff).",
  goLive: "Date de mise en service.",
  decommission: "Date prévue d'arrêt, si un remplacement est décidé.",
  links: "Adresse web de l'outil, si on y accède par un navigateur.",
  doc: "Lien vers la documentation ou la procédure.",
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
};

const DATA: H = {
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
};

export const helpFor = (type: string, key: string): string | undefined => HELP[type]?.[key];
