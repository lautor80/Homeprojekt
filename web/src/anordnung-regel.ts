/**
 * Persönliche Anordnung der Kacheln (Wunsch Torsten 16.12.2026) – Regeln ohne Oberfläche, auch für Tests.
 *
 * Jede Kachelgruppe der Startseite ist ein „Behälter“ (Favoriten, die losen Apps eines Bereichs, jede Gruppe wie „Vorstand“).
 * Je Behälter merkt sich die Einstellung `startseite.anordnung` die Reihenfolge, Ordner (zwei Kacheln zusammengelegt) und
 * ausgeblendete Apps. Gespeichert werden nur Pfade: Rechte und Funktionsschalter wirken vorher – Apps, die man nicht
 * (mehr) sieht, fallen heraus, neue Apps hängen hinten an. Es wird nie etwas gelöscht oder an Rechten geändert.
 */

export interface Ordner { ordner: string; name: string; apps: string[] }
export type Eintrag = string | Ordner;
export interface Behaelter { reihe?: Eintrag[]; aus?: string[] }
export type Anordnung = Record<string, Behaelter>;

export type Element = { art: 'app'; pfad: string } | { art: 'ordner'; id: string; name: string; apps: string[] };

/** höchstens so viele Zeichen im Ordnernamen */
export const ORDNERNAME_MAX = 60;

/** Kennung eines Elements im Behälter: Pfad der App bzw. „ordner:<id>“ */
export const schluessel = (e: Element): string => (e.art === 'app' ? e.pfad : `ordner:${e.id}`);

/** Behälter auf die sichtbaren Apps (`basis`, in Menüreihenfolge) anwenden */
export function anordnen(b: Behaelter | undefined, basis: string[]): { elemente: Element[]; ausgeblendet: string[] } {
  const sichtbar = new Set(basis);
  const aus = new Set((b?.aus ?? []).filter((p) => sichtbar.has(p)));
  const platziert = new Set<string>();
  const nimm = (p: string) => (sichtbar.has(p) && !aus.has(p) && !platziert.has(p) ? (platziert.add(p), true) : false);
  const elemente: Element[] = [];
  for (const e of b?.reihe ?? []) {
    if (typeof e === 'string') { if (nimm(e)) elemente.push({ art: 'app', pfad: e }); continue; }
    const apps = e.apps.filter(nimm);
    if (apps.length) elemente.push({ art: 'ordner', id: e.ordner, name: e.name, apps });
  }
  for (const p of basis) if (nimm(p)) elemente.push({ art: 'app', pfad: p });
  return { elemente, ausgeblendet: basis.filter((p) => aus.has(p)) };
}

/** angezeigte Elemente zurück in die gespeicherte Form */
export function alsBehaelter(elemente: Element[], aus: string[] = []): Behaelter {
  const reihe = elemente.map((e): Eintrag => (e.art === 'app' ? e.pfad : { ordner: e.id, name: e.name, apps: [...e.apps] }));
  return aus.length ? { reihe, aus: [...new Set(aus)] } : { reihe };
}

/** alle Apps der Elemente in Reihenfolge (Ordner aufgelöst) – z. B. für die Seitenleiste */
export const flach = (elemente: Element[]): string[] => elemente.flatMap((e) => (e.art === 'app' ? [e.pfad] : e.apps));

const ohne = (l: Element[], k: string) => l.filter((e) => schluessel(e) !== k);

/** Element `k` an Stelle `ziel` (Index in der Liste ohne das Element) setzen */
export function verschieben(l: Element[], k: string, ziel: number): Element[] {
  const e = l.find((x) => schluessel(x) === k);
  if (!e) return l;
  const rest = ohne(l, k);
  const i = Math.max(0, Math.min(ziel, rest.length));
  return [...rest.slice(0, i), e, ...rest.slice(i)];
}

/** Element `k` vor bzw. hinter das Element `ziel` setzen */
export function setzenBei(l: Element[], k: string, ziel: string, wo: 'vor' | 'nach'): Element[] {
  if (k === ziel) return l;
  const rest = ohne(l, k);
  const i = rest.findIndex((x) => schluessel(x) === ziel);
  if (i < 0) return l;
  return verschieben(l, k, wo === 'vor' ? i : i + 1);
}

/** nächste freie Ordner-Kennung (kurz, stabil, eindeutig im Behälter) */
export function neueOrdnerId(l: Element[]): string {
  const ids = new Set(l.filter((e) => e.art === 'ordner').map((e) => (e as { id: string }).id));
  let n = 1;
  while (ids.has(`o${n}`)) n += 1;
  return `o${n}`;
}

/** Vorschlag für den Namen eines neuen Ordners: „<Gruppe> 2“, „Ordner 3“ … – nie doppelt im Behälter */
export function ordnerNameVorschlag(l: Element[], gruppe: string): string {
  const namen = new Set(l.filter((e) => e.art === 'ordner').map((e) => (e as { name: string }).name));
  for (let n = 2; ; n += 1) { const v = `${gruppe || 'Ordner'} ${n}`; if (!namen.has(v)) return v; }
}

/**
 * App `pfad` auf Element `ziel` gelegt: auf eine App → neuer Ordner an deren Stelle (beide Apps darin), auf einen Ordner →
 * App kommt in den Ordner (hinten). Ordner lassen sich nicht in Ordner legen. Ergebnis mit der Kennung des Ordners.
 */
export function zusammenlegen(l: Element[], pfad: string, ziel: string, name: string, id = neueOrdnerId(l)): { elemente: Element[]; ordner: string } | null {
  if (pfad === ziel || pfad.startsWith('ordner:')) return null;
  const z = l.find((x) => schluessel(x) === ziel);
  if (!z || !l.some((x) => schluessel(x) === pfad)) return null;
  if (z.art === 'ordner') {
    return { ordner: z.id, elemente: ohne(l, pfad).map((e) => (e === z ? { ...z, apps: [...z.apps, pfad] } : e)) };
  }
  const neu: Element = { art: 'ordner', id, name: name.trim().slice(0, ORDNERNAME_MAX) || 'Ordner', apps: [z.pfad, pfad] };
  return { ordner: id, elemente: ohne(l, pfad).map((e) => (e === z ? neu : e)) };
}

/** App aus dem Ordner nehmen – sie steht danach direkt hinter dem Ordner; ein leerer Ordner verschwindet */
export function ausOrdner(l: Element[], id: string, pfad: string): Element[] {
  return l.flatMap((e): Element[] => {
    if (e.art !== 'ordner' || e.id !== id || !e.apps.includes(pfad)) return [e];
    const apps = e.apps.filter((p) => p !== pfad);
    return [...(apps.length ? [{ ...e, apps }] : []), { art: 'app', pfad }];
  });
}

/** Ordner auflösen: seine Apps stehen an seiner Stelle */
export function ordnerAufloesen(l: Element[], id: string): Element[] {
  return l.flatMap((e): Element[] => (e.art === 'ordner' && e.id === id ? e.apps.map((pfad) => ({ art: 'app' as const, pfad })) : [e]));
}

export function ordnerUmbenennen(l: Element[], id: string, name: string): Element[] {
  const n = name.trim().slice(0, ORDNERNAME_MAX);
  if (!n) return l;
  return l.map((e) => (e.art === 'ordner' && e.id === id ? { ...e, name: n } : e));
}

/** Reihenfolge im Ordner: App `pfad` vor bzw. hinter `ziel` */
export function imOrdnerSetzen(l: Element[], id: string, pfad: string, ziel: string, wo: 'vor' | 'nach'): Element[] {
  return l.map((e) => {
    if (e.art !== 'ordner' || e.id !== id || pfad === ziel || !e.apps.includes(pfad) || !e.apps.includes(ziel)) return e;
    const rest = e.apps.filter((p) => p !== pfad);
    const i = rest.indexOf(ziel) + (wo === 'nach' ? 1 : 0);
    return { ...e, apps: [...rest.slice(0, i), pfad, ...rest.slice(i)] };
  });
}

/** Behälter in der Anordnung setzen; ein Behälter ohne Ordner, ohne Ausgeblendete und in Menüreihenfolge entfällt */
export function behaelterSetzen(a: Anordnung, key: string, b: Behaelter, basis: string[]): Anordnung {
  const { [key]: _alt, ...rest } = a;
  const standard = !(b.aus?.length) && (b.reihe ?? []).every((e, i) => typeof e === 'string' && e === basis[i]) && (b.reihe ?? []).length === basis.length;
  return standard ? rest : { ...rest, [key]: b };
}

/** App ausblenden bzw. wieder einblenden (dann steht sie wieder außerhalb eines Ordners, an ihrem Platz aus dem Menü bzw. hinten) */
export function ausblenden(b: Behaelter | undefined, pfad: string): Behaelter {
  return { ...(b ?? {}), aus: [...new Set([...(b?.aus ?? []), pfad])] };
}
export function einblenden(b: Behaelter | undefined, pfad: string): Behaelter {
  const aus = (b?.aus ?? []).filter((p) => p !== pfad);
  const reihe = (b?.reihe ?? []).flatMap((e): Eintrag[] => (typeof e === 'string' ? (e === pfad ? [] : [e]) : [{ ...e, apps: e.apps.filter((p) => p !== pfad) }]));
  return { reihe, ...(aus.length ? { aus } : {}) };
}
