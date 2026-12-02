// =====================================================================
// Commandes d'administration sur le serveur (dans le conteneur API) :
//   docker compose exec backend node src/cli.js superadmin prenom.nom@dyneff.fr "Prénom Nom"
//   docker compose exec backend node src/cli.js comptes-test
//   docker compose exec backend node src/cli.js reinitialiser prenom.nom@dyneff.fr
//   docker compose exec backend node src/cli.js desactiver-tests
// Les mots de passe affichés ne sont stockés nulle part en clair.
// =====================================================================
import { q, pool, migrate } from "./db.js";
import { hashPassword, generatePassword } from "./auth/password.js";

const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,100}\.[^\s@]{2,20}$/;
const ROLE_FR = { superadmin: "Super administrateur", admin: "Administrateur", editor: "Contributeur (DSI)", infra: "Équipe infrastructure", business: "Contributeur métier", declarant: "Déclarant", reader: "Lecteur" };
const log = (action, id, label, text) =>
  q("INSERT INTO audit_log (user_id, username, action, target_type, target_id, target_label, detail) VALUES (NULL,'Console serveur',$1,'app_user',$2,$3,$4)", [action, String(id), label, { text }]);

async function upsertLocal(email, name, role, { mustChange, isTest }) {
  const temp = generatePassword();
  const hash = await hashPassword(temp);
  const row = (await q(
    `INSERT INTO app_user (username, auth_source, display_name, email, role, role_locked, password_hash, must_change_password, is_test, active)
     VALUES ($1,'local',$2,$1,$3,true,$4,$5,$6,true)
     ON CONFLICT (auth_source, username) DO UPDATE
       SET display_name=EXCLUDED.display_name, role=EXCLUDED.role, role_locked=true, password_hash=EXCLUDED.password_hash,
           must_change_password=EXCLUDED.must_change_password, is_test=EXCLUDED.is_test, active=true, failed_logins=0, locked_until=NULL
     RETURNING id, (xmax = 0) AS created`,
    [email, name, role, hash, mustChange, isTest]
  )).rows[0];
  await q(`DELETE FROM "session" WHERE sess->'user'->>'id' = $1`, [String(row.id)]);
  await log(row.created ? "account_created" : "password_reset", row.id, name, `${ROLE_FR[role]}${isTest ? " (compte de test)" : ""}, depuis la console du serveur`);
  return { ...row, temp };
}

const [cmd, ...args] = process.argv.slice(2);
try {
  await migrate();
  if (cmd === "superadmin") {
    const [email, ...nameParts] = args;
    if (!EMAIL.test(email || "")) throw new Error('Usage : node src/cli.js superadmin prenom.nom@dyneff.fr "Prénom Nom"');
    const r = await upsertLocal(email.toLowerCase(), nameParts.join(" ") || email, "superadmin", { mustChange: true, isTest: false });
    console.log(`\n${r.created ? "Compte créé" : "Compte réinitialisé"} : ${email} — Super administrateur`);
    console.log(`Mot de passe provisoire : ${r.temp}`);
    console.log("À changer à la première connexion. Notez-le maintenant : il ne sera plus affiché.\n");
  } else if (cmd === "comptes-test") {
    const roles = ["superadmin", "admin", "editor", "infra", "business", "declarant", "reader"];
    console.log("\nComptes de test DynMapSI (mots de passe affichés une seule fois) :\n");
    for (const role of roles) {
      const email = `test.${role}@dynmapsi.local`;
      const r = await upsertLocal(email, `Test ${ROLE_FR[role]}`, role, { mustChange: false, isTest: true });
      console.log(`  ${ROLE_FR[role].padEnd(22)} ${email.padEnd(30)} ${r.temp}`);
    }
    console.log("\nÀ désactiver après les tests :  node src/cli.js desactiver-tests\n");
  } else if (cmd === "reinitialiser") {
    const email = String(args[0] || "").toLowerCase();
    const u = (await q("SELECT * FROM app_user WHERE auth_source='local' AND lower(username)=$1", [email])).rows[0];
    if (!u) throw new Error(`Aucun compte local « ${email} »`);
    const r = await upsertLocal(email, u.display_name, u.role, { mustChange: true, isTest: u.is_test });
    console.log(`\nNouveau mot de passe provisoire pour ${email} : ${r.temp}\nÀ changer à la prochaine connexion.\n`);
  } else if (cmd === "desactiver-tests") {
    const rows = (await q("UPDATE app_user SET active=false WHERE is_test AND active RETURNING id, username")).rows;
    for (const u of rows) {
      await q(`DELETE FROM "session" WHERE sess->'user'->>'id' = $1`, [String(u.id)]);
      await log("droits", u.id, u.username, "Compte de test désactivé depuis la console du serveur");
    }
    console.log(`${rows.length} compte(s) de test désactivé(s).`);
  } else {
    console.log(`Commandes :
  superadmin <email> "<Nom>"   crée (ou réinitialise) un super administrateur local
  comptes-test                 crée un compte de test par rôle (test.<rôle>@dynmapsi.local)
  reinitialiser <email>        nouveau mot de passe provisoire pour un compte local
  desactiver-tests             désactive tous les comptes de test`);
  }
} catch (e) {
  console.error("Erreur :", e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
