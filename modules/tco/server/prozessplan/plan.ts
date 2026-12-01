/**
 * Prozesslandschaft als U-Bahnplan (Menü Vorstand) – reine Rechenlogik ohne Datenbank, von Server und Oberfläche genutzt.
 *
 * Der Plan besteht aus Knoten (Haltestellen = Prozessschritte, auf einem Raster), Linien (Prozesse = Folge von Knoten) und
 * Verbindungen (gestrichelte Übergaben zwischen zwei Knoten). Zu jedem Knoten gehören eine Erklärung und eine Checkliste (Schritte).
 *
 * Umsteigebahnhöfe (`bahnhof`) sind Knoten, die sich senkrecht über mehrere Zeilen erstrecken – „Mitglieder“ und „Hallenbucher“
 * stehen so in der Mitte des Plans. Jede Linie fährt in ihrer eigenen Zeile hindurch: Die Zeile ergibt sich aus der Haltestelle
 * davor (sonst der danach), der Bahnhof reicht von der obersten bis zur untersten Linie, die an ihm hält.
 *
 * Regel für den Verlauf: Linien dürfen sich nur an einem gemeinsamen Knoten berühren oder kreuzen. Kreuzungen auf freier
 * Strecke, Strecken übereinander und Durchfahrten durch einen fremden Knoten oder Bahnhof meldet `konflikte()`.
 */
export type LabelLage = 'u' | 'o' | 'r' | 'l' | 'or' | 'ol' | 'ur' | 'ul';
export interface PpKnoten {
  id: string; name: string; x: number; y: number; akteur: string; system: string; app: string; route: string; label: LabelLage;
  /** Umsteigebahnhof über mehrere Zeilen (y spielt dann keine Rolle) */
  bahnhof: boolean;
  /** Erklärung zu diesem Punkt (Freitext) */
  erklaerung: string;
  /** Checkliste: was an diesem Punkt zu tun ist, in Reihenfolge */
  schritte: string[];
}
export interface PpLinie {
  id: string; name: string; farbe: string; ausloeser: string; ergebnis: string;
  /** Knoten in Fahrtrichtung */
  halte: string[];
  /** Knoten, zu denen die Linie bei einer Abbiegung erst senkrecht und dann waagerecht fährt (sonst umgekehrt) */
  senkrecht: string[];
}
export interface PpVerbindung { von: string; nach: string; text: string }
export interface Prozessplan { knoten: PpKnoten[]; linien: PpLinie[]; verbindungen: PpVerbindung[] }
export interface Punkt { x: number; y: number }
export interface Konflikt { art: 'KREUZUNG' | 'UEBERLAGERUNG' | 'DURCHFAHRT'; x: number; y: number; linien: string[]; text: string }

/** Größe des Rasters: Spalten 0…SPALTEN−1, Zeilen 0…ZEILEN−1 */
export const SPALTEN = 16;
export const ZEILEN = 14;
export const MAX_KNOTEN = 200;
export const MAX_LINIEN = 30;
export const MAX_SCHRITTE = 30;
export const LABEL_LAGEN: Record<LabelLage, string> = {
  u: 'unten', o: 'oben', r: 'rechts', l: 'links', or: 'oben rechts', ol: 'oben links', ur: 'unten rechts', ul: 'unten links',
};
/** Linienfarben, auf dunklem Grund gut zu unterscheiden */
export const FARBEN = ['#e85a9b', '#e0a21f', '#1fae7c', '#4da6ea', '#e8743b', '#1fb8b8', '#9684f0', '#c9d4de', '#ef5a5f', '#a3cf3f', '#f29be0', '#7fd6ff', '#ffd166', '#b6e3a1'];

const gleich = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const kopie = (p: Prozessplan): Prozessplan => ({
  knoten: p.knoten.map((k) => ({ ...k, schritte: [...k.schritte] })),
  linien: p.linien.map((l) => ({ ...l, halte: [...l.halte], senkrecht: [...l.senkrecht] })),
  verbindungen: p.verbindungen.map((v) => ({ ...v })),
});
const knotenMap = (p: Prozessplan) => new Map(p.knoten.map((k) => [k.id, k]));

/** Neuer Knoten mit Vorgaben */
export function knotenNeu(id: string, name: string, x: number, y: number, wert: Partial<PpKnoten> = {}): PpKnoten {
  return { id, name, x, y, akteur: 'VS', system: 'portal', app: '', route: '', label: 'u', bahnhof: false, erklaerung: '', schritte: [], ...wert };
}

/** Früher gespeicherte Pläne ergänzen: Felder, die es damals noch nicht gab, bekommen ihre Vorgabe */
export function normalisieren(plan: Prozessplan): Prozessplan {
  return {
    knoten: (plan.knoten ?? []).map((k) => ({ ...k, bahnhof: !!k.bahnhof, erklaerung: k.erklaerung ?? '', schritte: Array.isArray(k.schritte) ? k.schritte.map(String) : [] })),
    linien: (plan.linien ?? []).map((l) => ({ ...l, senkrecht: l.senkrecht ?? [] })),
    verbindungen: plan.verbindungen ?? [],
  };
}

/** Linien, die an einem Knoten halten */
export function linienAm(plan: Prozessplan, knotenId: string): PpLinie[] {
  return plan.linien.filter((l) => l.halte.includes(knotenId));
}

/** Zeile, in der eine Linie an ihrem i-ten Halt steht: bei einem Bahnhof die der Haltestelle davor, sonst der danach */
function haltZeile(km: Map<string, PpKnoten>, linie: PpLinie, i: number): number {
  const k = km.get(linie.halte[i]);
  if (!k) return 0;
  if (!k.bahnhof) return k.y;
  for (let j = i - 1; j >= 0; j--) { const q = km.get(linie.halte[j]); if (q && !q.bahnhof) return q.y; }
  for (let j = i + 1; j < linie.halte.length; j++) { const q = km.get(linie.halte[j]); if (q && !q.bahnhof) return q.y; }
  return k.y;
}

/** Punkt, an dem eine Linie an einem ihrer Knoten hält */
export function haltPunkt(plan: Prozessplan, linie: PpLinie, knotenId: string): Punkt | null {
  const km = knotenMap(plan);
  const i = linie.halte.indexOf(knotenId), k = km.get(knotenId);
  return i < 0 || !k ? null : { x: k.x, y: haltZeile(km, linie, i) };
}

/** Ausdehnung eines Bahnhofs: oberste und unterste Zeile der Linien, die an ihm halten (ohne Linie: null) */
export function spanne(plan: Prozessplan, bahnhofId: string): { von: number; bis: number } | null {
  const km = knotenMap(plan);
  const zeilen: number[] = [];
  for (const l of plan.linien) { const i = l.halte.indexOf(bahnhofId); if (i >= 0) zeilen.push(haltZeile(km, l, i)); }
  return zeilen.length ? { von: Math.min(...zeilen), bis: Math.max(...zeilen) } : null;
}

/** Weg einer Linie als Eckpunkte: zwischen zwei Halten gerade oder mit genau einer rechtwinkligen Abbiegung */
export function weg(plan: Prozessplan, linie: PpLinie): Punkt[] {
  const km = knotenMap(plan);
  const out: Punkt[] = [];
  let vor: Punkt | undefined;
  linie.halte.forEach((id, i) => {
    const k = km.get(id);
    if (!k) return;
    const p = { x: k.x, y: haltZeile(km, linie, i) };
    if (vor && !gleich(vor.x, p.x) && !gleich(vor.y, p.y)) out.push(linie.senkrecht.includes(id) ? { x: vor.x, y: p.y } : { x: p.x, y: vor.y });
    out.push(p);
    vor = p;
  });
  return out;
}

interface Stueck { a: Punkt; b: Punkt; waagerecht: boolean }
function stuecke(plan: Prozessplan, linie: PpLinie): Stueck[] {
  const p = weg(plan, linie);
  const out: Stueck[] = [];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i];
    if (gleich(a.x, b.x) && gleich(a.y, b.y)) continue;
    out.push({ a, b, waagerecht: gleich(a.y, b.y) });
  }
  return out;
}
const zwischen = (v: number, a: number, b: number) => v >= Math.min(a, b) - 1e-6 && v <= Math.max(a, b) + 1e-6;
const liegtAuf = (p: Punkt, s: Stueck) => (s.waagerecht ? gleich(p.y, s.a.y) && zwischen(p.x, s.a.x, s.b.x) : gleich(p.x, s.a.x) && zwischen(p.y, s.a.y, s.b.y));

/** Liegt ein Punkt auf der Strecke einer (anderen) Linie? – für die Lage der Linienschilder */
export function aufStrecke(plan: Prozessplan, p: Punkt, ausser?: string): boolean {
  return plan.linien.some((l) => l.id !== ausser && stuecke(plan, l).some((s) => liegtAuf(p, s)));
}

/** Liegt ein Punkt auf einem Knoten? Bei einem Bahnhof zählt die ganze Ausdehnung */
function amKnoten(plan: Prozessplan, k: PpKnoten, p: Punkt): boolean {
  if (!gleich(k.x, p.x)) return false;
  if (!k.bahnhof) return gleich(k.y, p.y);
  const s = spanne(plan, k.id);
  return !!s && zwischen(p.y, s.von, s.bis);
}

/** Berührung zweier Stücke: Punkt, Überlagerung (Strecke gemeinsam) oder nichts */
function treffen(s: Stueck, t: Stueck): { punkt?: Punkt; ueberlagert?: Punkt } | null {
  if (s.waagerecht !== t.waagerecht) {
    const h = s.waagerecht ? s : t, v = s.waagerecht ? t : s;
    const p = { x: v.a.x, y: h.a.y };
    return zwischen(p.x, h.a.x, h.b.x) && zwischen(p.y, v.a.y, v.b.y) ? { punkt: p } : null;
  }
  const fest = (q: Stueck) => (q.waagerecht ? q.a.y : q.a.x);
  const lauf = (q: Stueck): [number, number] => (q.waagerecht ? [Math.min(q.a.x, q.b.x), Math.max(q.a.x, q.b.x)] : [Math.min(q.a.y, q.b.y), Math.max(q.a.y, q.b.y)]);
  if (!gleich(fest(s), fest(t))) return null;
  const [s1, s2] = lauf(s), [t1, t2] = lauf(t);
  const von = Math.max(s1, t1), bis = Math.min(s2, t2);
  if (von > bis + 1e-6) return null;
  const pkt = (w: number): Punkt => (s.waagerecht ? { x: w, y: fest(s) } : { x: fest(s), y: w });
  return gleich(von, bis) ? { punkt: pkt(von) } : { ueberlagert: pkt((von + bis) / 2) };
}

/**
 * Verstöße gegen die Regel „Linien treffen sich nur an gemeinsamen Knoten“:
 *  - KREUZUNG: zwei Linien kreuzen oder berühren sich an einer Stelle, an der nicht beide halten
 *  - UEBERLAGERUNG: zwei Linien fahren ein Stück auf derselben Strecke
 *  - DURCHFAHRT: eine Linie fährt durch einen Knoten oder Bahnhof, an dem sie nicht hält
 */
export function konflikte(plan: Prozessplan): Konflikt[] {
  const out: Konflikt[] = [];
  const gesehen = new Set<string>();
  const melden = (k: Konflikt) => {
    const key = `${k.art}|${k.x}|${k.y}|${[...k.linien].sort().join(',')}`;
    if (!gesehen.has(key)) { gesehen.add(key); out.push(k); }
  };
  const teile = plan.linien.map((l) => ({ l, st: stuecke(plan, l) }));
  const name = (l: PpLinie) => `${l.id} ${l.name}`.trim();
  for (let i = 0; i < teile.length; i++) {
    for (let j = i + 1; j < teile.length; j++) {
      const A = teile[i], B = teile[j];
      for (const s of A.st) for (const t of B.st) {
        const r = treffen(s, t);
        if (!r) continue;
        if (r.ueberlagert) {
          melden({ art: 'UEBERLAGERUNG', ...r.ueberlagert, linien: [A.l.id, B.l.id], text: `${name(A.l)} und ${name(B.l)} fahren auf derselben Strecke.` });
        } else if (r.punkt) {
          const p = r.punkt;
          const gemeinsam = plan.knoten.some((k) => A.l.halte.includes(k.id) && B.l.halte.includes(k.id) && amKnoten(plan, k, p));
          if (!gemeinsam) melden({ art: 'KREUZUNG', ...p, linien: [A.l.id, B.l.id], text: `${name(A.l)} und ${name(B.l)} kreuzen sich ohne gemeinsamen Knoten.` });
        }
      }
    }
  }
  for (const { l, st } of teile) {
    for (const k of plan.knoten) {
      if (l.halte.includes(k.id)) continue;
      const sp = k.bahnhof ? spanne(plan, k.id) : null;
      if (k.bahnhof && !sp) continue;
      const saeule: Stueck | null = sp && !gleich(sp.von, sp.bis) ? { a: { x: k.x, y: sp.von }, b: { x: k.x, y: sp.bis }, waagerecht: false } : null;
      const ort: Punkt = { x: k.x, y: sp ? sp.von : k.y };
      for (const s of st) {
        const r = saeule ? treffen(s, saeule) : liegtAuf(ort, s) ? { punkt: ort } : null;
        if (!r) continue;
        const p = r.punkt ?? r.ueberlagert ?? ort;
        melden({ art: 'DURCHFAHRT', x: p.x, y: p.y, linien: [l.id], text: `${name(l)} fährt durch „${k.name}“, ohne dort zu halten.` });
        break;
      }
    }
  }
  return out;
}

/** Aufbaufehler des Plans (Speichern wird abgelehnt) – leer = in Ordnung */
export function planFehler(plan: Prozessplan): string[] {
  const f: string[] = [];
  const ids = new Set<string>();
  const orte = new Set<string>();
  if (plan.knoten.length > MAX_KNOTEN) f.push(`Höchstens ${MAX_KNOTEN} Knoten.`);
  if (plan.linien.length > MAX_LINIEN) f.push(`Höchstens ${MAX_LINIEN} Linien.`);
  for (const k of plan.knoten) {
    if (ids.has(k.id)) f.push(`Knoten „${k.id}“ gibt es mehrfach.`);
    ids.add(k.id);
    if (!k.name.trim()) f.push(`Knoten „${k.id}“ hat keinen Namen.`);
    if (k.x < 0 || k.x > SPALTEN - 1 || k.y < 0 || k.y > ZEILEN - 1) f.push(`Knoten „${k.name}“ liegt außerhalb des Rasters.`);
    if (k.schritte.length > MAX_SCHRITTE) f.push(`Knoten „${k.name}“: höchstens ${MAX_SCHRITTE} Schritte in der Checkliste.`);
    if (k.bahnhof) continue;
    const ort = `${k.x}|${k.y}`;
    if (orte.has(ort)) f.push(`Zwei Knoten liegen an derselben Stelle („${k.name}“).`);
    orte.add(ort);
  }
  const lids = new Set<string>();
  for (const l of plan.linien) {
    if (lids.has(l.id)) f.push(`Linie „${l.id}“ gibt es mehrfach.`);
    lids.add(l.id);
    if (!l.name.trim()) f.push(`Linie „${l.id}“ hat keinen Namen.`);
    if (!l.halte.length) f.push(`Linie „${l.id} ${l.name}“ hat keinen Knoten.`);
    if (new Set(l.halte).size !== l.halte.length) f.push(`Linie „${l.id} ${l.name}“ hält mehrfach am selben Knoten.`);
    for (const h of l.halte) if (!ids.has(h)) f.push(`Linie „${l.id} ${l.name}“ verweist auf den unbekannten Knoten „${h}“.`);
  }
  for (const k of plan.knoten) if (!plan.linien.some((l) => l.halte.includes(k.id))) f.push(`Knoten „${k.name}“ gehört zu keiner Linie.`);
  for (const v of plan.verbindungen) {
    if (!ids.has(v.von) || !ids.has(v.nach)) f.push('Eine Verbindung verweist auf einen unbekannten Knoten.');
    else if (v.von === v.nach) f.push('Eine Verbindung führt von einem Knoten zu sich selbst.');
  }
  return [...new Set(f)];
}

// ------------------------------------------------------------------ Bearbeiten (jede Funktion liefert einen neuen Plan)

/** Ist eine Rasterstelle belegt – von einer Haltestelle oder der Säule eines Bahnhofs? */
function belegt(p: Prozessplan, x: number, y: number, ausser?: string): boolean {
  return p.knoten.some((k) => k.id !== ausser && amKnoten(p, k, { x, y }));
}
const neueId = (p: Prozessplan) => { let n = p.knoten.length + 1; while (p.knoten.some((k) => k.id === `k${n}`)) n++; return `k${n}`; };

/** Nächste freie Rasterstelle: zuerst rechts daneben in derselben Zeile, dann zeilenweise darunter */
export function freierPlatz(plan: Prozessplan, x: number, y: number): Punkt {
  for (let yy = Math.max(0, Math.min(ZEILEN - 1, Math.round(y))); yy < ZEILEN; yy++) {
    for (let xx = yy === Math.round(y) ? Math.max(0, Math.round(x)) : 0; xx < SPALTEN; xx++) if (!belegt(plan, xx, yy)) return { x: xx, y: yy };
  }
  for (let yy = 0; yy < ZEILEN; yy++) for (let xx = 0; xx < SPALTEN; xx++) if (!belegt(plan, xx, yy)) return { x: xx, y: yy };
  return { x: 0, y: 0 };
}

/**
 * Neuen Knoten in eine Linie einfügen – nach dem Halt `nach` (null = am Anfang). Liegt der nächste Halt direkt daneben, rücken
 * die folgenden Haltestellen der Linie in derselben Zeile um eins nach rechts, solange sie nur zu dieser Linie gehören und Platz
 * ist; Bahnhöfe bleiben stehen.
 */
export function knotenEinfuegen(plan: Prozessplan, linieId: string, nach: string | null, name = 'Neuer Schritt'): { plan: Prozessplan; id: string } {
  const p = kopie(plan);
  const l = p.linien.find((x) => x.id === linieId);
  if (!l) return { plan, id: '' };
  if (p.knoten.length >= MAX_KNOTEN) return { plan, id: '' };
  const km = knotenMap(p);
  const i = nach ? l.halte.indexOf(nach) : -1;
  const vorK = i >= 0 ? km.get(l.halte[i]) : undefined;
  const vor = vorK ? { x: vorK.x, y: haltZeile(km, l, i) } : undefined;
  let ort: Punkt;
  if (!vor) {
    const erster = l.halte.length ? { x: km.get(l.halte[0])?.x ?? 0, y: haltZeile(km, l, 0) } : undefined;
    ort = erster && erster.x >= 1 && !belegt(p, erster.x - 1, erster.y) ? { x: erster.x - 1, y: erster.y } : freierPlatz(p, 0, erster ? erster.y + 1 : 0);
  } else {
    const ziel = { x: Math.floor(vor.x) + 1, y: vor.y };
    if (ziel.x <= SPALTEN - 1 && !belegt(p, ziel.x, ziel.y)) ort = ziel;
    else {
      // Kette der Folgehalte in derselben Zeile nach rechts schieben
      const kette: PpKnoten[] = [];
      let x = ziel.x;
      for (let j = i + 1; j < l.halte.length; j++) {
        const k = km.get(l.halte[j]);
        if (k && !k.bahnhof && gleich(k.y, vor.y) && gleich(k.x, x) && linienAm(p, k.id).length === 1) { kette.push(k); x++; } else break;
      }
      if (kette.length && x <= SPALTEN - 1 && !belegt(p, x, vor.y)) { for (const k of kette) k.x += 1; ort = ziel; }
      else ort = freierPlatz(p, 0, vor.y + 1);
    }
  }
  const id = neueId(p);
  p.knoten.push(knotenNeu(id, name, ort.x, ort.y, { akteur: vorK && !vorK.bahnhof ? vorK.akteur : 'VS' }));
  l.halte.splice(i + 1, 0, id);
  return { plan: p, id };
}

/** Knoten samt Halten und Verbindungen entfernen; Linien ohne Knoten entfallen */
export function knotenLoeschen(plan: Prozessplan, id: string): Prozessplan {
  const p = kopie(plan);
  p.knoten = p.knoten.filter((k) => k.id !== id);
  for (const l of p.linien) { l.halte = l.halte.filter((h) => h !== id); l.senkrecht = l.senkrecht.filter((h) => h !== id); }
  p.linien = p.linien.filter((l) => l.halte.length);
  p.verbindungen = p.verbindungen.filter((v) => v.von !== id && v.nach !== id);
  return p;
}

/**
 * Knoten auf dem Raster versetzen – eine belegte Stelle oder eine außerhalb des Rasters lässt den Plan unverändert.
 * Ein Bahnhof wandert nur waagerecht (seine Zeilen ergeben sich aus den Linien).
 */
export function knotenVerschieben(plan: Prozessplan, id: string, x: number, y: number): Prozessplan {
  const alt = plan.knoten.find((q) => q.id === id);
  if (!alt) return plan;
  if (alt.bahnhof) {
    if (x < 0 || x > SPALTEN - 1 || plan.knoten.some((k) => k.id !== id && k.bahnhof && gleich(k.x, x))) return plan;
  } else if (x < 0 || y < 0 || x > SPALTEN - 1 || y > ZEILEN - 1 || belegt(plan, x, y, id)) return plan;
  const p = kopie(plan);
  const k = p.knoten.find((q) => q.id === id)!;
  k.x = x;
  if (!k.bahnhof) k.y = y;
  return p;
}

/** Bestehenden Knoten an eine weitere Linie hängen (Umsteigeknoten) – nach dem Halt `nach` (null = am Anfang) */
export function knotenAnbinden(plan: Prozessplan, knotenId: string, linieId: string, nach: string | null): Prozessplan {
  const p = kopie(plan);
  const l = p.linien.find((x) => x.id === linieId);
  if (!l || l.halte.includes(knotenId) || !p.knoten.some((k) => k.id === knotenId)) return plan;
  l.halte.splice(nach ? l.halte.indexOf(nach) + 1 : 0, 0, knotenId);
  return p;
}

/** Linie an einem Bahnhof halten lassen – eingeordnet nach der Lage: vor dem ersten Halt, der rechts vom Bahnhof liegt */
export function bahnhofAnbinden(plan: Prozessplan, bahnhofId: string, linieId: string): Prozessplan {
  const b = plan.knoten.find((k) => k.id === bahnhofId), l = plan.linien.find((x) => x.id === linieId);
  if (!b || !l || l.halte.includes(bahnhofId)) return plan;
  const km = knotenMap(plan);
  const j = l.halte.findIndex((h) => (km.get(h)?.x ?? 0) > b.x);
  return knotenAnbinden(plan, bahnhofId, linieId, j < 0 ? l.halte[l.halte.length - 1] ?? null : j === 0 ? null : l.halte[j - 1]);
}

/** Knoten aus einer Linie lösen; gehört er danach zu keiner Linie mehr, wird er gelöscht */
export function knotenLoesen(plan: Prozessplan, knotenId: string, linieId: string): Prozessplan {
  const p = kopie(plan);
  const l = p.linien.find((x) => x.id === linieId);
  if (!l) return plan;
  l.halte = l.halte.filter((h) => h !== knotenId);
  l.senkrecht = l.senkrecht.filter((h) => h !== knotenId);
  p.linien = p.linien.filter((x) => x.halte.length);
  return p.linien.some((x) => x.halte.includes(knotenId)) ? p : knotenLoeschen(p, knotenId);
}

/** Abbiegung zu einem Knoten drehen: erst senkrecht oder erst waagerecht */
export function abbiegungDrehen(plan: Prozessplan, linieId: string, knotenId: string): Prozessplan {
  const p = kopie(plan);
  const l = p.linien.find((x) => x.id === linieId);
  if (!l) return plan;
  l.senkrecht = l.senkrecht.includes(knotenId) ? l.senkrecht.filter((h) => h !== knotenId) : [...l.senkrecht, knotenId];
  return p;
}

/** Neue Linie mit zwei Knoten in der ersten freien Zeile */
export function linieAnlegen(plan: Prozessplan, name = 'Neuer Prozess'): { plan: Prozessplan; id: string } {
  if (plan.linien.length >= MAX_LINIEN) return { plan, id: '' };
  const p = kopie(plan);
  let n = p.linien.filter((l) => /^P\d+$/.test(l.id)).length + 1;
  while (p.linien.some((l) => l.id === `P${n}`)) n++;
  const id = `P${n}`;
  let y = 0;
  while (y < ZEILEN - 1 && p.knoten.some((k) => !k.bahnhof && Math.round(k.y) === y)) y++;
  const farbe = FARBEN.find((c) => !p.linien.some((l) => l.farbe === c)) ?? FARBEN[p.linien.length % FARBEN.length];
  const halte: string[] = [];
  for (const [i, text] of ['Start', 'Ergebnis'].entries()) {
    const ort = freierPlatz(p, i, y);
    const kid = neueId(p);
    p.knoten.push(knotenNeu(kid, text, ort.x, ort.y));
    halte.push(kid);
  }
  p.linien.push({ id, name, farbe, ausloeser: '', ergebnis: '', halte, senkrecht: [] });
  return { plan: p, id };
}

/** Linie löschen; Knoten, die nur zu ihr gehörten, entfallen mit ihren Verbindungen */
export function linieLoeschen(plan: Prozessplan, id: string): Prozessplan {
  let p = kopie(plan);
  const l = p.linien.find((x) => x.id === id);
  if (!l) return plan;
  p.linien = p.linien.filter((x) => x.id !== id);
  for (const h of l.halte) if (!p.linien.some((x) => x.halte.includes(h))) p = knotenLoeschen(p, h);
  return p;
}

/** Gestrichelte Übergabe zwischen zwei Knoten; dieselbe Verbindung (egal in welcher Richtung) gibt es nur einmal */
export function verbindungAnlegen(plan: Prozessplan, von: string, nach: string, text = ''): Prozessplan {
  if (von === nach || !plan.knoten.some((k) => k.id === von) || !plan.knoten.some((k) => k.id === nach)) return plan;
  if (plan.verbindungen.some((v) => (v.von === von && v.nach === nach) || (v.von === nach && v.nach === von))) return plan;
  const p = kopie(plan);
  p.verbindungen.push({ von, nach, text });
  return p;
}

export function verbindungLoeschen(plan: Prozessplan, von: string, nach: string): Prozessplan {
  const p = kopie(plan);
  p.verbindungen = p.verbindungen.filter((v) => !((v.von === von && v.nach === nach) || (v.von === nach && v.nach === von)));
  return p;
}

/** Checkliste eines Knotens ändern: Schritt anhängen, Text setzen, nach oben rücken oder entfernen */
export function schrittSetzen(plan: Prozessplan, knotenId: string, was: { neu: string } | { index: number; text: string } | { index: number; hoch: true } | { index: number; weg: true }): Prozessplan {
  const p = kopie(plan);
  const k = p.knoten.find((q) => q.id === knotenId);
  if (!k) return plan;
  if ('neu' in was) { if (k.schritte.length >= MAX_SCHRITTE) return plan; k.schritte.push(was.neu); }
  else if (was.index < 0 || was.index >= k.schritte.length) return plan;
  else if ('text' in was) k.schritte[was.index] = was.text;
  else if ('hoch' in was) { if (was.index === 0) return plan; [k.schritte[was.index - 1], k.schritte[was.index]] = [k.schritte[was.index], k.schritte[was.index - 1]]; }
  else k.schritte.splice(was.index, 1);
  return p;
}

/** Beschriftung in Zeilen brechen (höchstens `breite` Zeichen je Zeile, höchstens drei Zeilen) */
export function umbrechen(text: string, breite = 16): string[] {
  const zeilen: string[] = [];
  for (const wort of text.trim().split(/\s+/)) {
    const letzte = zeilen[zeilen.length - 1];
    if (letzte !== undefined && `${letzte} ${wort}`.length <= breite) zeilen[zeilen.length - 1] = `${letzte} ${wort}`;
    else zeilen.push(wort);
  }
  if (zeilen.length > 3) return [...zeilen.slice(0, 2), `${zeilen.slice(2).join(' ').slice(0, breite - 1)}…`];
  return zeilen;
}
