// =====================================================================
// Client de l'API DynSI (mêmes conventions que les autres applications Dyn)
// =====================================================================
export const DEMO = import.meta.env.VITE_DEMO === "true";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Requested-With": "DynSI" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && !url.startsWith("/auth/")) {
    window.dispatchEvent(new CustomEvent("dynsi:unauthorized"));
    throw new ApiError(401, "Session expirée");
  }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new ApiError(res.status, data?.error || `Erreur ${res.status}`);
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
  role: "admin" | "editor" | "business" | "declarant" | "reader";
  auth_source: "entra" | "ad" | "dev";
}

export const ROLE_LABEL: Record<Me["role"], string> = { admin: "Administrateur", editor: "Contributeur (DSI)", business: "Contributeur métier", declarant: "Déclarant", reader: "Lecteur" };
