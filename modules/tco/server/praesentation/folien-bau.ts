/**
 * Folien in Vorstandssitzungen: eine Folie aus der Vorlage `praesentation_folien.pptx` klonen und mit aufgelösten Inhalten
 * füllen – ohne Datenbank (Daten lädt folien.ts). Varianten eines Bereichs, die nicht gewählt sind, werden entfernt.
 */
import { FREI_CODE, layoutVon, LAYOUTS, PERSONEN_MAX, ZEITSTRAHL_MAX, type BereichTyp, type EigeneAufteilung, type FolieDiagrammDaten, type LayoutBereich } from './layouts.js';
import { reihenTyp, stilVorgabe } from './stil.js';
import {
  absaetzeAendern, bildSetzen, diagrammTeil, folieEntfernen, folieKlonen, formenEntfernen, formenUebernehmen, formenVerschieben, fuellen, reihenFarben, schriftFarbe, teilSetzen, verwaisteDiagrammeEntfernen, teilText, texteErsetzen,
  type Diagramm, type Tabelle,
} from './pptx.js';

export const STATUS_FARBE: Record<string, string> = { Positive: '#188918', Negative: '#BB0000', Critical: '#E76500', None: '#32363A' };

export interface KachelDaten { key: string; title: string; subtitle: string; value: string; unit: string; delta?: string; state: string; trend: string; details: string }
/** Diagramm der Voransicht; typ je Reihe immer gesetzt (bei KOMBI: Säulen links, Linien rechts) */
export interface DiagrammDaten {
  titel: string; art: 'LINIE' | 'SAEULEN' | 'KOMBI'; kategorien: string[];
  /** achse/leer/rolle nur bei Baukasten-Diagrammen (ED_<id>): Achse L/R, Indizes ohne Wert, Vorjahr/Ziellinie */
  serien: { name: string; werte: number[]; farbe: string; gestrichelt: boolean; typ: 'linie' | 'saeulen'; achse?: 'L' | 'R'; leer?: number[]; rolle?: 'reihe' | 'vorjahr' | 'ziel' }[];
  /** Baukasten: Säulen gestapelt, Werte an den Punkten */
  gestapelt?: boolean; werteZeigen?: boolean;
}
/** Diagrammvarianten der Vorlage je Bereich („Z Diagramm Linie/Saeulen/Kombi {{DIAGRAMM:Z}}“) – die zur Art bleibt */
const VARIANTE: Record<DiagrammDaten['art'], string> = { LINIE: 'Linie', SAEULEN: 'Saeulen', KOMBI: 'Kombi' };
/** Tagesordnungspunkt der Sitzung; aktiv = der TOP der Folie */
export interface AgendaPunkt { nr: number; titel: string; aktiv: boolean }
/** offene Aufgaben (TOP oder ganze Sitzung; top_nr nur bei der ganzen Sitzung) */
export interface AufgabenDaten { titel: string; zeilen: { text: string; verantwortlich: string; faellig: string; top_nr: number | null }[] }
export interface BeschlussDaten { nr: string; text: string; ja: number | null; nein: number | null; enthaltung: number | null; ergebnis: 'ANGENOMMEN' | 'ABGELEHNT' | null }
/** Personen (Jubilare, Vorstand, eigene Liste); zusatz z. B. „25 Jahre · 01.03.2093“ oder die Rolle */
export interface PersonenDaten { titel: string; liste: { name: string; zusatz: string }[]; weitere: number }
/** Meilenstein des Zeitstrahls; datum als TT.MM.JJJJ (kann leer sein) */
export interface Meilenstein { datum: string; text: string }
export interface VorschauBereich {
  z: string; typ: BereichTyp; leer: boolean;
  kpi?: KachelDaten; diagramm?: DiagrammDaten; tabelle?: Tabelle & { titel: string }; text?: string;
  bild?: { anlage_id: number; dateiname: string; url: string };
  /** Große Zahl (Kennzahl aus dem Katalog) */
  zahl?: KachelDaten;
  agenda?: AgendaPunkt[]; aufgaben?: AufgabenDaten; beschluss?: BeschlussDaten; personen?: PersonenDaten; zeitstrahl?: Meilenstein[];
  /** Jahr der Zahlen, wenn es vom Jahr der Folie abweicht (Vorjahr) */
  jahr?: number;
}
export interface FolieVoransicht {
  layout: string;
  /** nur bei Layout FREI: die eigene Aufteilung (#655) */
  eigen?: EigeneAufteilung | null;
  titel: string; kopf: string; fuss: string; notizen: string; hinweise: string[]; bereiche: VorschauBereich[] }

/**
 * Festwerte (Diagramm, das nicht im Katalog steht) → Daten fürs Füllen und Voransicht. Titel mit „ (Stand …)“, wenn
 * stand gesetzt; fehlende Farbe/Strichart/Typ nach Art (stilVorgabe). Gestapelt (ab zwei Säulenreihen): als Aufbau wie
 * im Diagramm-Baukasten – alle Reihen auf der linken Achse, Säulen übereinander (PowerPoint grouping „stacked“).
 */
export function festwerteAufloesen(f: FolieDiagrammDaten): { diagramm: Diagramm; vorschau: DiagrammDaten } {
  const typen = f.serien.map((s) => reihenTyp(f.art, s.typ));
  const serien = f.serien.map((s, i) => {
    const st = stilVorgabe(f.art, i, typen);
    return { name: s.name, werte: s.werte, farbe: s.farbe ?? st.farbe, gestrichelt: s.gestrichelt ?? !!st.gestrichelt, typ: typen[i] };
  });
  const titel = `${f.titel || 'Diagramm'}${f.stand ? ` (Stand ${f.stand})` : ''}`;
  if (f.gestapelt && f.art !== 'LINIE' && typen.filter((t) => t === 'saeulen').length > 1) {
    return {
      diagramm: {
        kategorien: f.kategorien, serien: serien.map((s) => ({ name: s.name, werte: s.werte, typ: s.typ })),
        aufbau: { gestapelt: true, werte: false, reihen: serien.map((s) => ({ farbe: s.farbe, gestrichelt: s.gestrichelt, achse: 'L' as const })) },
      },
      vorschau: { titel, art: f.art, kategorien: f.kategorien, serien: serien.map((s) => ({ ...s, achse: 'L' as const, leer: [], rolle: 'reihe' as const })), gestapelt: true, werteZeigen: false },
    };
  }
  return {
    diagramm: { kategorien: f.kategorien, serien: serien.map((s) => ({ name: s.name, werte: s.werte, typ: s.typ })) },
    vorschau: { titel, art: f.art, kategorien: f.kategorien, serien },
  };
}

/** Textzeilen: „- “, „* “, „1. “ werden zu Punkten „• “ */
export const textZeilen = (s: string) => s.split(/\r?\n/).map((z) => z.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '• ').replace(/\*\*(.+?)\*\*/g, '$1').trimEnd()).join('\n').trim();

/** Objektnamen je Typ in der Vorlage: „Z <Präfix> …“ */
export const PRAEFIX: Record<BereichTyp, string> = {
  KENNZAHL: 'Kachel', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', TEXT: 'Text', BILD: 'Bild',
  ZAHL: 'Zahl', AGENDA: 'Agenda', AUFGABEN: 'Aufgaben', BESCHLUSS: 'Beschluss', PERSONEN: 'Personen', ZEITSTRAHL: 'Zeit',
};
export const ERGEBNIS_TEXT = { ANGENOMMEN: 'angenommen', ABGELEHNT: 'abgelehnt' } as const;
/** Spalten der Aufgabentabelle */
export const AUFGABEN_KOPF = ['Aufgabe', 'Verantwortlich', 'Fällig'];
/** Personen je Spalte in der Vorlage („Z Personen 1/2/3“) */
const PERSONEN_SPALTE = PERSONEN_MAX / 3;

/** Zeitstrahl aus Textzeilen „TT.MM.JJJJ Text“ (auch „TT.MM.“ oder „TT.MM.JJ“; ohne Datum: nur Text), höchstens 6 */
export function zeitstrahlAusText(text: string | null | undefined): Meilenstein[] {
  return (text ?? '').split(/\r?\n/).map((z) => z.trim()).filter(Boolean).slice(0, ZEITSTRAHL_MAX).map((z) => {
    const m = /^(\d{1,2}\.\d{1,2}\.(?:\d{2,4})?)\s*[-–:·]?\s*(.*)$/.exec(z);
    return m ? { datum: m[1], text: m[2].trim() } : { datum: '', text: z };
  });
}
/** Personen aus Textzeilen „Name – Zusatz“ (auch „Name; Zusatz“ oder „Name: Zusatz“) */
export function personenAusText(text: string | null | undefined): { name: string; zusatz: string }[] {
  return (text ?? '').split(/\r?\n/).map((z) => z.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean).map((z) => {
    const m = /^(.+?)\s*(?:\s[–-]\s|;|:)\s*(.+)$/.exec(z);
    return m ? { name: m[1].trim(), zusatz: m[2].trim() } : { name: z, zusatz: '' };
  });
}
/** Aufgaben als Tabelle (Aufgabe / Verantwortlich / Fällig); ohne Aufgaben eine Hinweiszeile */
export function aufgabenTabelle(a: AufgabenDaten): Tabelle {
  return {
    kopf: AUFGABEN_KOPF,
    zeilen: a.zeilen.length ? a.zeilen.map((x) => [x.top_nr ? `TOP ${x.top_nr}: ${x.text}` : x.text, x.verantwortlich, x.faellig]) : [['Keine offenen Aufgaben', '', '']],
  };
}
/** Schriftgröße (1/100 pt) der Tagesordnung nach Zahl der Punkte */
const agendaGroesse = (n: number) => (n <= 7 ? 2400 : n <= 10 ? 2000 : n <= 14 ? 1600 : 1300);
/** Zeichenformat eines Absatzes setzen: Größe, fett, Farbe (RRGGBB) */
function absatzFormat(p: string, f: { sz?: number; fett?: boolean; farbe?: string }): string {
  return p.replace(/<a:(rPr|endParaRPr)\b([^>]*?)(\/?)>/g, (_m, tag: string, attr: string, zu: string) => {
    let a = attr;
    if (f.sz) a = `${a.replace(/\s+sz="\d+"/, '')} sz="${f.sz}"`;
    if (f.fett !== undefined) a = `${a.replace(/\s+b="[01]"/, '')} b="${f.fett ? 1 : 0}"`;
    if (!f.farbe || tag !== 'rPr') return `<a:${tag}${a}${zu}>`;
    const fill = `<a:solidFill><a:srgbClr val="${f.farbe}"/></a:solidFill>`;
    return zu ? `<a:${tag}${a}>${fill}</a:${tag}>` : `<a:${tag}${a}>${fill}`;
  }).replace(/(<a:rPr\b[^>]*[^/]>)(<a:solidFill><a:srgbClr val="\w+"\/><\/a:solidFill>)<a:solidFill>[\s\S]*?<\/a:solidFill>/g, '$1$2');
}

/** Pfad der Notizfolie zu einer Folie (falls vorhanden) */
function notizPfad(t: Map<string, Buffer>, folie: string): string | null {
  const rels = teilText(t, folie.replace(/([^/]+)$/, '_rels/$1.rels'));
  const m = /Target="([^"]*notesSlide\d+\.xml)"/.exec(rels);
  if (!m) return null;
  const n = m[1].replace(/^\.\.\//, 'ppt/').replace(/^\//, '');
  return n.startsWith('ppt/') ? n : `ppt/slides/${n}`;
}

/** Inhaltsbereich der Vorlage (Zoll) wie in layouts.ts; 1″ = 914400 EMU */
const INHALT_X0 = 0.6, INHALT_X1 = 12.73, INHALT_Y0 = 1.55, INHALT_Y1 = 6.65, EMU = 914400;
/** Lage eines Bereichs auf der Folie in EMU */
const lageEmu = (b: { x: number; y: number; w: number; h: number }) => ({
  x: Math.round((INHALT_X0 + ((INHALT_X1 - INHALT_X0) * b.x) / 100) * EMU), y: Math.round((INHALT_Y0 + ((INHALT_Y1 - INHALT_Y0) * b.y) / 100) * EMU),
  w: Math.round((((INHALT_X1 - INHALT_X0) * b.w) / 100) * EMU), h: Math.round((((INHALT_Y1 - INHALT_Y0) * b.h) / 100) * EMU),
});

/**
 * Baustein der Vorlage für einen Bereich einer eigenen Aufteilung (#655): unter allen Bereichen der festen Layouts (ohne
 * dunkle Folien und Deckblatt), die den Typ erlauben, der mit der ähnlichsten Größe (Breite und Höhe, logarithmisch) –
 * so muss die Vorlage für eigene Aufteilungen nicht erweitert werden und Schriften bleiben nah an der Vorlage.
 */
export function bausteinFuer(typ: BereichTyp, ziel: { w: number; h: number }): { index: number; bereich: LayoutBereich } | null {
  let best: { index: number; bereich: LayoutBereich; d: number } | null = null;
  const bw = (INHALT_X1 - INHALT_X0) * ziel.w, bh = (INHALT_Y1 - INHALT_Y0) * ziel.h;
  LAYOUTS.forEach((l, index) => {
    if (l.dunkel || l.deckblatt) return;
    for (const lb of l.bereiche) {
      if (!lb.typen.includes(typ) || lb.auto) continue;
      const d = Math.abs(Math.log(((INHALT_X1 - INHALT_X0) * lb.w) / bw)) + Math.abs(Math.log(((INHALT_Y1 - INHALT_Y0) * lb.h) / bh));
      if (!best || d < best.d - 1e-9) best = { index, bereich: lb, d };
    }
  });
  return best ? { index: (best as { index: number }).index, bereich: (best as { bereich: LayoutBereich }).bereich } : null;
}

/**
 * Folie einer eigenen Aufteilung bauen: Rahmen (Kopf, Titel, Fuß, Logo) von L01 ohne dessen Bereich, dann je Bereich mit
 * Inhalt die Formen seines Typs aus dem passenden Baustein (bausteinFuer) – umbenannt auf den Buchstaben des Bereichs und
 * auf seine Lage skaliert. Leere Bereiche bleiben frei. Danach füllt folieEinsetzen die Folie wie jede andere.
 */
function eigeneFolie(t: Map<string, Buffer>, basis: string[], v: FolieVoransicht): string {
  const l = layoutVon(FREI_CODE, v.eigen);
  const neu = folieKlonen(t, basis[0], true);
  formenEntfernen(t, neu, LAYOUTS[0].bereiche.map((b) => b.z));
  const hilfe: string[] = [];
  for (const b of v.bereiche) {
    const lb = l.bereiche.find((y) => y.z === b.z);
    if (!lb || b.leer) continue;
    const q = bausteinFuer(b.typ, lb);
    if (!q) continue;
    const tmp = folieKlonen(t, basis[q.index], false);
    hilfe.push(tmp);
    const z0 = q.bereich.z, z1 = b.z;
    // „A Kachel …“ → „F Kachel …“, {{A.titel}} → {{F.titel}}, {{DIAGRAMM:A}} → {{DIAGRAMM:F}}
    const umbenennen = (s: string) => s.replace(new RegExp(`^${z0}(?= )`), z1).replace(new RegExp(`\\{\\{\\s*${z0}\\.`, 'g'), `{{${z1}.`)
      .replace(new RegExp(`\\{\\{\\s*(DIAGRAMM|TABELLE):${z0}\\s*\\}\\}`, 'g'), `{{$1:${z1}}}`);
    formenUebernehmen(t, tmp, neu, [`${z0} ${PRAEFIX[b.typ]}`], lageEmu(q.bereich), lageEmu(lb), umbenennen);
  }
  // Hilfsfolien weg – ihre Diagramme bleiben, wo die neue Folie sie nutzt
  for (const h of hilfe) folieEntfernen(t, h);
  return neu;
}
/** Farben der Vorlage: Orange (hervorgehoben), Grau (Zusätze) */
const HERVOR = 'E2701F', GRAU = '6A6D70';

/** Eine Folie aus der Vorlage (Folie des Layouts) klonen und füllen – ohne Datenbank */
export function folieEinsetzen(t: Map<string, Buffer>, basis: string[], v: FolieVoransicht, diagramme: Map<string, Diagramm>, bilder: Map<string, Buffer>, verein: string): { pfad: string; hinweise: string[] } {
  const hinweise: string[] = [];
  const l = layoutVon(v.layout, v.eigen);
  const neu = l.code === FREI_CODE ? eigeneFolie(t, basis, v) : folieKlonen(t, basis[LAYOUTS.indexOf(l)], true);
  const werte = new Map<string, string>([
    ['verein.name', verein], ['folie.titel', v.titel], ['folie.kopf', v.kopf], ['folie.fuss', v.fuss], ['folie.notizen', v.notizen],
  ]);
  const weg: string[] = [];
  const kachel = (z: string, k: KachelDaten) => {
    werte.set(`${z}.titel`, k.title); werte.set(`${z}.untertitel`, k.subtitle); werte.set(`${z}.wert`, k.value);
    werte.set(`${z}.delta`, k.delta ?? ''); werte.set(`${z}.fuss`, k.details); werte.set(`${z}.einheit`, k.unit);
  };
  for (const b of v.bereiche) {
    const lb = l.bereiche.find((y) => y.z === b.z)!;
    for (const typ of lb.typen) if (typ !== b.typ || b.leer) weg.push(`${b.z} ${PRAEFIX[typ]}`);
    if (b.kpi) kachel(b.z, b.kpi);
    else if (b.zahl) kachel(b.z, b.zahl);
    else if (b.diagramm) {
      werte.set(`${b.z}.titel`, b.diagramm.titel);
      // nur die Variante zur Art bleibt; ältere Vorlagen ohne Kombi: dann bleibt keine (Bereich ohne Diagramm)
      for (const [art, name] of Object.entries(VARIANTE)) if (art !== b.diagramm.art) weg.push(`${b.z} Diagramm ${name}`);
    } else if (b.tabelle) {
      werte.set(`${b.z}.titel`, b.tabelle.titel);
    } else if (b.text) {
      werte.set(`${b.z}.text`, b.text);
    } else if (b.agenda) {
      werte.set(`${b.z}.agenda`, b.agenda.map((x) => `${x.nr}\u2003${x.titel}`).join('\n') || 'Keine Tagesordnungspunkte');
    } else if (b.aufgaben) {
      werte.set(`${b.z}.titel`, b.aufgaben.titel);
    } else if (b.beschluss) {
      const x = b.beschluss, zahl = (n: number | null) => (n == null ? '–' : String(n));
      werte.set(`${b.z}.nr`, x.nr); werte.set(`${b.z}.text`, x.text); werte.set(`${b.z}.ja`, zahl(x.ja)); werte.set(`${b.z}.nein`, zahl(x.nein));
      werte.set(`${b.z}.enthaltung`, zahl(x.enthaltung)); werte.set(`${b.z}.ergebnis`, x.ergebnis ? ERGEBNIS_TEXT[x.ergebnis] : 'ohne Ergebnis');
    } else if (b.personen) {
      werte.set(`${b.z}.titel`, b.personen.titel);
      const liste = b.personen.weitere ? [...b.personen.liste, { name: `… und ${b.personen.weitere} weitere`, zusatz: '' }] : b.personen.liste;
      // gleichmäßig auf bis zu 3 Spalten verteilen (je Person zwei Absätze: Name, Zusatz)
      const spalten = Math.max(1, Math.min(3, Math.ceil(liste.length / PERSONEN_SPALTE)));
      const je = Math.ceil(liste.length / spalten) || 1;
      for (let i = 1; i <= 3; i++) {
        const teil = liste.slice((i - 1) * je, i * je);
        if (!teil.length && i > 1) weg.push(`${b.z} Personen ${i}`);
        werte.set(`${b.z}.personen${i}`, teil.length ? teil.map((p) => `${p.name}\n${p.zusatz || ' '}`).join('\n') : (i === 1 ? 'Keine Personen' : ''));
      }
    } else if (b.zeitstrahl) {
      const n = b.zeitstrahl.length;
      b.zeitstrahl.forEach((m, i) => { werte.set(`${b.z}.datum${i + 1}`, m.datum); werte.set(`${b.z}.text${i + 1}`, m.text); });
      for (let i = n + 1; i <= ZEITSTRAHL_MAX; i++) weg.push(`${b.z} Zeit ${i}`);
      if (!n) weg.push(`${b.z} Zeit`);
    }
  }
  formenEntfernen(t, neu, weg);
  verwaisteDiagrammeEntfernen(t, neu);
  fuellen(t, {
    werte: (k) => werte.get(k) ?? (/^[A-Z]\.\w+$/.test(k) ? '' : undefined),
    // Typ je Reihe aus der Voransicht, falls die Daten keinen tragen (Kombi: Säulen-/Linienblock passend zu den Farben)
    diagramm: (z) => {
      const d = diagramme.get(z), vd = v.bereiche.find((b) => b.z === z)?.diagramm;
      return d && vd ? { ...d, serien: d.serien.map((s, i) => ({ ...s, typ: s.typ ?? vd.serien[i]?.typ })) } : d;
    },
    tabelle: (z) => {
      const b = v.bereiche.find((x) => x.z === z);
      if (b?.aufgaben) return aufgabenTabelle(b.aufgaben);
      // mit Zeilenstilen, ohne Kopfzeile, Karte, Ausrichtung, Breiten (TabellenForm)
      if (!b?.tabelle) return undefined;
      const { titel: _titel, ...tab } = b.tabelle;
      return tab;
    },
  }, neu);
  // eigene Aufteilung: feste Schriftgrößen (Tagesordnung, Personen) wie die Bausteine mit verkleinern (Bausteine sind ganzseitig)
  const schrift = (z: string) => {
    const lb = l.code === FREI_CODE ? l.bereiche.find((y) => y.z === z) : null;
    return lb ? Math.max(0.6, Math.min(1, lb.w / 100, lb.h / 100)) : 1;
  };
  for (const b of v.bereiche) {
    if (b.kpi) schriftFarbe(t, neu, `${b.z} Kachel Wert`, STATUS_FARBE[b.kpi.state] ?? STATUS_FARBE.None);
    if (b.zahl) schriftFarbe(t, neu, `${b.z} Zahl Wert`, STATUS_FARBE[b.zahl.state] ?? STATUS_FARBE.None);
    if (b.beschluss?.ergebnis) schriftFarbe(t, neu, `${b.z} Beschluss Ergebnis`, b.beschluss.ergebnis === 'ANGENOMMEN' ? STATUS_FARBE.Positive : STATUS_FARBE.Negative);
    if (b.agenda) {
      // dieser TOP fett und orange; Schriftgröße nach Zahl der Punkte
      const sz = Math.round((agendaGroesse(b.agenda.length) * schrift(b.z)) / 50) * 50, aktiv = b.agenda.findIndex((x) => x.aktiv);
      absaetzeAendern(t, neu, `${b.z} Agenda`, (p, i) => absatzFormat(p, i === aktiv ? { sz, fett: true, farbe: HERVOR } : { sz }));
    }
    if (b.personen) {
      // Name fett, Zusatz klein und grau
      for (let s = 1; s <= 3; s++) absaetzeAendern(t, neu, `${b.z} Personen ${s}`, (p, i) => absatzFormat(p, i % 2 ? { sz: Math.round((1200 * schrift(b.z)) / 50) * 50, fett: false, farbe: GRAU } : { fett: true }));
    }
    if (b.zeitstrahl && b.zeitstrahl.length && b.zeitstrahl.length < ZEITSTRAHL_MAX) {
      // Meilensteine gleichmäßig über die Breite des Bereichs verteilen (Vorlage: 6 Plätze)
      const lb = l.bereiche.find((y) => y.z === b.z)!;
      const w = ((INHALT_X1 - INHALT_X0) * lb.w) / 100, n = b.zeitstrahl.length;
      for (let i = 1; i <= n; i++) formenVerschieben(t, neu, `${b.z} Zeit ${i}`, Math.round(w * ((i - 0.5) / n - (i - 0.5) / ZEITSTRAHL_MAX) * EMU));
    }
    // Baukasten-Diagramme (Aufbau) bringen Farben, Achsen und Strichart selbst mit (aufbauFuellen)
    if (b.diagramm && !diagramme.get(b.z)?.aufbau) {
      const ch = diagrammTeil(t, neu, b.z);
      if (ch) teilSetzen(t, ch, reihenFarben(teilText(t, ch), b.diagramm.serien.map((s) => ({ farbe: s.farbe, gestrichelt: s.gestrichelt, typ: s.typ }))));
    }
    const bild = bilder.get(b.z);
    if (bild && !bildSetzen(t, neu, `${b.z} Bild`, bild)) {
      formenEntfernen(t, neu, [`${b.z} Bild`]);
      hinweise.push(`Bereich ${b.z}: Das Bild ist kein PNG, JPEG oder GIF.`);
    }
  }
  const np = notizPfad(t, neu);
  if (np && t.has(np)) teilSetzen(t, np, texteErsetzen(teilText(t, np), (k) => werte.get(k)));
  return { pfad: neu, hinweise };
}
