/**
 * Folien in Vorstandssitzungen: Voransicht einer Folie (16:9, wie die PowerPoint-Vorlage), Miniatur eines Layouts
 * (LayoutMini) und ein kleiner Dialog nur mit der Voransicht einer gesicherten Folie.
 * Die Voransicht rechnet der Server (POST /vorstand/folien/voransicht) – Kennzahlen als Kachel und Diagramme wie in
 * der Vereinsübersicht (KpiTile, Diagramm im Stil von LineChart/BarChart).
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BusyIndicator, Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { KpiTile } from '../dashboard/KpiTile';
import type { Kpi } from '../dashboard/typen';
import {
  BEREICH_TYPEN, FREI_CODE, INHALT, folienUrl, layoutVon,
  type BereichTyp, type EigeneAufteilung, type FolieAnfrage, type FolieVoransicht as Voransicht, type Layout, type VorschauBereich,
} from './folien';
import { FolienDiagramm } from './FolienDiagramm';
import { zellFarbe, zellStil, type ZeilenStil } from '../../server/praesentation/tabelle-stil';
import type { FolieDaten } from './folien';
import '../dashboard/dashboard.css';
import './folien.css';
import { DIALOG_BREITE } from '@core/geraet';

/** Folie wird in 1280 × 720 px gezeichnet (1″ = 96 px) und per CSS auf die verfügbare Breite skaliert */
const FW = 1280, FH = 720;
const IX = (INHALT.left / 100) * FW, IY = (INHALT.top / 100) * FH, IW = (INHALT.width / 100) * FW, IH = (INHALT.height / 100) * FH;

// ---------------------------------------------------------------- Miniatur eines Layouts

/** Klasse der Folie nach Layout: dunkel (L02, L11, L24) oder Deckblatt in Vereinsorange (L25) */
const folienArt = (l: Layout, basis: string) => (l.deckblatt ? ` ${basis}--deckblatt` : l.dunkel ? ` ${basis}--dunkel` : '');

/** Kleine Skizze des Layouts: Bereiche als Kästen in der Farbe ihres Typs mit Buchstaben (A, B, …) */
export function LayoutMini({ layout, typen, breite = 96, className }: {
  layout: Layout;
  /** Typ je Bereich (z. B. aus der gesicherten Folie); sonst die Vorgabe des Layouts */
  typen?: Partial<Record<string, BereichTyp>>;
  breite?: number;
  className?: string;
}) {
  const hoehe = Math.round((breite * 9) / 16);
  const typText = layout.bereiche.map((b) => `${b.z} ${BEREICH_TYPEN[typen?.[b.z] ?? b.vorgabe]}`).join(', ');
  return (
    <span className={`portal-vs__folie-mini${folienArt(layout, 'portal-vs__folie-mini')}${className ? ` ${className}` : ''}`}
          style={{ width: breite, height: hoehe, fontSize: Math.max(8, Math.round(breite / 11)) }}
          role="img" aria-label={`Layout ${layout.code === FREI_CODE ? '' : `${layout.code} `}${layout.name}: ${typText}`} title={`${layout.code === FREI_CODE ? '' : `${layout.code} · `}${layout.name} – ${layout.beschreibung}`}>
      {layout.deckblatt && <span className="portal-vs__folie-mini-logo" />}
      <span className="portal-vs__folie-mini-titel" />
      <span className="portal-vs__folie-mini-inhalt" style={{ left: `${INHALT.left}%`, top: `${INHALT.top}%`, width: `${INHALT.width}%`, height: `${INHALT.height}%` }}>
        {layout.bereiche.map((b) => {
          const typ = typen?.[b.z] ?? b.vorgabe;
          return (
            <span key={b.z} className={`portal-vs__folie-mini-bereich portal-vs__folie-typ--${typ.toLowerCase()}`}
                  style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%` }}>{b.z}</span>
          );
        })}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------- Voransicht laden (entprellt)

/** Voransicht vom Server holen; bei Änderungen erst nach `verzoegerung` ms (neuere Anfragen ersetzen ältere) */
export function useFolienVoransicht(anfrage: FolieAnfrage | null, verzoegerung = 400) {
  const [v, setV] = useState<Voransicht | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const zaehler = useRef(0);
  const schluessel = anfrage ? JSON.stringify(anfrage) : '';
  useEffect(() => {
    if (!schluessel) return;
    const nr = ++zaehler.current;
    setLaedt(true);
    const t = window.setTimeout(() => {
      api.post<Voransicht>(folienUrl.voransicht, JSON.parse(schluessel) as FolieAnfrage)
        .then((r) => { if (nr === zaehler.current) { setV(r); setFehler(null); } })
        .catch((e: Error) => { if (nr === zaehler.current) setFehler(e.message); })
        .finally(() => { if (nr === zaehler.current) setLaedt(false); });
    }, verzoegerung);
    return () => window.clearTimeout(t);
  }, [schluessel, verzoegerung]);
  return { v, laedt, fehler };
}

// ---------------------------------------------------------------- Voransicht

const kpiAus = (k: NonNullable<VorschauBereich['kpi']>): Kpi => ({
  key: k.key, title: k.title, subtitle: k.subtitle, value: k.value, unit: k.unit, delta: k.delta, trend: k.trend, state: k.state,
  details: k.details, icon: '', hasDetail: false, todo: false,
});

/** Höhe (px der Voransicht), unter der eine Kennzahl als flache Kachel erscheint – wie kennzahlZeile der Vorlage */
const FLACH = 140;
const KPI_FARBE: Record<string, string> = { Positive: '#188918', Negative: '#BB0000', Critical: '#E76500', None: '#32363A' };

/** flache Kachel: links Titel, Untertitel, Fußzeile (z. B. Vorjahr); rechts Wert mit Einheit, darunter die Veränderung */
function FlacheKachel({ k }: { k: NonNullable<VorschauBereich['kpi']> }) {
  return (
    <div className="portal-vs__folie-flach">
      <div className="portal-vs__folie-flach-links">
        <b title={k.title}>{k.title}</b>
        <span>{k.subtitle}</span>
        <strong>{k.details}</strong>
      </div>
      <div className="portal-vs__folie-flach-rechts">
        <div><span className="portal-vs__folie-flach-wert" style={{ color: KPI_FARBE[k.state] ?? KPI_FARBE.None }}>{k.value}</span> <span>{k.unit}</span></div>
        <span>{k.delta}</span>
      </div>
    </div>
  );
}

/** Text der Folie: Zeilen mit „• “ (bzw. „- “) als Aufzählung, sonst Absätze */
function FolienText({ text }: { text: string }) {
  const teile: ReactNode[] = [];
  let punkte: string[] = [];
  const liste = () => { if (punkte.length) { teile.push(<ul key={`u${teile.length}`}>{punkte.map((p, i) => <li key={i}>{p}</li>)}</ul>); punkte = []; } };
  for (const zeile of text.split('\n')) {
    const m = /^\s*(?:•|-|\*)\s+(.*)$/.exec(zeile);
    if (m) { punkte.push(m[1]); continue; }
    liste();
    if (zeile.trim()) teile.push(<p key={`p${teile.length}`}>{zeile}</p>);
  }
  liste();
  return <div className="portal-vs__folie-text">{teile}</div>;
}

/**
 * Tabelle der Folie wie in PowerPoint: Zeilenstile (fett, Farbe, klein/grau, Trennlinie, über alle Spalten, Einzug),
 * ohne Kopfzeile, randlos als Karte, rechtsbündige Spalten und Spaltenbreiten (TabellenForm aus tabelle-stil.ts).
 */
function FolienTabelle({ t }: { t: NonNullable<VorschauBereich['tabelle']> }) {
  const spalten = Math.max(1, t.kopf.length);
  const max = t.maxZeilen ?? 14;
  const gekuerzt = t.zeilen.length > max;
  const zeilen = gekuerzt ? [...t.zeilen.slice(0, max - 1), [`… und ${t.zeilen.length - max + 1} weitere`]] : t.zeilen;
  const stile = gekuerzt ? [...(t.stile ?? []).slice(0, max - 1), { grau: true, spannen: true }] : t.stile ?? [];
  const summe = t.breiten?.length === spalten ? t.breiten.reduce((s, x) => s + x, 0) : 0;
  // mit Ausrichtungsangabe: nur diese Spalten rechts (sonst wie bisher alle außer der ersten)
  const ausrichtung = (j: number): CSSProperties | undefined => (t.rechts ? { textAlign: t.rechts.includes(j) ? 'right' : 'left' } : undefined);
  const zelle = (s: ZeilenStil | null | undefined, j: number): CSSProperties => {
    const z = zellStil(s, j), farbe = zellFarbe(z);
    return {
      ...ausrichtung(j),
      ...(z.fett ? { fontWeight: 700 } : {}), ...(farbe ? { color: `#${farbe}` } : {}), ...(z.klein ? { fontSize: '0.8em' } : {}),
      ...(s?.linieOben ? { borderTop: '1px solid #A9A9A9' } : {}), ...(s?.einzug && j === 0 ? { paddingLeft: 28 } : {}),
    };
  };
  return (
    <div className={`portal-vs__folie-tabelle${t.karte ? ' portal-vs__folie-tabelle--karte' : ''}`}>
      {t.titel && <div className="portal-vs__folie-btitel">{t.titel}</div>}
      <div className="portal-tabrahmen">
        <table>
          {summe > 0 && <colgroup>{t.breiten!.map((x, i) => <col key={i} style={{ width: `${(x / summe) * 100}%` }} />)}</colgroup>}
          {!t.ohneKopf && t.kopf.length > 0 && <thead><tr>{t.kopf.map((k, i) => <th key={i} style={ausrichtung(i)}>{k}</th>)}</tr></thead>}
          <tbody>
            {zeilen.map((z, i) => {
              const s = stile[i];
              if (s?.spannen) return <tr key={i}><td colSpan={spalten} style={{ ...zelle(s, 0), textAlign: 'left' }}>{z[0] ?? ''}</td></tr>;
              return <tr key={i}>{Array.from({ length: spalten }, (_x, j) => <td key={j} style={zelle(s, j)}>{z[j] ?? ''}</td>)}</tr>;
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BereichInhalt({ b, breite, hoehe }: { b: VorschauBereich; breite: number; hoehe: number }) {
  if (b.leer) {
    return <div className="portal-vs__folie-leer"><b>Bereich {b.z} leer</b><span>{BEREICH_TYPEN[b.typ]}</span></div>;
  }
  // flacher Bereich (z. B. L26 „5 Kennzahlen + Kommentare“): einzeilige Kachel wie in PowerPoint statt der hohen Kachel
  if (b.typ === 'KENNZAHL' && b.kpi && hoehe < FLACH) return <FlacheKachel k={b.kpi} />;
  if (b.typ === 'KENNZAHL' && b.kpi) return <div className="portal-vs__folie-kpi"><KpiTile kpi={kpiAus(b.kpi)} /></div>;
  if (b.typ === 'DIAGRAMM' && b.diagramm) return <FolienDiagramm d={b.diagramm} breite={breite} hoehe={hoehe} />;
  if (b.typ === 'TABELLE' && b.tabelle) return <FolienTabelle t={b.tabelle} />;
  if (b.typ === 'TEXT' && b.text != null) return <FolienText text={b.text} />;
  if (b.typ === 'BILD' && b.bild) return <img className="portal-vs__folie-bild" src={b.bild.url} alt={b.bild.dateiname} />;
  if (b.typ === 'ZAHL' && b.zahl) {
    const z = b.zahl;
    return (
      <div className="portal-vs__folie-zahl">
        <div className="portal-vs__folie-zahl-titel">{z.title}</div>
        {z.subtitle && <div className="portal-vs__folie-zahl-unter">{z.subtitle}</div>}
        <div className={`portal-vs__folie-zahl-wert portal-vs__folie-status--${z.state.toLowerCase()}`} style={{ fontSize: Math.max(40, Math.min(128, breite / 4.2, (hoehe - 150) * 0.9)) }}>{z.value}</div>
        {z.unit && <div className="portal-vs__folie-zahl-einheit">{z.unit}</div>}
        {z.delta && <div className="portal-vs__folie-zahl-delta">{z.delta}</div>}
        {z.details && <div className="portal-vs__folie-zahl-fuss">{z.details}</div>}
      </div>
    );
  }
  if (b.typ === 'AGENDA' && b.agenda) {
    const n = b.agenda.length;
    return (
      <ol className="portal-vs__folie-agenda" style={{ fontSize: n <= 7 ? 30 : n <= 10 ? 25 : n <= 14 ? 20 : 16 }}>
        {b.agenda.map((p) => (
          <li key={p.nr} className={p.aktiv ? 'portal-vs__folie-agenda--aktiv' : undefined} aria-current={p.aktiv || undefined}>
            <span className="portal-vs__folie-agenda-nr">{p.nr}</span>{p.titel}
          </li>
        ))}
        {!n && <li>Keine Tagesordnungspunkte</li>}
      </ol>
    );
  }
  if (b.typ === 'AUFGABEN' && b.aufgaben) {
    return (
      <div className="portal-vs__folie-tabelle">
        <div className="portal-vs__folie-btitel">{b.aufgaben.titel}</div>
        <div className="portal-tabrahmen">
          <table className="portal-vs__folie-aufgaben">
            <thead><tr><th>Aufgabe</th><th>Verantwortlich</th><th>Fällig</th></tr></thead>
            <tbody>
              {b.aufgaben.zeilen.map((z, i) => <tr key={i}><td>{z.top_nr ? `TOP ${z.top_nr}: ${z.text}` : z.text}</td><td>{z.verantwortlich}</td><td>{z.faellig}</td></tr>)}
              {!b.aufgaben.zeilen.length && <tr><td colSpan={3}>Keine offenen Aufgaben</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  if (b.typ === 'BESCHLUSS' && b.beschluss) {
    const x = b.beschluss, zahl = (n: number | null) => (n == null ? '–' : n);
    return (
      <div className="portal-vs__folie-beschluss">
        <div className="portal-vs__folie-beschluss-nr">{x.nr}</div>
        <FolienText text={x.text} />
        <div className="portal-vs__folie-beschluss-band">
          <span className="portal-vs__folie-stimme portal-vs__folie-status--positive"><b>{zahl(x.ja)}</b>Ja</span>
          <span className="portal-vs__folie-stimme portal-vs__folie-status--negative"><b>{zahl(x.nein)}</b>Nein</span>
          <span className="portal-vs__folie-stimme"><b>{zahl(x.enthaltung)}</b>Enthaltung</span>
          <span className={`portal-vs__folie-ergebnis${x.ergebnis ? ` portal-vs__folie-status--${x.ergebnis === 'ANGENOMMEN' ? 'positive' : 'negative'}` : ''}`}>
            {x.ergebnis === 'ANGENOMMEN' ? 'angenommen' : x.ergebnis === 'ABGELEHNT' ? 'abgelehnt' : 'ohne Ergebnis'}
          </span>
        </div>
      </div>
    );
  }
  if (b.typ === 'PERSONEN' && b.personen) {
    const liste = b.personen.weitere ? [...b.personen.liste, { name: `… und ${b.personen.weitere} weitere`, zusatz: '' }] : b.personen.liste;
    const spalten = Math.max(1, Math.min(3, Math.ceil(liste.length / 8)));
    return (
      <div className="portal-vs__folie-personen">
        <div className="portal-vs__folie-personen-titel">{b.personen.titel}</div>
        <ul style={{ columnCount: spalten }}>
          {liste.map((p, i) => <li key={i}><b>{p.name}</b>{p.zusatz && <span>{p.zusatz}</span>}</li>)}
          {!liste.length && <li>Keine Personen</li>}
        </ul>
      </div>
    );
  }
  if (b.typ === 'ZEITSTRAHL' && b.zeitstrahl) {
    return (
      <div className="portal-vs__folie-zeit">
        <div className="portal-vs__folie-zeit-linie" />
        {b.zeitstrahl.map((m, i) => (
          <div key={i} className="portal-vs__folie-zeit-punkt" style={{ left: `${((i + 0.5) / b.zeitstrahl!.length) * 100}%`, width: `${100 / b.zeitstrahl!.length}%` }}>
            <span className="portal-vs__folie-zeit-datum">{m.datum}</span>
            <span className="portal-vs__folie-zeit-kreis" />
            <span className="portal-vs__folie-zeit-text">{m.text}</span>
          </div>
        ))}
      </div>
    );
  }
  return <div className="portal-vs__folie-leer"><b>Bereich {b.z}</b><span>{BEREICH_TYPEN[b.typ]} – keine Daten</span></div>;
}

/** Folie 16:9 mit Kopfzeile, Titel, Bereichen an ihrer Lage und Fußzeile; darunter die Hinweise des Servers */
export function FolieVoransicht({ v, laedt, fehler, layout: layoutCode, eigen }: {
  v: Voransicht | null; laedt?: boolean; fehler?: string | null;
  /** Layout, solange noch keine Voransicht da ist */
  layout?: string;
  /** eigene Aufteilung (Layout FREI) – hat Vorrang vor der der Voransicht, damit Änderungen im Raster sofort sichtbar sind */
  eigen?: EigeneAufteilung | null;
}) {
  const buehne = useRef<HTMLDivElement>(null);
  const [faktor, setFaktor] = useState(0.5);
  useLayoutEffect(() => {
    const el = buehne.current;
    if (!el) return;
    const messen = () => setFaktor(el.clientWidth / FW || 0.5);
    messen();
    const ro = new ResizeObserver(messen);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const layout = layoutCode === FREI_CODE ? layoutVon(FREI_CODE, eigen ?? v?.eigen) : layoutVon(v?.layout ?? layoutCode, v?.eigen ?? eigen);
  const bereiche = new Map((v?.bereiche ?? []).map((b) => [b.z, b]));
  return (
    <div className="portal-vs__folie-vorschau">
      <div ref={buehne} className="portal-vs__folie-buehne" aria-busy={laedt || undefined}>
        <div className={`portal-vs__folie${folienArt(layout, 'portal-vs__folie')}`} style={{ width: FW, height: FH, transform: `scale(${faktor})` }}>
          {layout.deckblatt && <>
            {/* Deckblatt wie die Vorlage: Logo oben links, zwei angeschnittene Kreisringe oben rechts, Titel bei 4,25″ */}
            <img className="portal-vs__folie-deck-logo" src="/api/m/tco/logo" alt="" />
            <span className="portal-vs__folie-deck-ring portal-vs__folie-deck-ring--1" />
            <span className="portal-vs__folie-deck-ring portal-vs__folie-deck-ring--2" />
          </>}
          <div className="portal-vs__folie-kopf" style={{ left: IX, width: IW }}>{v?.kopf ?? ''}</div>
          <div className="portal-vs__folie-titel" style={{ left: IX, width: IW }}>{v?.titel || <span className="portal-vs__folie-ohne">Titel der Folie</span>}</div>
          <div className="portal-vs__folie-strich" style={{ left: IX }} />
          {layout.bereiche.map((lb) => {
            const b = bereiche.get(lb.z);
            const breite = (lb.w / 100) * IW, hoehe = (lb.h / 100) * IH;
            return (
              <div key={lb.z} className={`portal-vs__folie-bereich portal-vs__folie-bereich--${lb.z.toLowerCase()}`}
                   style={{ left: IX + (lb.x / 100) * IW, top: IY + (lb.y / 100) * IH, width: breite, height: hoehe }}>
                {b ? (layout.deckblatt && b.leer ? null : <BereichInhalt b={b} breite={breite} hoehe={hoehe} />) : <div className="portal-vs__folie-leer"><b>Bereich {lb.z}</b><span>{BEREICH_TYPEN[lb.vorgabe]}</span></div>}
              </div>
            );
          })}
          <div className="portal-vs__folie-fuss" style={{ left: IX, width: IW }}>{v?.fuss ?? ''}</div>
        </div>
        {laedt && <BusyIndicator active delay={300} className="portal-vs__folie-busy" />}
      </div>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {v?.hinweise.map((h, i) => <MessageStrip key={i} design="Critical" hideCloseButton>{h}</MessageStrip>)}
    </div>
  );
}

/** Kleiner Dialog nur mit der Voransicht einer gesicherten Folie */
export function FolieVoransichtDialog({ eintrag, nr, onClose, onHerunterladen }: { eintrag: { top_id: number; text: string; folie: FolieDaten | null }; nr?: number; onClose: () => void; onHerunterladen?: () => void }) {
  const { v, laedt, fehler } = useFolienVoransicht(eintrag.folie ? { top_id: eintrag.top_id, folie: eintrag.folie } : null, 0);
  return (
    <Dialog open headerText={`${nr ? `Folie ${nr}: ` : ''}${eintrag.text}`} onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<>
              {onHerunterladen && <Button icon="download" onClick={onHerunterladen}>Herunterladen (.pptx)</Button>}
              <Button design="Emphasized" onClick={onClose}>Schließen</Button>
            </>} />}>
      {eintrag.folie
        ? <FolieVoransicht v={v} laedt={laedt} fehler={fehler} layout={eintrag.folie.layout} eigen={eintrag.folie.eigen} />
        : <MessageStrip design="Critical" hideCloseButton>Zu diesem Eintrag ist keine Folie gespeichert.</MessageStrip>}
    </Dialog>
  );
}
