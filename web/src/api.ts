import { kuerzlichAktiv } from './aktivitaet';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

/** Ereignis: Sitzung und Berechtigungen neu vom Server holen (Seitenleiste, Seiten, Buttons) */
export const SITZUNG_PRUEFEN = 'portal:sitzung-pruefen';

/**
 * Zusätzliche Kopfzeilen je Adressbereich – z. B. das im Browser-Tab gewählte Haus der Vermietung (`x-miete-haus`).
 * Ein Modul meldet sich einmal an; jede Anfrage an eine Adresse mit diesem Anfang trägt dann die Kopfzeilen.
 */
const zusatzKoepfe: { praefix: string; koepfe: () => Record<string, string> }[] = [];
export function apiKoepfe(praefix: string, koepfe: () => Record<string, string>): void {
  const i = zusatzKoepfe.findIndex((z) => z.praefix === praefix);
  if (i >= 0) zusatzKoepfe.splice(i, 1);
  zusatzKoepfe.push({ praefix, koepfe });
}

async function request<T>(method: string, url: string, body?: unknown, datei?: File): Promise<T> {
  const zusatz = Object.assign({}, ...zusatzKoepfe.filter((z) => url.startsWith(z.praefix)).map((z) => z.koepfe())) as Record<string, string>;
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: {
      ...zusatz,
      'x-portal-request': '1',
      // Abmeldung bei Inaktivität: nur Anfragen nach einer Bedienung halten die Sitzung wach (aktivitaet.ts)
      ...(kuerzlichAktiv() ? { 'x-portal-aktiv': '1' } : {}),
      // Datei als Rumpf (Binärdaten, ohne Base64): Typ und Name im Kopf
      ...(datei ? { 'content-type': datei.type || 'application/octet-stream', 'x-dateiname': encodeURIComponent(datei.name) }
        : body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: datei ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  // Rechte geändert (Rolle entzogen) oder Sitzung abgelaufen: Oberfläche gleicht die Sitzung ab (App.tsx)
  if ((res.status === 403 && (/^Keine Berechtigung/.test(data?.message ?? '') || data?.code === 'FUNKTION_AUS' || data?.code === 'ZWEI_FAKTOR_PFLICHT')) || (res.status === 401 && !url.startsWith('/api/auth/'))) {
    window.dispatchEvent(new Event(SITZUNG_PRUEFEN));
  }
  if (!res.ok) throw new ApiError(data?.message ?? `Fehler ${res.status}`, res.status, data?.code);
  return data as T;
}

/** Zugriff auf die Server-API. Module nutzen api.get(`/api/m/<modul>/...`). */
export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  del: <T>(url: string, body?: unknown) => request<T>('DELETE', url, body ?? {}),
  /** Datei unverändert hochladen (z. B. Video, Sicherung) – der Server liest den Rumpf als Binärdaten */
  datei: <T>(url: string, datei: File, method: 'POST' | 'PUT' = 'POST') => request<T>(method, url, undefined, datei),
};

/** Query-String aus einem Objekt, leere Werte werden weggelassen. */
export function qs(params: Record<string, string | number | undefined | null>): string {
  const p = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return p.length ? '?' + new URLSearchParams(p.map(([k, v]) => [k, String(v)])).toString() : '';
}
