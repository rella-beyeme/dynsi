// =====================================================================
// Client de l'API DynMapSI (mêmes conventions que les autres applications Dyn)
// =====================================================================
export const DEMO = import.meta.env.VITE_DEMO === "true";

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: any;
  constructor(status: number, message: string, code?: string, data?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Requested-With": "DynMapSI" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && !url.startsWith("/auth/")) {
    window.dispatchEvent(new CustomEvent("dynsi:unauthorized"));
    throw new ApiError(401, "Session expirée");
  }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (res.status === 403 && data?.code === "PASSWORD_CHANGE") window.dispatchEvent(new CustomEvent("dynsi:password"));
  if (res.status === 403 && data?.code === "PENDING_ACCESS") window.dispatchEvent(new CustomEvent("dynsi:pending"));
  if (res.status === 503 && data?.code === "MAINTENANCE") window.dispatchEvent(new CustomEvent("dynsi:maintenance"));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Erreur ${res.status}`, data?.code, data);
  return data;
}

export const api = {
  get: (u: string) => call("GET", u),
  post: (u: string, b?: unknown) => call("POST", u, b ?? {}),
  put: (u: string, b: unknown) => call("PUT", u, b),
  patch: (u: string, b: unknown) => call("PATCH", u, b),
  del: (u: string) => call("DELETE", u),
};

export interface Me {
  id: number;
  username: string;
  display_name: string;
  email?: string;
  role: "superadmin" | "admin" | "editor" | "business" | "declarant" | "guest";
  /** Déclarant : périmètres effectifs (solutions + ceux ouverts par l'administrateur ou les groupes) */
  scopes?: Record<string, "read" | "write">;
  /** Direction ou département de rattachement (id de la fiche de l'organigramme) */
  org_unit?: string;
  auth_source: "entra" | "ad" | "dev" | "local";
  must_change?: boolean;
}

export const ROLE_LABEL: Record<Me["role"], string> = { superadmin: "Super administrateur", admin: "Administrateur", editor: "Contributeur (DSI)", business: "Contributeur métier", declarant: "Déclarant", guest: "Invité (aucun accès)" };
