// =====================================================================
// Mots de passe des comptes locaux : scrypt (module crypto de Node),
// sel aléatoire de 16 octets, comparaison en temps constant.
// Format stocké : scrypt$N$r$p$sel(base64)$empreinte(base64)
// =====================================================================
import crypto from "node:crypto";

const N = 16384, R = 8, P = 1, LEN = 64;
const scrypt = (pw, salt, n = N, r = R, p = P) =>
  new Promise((resolve, reject) => crypto.scrypt(pw, salt, LEN, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))));

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(pw).normalize("NFC"), salt);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw, stored) {
  // Empreinte factice si le compte n'existe pas : même durée de calcul (pas d'énumération des comptes)
  const parts = String(stored || "").split("$");
  const ok = parts.length === 6 && parts[0] === "scrypt";
  const [n, r, p] = ok ? parts.slice(1, 4).map(Number) : [N, R, P];
  const salt = ok ? Buffer.from(parts[4], "base64") : crypto.randomBytes(16);
  const want = ok ? Buffer.from(parts[5], "base64") : crypto.randomBytes(LEN);
  const got = await scrypt(String(pw ?? "").normalize("NFC"), salt, n, r, p);
  return ok && got.length === want.length && crypto.timingSafeEqual(got, want);
}

/** Mot de passe provisoire lisible : 4 groupes de 4, sans caractères ambigus (0/O, 1/l/I). */
export function generatePassword() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(16);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
  return chars.match(/.{4}/g).join("-");
}

/** Règle : 12 caractères minimum, au moins 3 types parmi minuscules, majuscules, chiffres, symboles. */
export function passwordProblem(pw, email) {
  const s = String(pw || "");
  if (s.length < 12) return "Le mot de passe doit faire au moins 12 caractères.";
  if (s.length > 200) return "Le mot de passe est trop long.";
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(s)).length;
  if (kinds < 3) return "Mélangez au moins trois types de caractères : minuscules, majuscules, chiffres, symboles.";
  const local = String(email || "").split("@")[0].toLowerCase();
  if (local.length >= 4 && s.toLowerCase().includes(local)) return "Le mot de passe ne doit pas contenir votre identifiant.";
  return null;
}

export const LOCK_AFTER = 5;
export const LOCK_MINUTES = 15;
