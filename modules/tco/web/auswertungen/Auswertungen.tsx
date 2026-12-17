import { Suspense, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Datenbaum, type Kind } from './Datenbaum';
import { Datenmodelle, type Datenmodell } from './Datenmodelle';
import {
  BusyIndicator, Button, CheckBox, Dialog, Icon, Input, Label, MessageStrip, Option, Popover, SegmentedButton, SegmentedButtonItem, Select, Switch, Text, Title,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { csvHerunterladen } from '@core/csv';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { Heatmap } from '@core/components/Heatmap';
import { Section } from '@core/components/Section';
import { useBreite } from '@core/components/useBreite';
import { BREITE, DIALOG_BREITE, istKlein, useKlein } from '@core/geraet';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { nachSeite } from '@core/nachladen';
import { KpiTile } from '../dashboard/KpiTile';
import { FolienDiagramm } from '../folien/FolienDiagramm';
import { ZurFolie } from '../folien/ZurFolie';
import { ExcelDialog } from '../baukasten/ExcelDialog';
import { BK, PALETTE, type BkDefinition, type BkReihe, type DiagrammListe, type Reihen, type Vorschau as BkVorschau } from '../baukasten/typen';
import { FARB_NAME } from '../baukasten/typen';
import { BK_ZEITRAEUME, JAHRE_ZEITRAEUME, jahreVon, rasterVorschlag, ZEITRAUM_TEXT, type BkZeitraum, type Raster } from '../../server/baukasten/modell';
import {
  alleFelder, EW, FUNKTION_TEXT, MAX_EBENEN, pfadeVon, quelleAmPfad, verknuepfungText, type FeldMitRef, OPERATOR_TEXT, TYP_ICON,
  type DefListe, type Definition, type Feld, type Zweig, type Filter, type Funktion, type QuelleInfo, type Vorschau,
} from '../werte/typen';
import {
  alsDiagramm, ausDiagramm, darstellungSetzen, darstellungVon, darstellungVorschlag, extrasNeu, feldAblegen, FORMEL_FUNKTIONEN, haeufigeFragen,
  kennzahlEntfernen, naechsteId, stilVon, type Ablage, type Darstellung, type DesignerFeld, type Extras, type Stil,
} from '../../server/werte/designer';
import { FeldWahl, FilterListe } from './felder';
import {
  ablaufAus, ABLAUF_AUSWAHL, ABLAUF_ERGEBNIS, ABLAUF_FILTER, ABLAUF_GRUPPE, ABLAUF_START, ergebnisKnoten, feldEntfernen, filterKnoten, zweigNeu, zweigSicht, zweigZurueck, genutzteFelder, hatKnoten, knotenEntfernbar, knotenEntfernen, pfadKnoten, verbindungsZiel, wertKnoten,
  type AblaufKnoten, type AblaufNamen,
} from '../../server/werte/ablauf';
import type { KnotenFeld, PlusArt } from './Ablauf';
import '../dashboard/dashboard.css';
import '../vorstand/vorstand.css';
import '../werte/werte.css';
import '../baukasten/baukasten.css';
import './auswertungen.css';

/**
 * App „Auswertungen“ (Vorstand → Auswertungen): ein Designer statt „Eigene Werte“ und „Diagramm-Baukasten“.
 *   links   Datenquelle mit ihren Feldern (anklicken oder ziehen) und Reihen aus anderen Quellen
 *   Mitte   häufige Fragen, Ablagen Gruppen · Werte · Filter (Pillen, Klick öffnet die Einstellungen), Live-Vorschau
 *   rechts  Darstellung (Vorschlag des Portals), Zeitraum, Diagramm-Extras (Vorjahr, Ziellinie, Werte, Stapeln)
 * Gesichert wird ein Eigener Wert (EW_<id>); braucht die Auswertung Diagramm-Extras oder Reihen anderer Quellen, zusätzlich
 * ein Eigenes Diagramm (ED_<id>) mit basis = Eigener Wert. Regeln: modules/tco/server/werte/designer.ts.
 */
const JAHRE = Array.from({ length: 8 }, (_x, i) => new Date().getFullYear() - i);
const datum = (s: string | null) => (s ? new Date(s).toLocaleDateString('de-DE') : '');
const DARSTELLUNG: { d: Darstellung; text: string; icon: string }[] = [
  { d: 'KACHEL', text: 'Kachel', icon: 'number-sign' },
  { d: 'SAEULEN', text: 'Säulen', icon: 'vertical-bar-chart' },
  { d: 'LINIE', text: 'Linie', icon: 'line-chart' },
  { d: 'KOMBI', text: 'Kombi', icon: 'line-chart-dual-axis' },
  { d: 'TABELLE', text: 'Tabelle', icon: 'table-view' },
  { d: 'LISTE', text: 'Liste', icon: 'list' },
];
const EINHEIT_TEXT = { MONAT: 'Monat', QUARTAL: 'Quartal', JAHR: 'Jahr' } as const;
const ZEITRAUM_EW = { ALLE: 'Gesamter Bestand', JAHR: 'Jahr', LETZTE12: 'Letzte 12 Monate', STICHTAG: 'Bestand am Stichtag' } as const;
/** Zeiträume eines Diagramms (Extras): Jahr, letzte 12/24 Monate, letzte 2 … 10 Jahre */
const ZEITRAUM_BK: Record<BkZeitraum, string> = { ...ZEITRAUM_TEXT, JAHR: 'Jahr' };
const RASTER_RANG: Record<Raster, number> = { MONAT: 0, QUARTAL: 1, JAHR: 2 };
const kurz = (s: string, n = 28) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Daten beim Ziehen eines Felds bzw. einer Reihe */
type Zug = { feld: DesignerFeld | null } | { reihe: string };
const ZUG = 'application/x-portal-auswertung';
/** Ablauf-Ansicht (#704): Leinwand mit React Flow erst laden, wenn sie gebraucht wird */
const Ablauf = nachSeite(() => import('./Ablauf'), 'default');
type Ansicht = 'FORMULAR' | 'ABLAUF';
const ANSICHT_KEY = 'portal.auswertungen.ansicht';
type AblaufDefinition = Parameters<typeof ablaufAus>[0];

// ---------------------------------------------------------------- mehrere Ergebnisse (#704, E1)
const MAX_ERGEBNISSE = 6;
/** Sicht auf ein Ergebnis: die Definition mit dessen Ausgabe (null = Ergebnis 1) – Darstellung, Ampel, Linien wirken dann darauf */
function sichtVon(d: Definition, id: string | null): Definition {
  const e = id ? d.ergebnisse?.find((x) => x.id === id) : undefined;
  if (!e) return d;
  const { id: _id, name: _name, ...ausgabe } = e;
  return { ...d, ausgabe };
}
/** Änderung an einer Sicht zurück in die Definition: die Ausgabe gehört zum gewählten Ergebnis, alles andere gilt für alle */
function sichtZurueck(d: Definition, nd: Definition, id: string | null): Definition {
  if (!id || !d.ergebnisse?.some((x) => x.id === id)) return nd;
  const a = nd.ausgabe.art === 'LISTE' ? { ...nd.ausgabe, art: 'TABELLE' as const } : nd.ausgabe;
  return { ...nd, ausgabe: d.ausgabe, ergebnisse: (nd.ergebnisse ?? d.ergebnisse).map((x) => (x.id === id ? { ...a, id: x.id, name: x.name } : x)) };
}

// ---------------------------------------------------------------- Pille mit Einstellungen (Popover)
function Pille({ id, text, art, farbe, offen, onOeffnen, onSchliessen, onWeg, titel, children }: {
  id: string; text: string; art: 'gruppe' | 'wert' | 'filter' | 'reihe'; farbe?: string; offen: boolean;
  onOeffnen: () => void; onSchliessen: () => void; onWeg?: () => void; titel: string; children: ReactNode;
}) {
  return (
    <span className={`portal-aw__pille portal-aw__pille--${art}`}>
      <button type="button" id={id} className="portal-aw__pille-text" onClick={onOeffnen} title={`${titel} – Einstellungen`}>
        {farbe && <span className="portal-bk__punkt" style={{ background: farbe }} />}
        {text}
      </button>
      {onWeg && <button type="button" className="portal-aw__pille-weg" aria-label={`${text} entfernen`} title="Entfernen" onClick={onWeg}>✕</button>}
      {offen && (
        <Popover open opener={id} placement="Bottom" headerText={titel} onClose={onSchliessen} className="portal-aw__pop">
          <div className="portal-aw__pop-inhalt">{children}</div>
        </Popover>
      )}
    </span>
  );
}

/** Ablage (Drop-Ziel) mit Überschrift */
function Ablage({ titel, leer, onDrop, children, aktion }: { titel: string; leer: string; onDrop: (z: Zug) => void; children: ReactNode; aktion?: ReactNode }) {
  const [ueber, setUeber] = useState(false);
  const voll = Array.isArray(children) ? children.flat().some(Boolean) : !!children;
  return (
    <div className={`portal-aw__ablage${ueber ? ' portal-aw__ablage--ueber' : ''}`}
         onDragOver={(e) => { if (e.dataTransfer.types.includes(ZUG)) { e.preventDefault(); setUeber(true); } }}
         onDragLeave={() => setUeber(false)}
         onDrop={(e) => { setUeber(false); const t = e.dataTransfer.getData(ZUG); if (t) { e.preventDefault(); onDrop(JSON.parse(t) as Zug); } }}>
      <span className="portal-aw__ablage-titel">{titel}</span>
      <span className="portal-aw__ablage-inhalt">{voll ? children : <span className="portal-muted portal-small">{leer}</span>}{aktion}</span>
    </div>
  );
}

/** Stil einer Diagramm-Reihe (Säule/Linie, Achse, Farbe, an) */
function StilWahl({ s, onAendern }: { s: Stil; onAendern: (p: Partial<Stil>) => void }) {
  return (
    <>
      <div className="portal-ew__zeile">
        <Switch checked={s.an} accessibleName="Im Diagramm zeigen" onChange={(e) => onAendern({ an: e.target.checked })} />
        <SegmentedButton accessibleName="Darstellung" onSelectionChange={(e) => onAendern({ typ: (e.detail.selectedItems[0] as HTMLElement).dataset.t as Stil['typ'] })}>
          <SegmentedButtonItem data-t="saeulen" icon="vertical-bar-chart" selected={s.typ === 'saeulen'}>Säule</SegmentedButtonItem>
          <SegmentedButtonItem data-t="linie" icon="line-chart" selected={s.typ === 'linie'}>Linie</SegmentedButtonItem>
        </SegmentedButton>
        <SegmentedButton accessibleName="Achse" onSelectionChange={(e) => onAendern({ achse: (e.detail.selectedItems[0] as HTMLElement).dataset.a as Stil['achse'] })}>
          <SegmentedButtonItem data-a="L" tooltip="linke Achse" selected={s.achse === 'L'}>L</SegmentedButtonItem>
          <SegmentedButtonItem data-a="R" tooltip="rechte Achse" selected={s.achse === 'R'}>R</SegmentedButtonItem>
        </SegmentedButton>
      </div>
      <span className="portal-bk__farben" role="radiogroup" aria-label="Farbe">
        {PALETTE.map((f) => (
          <button key={f} type="button" role="radio" aria-checked={s.farbe === f} title={FARB_NAME[f] ?? f} aria-label={FARB_NAME[f] ?? f}
                  className={`portal-bk__farbe${s.farbe === f ? ' portal-bk__farbe--an' : ''}`} style={{ background: f }} onClick={() => onAendern({ farbe: f })} />
        ))}
      </span>
    </>
  );
}

// ---------------------------------------------------------------- Designer
interface Start { ew?: number; ed?: number }

function Designer({ start, quellen, reihen, onZurueck }: { start: Start; quellen: QuelleInfo[]; reihen: Reihen; onZurueck: (neuLaden: boolean) => void }) {
  const can = useCan();
  const an = useFunktion();
  const darfEw = can('tco.werte:edit');
  const darfBk = can('tco.baukasten:edit');
  const darfEinzeln = can('tco.werte:einzeln');
  const mitReihen = can('tco.baukasten:display');
  const [name, setName] = useState('');
  const [beschreibung, setBeschreibung] = useState('');
  /** ganze Auswertung; d = Sicht auf den gewählten Zweig (#704, Z1) – Designer-Teile arbeiten mit d, aendern schreibt zurück */
  const [dGanz, setDGanz] = useState<Definition | null>(null);
  const [zweigWahl, setZweigWahl] = useState<string | null>(null);
  const zW = dGanz && zweigWahl && dGanz.ausgabe.art !== 'LISTE' && dGanz.zweige?.some((z) => z.id === zweigWahl) ? zweigWahl : null;
  const d = useMemo(() => (dGanz ? zweigSicht(dGanz as AblaufDefinition, zW) as unknown as Definition : null), [dGanz, zW]);
  const [extras, setExtras] = useState<Extras | null>(null);
  const [ewId, setEwId] = useState<number | null>(start.ew ?? null);
  const [edId, setEdId] = useState<number | null>(start.ed ?? null);
  const [geladen, setGeladen] = useState(!start.ew && !start.ed);
  const [geaendert, setGeaendert] = useState(false);
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const [ewV, setEwV] = useState<Vorschau | null>(null);
  const [bkV, setBkV] = useState<BkVorschau | null>(null);
  const [vFehler, setVFehler] = useState<string | null>(null);
  const [rechnet, setRechnet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const [pop, setPop] = useState<string | null>(null);
  const [tabelle, setTabelle] = useState(false);
  const [pos, setPos] = useState<Record<string, { x: number; y: number }>>({});
  const lauf = useRef(0);
  const [vRef, vBreite] = useBreite();

  // neu: Mitglieder (sonst erste Quelle) mit „Anzahl“ – laden: Eigener Wert und/oder Eigenes Diagramm
  useEffect(() => {
    if (!start.ew && !start.ed) {
      const q0 = quellen.find((x) => x.tabelle === 'mitglieder') ?? quellen[0];
      if (q0) setDGanz(haeufigeFragen(q0)[0].definition);
      else setExtras({ ...extrasNeu({ zeitraum: { art: 'JAHR' } } as Definition) });
      return;
    }
    (async () => {
      try {
        let basis = start.ew ?? null;
        if (start.ed) {
          const r = await api.get<{ titel: string; definition: BkDefinition }>(`${BK}/diagramme/${start.ed}`);
          setName(r.titel);
          setExtras(ausDiagramm(r.definition));
          basis = r.definition.basis ?? null;
        }
        if (basis) {
          const r = await api.get<{ name: string; beschreibung: string | null; definition: Definition }>(`${EW}/definitionen/${basis}`);
          // Lage der Knoten (Ablauf-Ansicht) getrennt halten – sie rechnet nicht mit und soll die Vorschau nicht neu auslösen
          const { ablauf, ...def } = r.definition;
          setName(r.name); setBeschreibung(r.beschreibung ?? ''); setDGanz(def); setPos(ablauf?.pos ?? {}); setEwId(basis);
        }
      } catch (e) { setError((e as Error).message); }
      setGeladen(true);
    })();
  }, [start.ew, start.ed, quellen]);

  // Live-Vorschau: kurz nach der letzten Änderung neu rechnen
  const mitExtras = !!extras && (!dGanz || dGanz.gruppierung.art === 'ZEIT');
  useEffect(() => {
    const d = dGanz;
    if (!geladen || (!d && !extras)) return;
    const n = ++lauf.current;
    const t = setTimeout(() => {
      setRechnet(true);
      const p = mitExtras
        ? api.post<BkVorschau>(`${BK}/vorschau`, { titel: name || 'Vorschau', definition: alsDiagramm(d, extras!, null), jahr, basis: d ?? undefined })
          .then((v) => { if (n === lauf.current) { setBkV(v); setEwV(null); } })
        : api.post<Vorschau>(`${EW}/vorschau`, { definition: d, jahr, name: name || 'Vorschau' })
          .then((v) => { if (n === lauf.current) { setEwV(v); setBkV(null); } });
      p.then(() => { if (n === lauf.current) setVFehler(null); })
        .catch((e) => { if (n === lauf.current) { setEwV(null); setBkV(null); setVFehler((e as Error).message); } })
        .finally(() => { if (n === lauf.current) setRechnet(false); });
    }, 500);
    return () => clearTimeout(t);
  }, [dGanz, extras, jahr, name, geladen, mitExtras]);

  const q = quellen.find((x) => x.tabelle === d?.quelle);
  // aufgeklappte Verknüpfungen im Datenbaum; verwendete Pfade sind immer offen
  const [offen, setOffen] = useState<Set<string>>(new Set());
  // verwendete Pfade aller Zweige
  const genutzt = useMemo(() => [...pfadeVon(dGanz), ...(dGanz?.zweige ?? []).flatMap((z) => pfadeVon({ ...dGanz!, filter: z.filter, gruppierung: z.gruppierung, kennzahlen: z.kennzahlen }))], [dGanz]);
  const offenAlle = useMemo(() => new Set([...offen, ...genutzt]), [offen, genutzt]);
  const felder = useMemo(() => alleFelder(quellen, q, offenAlle), [quellen, q, offenAlle]);
  // Datenmodell (#656, Stufe 4): Datenquelle setzen (wie Auswahl oben) und die Wege aufklappen
  const modellWaehlen = (m: Datenmodell) => {
    const q2 = quellen.find((x) => x.tabelle === m.quelle);
    if (!q2) return;
    if (d?.quelle !== m.quelle) { aendernGanz(haeufigeFragen(q2)[0].definition); setZweigWahl(null); if (extras && !edId) setExtras(null); }
    setOffen(new Set(m.pfade));
  };
  const umschalten = (p: string) => setOffen((o) => {
    const n = new Set(o);
    if (offenAlle.has(p)) { for (const x of [...n]) if (x === p || x.startsWith(`${p}.`)) n.delete(x); } else n.add(p);
    return n;
  });
  const fragen = useMemo(() => (q ? haeufigeFragen(q) : []), [q]);
  // Ablauf-Ansicht (#704): dieselbe Auswertung als Knoten; Lage verschobener Knoten getrennt von der Definition
  const schmal = useKlein(BREITE.klein);
  const [ansicht, setAnsicht] = useState<Ansicht>(() => (localStorage.getItem(ANSICHT_KEY) === 'ABLAUF' ? 'ABLAUF' : 'FORMULAR'));
  const [wahl, setWahl] = useState<string | null>(null);
  /** gewähltes weiteres Ergebnis (#704, E1); null = Ergebnis 1 */
  const [ergWahl, setErgWahl] = useState<string | null>(null);
  const ablaufNamen = useMemo<AblaufNamen>(() => ({
    quelle: q?.name ?? d?.quelle ?? '',
    pfad: (p) => quelleAmPfad(quellen, q, p)?.name ?? p,
    feld: (ref) => {
      const f = felder.find((x) => x.ref === ref);
      if (f) return f.text.includes(' › ') ? f.text.slice(f.text.lastIndexOf(' › ') + 3) : f.text;
      for (const k of q?.kinder ?? []) { const kf = k.felder.find((x) => x.name === ref); if (kf) return kf.text; }
      return ref;
    },
    kind: (u) => q?.kinder?.find((k) => `${k.tabelle}.${k.feld}` === u)?.name ?? u,
  }), [q, quellen, felder, d?.quelle]);
  const ablaufKnoten = useMemo(() => (dGanz ? ablaufAus(dGanz as AblaufDefinition, ablaufNamen, offenAlle).knoten : []), [dGanz, ablaufNamen, offenAlle]);
  // Feldhaken (L2): Felder je Tabellen-Knoten, verwendete Feldbezüge
  const felderJe = useMemo(() => {
    const out: Record<string, KnotenFeld[]> = {};
    for (const k of ablaufKnoten) {
      if (k.art !== 'START' && k.art !== 'PFAD') continue;
      const p = k.art === 'PFAD' ? `${k.bezug}.` : '';
      out[k.id] = felder.filter((f) => f.ref.startsWith(p) && !f.ref.slice(p.length).includes('.')).map((f) => ({ ref: f.ref, typ: f.typ, text: ablaufNamen.feld(f.ref) }));
    }
    return out;
  }, [ablaufKnoten, felder, ablaufNamen]);
  const feldGenutzt = useMemo(() => (dGanz ? genutzteFelder(dGanz as AblaufDefinition) : new Set<string>()), [dGanz]);
  /** Auswahl nach einer gezogenen Verbindung (L2): Feld für ein Ziel bzw. verknüpfte Tabelle */
  const [auswahl, setAuswahl] = useState<{ titel: string; text?: string; eintraege: { key: string; text: string; icon: string; grund?: string; los: () => void }[] } | null>(null);

  if (error && !geladen) return <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>;
  if (!geladen || (!d && !extras)) return <BusyIndicator active />;

  /** ganze Auswertung setzen */
  const aendernGanz = (nd: Definition) => { setDGanz(nd); setGeaendert(true); };
  /** Änderung an der Sicht des gewählten Zweigs (d) */
  const aendern = (nd: Definition) => aendernGanz(dGanz ? zweigZurueck(dGanz as AblaufDefinition, nd as AblaufDefinition, zW) as unknown as Definition : nd);
  /** Änderung an der Sicht eines bestimmten Zweigs */
  const sichtIn = (zid: string | null | undefined) => (dGanz ? zweigSicht(dGanz as AblaufDefinition, zid) as unknown as Definition : null);
  const aendernIn = (zid: string | null | undefined, nd: Definition) => aendernGanz(dGanz ? zweigZurueck(dGanz as AblaufDefinition, nd as AblaufDefinition, zid) as unknown as Definition : nd);
  // Sicht auf das gewählte Ergebnis (#704, E1): dS/aendernS für alles, was zur Darstellung gehört (immer auf der ganzen Auswertung)
  const ergW = dGanz && !extras && dGanz.ausgabe.art !== 'LISTE' && ergWahl && dGanz.ergebnisse?.some((x) => x.id === ergWahl) ? ergWahl : null;
  const dS = dGanz ? sichtVon(dGanz, ergW) : dGanz;
  const aendernS = (nd: Definition) => { if (dGanz) aendernGanz(sichtZurueck(dGanz, nd, ergW)); };
  const exAendern = (x: Extras | null) => { setExtras(x); setGeaendert(true); };
  const ablegen = (z: Zug, ablage?: Ablage) => {
    if ('reihe' in z) { reiheDazu(z.reihe); return; }
    if (!d) { toast('Erst eine Datenquelle wählen.'); return; }
    // Liste (#704, L3): ein Feld wird zur Spalte (Filter bleiben Filter)
    if (d.ausgabe.art === 'LISTE' && ablage !== 'FILTER') {
      if (!z.feld) { toast('Eine Liste zeigt Zeilen – „Anzahl“ passt dazu nicht. Ein Feld als Spalte wählen.'); return; }
      spalteDazu(z.feld.ref);
      return;
    }
    if (extras && ablage === 'GRUPPE' && z.feld && z.feld.typ !== 'DATUM') { toast('Diagramm-Extras brauchen die Gruppierung nach Zeit – erst die Extras entfernen.'); return; }
    const r = feldAblegen(d, z.feld, ablage ?? (z.feld && extras && z.feld.typ !== 'DATUM' && z.feld.typ !== 'ZAHL' ? 'FILTER' : undefined));
    if (typeof r === 'string') { toast(r); return; }
    // nach dem Gruppieren die vorgeschlagene Darstellung übernehmen
    // (in einem weiteren Zweig nicht – die Darstellung gehört der ganzen Auswertung)
    aendern(!zW && (r.gruppierung.art !== d.gruppierung.art || r.gruppierung.feld !== d.gruppierung.feld) ? darstellungSetzen(r, darstellungVorschlag(r)) : r);
  };
  const spalteDazu = (ref: string) => {
    if (!d) return;
    const l = d.ausgabe.spalten ?? [];
    if (l.includes(ref)) { toast('Diese Spalte ist schon dabei.'); return; }
    if (l.length >= 12) { toast('Höchstens 12 Spalten.'); return; }
    aendern({ ...d, ausgabe: { ...d.ausgabe, spalten: [...l, ref] } });
  };
  const reiheDazu = (id: string) => {
    if (d && d.gruppierung.art !== 'ZEIT') { toast('Reihen anderer Quellen passen nur zu einer Gruppierung nach Zeit – erst nach Zeit gruppieren.'); return; }
    const x = extras ?? (d ? extrasNeu(d) : extrasNeu({ zeitraum: { art: 'JAHR' } } as Definition));
    if (x.reihen.some((r) => r.id === id)) { toast('Diese Reihe ist schon dabei.'); return; }
    const info = reihen.find((r) => r.id === id);
    const n = (d ? d.kennzahlen.length + d.berechnet.length : 0) + x.reihen.length;
    // zweite und weitere Reihen: rechte Achse als Linie (Säulen rechts zeichnet das Portal ohnehin als Linie)
    exAendern({ ...x, reihen: [...x.reihen, { id, name: null, an: true, typ: n ? 'linie' : (info?.typ ?? 'linie'), achse: n ? 'R' : 'L', farbe: PALETTE[n % PALETTE.length], gestrichelt: false }] });
  };
  const ziehen = (z: Zug) => (e: DragEvent) => { e.dataTransfer.setData(ZUG, JSON.stringify(z)); e.dataTransfer.effectAllowed = 'copy'; };

  const spalten = d ? [...d.kennzahlen, ...d.berechnet] : [];
  const darstellung = dS ? darstellungVon(dS) : 'KOMBI';
  const vorschlag = dGanz ? darstellungVorschlag(dGanz, extras?.reihen.length ?? 0) : 'KOMBI';
  const darstellungWaehlen = (x: Darstellung) => {
    const d = dGanz;
    if (!d || !dS) return;
    if (ergW) { aendernS(darstellungSetzen(dS, x)); return; }
    if (extras) {
      // Extras: Säulen/Linie/Kombi setzen den Stil aller eigenen Kennzahlen
      const stil = { ...extras.stil };
      spalten.forEach((k, i) => {
        const s = stilVon(d, extras, k.id, i);
        stil[k.id] = { ...s, typ: x === 'LINIE' ? 'linie' : x === 'SAEULEN' || i === 0 ? 'saeulen' : 'linie', achse: x === 'KOMBI' && i > 0 ? 'R' : 'L' };
      });
      exAendern({ ...extras, stil });
    }
    aendernGanz(darstellungSetzen(d, x));
  };
  const extraSetzen = (p: Partial<Extras>) => (extras || d) && exAendern({ ...(extras ?? extrasNeu(d!)), ...p });
  /** Raster des Diagramms: mit Auswertung die Gruppierung nach Zeit, sonst das Raster der Extras */
  const raster: Raster = d ? d.gruppierung.einheit : extras?.raster ?? 'MONAT';
  const rasterSetzen = (r: Raster) => {
    if (d) aendern({ ...d, gruppierung: { ...d.gruppierung, einheit: r } });
    else extraSetzen({ raster: r });
  };
  /**
   * Zeitraum des Diagramms (legt die Extras an, falls nötig). Mehrere Jahre: ist das Raster feiner als vorgeschlagen
   * (ab 3 Jahren Quartal, ab 5 Jahren Jahr), wird es gröber gestellt – 10 Jahre in Monaten wären 120 Punkte.
   */
  const zeitraumWaehlen = (z: BkZeitraum) => {
    const v = rasterVorschlag(z);
    const groeber = jahreVon(z) && RASTER_RANG[raster] < RASTER_RANG[v];
    if (d && groeber && dGanz) setDGanz(zweigZurueck(dGanz as AblaufDefinition, { ...d, gruppierung: { ...d.gruppierung, einheit: v } } as AblaufDefinition, zW) as unknown as Definition);
    exAendern({ ...(extras ?? extrasNeu(d!)), zeitraum: z, ...(!d && groeber ? { raster: v } : {}) });
    if (groeber) toast(`${ZEITRAUM_TEXT[z]}: Raster auf ${EINHEIT_TEXT[v]} gestellt – lässt sich unter „Raster“ ändern.`);
  };
  // „hat viele“ (#656, Stufe 2)
  const kindVon = (ueber: string | null | undefined) => q?.kinder?.find((k) => `${k.tabelle}.${k.feld}` === ueber);
  const kindFelder = (k: Kind | undefined): FeldMitRef[] => (k ? k.felder.map((f) => ({ ...f, ref: f.name, gruppe: k.name })) : []);
  const wertAusKind = (k: Kind, f: { name: string; text: string } | null, zid: string | null = zW) => {
    const d = sichtIn(zid);
    if (!d) return;
    if (d.kennzahlen.length >= 12) { toast('Höchstens 12 Kennzahlen.'); return; }
    const id = naechsteId('k', d.kennzahlen);
    const name = f ? `Summe ${f.text} (${k.name})` : `Anzahl ${k.name}`;
    aendernIn(zid, { ...d, kennzahlen: [...d.kennzahlen, { id, name, funktion: 'SUMME', innen: f ? 'SUMME' : 'ANZAHL', ueber: `${k.tabelle}.${k.feld}`, feld: f?.name ?? null, filter: [], einheit: '', stellen: f ? 2 : 0 }] });
    setPop(id);
  };
  const hatFilter = (k: Kind, zid: string | null = zW) => {
    const d = sichtIn(zid);
    if (!d) return;
    aendernIn(zid, { ...d, filter: [...d.filter, { feld: `${k.tabelle}.${k.feld}`, op: 'HAT', wert: '', bedingungen: [] }] });
    setPop(`f-${d.filter.length}`);
  };
  const feldKnopf = (f: FeldMitRef) => (
    <button key={f.ref} type="button" role="listitem" className={`portal-aw__feld portal-aw__feld--${f.typ === 'ZAHL' ? 'wert' : 'gruppe'}`} draggable
            title={f.gruppe} onDragStart={ziehen({ feld: { ref: f.ref, typ: f.typ, text: f.text } })} onClick={() => ablegen({ feld: { ref: f.ref, typ: f.typ, text: f.text } })}>
      <Icon name={TYP_ICON[f.typ]} className="portal-aw__feld-icon" />{f.ref.includes('.') ? f.text.slice(f.text.lastIndexOf(' › ') + 3) : f.text}
    </button>
  );
  const feldText = (ref: string | null | undefined) => felder.find((f) => f.ref === ref)?.text ?? ref ?? '';

  async function sichern() {
    setError(null);
    try {
      let ew = ewId;
      if (d) {
        const body = { name: name.trim(), beschreibung: beschreibung.trim() || null, definition: Object.keys(pos).length ? { ...dGanz, ablauf: { pos } } : dGanz };
        const r = ew ? await api.put<{ id: number; text: string }>(`${EW}/definitionen/${ew}`, body) : await api.post<{ id: number; text: string }>(`${EW}/definitionen`, body);
        ew = r.id; setEwId(r.id);
      }
      if (extras && (!d || d.gruppierung.art === 'ZEIT')) {
        const body = { titel: name.trim(), definition: alsDiagramm(dGanz, extras, ew) };
        const r = edId ? await api.put<{ id: number }>(`${BK}/diagramme/${edId}`, body) : await api.post<{ id: number }>(`${BK}/diagramme`, body);
        setEdId(r.id);
      }
      toast(`„${name.trim()}“ gesichert.`);
      setGeaendert(false);
    } catch (e) { setError((e as Error).message); }
  }
  async function entfernen() {
    setLoeschen(false);
    try {
      const texte: string[] = [];
      if (edId) texte.push((await api.del<{ text: string }>(`${BK}/diagramme/${edId}`)).text);
      if (ewId) texte.push((await api.del<{ text: string }>(`${EW}/definitionen/${ewId}`)).text);
      toast(texte.join(' '), 5000);
      onZurueck(true);
    } catch (e) { setError((e as Error).message); }
  }

  const darfSichern = (!d || darfEw) && (!extras || darfBk);
  const schluessel = edId ? `ED_${edId}` : ewId ? `EW_${ewId}` : null;
  // weiteres Ergebnis (#704, E1): eigener Schlüssel EW_<id>_E<n> für Diagramm und Tabelle; Kacheln bleiben EW_<id>_<n>
  const folienSchluessel = schluessel && ergW && !edId && dS?.ausgabe.art !== 'KACHEL' ? `${schluessel}_E${ergW.slice(1)}` : schluessel;
  // Vorschau des gewählten Ergebnisses (#704, E1): gerechnet wird einmal, dargestellt je Ergebnis
  const ewW = ewV && ergW ? ewV.weitere?.find((x) => x.id === ergW) : undefined;
  const ewS = ewV && ergW && ewW ? { ...ewV, ...ewW } : ewV;
  // Heatmap statt Tabelle (zwei Gruppenfelder, „Als Heatmap“); die Tabelle gibt es dann über „Werte als Tabelle“
  const hmZeigen = !!(ewS?.heatmap && dS && !mitExtras && dS.ausgabe.art === 'TABELLE' && dS.ausgabe.heatmap);
  const ewDiagramm = ewS?.diagramm;
  const breite = Math.max(320, Math.min(vBreite || 640, 960));
  const hoehe = breite < 520 ? 280 : 360;
  const bereiche = [...new Set(reihen.map((r) => r.bereich))];

  // ---------------------------------------------------------------- Ablauf-Ansicht (#704)
  const ansichtSetzen = (a: Ansicht) => { setAnsicht(a); localStorage.setItem(ANSICHT_KEY, a); setWahl(null); setPop(null); };
  const popSpaeter = (p: string) => setTimeout(() => setPop(p), 60);
  const knotenWaehlen = (k: AblaufKnoten | null) => {
    setWahl(k?.id ?? null);
    setPop(null);
    if (k?.art === 'ERGEBNIS') setErgWahl(k.bezug ?? null);
    // Zweig des Knotens (#704, Z1): Filter, Gruppe, Wert gehören einem Zweig, Berechnungen zu Zweig 1
    if (k && (k.art === 'FILTER' || k.art === 'GRUPPE' || k.art === 'WERT' || k.art === 'BERECHNET')) setZweigWahl(k.zweig ?? null);
    const d = k ? sichtIn(k.zweig) : null;
    if (!k || !d) return;
    if (k.art === 'PFAD' && k.bezug) setOffen((o) => new Set([...o, k.bezug!]));
    if (k.art === 'WERT' && k.bezug) popSpaeter(k.bezug);
    if (k.art === 'BERECHNET' && k.bezug) popSpaeter(`b-${k.bezug}`);
    if (k.art === 'GRUPPE' && d.gruppierung.art !== 'KEINE') popSpaeter('g');
  };
  /**
   * Neuer Zweig (#704, Z1): eigene Filter, Gruppe (wie Zweig 1) und „Anzahl“. Damit die vorhandenen Ergebnisse nicht plötzlich
   * den neuen Wert zeigen, bekommen sie ihre bisherigen Werte fest; der neue Wert bekommt ein eigenes Ergebnis (falls noch Platz).
   */
  const zweigAnlegen = () => {
    const d = dGanz;
    if (!d) return;
    if (d.ausgabe.art === 'LISTE') { toast('Eine Liste gibt es nur ohne weitere Zweige – erst eine andere Darstellung wählen.', 5000); return; }
    if (extras) { toast('Mit Diagramm-Extras gibt es nur einen Zweig.', 5000); return; }
    const z = zweigNeu(d as AblaufDefinition);
    if (!z) { toast('Höchstens 6 Zweige.'); return; }
    const bisher = [...d.kennzahlen, ...d.berechnet, ...(d.zweige ?? []).flatMap((x) => x.kennzahlen)].map((x) => x.id);
    const fest = <A extends Definition['ausgabe']>(a: A): A => (a.reihen.length ? a : { ...a, reihen: bisher });
    const weitere = (d.ergebnisse ?? []).map(fest);
    const k = z.kennzahlen[0].id;
    const platz = weitere.length + 1 < MAX_ERGEBNISSE;
    const eid = `e${Math.max(1, ...weitere.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;
    aendernGanz({
      ...d, zweige: [...(d.zweige ?? []), z as Zweig], ausgabe: fest(d.ausgabe),
      ergebnisse: platz ? [...weitere, { ...d.ausgabe, reihen: [k], linien: [], ampel: [], spalten: undefined, sortierung: undefined, id: eid, name: z.name }] : weitere,
    });
    setZweigWahl(z.id); setWahl(filterKnoten(z.id));
    toast(platz ? `„${z.name}“ angelegt – mit eigenem Ergebnis. Filter, Gruppe und Werte gelten nur für diesen Zweig.` : `„${z.name}“ angelegt. Den Wert einem Ergebnis zuordnen (Haken in der Darstellung).`, 6000);
  };
  /** Gruppen auswählen (#704, K1): braucht Gruppen; legt eine erste Bedingung auf den ersten Wert an */
  const auswahlAnlegen = () => {
    const d = dGanz;
    if (!d) return;
    if (d.ausgabe.art === 'LISTE' || extras) { toast('Die Gruppenauswahl gibt es nicht bei einer Liste oder mit Diagramm-Extras.', 5000); return; }
    if (d.auswahl) { setWahl(ABLAUF_AUSWAHL); return; }
    if (d.gruppierung.art === 'KEINE' && !(d.zweige ?? []).some((z) => z.gruppierung.art !== 'KEINE')) {
      toast('Ohne Gruppierung gibt es nichts auszuwählen – erst gruppieren (Datum oder Merkmal).', 5000);
      return;
    }
    aendernGanz({ ...d, auswahl: { bedingungen: [{ kennzahl: d.kennzahlen[0].id, op: '>', wert: 0 }], rang: null } });
    setWahl(ABLAUF_AUSWAHL);
  };
  /** „Schritt“: nur, was an dieser Stelle Sinn ergibt – Verknüpfungen über den Datenbaum (keine freien Joins) */
  const plus = (art: PlusArt) => {
    if (!d) return;
    if (art === 'ZWEIG') { zweigAnlegen(); return; }
    if (art === 'AUSWAHL') { auswahlAnlegen(); return; }
    if (art === 'ERGEBNIS') {
      const d = dGanz!;
      if (d.ausgabe.art === 'LISTE') { toast('Eine Liste gibt es nur als einziges Ergebnis – erst eine andere Darstellung wählen.', 5000); return; }
      if (extras) { toast('Mit Diagramm-Extras gibt es nur ein Ergebnis.', 5000); return; }
      const weitere = d.ergebnisse ?? [];
      if (weitere.length + 1 >= MAX_ERGEBNISSE) { toast(`Höchstens ${MAX_ERGEBNISSE} Ergebnisse.`); return; }
      const id = `e${Math.max(1, ...weitere.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;
      aendernGanz({ ...d, ergebnisse: [...weitere, { art: 'KACHEL', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [], id, name: `Ergebnis ${weitere.length + 2}` }] });
      setErgWahl(id); setWahl(ergebnisKnoten(id));
      return;
    }
    if (art === 'GEHOERT' || art === 'HAT') {
      setWahl(ABLAUF_START);
      toast(art === 'GEHOERT' ? 'Rechts im Datenbaum eine Verknüpfung (🔗) aufklappen und ein Feld anklicken.' : 'Rechts im Datenbaum unter „hat viele“ einen Wert oder „Nur mit Einträgen“ anlegen.', 5000);
      return;
    }
    if (art === 'GRUPPE') {
      setWahl(ABLAUF_GRUPPE);
      if (d.gruppierung.art === 'KEINE') toast('Ein Datum oder Merkmal auf „Gruppen“ ziehen – oder im Start-Knoten anklicken.', 5000); else popSpaeter('g');
      return;
    }
    if (art === 'FILTER') {
      if (!felder.length) return;
      aendern({ ...d, filter: [...d.filter, { feld: felder[0].ref, op: '=', wert: '' }] });
      setWahl(ABLAUF_FILTER); popSpaeter(`f-${d.filter.length}`);
      return;
    }
    if (art === 'WERT') {
      if (d.kennzahlen.length >= 12) { toast('Höchstens 12 Kennzahlen.'); return; }
      const id = naechsteId('k', d.kennzahlen);
      aendern({ ...d, kennzahlen: [...d.kennzahlen, { id, name: `Anzahl ${d.kennzahlen.length + 1}`, funktion: 'ANZAHL', feld: null, filter: [], einheit: '', stellen: 0 }] });
      setWahl(wertKnoten(id)); popSpaeter(id);
      return;
    }
    if (d.berechnet.length >= 12) { toast('Höchstens 12 Berechnungen.'); return; }
    const id = naechsteId('b', d.berechnet);
    aendern({ ...d, berechnet: [...d.berechnet, { id, name: `Berechnung ${d.berechnet.length + 1}`, formel: [...d.kennzahlen, ...d.berechnet].map((x) => x.id).slice(0, 2).join(' / '), einheit: '', stellen: 1 }] });
    setWahl(wertKnoten(id)); popSpaeter(`b-${id}`);
  };

  /** Knoten entfernen (✕ am gewählten Knoten, Entf/Rücktaste): das, wofür er steht, aus der Definition nehmen */
  const knotenEntfernbarFn = (k: AblaufKnoten) => !!dGanz && knotenEntfernbar(dGanz as AblaufDefinition, k);
  const knotenWeg = (k: AblaufKnoten) => {
    const d = dGanz;
    if (!d || !knotenEntfernbar(d as AblaufDefinition, k)) return;
    const r = knotenEntfernen(d as AblaufDefinition, k) as unknown as Definition;
    aendernGanz(r.gruppierung.art !== d.gruppierung.art ? darstellungSetzen(r, 'KACHEL') : r);
    if (k.art === 'FILTER' && k.zweig) setZweigWahl(null);
    // eine aufgeklappte Verknüpfung (auch tiefere) zuklappen, sonst bliebe sie als leerer Knoten stehen
    if (k.art === 'PFAD' && k.bezug) setOffen((o) => new Set([...o].filter((x) => x !== k.bezug && !x.startsWith(`${k.bezug}.`))));
    if (k.art === 'ERGEBNIS') setErgWahl(null);
    setWahl(null); setPop(null);
  };

  // ---- L2: Feldhaken und gezogene Verbindungen
  const feldHaken = (f: KnotenFeld, an: boolean) => {
    if (!d) return;
    if (an) { ablegen({ feld: { ref: f.ref, typ: f.typ, text: f.text } }); return; }
    // Haken weg: das Feld aus allen Zweigen nehmen
    const dg = dGanz!;
    if (d.ausgabe.art === 'LISTE') {
      // Liste: nur aus Spalten, Sortierung und Filtern nehmen – Werte und Gruppe bleiben für einen Wechsel zurück unverändert
      aendern({ ...d, filter: d.filter.filter((x) => x.feld !== f.ref), ausgabe: { ...d.ausgabe, spalten: (d.ausgabe.spalten ?? []).filter((r) => r !== f.ref), sortierung: d.ausgabe.sortierung?.feld === f.ref ? null : d.ausgabe.sortierung } });
      return;
    }
    const r = feldEntfernen(dg as AblaufDefinition, f.ref) as unknown as Definition;
    aendernGanz(r.gruppierung.art !== dg.gruppierung.art ? darstellungSetzen(r, 'KACHEL') : r);
  };
  const verbinden = (von: AblaufKnoten, nach: AblaufKnoten) => {
    // im Zweig des Ziels arbeiten (#704, Z1)
    const zid = nach.zweig ?? null;
    const d = sichtIn(zid);
    const dg = dGanz;
    if (!d || !dg) return;
    if (nach.art === 'FILTER' || nach.art === 'GRUPPE' || nach.art === 'WERT') setZweigWahl(zid);
    // Stufe E1 (#704): Wert einem Ergebnis zuordnen
    if ((von.art === 'WERT' || von.art === 'BERECHNET') && nach.art === 'ERGEBNIS' && von.bezug) {
      const a = nach.bezug ? dg.ergebnisse?.find((x) => x.id === nach.bezug) : dg.ausgabe;
      if (!a) return;
      if (!a.reihen.length || a.reihen.includes(von.bezug)) { toast(`„${nach.titel}“ zeigt „${von.titel}“ schon.`); return; }
      const ids = [...dg.kennzahlen, ...dg.berechnet, ...(dg.zweige ?? []).flatMap((x) => x.kennzahlen)].map((x) => x.id);
      const neu = [...a.reihen, von.bezug];
      const reihen = neu.length >= ids.length ? [] : ids.filter((x) => neu.includes(x));
      aendernGanz(nach.bezug ? { ...dg, ergebnisse: dg.ergebnisse!.map((x) => (x.id === nach.bezug ? { ...x, reihen } : x)) } : { ...dg, ausgabe: { ...dg.ausgabe, reihen } });
      setWahl(nach.id); setErgWahl(nach.bezug ?? null);
      return;
    }
    const ziel = verbindungsZiel(nach.art);
    if (von.art === 'HAT') {
      const kind = kindVon(von.bezug);
      if (!kind) return;
      if (ziel === 'FILTER') { hatFilter(kind, zid); setWahl(nach.id); return; }
      setAuswahl({
        titel: `Neuer Wert aus „${kind.name}“`, text: 'Je Zeile der Datenquelle zusammengefasst – so wird nichts doppelt gezählt.',
        eintraege: [{ key: '', text: 'Anzahl Einträge', icon: 'sum', los: () => wertAusKind(kind, null, zid) },
          ...kind.felder.filter((f) => f.typ === 'ZAHL').map((f) => ({ key: f.name, text: `Summe ${f.text}`, icon: TYP_ICON[f.typ], los: () => wertAusKind(kind, f, zid) }))],
      });
      return;
    }
    const liste = felderJe[von.id] ?? [];
    const k = nach.art === 'WERT' ? d.kennzahlen.find((x) => x.id === nach.bezug) : undefined;
    if (k?.ueber) { toast('Dieser Wert kommt aus einer Tabelle „hat viele“ – sein Feld wählst du in der Pille.'); return; }
    const setzen = (f: KnotenFeld) => {
      if (ziel === 'SPALTE') { spalteDazu(f.ref); setWahl(nach.id); return; }
      if (ziel === 'GRUPPE' || ziel === 'FILTER') {
        // wie ablegen, aber im Zweig des Ziels
        const x = feldAblegen(d, { ref: f.ref, typ: f.typ, text: f.text }, ziel);
        if (typeof x === 'string') { toast(x); return; }
        const neu = !zid && ziel === 'GRUPPE' && (x.gruppierung.art !== d.gruppierung.art || x.gruppierung.feld !== d.gruppierung.feld) ? darstellungSetzen(x, darstellungVorschlag(x)) : x;
        aendernIn(zid, neu);
        setWahl(nach.id);
        if (ziel === 'FILTER') popSpaeter(`f-${d.filter.length}`);
        return;
      }
      if (!k) return;
      const braucht = ['SUMME', 'MITTEL', 'MIN', 'MAX'].includes(k.funktion);
      const funktion = k.funktion === 'VERBLEIB' ? (f.typ === 'DATUM' ? 'VERBLEIB' : 'EINDEUTIG') : braucht && f.typ !== 'ZAHL' ? 'EINDEUTIG' : k.funktion === 'ANZAHL' ? (f.typ === 'ZAHL' ? 'SUMME' : 'EINDEUTIG') : k.funktion;
      aendernIn(zid, { ...d, kennzahlen: d.kennzahlen.map((x) => (x.id === k.id ? { ...x, feld: f.ref, funktion } : x)) });
      setWahl(nach.id); popSpaeter(k.id);
    };
    const passend = ziel === 'WERT' && k?.funktion === 'VERBLEIB' ? liste.filter((f) => f.typ === 'DATUM') : liste;
    setAuswahl({
      titel: `Feld aus „${von.titel}“ für ${ziel === 'GRUPPE' ? 'die Gruppe' : ziel === 'FILTER' ? 'einen neuen Filter' : ziel === 'SPALTE' ? 'eine Spalte der Liste' : `„${nach.titel}“`}`,
      eintraege: passend.map((f) => ({ key: f.ref, text: f.text, icon: TYP_ICON[f.typ], los: () => setzen(f) })),
    });
  };
  /** ins Leere gezogen: verknüpfte Tabellen dieser Tabelle (nur bekannte Beziehungen, gesperrte mit Grund) */
  const weiter = (von: AblaufKnoten) => {
    if (!d || !q) return;
    if (von.art === 'HAT') { toast('Aus einer Tabelle „hat viele“ geht es nicht weiter – Werte daraus werden je Zeile zusammengefasst.', 6000); return; }
    const pfad = von.art === 'PFAD' ? von.bezug ?? '' : '';
    const tiefe = pfad ? pfad.split('.').length : 0;
    if (tiefe >= MAX_EBENEN) { toast(`Höchstens ${MAX_EBENEN} Verknüpfungen hintereinander.`); return; }
    const q2 = quelleAmPfad(quellen, q, pfad);
    if (!q2) return;
    const zu = (p: string) => () => { setOffen((o) => new Set([...o, p])); setWahl(pfadKnoten(p)); };
    const eintraege = [
      ...q2.verknuepfungen.map((v) => { const p = pfad ? `${pfad}.${v.feld}` : v.feld; return { key: p, text: `gehört zu ${verknuepfungText(q2, v)}`, icon: 'chain-link', los: zu(p) }; }),
      ...(q2.gesperrt ?? []).filter((g) => g.art === 'EINS' && g.grund).map((g) => ({ key: `x:${g.tabelle}.${g.feld}`, text: `gehört zu ${g.name}`, icon: 'locked', grund: g.grund, los: () => undefined })),
      ...(von.art === 'START' ? (q.kinder ?? []).map((k) => ({ key: `h:${k.tabelle}.${k.feld}`, text: `hat viele ${k.name} (Anzahl Einträge)`, icon: 'list', los: () => { wertAusKind(k, null); setWahl(hatKnoten(`${k.tabelle}.${k.feld}`)); } })) : []),
      ...(von.art === 'START' ? (q.gesperrt ?? []).filter((g) => g.art === 'VIELE' && g.grund).map((g) => ({ key: `y:${g.tabelle}.${g.feld}`, text: `hat viele ${g.name}`, icon: 'locked', grund: g.grund, los: () => undefined })) : []),
    ];
    setAuswahl({ titel: `Weiter von „${von.titel}“`, text: eintraege.length ? 'Nur Tabellen mit einer bekannten Beziehung – so entstehen keine falschen Verknüpfungen.' : 'Zu dieser Tabelle gibt es keine weiteren Beziehungen.', eintraege });
  };

  // Teile des Designers: im Formular drei Spalten, in der Ablauf-Ansicht (#704) neben der Leinwand je nach gewähltem Knoten
  const datenTeil = (
        <Section title="Daten" className="portal-ew__spalte portal-aw__daten">
          {quellen.length > 0 && (
            <Select style={{ width: '100%' }} accessibleName="Datenquelle" disabled={!darfEw}
                    onChange={(e) => { const t = (e.detail.selectedOption as HTMLElement).dataset.t!; const q2 = quellen.find((x) => x.tabelle === t); if (q2) { aendernGanz(haeufigeFragen(q2)[0].definition); setZweigWahl(null); if (extras && !edId) setExtras(null); } }}>
              {!d && <Option data-t="" selected>– nur Reihen –</Option>}
              {quellen.map((x) => <Option key={x.tabelle} data-t={x.tabelle} selected={x.tabelle === d?.quelle}>{x.name}</Option>)}
            </Select>
          )}
          {darfEw && <Datenmodelle quelle={d?.quelle ?? null} offen={offenAlle} darfSichern={darfEw} onWaehlen={modellWaehlen} />}
          {q?.beschreibung && <Text className="portal-muted portal-small">{q.beschreibung}</Text>}
          {(q?.personenbezogen || q?.verknuepfungen.some((v) => v.personenbezogen)) && (
            <Text className="portal-muted portal-small">Personenbezogen: nur Gruppen mit mindestens 3 Personen, nie einzelne Zeilen{darfEinzeln ? ' – außer mit „Einzelwerte zeigen“' : ''}.</Text>
          )}
          {d && darfEinzeln && (q?.personenbezogen || q?.verknuepfungen.some((v) => v.personenbezogen)) && (
            <CheckBox text="Einzelwerte zeigen (ohne Mindestgruppe)" checked={!!d.einzeln} disabled={!darfEw}
                      title="Nur wer das Recht „Einzelwerte sehen“ hat, sieht Einzelwerte – für alle anderen gilt weiter die Mindestgruppe."
                      onChange={(e) => aendern({ ...d, einzeln: e.target.checked || undefined })} />
          )}
          {d && (
            <>
              <Text className="portal-muted portal-small">Anklicken legt das Feld auf die passende Ablage, Ziehen auf eine bestimmte.</Text>
              <div className="portal-aw__felder" role="list" aria-label="Felder der Quelle">
                <button type="button" role="listitem" className="portal-aw__feld portal-aw__feld--wert" draggable onDragStart={ziehen({ feld: null })} onClick={() => ablegen({ feld: null })}>
                  <span className="portal-aw__feld-icon" aria-hidden="true">Σ</span>Anzahl
                </button>
                {felder.filter((f) => !f.ref.includes('.')).map(feldKnopf)}
              </div>
              {q && <Datenbaum quellen={quellen} start={q} offen={offenAlle} onUmschalten={umschalten} feld={feldKnopf} felder={felder}
                                 onWert={darfEw && !extras ? wertAusKind : undefined} onHat={darfEw ? hatFilter : undefined} />}
            </>
          )}
          {mitReihen && reihen.length > 0 && (
            <details className="portal-aw__weitere" open={!!extras?.reihen.length}>
              <summary className="portal-ew__untertitel">Weitere Quelle dazunehmen</summary>
              <Text className="portal-muted portal-small">Zeitreihen der Vereinsübersicht und gesicherter Auswertungen – verbunden über die Zeitachse.</Text>
              {bereiche.map((b) => (
                <div key={b}>
                  <div className="portal-muted portal-small portal-aw__bereich">{b}</div>
                  <div className="portal-aw__felder">
                    {reihen.filter((r) => r.bereich === b && !(ewId && r.id.startsWith(`EW:${ewId}:`))).map((r) => (
                      <button key={r.id} type="button" className="portal-aw__feld portal-aw__feld--reihe" draggable onDragStart={ziehen({ reihe: r.id })} onClick={() => reiheDazu(r.id)}>
                        <span className="portal-aw__feld-icon" aria-hidden="true">+</span>{r.name}{r.einheit ? ` (${r.einheit})` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </details>
          )}
        </Section>
  );
  const fragenTeil = (
    <>
          {fragen.length > 0 && (
            <div className="portal-aw__fragen" aria-label="Häufige Fragen">
              <span className="portal-muted portal-small">Häufige Fragen:</span>
              {fragen.map((f) => (
                <Button key={f.titel} design="Transparent" className="portal-aw__frage" onClick={() => {
                  aendernGanz(f.definition); setZweigWahl(null);
                  if (!name.trim()) setName(f.titel.replace(/\?$/, ''));
                  if (extras && !edId) setExtras(null);
                }}>{f.titel}</Button>
              ))}
            </div>
          )}
    </>
  );
  const ablagenTeil = (
    <>
            {dGanz && !extras && dGanz.ausgabe.art !== 'LISTE' && (
              <ZweigLeiste d={dGanz} gewaehlt={zW} darf={darfEw} onAnlegen={zweigAnlegen} onAendern={aendernGanz}
                           onWahl={(id) => { setZweigWahl(id); setPop(null); if (ansicht === 'ABLAUF') setWahl(filterKnoten(id)); }} />
            )}
            {dGanz && !extras && dGanz.ausgabe.art !== 'LISTE' && darfEw && (dGanz.auswahl || dGanz.gruppierung.art !== 'KEINE') && (
              <AuswahlLeiste d={dGanz} onAendern={aendernGanz} />
            )}
            {d && (
              <Ablage titel="Gruppen" leer="Datum oder Merkmal hierher – ohne Gruppe entsteht eine Kachel" onDrop={(z) => ablegen(z, 'GRUPPE')}>
                {d.gruppierung.art !== 'KEINE' && (
                  <Pille id="aw-gruppe" art="gruppe" titel="Gruppierung" offen={pop === 'g'} onOeffnen={() => setPop('g')} onSchliessen={() => setPop(null)}
                         text={d.gruppierung.art === 'ZEIT' ? `je ${EINHEIT_TEXT[d.gruppierung.einheit]}${d.gruppierung.feld ? ` · ${kurz(feldText(d.gruppierung.feld), 18)}` : ''}`
                           : d.gruppierung.feld2 ? `${kurz(feldText(d.gruppierung.feld), 16)} × ${kurz(feldText(d.gruppierung.feld2), 16)}` : feldText(d.gruppierung.feld)}
                         onWeg={extras ? undefined : () => { const x = { ...d, gruppierung: { ...d.gruppierung, art: 'KEINE' as const, feld: null, feld2: null } }; aendern(zW ? x : darstellungSetzen(x, 'KACHEL')); }}>
                    {d.gruppierung.art === 'ZEIT' ? (
                      <>
                        <Label>Raster</Label>
                        <SegmentedButton accessibleName="Raster" onSelectionChange={(e) => aendern({ ...d, gruppierung: { ...d.gruppierung, einheit: (e.detail.selectedItems[0] as HTMLElement).dataset.e as 'MONAT' } })}>
                          {(['MONAT', 'QUARTAL', 'JAHR'] as const).map((x) => <SegmentedButtonItem key={x} data-e={x} selected={d.gruppierung.einheit === x}>{EINHEIT_TEXT[x]}</SegmentedButtonItem>)}
                        </SegmentedButton>
                        {d.zeitraum.art !== 'STICHTAG' && <>
                          <Label>Datumsfeld</Label>
                          <FeldWahl felder={felder.filter((f) => f.typ === 'DATUM')} wert={d.gruppierung.feld} leer="Datumsfeld des Zeitraums" onWahl={(ref) => aendern({ ...d, gruppierung: { ...d.gruppierung, feld: ref } })} />
                        </>}
                      </>
                    ) : (
                      <>
                        <Label>Gruppieren nach</Label>
                        <FeldWahl felder={felder} wert={d.gruppierung.feld} leer="Feld wählen" onWahl={(ref) => aendern({ ...d, gruppierung: { ...d.gruppierung, feld: ref } })} />
                        {/* zweites Feld (Hallenauswertung 2026-12): Gruppen = Paare, Darstellung als Heatmap (Zeilen × Spalten) */}
                        <Label>und nach (Spalten der Heatmap)</Label>
                        <FeldWahl felder={felder} wert={d.gruppierung.feld2} leer="kein zweites Feld"
                                  onWahl={(ref) => {
                                    const x = { ...d, gruppierung: { ...d.gruppierung, feld2: ref } };
                                    aendern(zW ? x : { ...x, ausgabe: ref ? { ...x.ausgabe, art: 'TABELLE' as const, heatmap: true } : { ...x.ausgabe, heatmap: false } });
                                  }} />
                      </>
                    )}
                  </Pille>
                )}
              </Ablage>
            )}
            <Ablage titel="Werte" leer="Kennzahl hierher" onDrop={(z) => ablegen(z, 'WERT')}
                    aktion={d && !zW && <Button design="Transparent" icon="add" disabled={d.berechnet.length >= 12} onClick={() => {
                      const id = naechsteId('b', d.berechnet);
                      aendern({ ...d, berechnet: [...d.berechnet, { id, name: `Berechnung ${d.berechnet.length + 1}`, formel: spalten.map((s) => s.id).slice(0, 2).join(' / '), einheit: '', stellen: 1 }] });
                      setPop(`b-${id}`);
                    }}>Berechnung</Button>}>
              {d?.kennzahlen.map((k, i) => {
                const s = stilVon(d, extras, k.id, i);
                const setK = (p: Partial<typeof k>) => aendern({ ...d, kennzahlen: d.kennzahlen.map((x) => (x.id === k.id ? { ...x, ...p } : x)) });
                const typen: Feld['typ'][] | undefined = ['SUMME', 'MITTEL', 'MIN', 'MAX'].includes(k.funktion) ? ['ZAHL'] : undefined;
                return (
                  <Pille key={k.id} id={`aw-${k.id}`} art="wert" farbe={extras || dS?.ausgabe.art === 'DIAGRAMM' ? s.farbe : undefined} titel="Kennzahl"
                         text={`${k.name}${k.filter.length ? ' ⧩' : ''}`} offen={pop === k.id} onOeffnen={() => setPop(k.id)} onSchliessen={() => setPop(null)}
                         onWeg={d.kennzahlen.length > 1 ? () => aendern(kennzahlEntfernen(d, k.id)) : undefined}>
                    <Label>Name</Label><Input value={k.name} maxlength={80} onInput={(e) => setK({ name: e.target.value })} />
                    {k.ueber ? (
                      <>
                        <Label>Je Zeile von „{q?.name}“ aus „{kindVon(k.ueber)?.name ?? k.ueber}“</Label>
                        <div className="portal-ew__zeile">
                          <Select style={{ width: '10rem' }} accessibleName="Berechnung je Zeile" onChange={(e) => setK({ innen: (e.detail.selectedOption as HTMLElement).dataset.f as Funktion })}>
                            {(['ANZAHL', 'SUMME', 'MITTEL', 'MIN', 'MAX'] as Funktion[]).map((f) => <Option key={f} data-f={f} selected={f === (k.innen ?? 'ANZAHL')}>{FUNKTION_TEXT[f]}</Option>)}
                          </Select>
                          <FeldWahl felder={kindFelder(kindVon(k.ueber))} wert={k.feld} leer={(k.innen ?? 'ANZAHL') === 'ANZAHL' ? 'Einträge' : 'Feld wählen'} breite="12rem"
                                    typen={(k.innen ?? 'ANZAHL') === 'ANZAHL' ? undefined : ['ZAHL']} onWahl={(ref) => setK({ feld: ref })} />
                        </div>
                        <Label>Zusammengefasst über die Gruppe</Label>
                        <Select style={{ width: '16rem' }} accessibleName="Zusammenfassung" onChange={(e) => setK({ funktion: (e.detail.selectedOption as HTMLElement).dataset.f as Funktion })}>
                          {([['SUMME', 'Summe'], ['MITTEL', 'Durchschnitt je Zeile'], ['MIN', 'Minimum'], ['MAX', 'Maximum'], ['ANZAHL', 'Anzahl Zeilen mit Wert']] as [Funktion, string][])
                            .map(([f, t]) => <Option key={f} data-f={f} selected={f === k.funktion}>{t}</Option>)}
                        </Select>
                        <Text className="portal-muted portal-small">Der Zeitraum der Auswertung gilt auch für diese Einträge (sofern sie ein Datum haben).</Text>
                      </>
                    ) : (
                      <>
                        <Label>Berechnung</Label>
                        <div className="portal-ew__zeile">
                          <Select style={{ width: '10rem' }} accessibleName="Berechnung" onChange={(e) => {
                            const f = (e.detail.selectedOption as HTMLElement).dataset.f as Funktion;
                            // Verbleib: Ende vorschlagen (Bis-Feld der Quelle), 1 Jahr, Prozent
                            setK(f === 'VERBLEIB' ? { funktion: f, feld: k.feld && felder.find((x) => x.ref === k.feld)?.typ === 'DATUM' ? k.feld : q?.bisfeld ?? null, jahre: k.jahre ?? 1, einheit: '%', stellen: 0 }
                              : { funktion: f, jahre: undefined });
                          }}>
                            {(Object.keys(FUNKTION_TEXT) as Funktion[]).map((f) => <Option key={f} data-f={f} selected={f === k.funktion}>{FUNKTION_TEXT[f]}</Option>)}
                          </Select>
                          <FeldWahl felder={felder} wert={k.feld} leer={k.funktion === 'ANZAHL' ? 'alle Zeilen' : k.funktion === 'VERBLEIB' ? 'Ende wählen' : 'Feld wählen'} breite="12rem"
                                    typen={k.funktion === 'VERBLEIB' ? ['DATUM'] : typen} onWahl={(ref) => setK({ feld: ref })} />
                        </div>
                        {k.funktion === 'VERBLEIB' && (
                          <>
                            <div className="portal-ew__zeile">
                              <Label>Noch dabei nach</Label>
                              <Input style={{ width: '4.5rem' }} type="Number" value={String(k.jahre ?? 1)} accessibleName="Jahre"
                                     onInput={(e) => setK({ jahre: Math.max(0, Math.min(30, Math.round(Number(e.target.value) || 0))) })} />
                              <Label>Jahren</Label>
                            </div>
                            <Text className="portal-muted portal-small">Anteil eines Jahrgangs (Gruppierung nach Zeit = Beginn, z. B. Eintritt), dessen Ende leer ist oder
                              nach dem Jahrestag liegt. Jahrgänge, die den Jahrestag noch nicht erreicht haben, zählen nicht mit. Die Filter unten gelten nur für
                              „noch dabei“ (z. B. Mitglied geworden).</Text>
                          </>
                        )}
                      </>
                    )}
                    <div className="portal-ew__zeile">
                      <Input style={{ width: '6rem' }} value={k.einheit} placeholder="Einheit" maxlength={12} accessibleName="Einheit" onInput={(e) => setK({ einheit: e.target.value })} />
                      <Input style={{ width: '4.5rem' }} type="Number" value={String(k.stellen)} accessibleName="Nachkommastellen" title="Nachkommastellen"
                             onInput={(e) => setK({ stellen: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })} />
                    </div>
                    <Label>Nur für diese Kennzahl filtern</Label>
                    <FilterListe felder={k.ueber ? kindFelder(kindVon(k.ueber)) : felder} liste={k.filter} onAendern={(l) => setK({ filter: l })} />
                    {extras && <><Label>Im Diagramm</Label><StilWahl s={s} onAendern={(p) => exAendern({ ...extras, stil: { ...extras.stil, [k.id]: { ...s, ...p } } })} /></>}
                    {!extras && dS && dS.ausgabe.art === 'DIAGRAMM' && dS.ausgabe.diagramm === 'KOMBI' && (
                      <CheckBox text="als Linie (rechte Achse)" checked={dS.ausgabe.linien.includes(k.id)}
                                onChange={(e) => aendernS({ ...dS, ausgabe: { ...dS.ausgabe, linien: e.target.checked ? [...dS.ausgabe.linien, k.id] : dS.ausgabe.linien.filter((x) => x !== k.id) } })} />
                    )}
                    {!extras && dS && dS.ausgabe.art === 'KACHEL' && <AmpelWahl d={dS} id={k.id} onAendern={aendernS} />}
                  </Pille>
                );
              })}
              {d?.berechnet.map((b, i) => {
                const s = stilVon(d, extras, b.id, d.kennzahlen.length + i);
                const setB = (p: Partial<typeof b>) => aendern({ ...d, berechnet: d.berechnet.map((x) => (x.id === b.id ? { ...x, ...p } : x)) });
                const einfuegen = (t: string) => setB({ formel: `${b.formel}${b.formel && !/[(\s;]$/.test(b.formel) ? ' ' : ''}${t}` });
                return (
                  <Pille key={b.id} id={`aw-${b.id}`} art="wert" farbe={extras || dS?.ausgabe.art === 'DIAGRAMM' ? s.farbe : undefined} titel="Berechnung (Formel)"
                         text={`ƒ ${b.name}`} offen={pop === `b-${b.id}`} onOeffnen={() => setPop(`b-${b.id}`)} onSchliessen={() => setPop(null)}
                         onWeg={() => aendern(kennzahlEntfernen(d, b.id))}>
                    <Label>Name</Label><Input value={b.name} maxlength={80} onInput={(e) => setB({ name: e.target.value })} />
                    <Label>Formel</Label><Input value={b.formel} placeholder="z. B. RUNDEN(k1 / k2 * 100; 1)" onInput={(e) => setB({ formel: e.target.value })} />
                    <div className="portal-aw__bausteine" aria-label="Bausteine einfügen">
                      {spalten.filter((x) => x.id !== b.id).map((x) => <button key={x.id} type="button" title={x.name} onClick={() => einfuegen(x.id)}>{x.id} {kurz(x.name, 14)}</button>)}
                      {FORMEL_FUNKTIONEN.map((f) => <button key={f} type="button" onClick={() => einfuegen(f)}>{f}</button>)}
                      {['+', '-', '*', '/', ';', ')'].map((f) => <button key={f} type="button" onClick={() => einfuegen(f)}>{f}</button>)}
                    </div>
                    <div className="portal-ew__zeile">
                      <Input style={{ width: '6rem' }} value={b.einheit} placeholder="Einheit" maxlength={12} accessibleName="Einheit" onInput={(e) => setB({ einheit: e.target.value })} />
                      <Input style={{ width: '4.5rem' }} type="Number" value={String(b.stellen)} accessibleName="Nachkommastellen" onInput={(e) => setB({ stellen: Math.max(0, Math.min(4, Number(e.target.value) || 0)) })} />
                    </div>
                    <Text className="portal-muted portal-small">VORJAHR(x) = Vorjahreswert, KUMULIERT(x) = laufende Summe, ANTEIL(x) = Anteil in %. Argumente mit „;“ trennen.</Text>
                    {extras && <StilWahl s={s} onAendern={(p) => exAendern({ ...extras, stil: { ...extras.stil, [b.id]: { ...s, ...p } } })} />}
                  </Pille>
                );
              })}
              {extras?.reihen.map((r, i) => {
                const info = reihen.find((x) => x.id === r.id);
                const setR = (p: Partial<BkReihe>) => exAendern({ ...extras, reihen: extras.reihen.map((x, j) => (j === i ? { ...x, ...p } : x)) });
                return (
                  <Pille key={r.id} id={`aw-r${i}`} art="reihe" farbe={r.farbe} titel={info?.bereich ?? 'Reihe'} text={r.name || info?.name || r.id}
                         offen={pop === `r-${i}`} onOeffnen={() => setPop(`r-${i}`)} onSchliessen={() => setPop(null)}
                         onWeg={() => exAendern({ ...extras, reihen: extras.reihen.filter((_x, j) => j !== i) })}>
                    <Label>Name im Diagramm</Label><Input value={r.name ?? ''} placeholder={info?.name ?? r.id} maxlength={80} onInput={(e) => setR({ name: e.target.value })} />
                    <StilWahl s={{ typ: r.typ, achse: r.achse, farbe: r.farbe, an: r.an }} onAendern={setR} />
                  </Pille>
                );
              })}
            </Ablage>
            {d && (
              <Ablage titel="Filter" leer="Feld hierher, um einzuschränken" onDrop={(z) => ablegen(z, 'FILTER')}
                      aktion={<Button design="Transparent" icon="add" disabled={!felder.length} onClick={() => { aendern({ ...d, filter: [...d.filter, { feld: felder[0].ref, op: '=', wert: '' }] }); setPop(`f-${d.filter.length}`); }}>Filter</Button>}>
                {d.filter.map((f, i) => (
                  <Pille key={i} id={`aw-f${i}`} art="filter" titel="Filter" offen={pop === `f-${i}`} onOeffnen={() => setPop(`f-${i}`)} onSchliessen={() => setPop(null)}
                         text={f.op === 'HAT' || f.op === 'HAT_NICHT' ? `${OPERATOR_TEXT[f.op]} ${kindVon(f.feld)?.name ?? f.feld}${f.bedingungen?.length ? ' ⧩' : ''}` : filterText(f, feldText(f.feld))}
                         onWeg={() => aendern({ ...d, filter: d.filter.filter((_x, j) => j !== i) })}>
                    {f.op === 'HAT' || f.op === 'HAT_NICHT' ? (
                      <>
                        <Select style={{ width: '16rem' }} accessibleName="Bedingung" onChange={(e) => aendern({ ...d, filter: d.filter.map((x, j) => (j === i ? { ...x, op: (e.detail.selectedOption as HTMLElement).dataset.op as Filter['op'] } : x)) })}>
                          <Option data-op="HAT" selected={f.op === 'HAT'}>hat Einträge in „{kindVon(f.feld)?.name}“</Option>
                          <Option data-op="HAT_NICHT" selected={f.op === 'HAT_NICHT'}>hat keine Einträge in „{kindVon(f.feld)?.name}“</Option>
                        </Select>
                        <Label>Nur Einträge, für die gilt</Label>
                        <FilterListe felder={kindFelder(kindVon(f.feld))} liste={f.bedingungen ?? []}
                                     onAendern={(l) => aendern({ ...d, filter: d.filter.map((x, j) => (j === i ? { ...x, bedingungen: l } : x)) })} />
                        <Text className="portal-muted portal-small">Der Zeitraum der Auswertung gilt auch für diese Einträge (sofern sie ein Datum haben).</Text>
                      </>
                    ) : (
                      <FilterListe felder={felder} liste={[f]} onAendern={(l) => aendern({ ...d, filter: l.length ? d.filter.map((x, j) => (j === i ? l[0] : x)) : d.filter.filter((_x, j) => j !== i) })} />
                    )}
                  </Pille>
                ))}
              </Ablage>
            )}
    </>
  );
  const vorschauTeil = (
            <div className="portal-ew__vorschau" ref={vRef}>
              {vFehler && <MessageStrip design="Critical" hideCloseButton>{vFehler}</MessageStrip>}
              {ergW && ewW && <Text className="portal-muted portal-small">{`Vorschau: ${ewW.name}`}</Text>}
              {ewV?.ergebnis.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton className="portal-ew__hinweis">{h}</MessageStrip>)}
              {bkV?.diagramm.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton className="portal-ew__hinweis">{h}</MessageStrip>)}
              {ewS && dS && !mitExtras && dS.ausgabe.art === 'KACHEL' && <div className="portal-ew__kacheln">{ewS.kacheln.map((k) => <KpiTile key={k.key} kpi={k} />)}</div>}
              {ewDiagramm && dS && !mitExtras && dS.ausgabe.art === 'DIAGRAMM' && <FolienDiagramm d={ewDiagramm} breite={breite} hoehe={hoehe} />}
              {bkV && bkV.diagramm.serien.length > 0 && <FolienDiagramm d={bkV.diagramm} breite={breite} hoehe={hoehe} />}
              {hmZeigen && ewS?.heatmap && (
                <Heatmap titel={`${ewS.heatmap.kennzahl} je ${ewS.tabelle.kopf[0] ?? 'Gruppe'}`} zeilen={ewS.heatmap.zeilen} spalten={ewS.heatmap.spalten} werte={ewS.heatmap.werte}
                         min={Math.min(0, ewS.heatmap.min)} max={ewS.heatmap.max}
                         text={(v) => `${v.toLocaleString('de-DE', { maximumFractionDigits: ewS.heatmap!.stellen })}${ewS.heatmap!.einheit ? ` ${ewS.heatmap!.einheit}` : ''}`} />
              )}
              {((ewS && dS && !mitExtras && !hmZeigen && (dS.ausgabe.art === 'TABELLE' || dS.ausgabe.art === 'LISTE')) || (tabelle && (ewS || bkV))) && (
                <WerteTabelle t={bkV ? bkV.tabelle : ewS!.tabelle} />
              )}
              {ewV && <Text className="portal-muted portal-small">{ewV.ergebnis.zeitraumText}</Text>}
              <div className="portal-ew__zeile">
                {(bkV || (ewS && dS?.ausgabe.art === 'DIAGRAMM') || hmZeigen) && (
                  <Button design="Transparent" icon="table-view" onClick={() => setTabelle(!tabelle)}>{tabelle ? 'Tabelle ausblenden' : 'Werte als Tabelle'}</Button>
                )}
                {/* Export (BI B2): Werte der Vorschau als CSV für Excel */}
                {(bkV || ewV) && (
                  <Button design="Transparent" icon="excel-attachment" onClick={() => { const t = bkV ? bkV.tabelle : ewS!.tabelle; csvHerunterladen(`${name.trim() || 'Auswertung'} ${jahr}`, [t.kopf, ...t.zeilen]); }}>Als Excel (CSV)</Button>
                )}
              </div>
            </div>
  );
  const darstellungTeil = (
        <Section title="Darstellung" className="portal-ew__spalte portal-aw__darstellung">
          {d && !extras && d.ausgabe.art !== 'LISTE' && (
            <ErgebnisLeiste d={dGanz!} gewaehlt={ergW} onAendern={aendernGanz}
                            onWahl={(id) => { setErgWahl(id); if (ansicht === 'ABLAUF') setWahl(id ? ergebnisKnoten(id) : ABLAUF_ERGEBNIS); }} />
          )}
          {d && (
            <div className="portal-aw__arten" role="radiogroup" aria-label="Darstellung">
              {DARSTELLUNG.map((x) => {
                const gesperrt = !!extras && (x.d === 'KACHEL' || x.d === 'TABELLE');
                // Liste nur als Ergebnis 1 und ohne weitere Ergebnisse (#704, E1) – sie rechnet Zeilen statt Gruppen
                const ohneListe = x.d === 'LISTE' && (!!ergW || !!d.ergebnisse?.length);
                return (
                  <button key={x.d} type="button" role="radio" aria-checked={darstellung === x.d} disabled={gesperrt || ohneListe}
                          title={gesperrt ? 'Mit Diagramm-Extras gibt es nur Diagramme' : ohneListe ? 'Eine Liste gibt es nur als einziges Ergebnis' : x.d === vorschlag ? 'Vorschlag des Portals' : undefined}
                          className={`portal-aw__art${darstellung === x.d ? ' portal-aw__art--an' : ''}`} onClick={() => darstellungWaehlen(x.d)}>
                    <Icon name={x.icon} />{x.text}{x.d === vorschlag && <span className="portal-aw__empfohlen">empfohlen</span>}
                  </button>
                );
              })}
            </div>
          )}
          {d && !extras && d.ausgabe.art === 'LISTE' && (
            <ListeSpalten d={d} felder={felder} feldText={feldText} onAendern={aendern} personen={!!(q?.personenbezogen || q?.verknuepfungen.some((v) => v.personenbezogen))} />
          )}
          {dS && !extras && dS.ausgabe.art === 'TABELLE' && (
            <div className="portal-ew__optionen">
              <CheckBox text="Anteil je Kennzahl" checked={dS.ausgabe.anteil} onChange={(e) => aendernS({ ...dS, ausgabe: { ...dS.ausgabe, anteil: e.target.checked } })} />
              <CheckBox text="Gesamtzeile" checked={dS.ausgabe.summe} onChange={(e) => aendernS({ ...dS, ausgabe: { ...dS.ausgabe, summe: e.target.checked } })} />
              {dS.gruppierung.art === 'FELD' && dS.gruppierung.feld2 && (
                <CheckBox text="Als Heatmap (Zeilen × Spalten)" checked={!!dS.ausgabe.heatmap} onChange={(e) => aendernS({ ...dS, ausgabe: { ...dS.ausgabe, heatmap: e.target.checked } })} />
              )}
            </div>
          )}

          <Label>Zeitraum</Label>
          {extras ? (
            <>
              <Select style={{ width: '100%' }} accessibleName="Zeitraum" onChange={(e) => zeitraumWaehlen((e.detail.selectedOption as HTMLElement).dataset.z as BkZeitraum)}>
                {BK_ZEITRAEUME.map((z) => <Option key={z} data-z={z} selected={z === extras.zeitraum}>{ZEITRAUM_BK[z]}</Option>)}
              </Select>
              <Label style={{ display: 'block' }}>Raster</Label>
              <SegmentedButton accessibleName="Raster" onSelectionChange={(e) => rasterSetzen((e.detail.selectedItems[0] as HTMLElement).dataset.e as Raster)}>
                {(['MONAT', 'QUARTAL', 'JAHR'] as const).map((x) => <SegmentedButtonItem key={x} data-e={x} selected={raster === x}>{EINHEIT_TEXT[x]}</SegmentedButtonItem>)}
              </SegmentedButton>
              {jahreVon(extras.zeitraum) && (
                <Text className="portal-muted portal-small">
                  {`${jahr - jahreVon(extras.zeitraum)! + 1} bis ${jahr} (Jahr oben rechts; auf Folien das Jahr der Sitzung, im Cockpit das gewählte Jahr).`}
                </Text>
              )}
            </>
          ) : d && (
            <Select style={{ width: '100%' }} accessibleName="Zeitraum" onChange={(e) => {
              const z = (e.detail.selectedOption as HTMLElement).dataset.z as string;
              if ((JAHRE_ZEITRAEUME as readonly string[]).includes(z)) zeitraumWaehlen(z as BkZeitraum);
              else aendern({ ...d, zeitraum: { ...d.zeitraum, art: z as Definition['zeitraum']['art'] } });
            }}>
              {(Object.keys(ZEITRAUM_EW) as (keyof typeof ZEITRAUM_EW)[]).map((z) => <Option key={z} data-z={z} selected={z === d.zeitraum.art}>{ZEITRAUM_EW[z]}</Option>)}
              {/* mehrere Jahre gehen über ein Diagramm (Extras) – nur mit Gruppierung nach Zeit */}
              {d.gruppierung.art === 'ZEIT' && mitReihen && JAHRE_ZEITRAEUME.map((z) => <Option key={z} data-z={z}>{ZEITRAUM_TEXT[z]}</Option>)}
            </Select>
          )}
          {d && extras && (
            <CheckBox text="Bestand am Ende jedes Zeitraums (Stichtag)" checked={d.zeitraum.art === 'STICHTAG'}
                      onChange={(e) => aendern({ ...d, zeitraum: { ...d.zeitraum, art: e.target.checked ? 'STICHTAG' : 'JAHR' } })} />
          )}
          {d && !extras && d.zeitraum.art !== 'ALLE' && (
            <>
              <Label>Datumsfeld des Zeitraums</Label>
              <FeldWahl felder={felder} wert={d.zeitraum.feld} typen={d.zeitraum.art === 'JAHR' ? ['DATUM', 'ZAHL'] : ['DATUM']}
                        leer={`Vorgabe: ${feldText(q?.zeitfeld) || 'bitte wählen'}`} onWahl={(ref) => aendern({ ...d, zeitraum: { ...d.zeitraum, feld: ref } })} />
            </>
          )}
          {d && !extras && d.zeitraum.art === 'STICHTAG' && (
            <>
              <Label>gültig bis</Label>
              <FeldWahl felder={felder} wert={d.zeitraum.bisFeld} typen={['DATUM']} leer={`Vorgabe: ${feldText(q?.bisfeld) || 'ohne'}`}
                        onWahl={(ref) => aendern({ ...d, zeitraum: { ...d.zeitraum, bisFeld: ref } })} />
              <div className="portal-ew__zeile">
                <Select style={{ width: '9rem' }} accessibleName="Stichtag" onChange={(e) => aendern({ ...d, zeitraum: { ...d.zeitraum, stichtag: (e.detail.selectedOption as HTMLElement).dataset.s as Definition['zeitraum']['stichtag'] } })}>
                  <Option data-s="JAHRESENDE" selected={d.zeitraum.stichtag === 'JAHRESENDE'}>Jahresende</Option>
                  <Option data-s="HEUTE" selected={d.zeitraum.stichtag === 'HEUTE'}>heute</Option>
                  <Option data-s="DATUM" selected={d.zeitraum.stichtag === 'DATUM'}>Datum</Option>
                </Select>
                {d.zeitraum.stichtag === 'DATUM' && <Input style={{ width: '7rem' }} value={d.zeitraum.datum ?? ''} placeholder="TT.MM.JJJJ" accessibleName="Stichtag"
                                                          onInput={(e) => aendern({ ...d, zeitraum: { ...d.zeitraum, datum: e.target.value } })} />}
              </div>
            </>
          )}

          {(!d || (d.gruppierung.art === 'ZEIT' && !d.ergebnisse?.length)) && mitReihen && (
            <>
              <Title level="H6" className="portal-ew__untertitel">Diagramm-Extras</Title>
              <CheckBox text="Vorjahr gestrichelt" checked={!!extras?.vorjahr} onChange={(e) => extraSetzen({ vorjahr: e.target.checked })} />
              <CheckBox text="Werte an Punkten und Säulen" checked={!!extras?.werte} onChange={(e) => extraSetzen({ werte: e.target.checked })} />
              <CheckBox text="Säulen stapeln" checked={!!extras?.stapeln} onChange={(e) => extraSetzen({ stapeln: e.target.checked })} />
              <CheckBox text="Ziellinie" checked={!!extras?.ziel} onChange={(e) => extraSetzen({ ziel: e.target.checked ? { wert: 0, achse: 'L', text: 'Ziel' } : null })} />
              {extras?.ziel && (
                <div className="portal-ew__zeile">
                  <Input style={{ width: '6rem' }} type="Number" value={String(extras.ziel.wert)} accessibleName="Zielwert" onInput={(e) => exAendern({ ...extras, ziel: { ...extras.ziel!, wert: Number(e.target.value) || 0 } })} />
                  <Input style={{ width: '8rem' }} value={extras.ziel.text} maxlength={60} accessibleName="Beschriftung der Ziellinie" onInput={(e) => exAendern({ ...extras, ziel: { ...extras.ziel!, text: e.target.value } })} />
                </div>
              )}
              {extras && d && !edId && (
                <Button design="Transparent" icon="undo" tooltip="Extras und weitere Reihen entfernen" onClick={() => exAendern(null)}>Extras entfernen</Button>
              )}
              <Text className="portal-muted portal-small">
                {extras ? 'Mit Extras wird zusätzlich ein Diagramm gesichert (Farben, Achsen, Reihen anderer Quellen – Klick auf eine Kennzahl).' : 'Ein Haken schaltet Farben und Achsen je Kennzahl frei.'}
              </Text>
            </>
          )}
          <Text className="portal-muted portal-small portal-aw__katalog">
            {folienSchluessel ? `Im Katalog der Präsentationen: ${folienSchluessel}${!edId && ewId ? ` (Kacheln EW_${ewId}_1 …)` : ''}. ` : ''}
            Eine Auswertung hat ein oder mehrere Ergebnisse (Kachel, Diagramm oder Tabelle) und steht nach dem Sichern in Folien und Sammelkorb – berechnet mit den Rechten der Betrachter.
          </Text>
        </Section>
  );
  const rechnetStatus = rechnet ? <BusyIndicator active size="S" /> : undefined;
  const wahlArt = ablaufKnoten.find((k) => k.id === wahl)?.art ?? null;
  return (
    <AppPage title={name || (ewId || edId ? 'Auswertung' : 'Neue Auswertung')} subtitle={q ? `Datenquelle: ${q.name}` : extras ? 'Reihen aus mehreren Quellen' : undefined}
             actions={<Button design="Transparent" icon="nav-back" onClick={() => onZurueck(geaendert || !!ewId || !!edId)}>Zur Liste</Button>}
             footer={<FussLeiste endContent={<>
               {folienSchluessel && <ZurFolie schluessel={folienSchluessel} titel={ergW && ewW ? `${name || 'Auswertung'}: ${ewW.name}` : name || 'Auswertung'} quelle="Auswertungen" text="Auf Folie" disabled={geaendert}
                                        typ={!edId && dS?.ausgabe.art === 'KACHEL' ? 'KENNZAHL' : !edId && (dS?.ausgabe.art === 'TABELLE' || dS?.ausgabe.art === 'LISTE') ? 'TABELLE' : undefined} />}
               {darfSichern && <Button design="Emphasized" icon="save" disabled={!name.trim() || !geaendert} onClick={sichern}>Sichern</Button>}
               {darfSichern && (ewId || edId) && <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button>}
             </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!an('tco.werte.praesentation') && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          „Eigene Werte in Präsentationen und Folien“ ist abgeschaltet – gesicherte Auswertungen erscheinen nicht im Katalog der Präsentationen.
        </MessageStrip>
      )}
      <div className="portal-ew__kopf">
        <div><Label required>Name</Label><Input style={{ width: '100%' }} value={name} maxlength={120} readonly={!darfSichern} placeholder="z. B. Mitglieder je Monat"
                                                onInput={(e) => { setName(e.target.value); setGeaendert(true); }} /></div>
        <div><Label>Beschreibung</Label><Input style={{ width: '100%' }} value={beschreibung} maxlength={1000} readonly={!darfSichern || !d}
                                              onInput={(e) => { setBeschreibung(e.target.value); setGeaendert(true); }} /></div>
        <div><Label>Jahr der Vorschau</Label>
          <Select style={{ width: '100%' }} onChange={(e) => setJahr(Number((e.detail.selectedOption as HTMLElement).dataset.j))}>
            {JAHRE.map((j) => <Option key={j} data-j={j} selected={j === jahr}>{String(j)}</Option>)}
          </Select>
        </div>
      </div>

      {d && (
        <div className="portal-aw__ansicht">
          <SegmentedButton accessibleName="Ansicht" onSelectionChange={(e) => ansichtSetzen((e.detail.selectedItems[0] as HTMLElement).dataset.a as Ansicht)}>
            <SegmentedButtonItem data-a="FORMULAR" icon="form" selected={ansicht === 'FORMULAR'}>Formular</SegmentedButtonItem>
            <SegmentedButtonItem data-a="ABLAUF" icon="org-chart" selected={ansicht === 'ABLAUF'}>Ablauf</SegmentedButtonItem>
          </SegmentedButton>
          {ansicht === 'ABLAUF' && <Text className="portal-muted portal-small">Knoten anklicken zum Einstellen und frei verschieben; „Schritt“ fügt hinzu, was an dieser Stelle passt; ✕ am gewählten Knoten oder Entf entfernt ihn.</Text>}
        </div>
      )}
      {ansicht === 'ABLAUF' && d ? (
        <div className="portal-aw__ablauf">
          <div className="portal-aw__leinwand" style={schmal ? { height: `${Math.max(420, ablaufKnoten.length * 118 + 100)}px` } : undefined}>
            <Suspense fallback={<BusyIndicator active />}>
              <Ablauf d={dGanz!} namen={ablaufNamen} offen={offenAlle} pos={pos} gewaehlt={wahl} schmal={schmal} darfAendern={darfEw}
                      onWahl={knotenWaehlen} onPos={(p) => { setPos(p); setGeaendert(true); }} onPlus={plus}
                      felderJe={felderJe} genutzt={feldGenutzt} onFeld={feldHaken} onVerbinden={verbinden} onWeiter={weiter}
                      entfernbar={knotenEntfernbarFn} onEntfernen={knotenWeg} />
            </Suspense>
          </div>
          <div className="portal-ew__spalte portal-aw__ablauf-detail">
            {wahlArt === 'START' || wahlArt === 'PFAD' || wahlArt === 'HAT' ? datenTeil
              : wahlArt === 'ERGEBNIS' ? darstellungTeil
                : (
                  <Section title={wahlArt === 'FILTER' ? 'Filter' : wahlArt === 'GRUPPE' ? 'Gruppieren' : wahlArt === 'AUSWAHL' ? 'Gruppen auswählen' : wahlArt ? 'Werte' : 'Auswertung'}>
                    {!wahlArt && <Text className="portal-muted portal-small">Einen Knoten wählen, um ihn einzustellen – oder mit einer häufigen Frage beginnen.</Text>}
                    {!wahlArt && fragenTeil}
                    {ablagenTeil}
                  </Section>
                )}
            <Section title="Ergebnis (Vorschau)" status={rechnetStatus}>{vorschauTeil}</Section>
          </div>
        </div>
      ) : (
        <div className="portal-aw__raster">
          {datenTeil}
          <div className="portal-ew__spalte">
            {fragenTeil}
            <Section title="Auswertung" status={rechnetStatus}>
              {ablagenTeil}
              {vorschauTeil}
            </Section>
          </div>
          {darstellungTeil}
        </div>
      )}
      {auswahl && (
        <Dialog open headerText={auswahl.titel} stretch={istKlein()} style={{ width: DIALOG_BREITE.S }} onClose={() => setAuswahl(null)}
                footer={<FussLeiste endContent={<Button design="Transparent" onClick={() => setAuswahl(null)}>Abbrechen</Button>} />}>
          {auswahl.text && <Text className="portal-muted portal-small">{auswahl.text}</Text>}
          <div className="portal-aw__felder portal-aw__auswahl" role="list">
            {auswahl.eintraege.map((x) => (
              <button key={x.key} type="button" role="listitem" disabled={!!x.grund} title={x.grund}
                      className={`portal-aw__feld${x.grund ? ' portal-aw__knoten--gesperrt' : ''}`} onClick={() => { setAuswahl(null); x.los(); }}>
                <Icon name={x.icon} className="portal-aw__feld-icon" />{x.text}
                {x.grund && <span className="portal-aw__grund">{x.grund}</span>}
              </button>
            ))}
          </div>
        </Dialog>
      )}
      <ConfirmDialog open={loeschen} danger title="Auswertung löschen" confirmText="Löschen"
                     text={`„${name}“ löschen? Folien, die sie verwenden, zeigen danach einen Hinweis statt der Werte.`}
                     onCancel={() => setLoeschen(false)} onConfirm={entfernen} />
    </AppPage>
  );
}

/** Ergebnisse einer Auswertung (#704, E1): wählen, anlegen, benennen, Kennzahlen zuordnen, entfernen */
function ErgebnisLeiste({ d, gewaehlt, onWahl, onAendern }: {
  d: Definition; gewaehlt: string | null; onWahl: (id: string | null) => void; onAendern: (d: Definition) => void;
}) {
  const weitere = d.ergebnisse ?? [];
  // Werte weiterer Zweige mit dem Namen des Zweigs, damit gleich benannte Werte unterscheidbar bleiben
  const spalten = [...d.kennzahlen, ...d.berechnet, ...(d.zweige ?? []).flatMap((z) => z.kennzahlen.map((k) => ({ ...k, name: `${k.name} (${z.name})` })))];
  const e = gewaehlt ? weitere.find((x) => x.id === gewaehlt) : undefined;
  const a = e ?? d.ausgabe;
  const gezeigt = a.reihen.length ? a.reihen : spalten.map((x) => x.id);
  const setzen = (p: Partial<Definition['ausgabe']> & { name?: string }) => onAendern(e
    ? { ...d, ergebnisse: weitere.map((x) => (x.id === e.id ? { ...x, ...p } : x)) }
    : { ...d, ausgabe: { ...d.ausgabe, ...p } });
  const umschalten = (id: string, an: boolean) => {
    const l = an ? [...gezeigt, id] : gezeigt.filter((x) => x !== id);
    if (!l.length) { toast('Ein Ergebnis zeigt mindestens einen Wert.'); return; }
    setzen({ reihen: l.length >= spalten.length ? [] : spalten.map((x) => x.id).filter((x) => l.includes(x)) });
  };
  const neu = () => {
    if (weitere.length + 1 >= MAX_ERGEBNISSE) { toast(`Höchstens ${MAX_ERGEBNISSE} Ergebnisse.`); return; }
    const n = Math.max(1, ...weitere.map((x) => Number(x.id.slice(1)) || 0)) + 1;
    const id = `e${n}`;
    onAendern({ ...d, ergebnisse: [...weitere, { art: 'KACHEL', diagramm: 'SAEULEN', reihen: [], linien: [], anteil: false, summe: true, ampel: [], id, name: `Ergebnis ${weitere.length + 2}` }] });
    onWahl(id);
  };
  return (
    <div className="portal-aw__ergebnisse">
      <div className="portal-aw__arten" role="radiogroup" aria-label="Ergebnis">
        {[{ id: null as string | null, name: weitere.length ? 'Ergebnis 1' : 'Ergebnis' }, ...weitere].map((x) => (
          <button key={x.id ?? 'e1'} type="button" role="radio" aria-checked={gewaehlt === x.id}
                  className={`portal-aw__art${gewaehlt === x.id ? ' portal-aw__art--an' : ''}`} onClick={() => onWahl(x.id)}>
            <Icon name="business-objects-experience" />{kurz(x.name, 18)}
          </button>
        ))}
        {weitere.length + 1 < MAX_ERGEBNISSE && (
          <button type="button" className="portal-aw__art" onClick={neu} title="Weiteres Ergebnis mit eigener Darstellung und eigenen Werten">
            <Icon name="add" />Ergebnis
          </button>
        )}
      </div>
      {e && (
        <div className="portal-ew__zeile">
          <Input value={e.name} maxlength={80} accessibleName="Name des Ergebnisses" onInput={(x) => setzen({ name: x.target.value })} />
          <Button design="Transparent" icon="delete" tooltip="Ergebnis entfernen"
                  onClick={() => { onAendern({ ...d, ergebnisse: weitere.filter((x) => x.id !== e.id) }); onWahl(null); }}>Entfernen</Button>
        </div>
      )}
      {(weitere.length > 0 || a.reihen.length > 0) && (
        <>
          <Label>Werte in diesem Ergebnis</Label>
          <div className="portal-ew__optionen">
            {spalten.map((x) => <CheckBox key={x.id} text={x.name} checked={gezeigt.includes(x.id)} onChange={(ev) => umschalten(x.id, ev.target.checked)} />)}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Zweige einer Auswertung (#704, Z1): wählen, anlegen, benennen, entfernen. Filter, Gruppe und Werte darunter gelten für den gewählten
 * Zweig; Datenquelle, Zeitraum und Darstellung für alle.
 */
function ZweigLeiste({ d, gewaehlt, darf, onWahl, onAnlegen, onAendern }: {
  d: Definition; gewaehlt: string | null; darf: boolean; onWahl: (id: string | null) => void; onAnlegen: () => void; onAendern: (d: Definition) => void;
}) {
  const zweige = d.zweige ?? [];
  const z = gewaehlt ? zweige.find((x) => x.id === gewaehlt) : undefined;
  return (
    <div className="portal-aw__zweige">
      <div className="portal-aw__zweig-leiste" role="radiogroup" aria-label="Zweig">
        {[{ id: null as string | null, name: 'Zweig 1' }, ...zweige].map((x) => (zweige.length > 0 || x.id) && (
          <button key={x.id ?? 'z1'} type="button" role="radio" aria-checked={gewaehlt === x.id}
                  className={`portal-aw__zweig${gewaehlt === x.id ? ' portal-aw__zweig--an' : ''}`} onClick={() => onWahl(x.id)}>
            <Icon name="split" />{kurz(x.name, 18)}
          </button>
        ))}
        {darf && zweige.length + 1 < 6 && (
          <button type="button" className="portal-aw__zweig" onClick={onAnlegen} title="Weiterer Zweig: eigene Filter, eigene Gruppe, eigene Werte – z. B. aktive Mitglieder und Neueintritte nebeneinander">
            <Icon name="add" />Zweig
          </button>
        )}
      </div>
      {z && (
        <div className="portal-ew__zeile">
          <Input value={z.name} maxlength={80} accessibleName="Name des Zweigs"
                 onInput={(x) => onAendern({ ...d, zweige: zweige.map((y) => (y.id === z.id ? { ...y, name: x.target.value } : y)) })} />
          <Text className="portal-muted portal-small">Filter, Gruppe und Werte hier gelten nur für diesen Zweig.</Text>
        </div>
      )}
    </div>
  );
}

/**
 * Gruppen auswählen (#704, Stufe K1): letzter Schritt vor dem Ergebnis – nur Gruppen mit passenden Werten und/oder die größten bzw.
 * kleinsten n. Die Gesamtwerte bleiben die über alle Gruppen.
 */
function AuswahlLeiste({ d, onAendern }: { d: Definition; onAendern: (d: Definition) => void }) {
  const a = d.auswahl;
  const spalten = [...d.kennzahlen, ...d.berechnet, ...(d.zweige ?? []).flatMap((z) => z.kennzahlen.map((k) => ({ ...k, name: `${k.name} (${z.name})` })))];
  if (!spalten.length) return null;
  const setzen = (x: NonNullable<Definition['auswahl']> | undefined) => {
    const { auswahl: _alt, ...ohne } = d;
    onAendern(x ? { ...ohne, auswahl: x } : ohne);
  };
  if (!a) {
    return (
      <div className="portal-aw__auswahl-block">
        <Button design="Transparent" icon="sort" onClick={() => setzen({ bedingungen: [{ kennzahl: spalten[0].id, op: '>', wert: 0 }], rang: null })}
                tooltip="Nach den Werten nur bestimmte Gruppen behalten – z. B. Gruppen mit Anzahl über 10 oder die 5 größten">Gruppen auswählen …</Button>
      </div>
    );
  }
  const OPS = ['>', '>=', '<', '<=', '=', '<>'] as const;
  const OPTEXT: Record<string, string> = { '>': 'größer als', '>=': 'mindestens', '<': 'kleiner als', '<=': 'höchstens', '=': 'gleich', '<>': 'ungleich' };
  const aendereB = (i: number, p: Partial<(typeof a.bedingungen)[number]>) => setzen({ ...a, bedingungen: a.bedingungen.map((b, j) => (j === i ? { ...b, ...p } : b)) });
  const spalteWahl = (id: string, an: (id: string) => void, name: string) => (
    <Select style={{ width: '12rem' }} accessibleName={name} onChange={(e) => an((e.detail.selectedOption as HTMLElement).dataset.k!)}>
      {spalten.map((x) => <Option key={x.id} data-k={x.id} selected={x.id === id}>{x.name}</Option>)}
    </Select>
  );
  const rang = a.rang ?? null;
  return (
    <div className="portal-aw__auswahl-block" role="group" aria-label="Gruppen auswählen">
      <div className="portal-ew__zeile">
        <Label>Gruppen auswählen: nur Gruppen, bei denen …</Label>
        <Button design="Transparent" icon="delete" tooltip="Gruppenauswahl entfernen" onClick={() => setzen(undefined)}>Entfernen</Button>
      </div>
      {a.bedingungen.map((b, i) => (
        <div className="portal-ew__zeile" key={i}>
          {spalteWahl(b.kennzahl, (k) => aendereB(i, { kennzahl: k }), 'Wert')}
          <Select style={{ width: '8rem' }} accessibleName="Vergleich" onChange={(e) => aendereB(i, { op: (e.detail.selectedOption as HTMLElement).dataset.o as typeof b.op })}>
            {OPS.map((o) => <Option key={o} data-o={o} selected={o === b.op}>{OPTEXT[o]}</Option>)}
          </Select>
          <Input style={{ width: '6rem' }} type="Number" value={String(b.wert)} accessibleName="Wert"
                 onInput={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) aendereB(i, { wert: n }); }} />
          <Button design="Transparent" icon="decline" tooltip="Bedingung entfernen" accessibleName="Bedingung entfernen"
                  onClick={() => { const l = a.bedingungen.filter((_b, j) => j !== i); if (!l.length && !rang) setzen(undefined); else setzen({ ...a, bedingungen: l }); }} />
        </div>
      ))}
      <div className="portal-ew__zeile">
        {a.bedingungen.length < 6 && (
          <Button design="Transparent" icon="add" onClick={() => setzen({ ...a, bedingungen: [...a.bedingungen, { kennzahl: spalten[0].id, op: '>', wert: 0 }] })}>Bedingung</Button>
        )}
        <CheckBox text="nur die größten bzw. kleinsten …" checked={!!rang}
                  onChange={(e) => setzen({ ...a, rang: e.target.checked ? { kennzahl: spalten[0].id, anzahl: 5, absteigend: true } : null })} />
      </div>
      {rang && (
        <div className="portal-ew__zeile">
          <Select style={{ width: '8rem' }} accessibleName="größte oder kleinste"
                  onChange={(e) => setzen({ ...a, rang: { ...rang, absteigend: (e.detail.selectedOption as HTMLElement).dataset.r === 'g' } })}>
            <Option data-r="g" selected={rang.absteigend}>die größten</Option>
            <Option data-r="k" selected={!rang.absteigend}>die kleinsten</Option>
          </Select>
          <Input style={{ width: '5rem' }} type="Number" value={String(rang.anzahl)} accessibleName="Anzahl der Gruppen"
                 onInput={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 500) setzen({ ...a, rang: { ...rang, anzahl: n } }); }} />
          <Label>nach</Label>
          {spalteWahl(rang.kennzahl, (k) => setzen({ ...a, rang: { ...rang, kennzahl: k } }), 'Sortieren nach')}
        </div>
      )}
      <Text className="portal-muted portal-small">Wirkt nach den Werten auf das fertige Ergebnis; „Gesamt“ zählt weiter alle Gruppen. Gilt nur, wenn die Werte gleich gruppiert sind.</Text>
    </div>
  );
}

/** Text einer Filter-Pille */
function filterText(f: Filter, feld: string) {
  const op = OPERATOR_TEXT[f.op];
  if (f.op === 'LEER' || f.op === 'NICHT_LEER') return `${feld} ${op}`;
  if (f.op === 'RELATIV') return `${feld}: letzte ${f.wert || '?'} ${f.einheit === 'TAG' ? 'Tage' : f.einheit === 'JAHR' ? 'Jahre' : 'Monate'}`;
  return `${feld} ${op} ${f.wert || '…'}`;
}

/** Ampel einer Kachel (grün ab / rot bei) */
function AmpelWahl({ d, id, onAendern }: { d: Definition; id: string; onAendern: (d: Definition) => void }) {
  const a = d.ausgabe.ampel.find((x) => x.kennzahl === id);
  const setze = (p: Partial<{ gut: number; schlecht: number }> | null) => onAendern({
    ...d, ausgabe: {
      ...d.ausgabe,
      ampel: p === null ? d.ausgabe.ampel.filter((x) => x.kennzahl !== id) : [...d.ausgabe.ampel.filter((x) => x.kennzahl !== id), { kennzahl: id, gut: 0, schlecht: 0, ...a, ...p }],
    },
  });
  return (
    <div className="portal-ew__zeile">
      <CheckBox text="Ampel" checked={!!a} onChange={(e) => setze(e.target.checked ? {} : null)} />
      {a && <>
        <Label>grün ab</Label><Input style={{ width: '5rem' }} type="Number" value={String(a.gut)} onInput={(e) => setze({ gut: Number(e.target.value) || 0 })} />
        <Label>rot bei</Label><Input style={{ width: '5rem' }} type="Number" value={String(a.schlecht)} onInput={(e) => setze({ schlecht: Number(e.target.value) || 0 })} />
      </>}
    </div>
  );
}

function WerteTabelle({ t }: { t: { kopf: string[]; zeilen: string[][] } }) {
  return (
    <div className="portal-tabrahmen"><table className="portal-ew__tabelle">
      <thead><tr>{t.kopf.map((h, i) => <th key={i} className={i ? 'portal-ew__zahl' : ''}>{h}</th>)}</tr></thead>
      <tbody>{t.zeilen.map((z, i) => (
        <tr key={i} className={z[0] === 'Gesamt' ? 'portal-ew__summe' : ''}>{z.map((c, j) => <td key={j} className={j ? 'portal-ew__zahl' : ''}>{c}</td>)}</tr>
      ))}</tbody>
    </table></div>
  );
}

// ---------------------------------------------------------------- Liste
const AUSGABE_TEXT: Record<string, string> = { KACHEL: 'Kachel', DIAGRAMM: 'Diagramm', TABELLE: 'Tabelle', LISTE: 'Liste' };

/** Liste (#704, L3): Spalten (Reihenfolge, entfernen, hinzufügen) und Sortierung */
function ListeSpalten({ d, felder, feldText, onAendern, personen }: {
  d: Definition; felder: FeldMitRef[]; feldText: (ref: string) => string; onAendern: (d: Definition) => void; personen: boolean;
}) {
  const l = d.ausgabe.spalten ?? [];
  const setzen = (spalten: string[]) => onAendern({ ...d, ausgabe: { ...d.ausgabe, spalten } });
  const tauschen = (i: number) => { const n = [...l]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setzen(n); };
  const sort = d.ausgabe.sortierung ?? null;
  return (
    <div className="portal-ew__optionen portal-aw__liste">
      <Label>Spalten</Label>
      {!l.length && <Text className="portal-muted portal-small">Noch keine – Felder anklicken (links bzw. Feldhaken im Ablauf) oder hier wählen.</Text>}
      <ol className="portal-aw__spalten">
        {l.map((r, i) => (
          <li key={r}>
            <span className="portal-aw__spalte-text">{feldText(r)}</span>
            <Button design="Transparent" icon="navigation-up-arrow" tooltip="Nach vorn" disabled={i === 0} onClick={() => tauschen(i)} />
            <Button design="Transparent" icon="decline" tooltip="Spalte entfernen" onClick={() => setzen(l.filter((x) => x !== r))} />
          </li>
        ))}
      </ol>
      {l.length < 12 && <FeldWahl felder={felder.filter((f) => !l.includes(f.ref))} wert={null} leer="+ Spalte hinzufügen" onWahl={(ref) => ref && setzen([...l, ref])} />}
      <Label>Sortieren nach</Label>
      <div className="portal-ew__zeile">
        <FeldWahl felder={felder} wert={sort?.feld} leer="Spaltenreihenfolge" breite="12rem"
                  onWahl={(ref) => onAendern({ ...d, ausgabe: { ...d.ausgabe, sortierung: ref ? { feld: ref, absteigend: sort?.absteigend ?? false } : null } })} />
        <CheckBox text="absteigend" checked={!!sort?.absteigend} disabled={!sort}
                  onChange={(e) => sort && onAendern({ ...d, ausgabe: { ...d.ausgabe, sortierung: { ...sort, absteigend: e.target.checked } } })} />
      </div>
      <Text className="portal-muted portal-small">
        Eine Liste zeigt einzelne Zeilen (höchstens 500) mit Filtern und Zeitraum; Gruppen und Werte zählen dabei nicht.
        {personen ? ' Personenbezogen: sichtbar nur mit „Einzelwerte zeigen“ und dem Recht „Einzelwerte sehen“.' : ''}
      </Text>
    </div>
  );
}
interface Zeile { key: string; start: Start; name: string; art: string; quelle: string; katalog: string; geaendert: string }

export function Auswertungen() {
  const can = useCan();
  const an = useFunktion();
  const [ewListe, setEwListe] = useState<DefListe | null>(null);
  const [edListe, setEdListe] = useState<DiagrammListe | null>(null);
  const [quellen, setQuellen] = useState<QuelleInfo[] | null>(null);
  const [reihen, setReihen] = useState<Reihen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offen, setOffen] = useState<Start | 'neu' | null>(null);
  const [excel, setExcel] = useState(false);
  const mitWerten = can('tco.werte:display');
  const mitReihen = can('tco.baukasten:display');
  const laden = () => {
    const fehler = (e: unknown) => setError((e as Error).message);
    if (mitWerten) {
      api.get<DefListe>(`${EW}/definitionen`).then(setEwListe).catch(fehler);
      api.get<QuelleInfo[]>(`${EW}/quellen`).then(setQuellen).catch(fehler);
    } else { setEwListe({ praesentation: true, definitionen: [] }); setQuellen([]); }
    if (mitReihen) {
      api.get<DiagrammListe>(`${BK}/diagramme`).then(setEdListe).catch(fehler);
      api.get<Reihen>(`${BK}/reihen`).then(setReihen).catch(fehler);
    } else { setEdListe({ praesentation: true, diagramme: [] }); setReihen([]); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { laden(); }, []);

  const zeilen = useMemo<Zeile[] | null>(() => {
    if (!ewListe || !edListe) return null;
    const basen = new Set(edListe.diagramme.map((x) => x.basis).filter((x): x is number => !!x));
    const ewName = new Map(ewListe.definitionen.map((x) => [x.id, x]));
    const ed: Zeile[] = edListe.diagramme.map((x) => ({
      key: `ED_${x.id}`, start: { ed: x.id }, name: x.titel, art: x.basis ? 'Diagramm mit Extras' : 'Diagramm aus Reihen',
      quelle: x.basis ? `${ewName.get(x.basis)?.quelleName ?? '–'}${x.reihen > 1 ? ` + ${x.reihen - 1} Reihe${x.reihen > 2 ? 'n' : ''}` : ''}` : `${x.reihen} Reihe${x.reihen === 1 ? '' : 'n'}`,
      katalog: `ED_${x.id}${x.basis ? ` · EW_${x.basis}` : ''}`, geaendert: `${datum(x.geaendert_am ?? x.angelegt_am)}${(x.geaendert_von ?? x.angelegt_von) ? ` · ${x.geaendert_von ?? x.angelegt_von}` : ''}`,
    }));
    const ew: Zeile[] = ewListe.definitionen.filter((x) => !basen.has(x.id)).map((x) => ({
      key: `EW_${x.id}`, start: { ew: x.id }, name: x.name, art: AUSGABE_TEXT[x.ausgabe] ?? x.ausgabe, quelle: x.quelleName,
      katalog: `${x.gruppiert ? `EW_${x.id} · ` : ''}EW_${x.id}_1 …`, geaendert: `${datum(x.geaendert_am ?? x.angelegt_am)}${x.angelegt_von ? ` · ${x.angelegt_von}` : ''}`,
    }));
    return [...ew, ...ed].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }, [ewListe, edListe]);

  if (offen !== null && quellen && reihen) {
    return <Designer key={JSON.stringify(offen)} start={offen === 'neu' ? {} : offen} quellen={quellen} reihen={reihen}
                     onZurueck={(neu) => { setOffen(null); if (neu) laden(); }} />;
  }
  const excelDarf = can('tco.baukasten:excel') && can('tco.vorstand:folie') && can('tco.vorstand:edit');
  const neuDarf = (can('tco.werte:edit') && !!quellen?.length) || (!quellen?.length && can('tco.baukasten:edit') && !!reihen?.length);
  const ausPraesentation = ewListe && edListe && (!ewListe.praesentation || !edListe.praesentation || !an('tco.baukasten.praesentation'));
  return (
    <AppPage title="Auswertungen" subtitle="Kennzahlen, Diagramme und Tabellen aus den Daten des Vereins – Felder anklicken, fertig"
             actions={<>
               {excelDarf && <Button design="Transparent" icon="excel-attachment" onClick={() => setExcel(true)}>Aus Excel einfügen</Button>}
               {neuDarf && <Button design="Emphasized" icon="add" disabled={!quellen || !reihen} onClick={() => setOffen('neu')}>Neue Auswertung</Button>}
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {ausPraesentation && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Ein Teil der Auswertungen erscheint nicht im Katalog der Präsentationen – „Eigene Werte/Diagramme in Präsentationen und Folien“ ist abgeschaltet (Einstellungen → Funktionen).
        </MessageStrip>
      )}
      <Section title="Gesicherte Auswertungen" count={zeilen?.length} flush>
        {!zeilen ? <BusyIndicator active /> : !zeilen.length ? (
          <div className="portal-empty">Noch keine Auswertungen{neuDarf ? ' – mit „Neue Auswertung“ beginnen.' : '.'}</div>
        ) : (
          <div className="portal-tabrahmen"><table className="portal-ew__tabelle portal-ew__liste">
            <thead><tr><th>Name</th><th>Art</th><th>Daten</th><th>Im Katalog</th><th>Geändert</th></tr></thead>
            <tbody>
              {zeilen.map((x) => (
                <tr key={x.key} className="portal-ew__klick" tabIndex={0} onClick={() => setOffen(x.start)} onKeyDown={(e) => { if (e.key === 'Enter') setOffen(x.start); }}>
                  <td><b>{x.name}</b></td><td>{x.art}</td><td>{x.quelle}</td><td className="portal-small">{x.katalog}</td><td className="portal-small">{x.geaendert}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Section>
      <Text className="portal-muted portal-small">
        Auswertungen stehen in den Präsentationen, im Sammelkorb und in der Folien-Pflegemaske (Bereiche „Eigene Werte“ und „Eigene Diagramme“) – mit
        den Rechten der Betrachter: Wer eine Datenquelle nicht lesen darf, sieht statt der Werte einen Hinweis.
      </Text>
      {excel && <ExcelDialog onClose={() => setExcel(false)} />}
    </AppPage>
  );
}
