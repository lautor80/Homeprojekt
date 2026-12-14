import { appZuSeite } from './hilfe';

/**
 * Anwenderhandbuch (13.12.2026) – die Regeln ohne Oberfläche (geprüft in server/test/handbuch.test.ts). Die Kapitel sind
 * Textdateien im Repository und kommen vom Server (server/src/lib/handbuch.ts – dort steht auch das Format); hier steht,
 * wer welches Kapitel sieht: Kapitel ohne App alle, Kapitel zu Apps nur, wer eine davon im Menü hat – dieselbe Regel wie
 * bei den Erklärvideos (hilfe.ts). Der Knopf „Hilfe“ einer App öffnet ihr Kapitel.
 */
export interface Stueck { t: string; fett?: boolean; kapitel?: string; pfad?: string }
export type Zeile = Stueck[];
export type Block =
  | { art: 'titel'; stufe: 2 | 3; text: string }
  | { art: 'absatz'; z: Zeile }
  | { art: 'liste'; nummeriert: boolean; punkte: Zeile[] }
  | { art: 'hinweis'; z: Zeile }
  | { art: 'tabelle'; kopf: string[]; zeilen: Zeile[][] }
  | { art: 'ablauf'; schritte: { wer: string; was: string }[] }
  | { art: 'bild'; modul: string; datei: string; text: string; breite: number; hoehe: number };

export interface KapitelKopf {
  id: string; modul: string; titel: string; teil: number; reihenfolge: number; apps: string[]; sichtbar?: string[]; fuer: string; stand: string; abschnitte: string[];
}
export interface Kapitel extends KapitelKopf { bloecke: Block[] }
export interface Teil { modul: string; nr: number; titel: string; text: string }
export interface HandbuchInhalt { titel: string; teile: Teil[]; kapitel: KapitelKopf[] }

/** ohne App und ohne „sichtbar“ für alle; sonst, wer eine der Apps (oder der in „sichtbar“ genannten) im Menü hat */
export function kapitelSichtbar(k: KapitelKopf, apps: string[]): boolean {
  const alle = [...k.apps, ...(k.sichtbar ?? [])];
  return !alle.length || alle.some((a) => apps.includes(a));
}

/** Handbuch dieses Benutzers: nur seine Kapitel, Teile ohne Kapitel entfallen */
export function sichtbaresHandbuch(h: HandbuchInhalt, apps: string[]): HandbuchInhalt {
  const kapitel = h.kapitel.filter((k) => kapitelSichtbar(k, apps));
  return { titel: h.titel, kapitel, teile: h.teile.filter((t) => kapitel.some((k) => k.modul === t.modul && k.teil === t.nr)) };
}

/** Kapitel zur App der Seite (auch auf Unterseiten) – für den Knopf „Hilfe“ */
export function kapitelZurSeite(kapitel: KapitelKopf[], apps: string[], seite: string): KapitelKopf | null {
  const app = appZuSeite(apps, seite);
  return app ? kapitel.find((k) => k.apps.includes(app)) ?? null : null;
}

export const kapitelImTeil = (h: HandbuchInhalt, t: Teil) => h.kapitel.filter((k) => k.modul === t.modul && k.teil === t.nr);

/** Suche im Inhaltsverzeichnis: Titel und Zwischenüberschriften */
export const kapitelPasst = (k: KapitelKopf, klein: string) => !klein || `${k.titel} ${k.abschnitte.join(' ')}`.toLowerCase().includes(klein);

export const handbuchPfad = (id?: string) => (id ? `/hilfe/handbuch/${id}` : '/hilfe/handbuch');
/** PDF des Handbuchs mit genau diesen Kapiteln (was der Benutzer sieht) */
export const handbuchPdfUrl = (kapitel: KapitelKopf[]) => `/api/hilfe/handbuch/pdf?kapitel=${encodeURIComponent(kapitel.map((k) => k.id).join(','))}`;
export const standText = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);
