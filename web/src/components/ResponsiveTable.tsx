import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { AnalyticalTable } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableDomRef } from '@ui5/webcomponents-react';
import { useTabellenAnsicht } from './TabellenAnsicht';
import { spaltenId, standLesen, type TabellenStand } from './tabellenAnsicht';
import { TabellenSpeicherContext, tabellenKennung } from './tabellenSpeicher';
import { BREITE, istKlein, useKlein } from '../geraet';

/**
 * Bis zu dieser Breite Karten statt Tabelle: Handy und Tablet hochkant (Geräte-Prüfung 08.12.2026). Vorher nur bis 700 px –
 * auf dem Tablet (768 px) musste man in breiten Tabellen weit seitlich rollen (Analyse: 1.668 px), Spalten waren abgeschnitten.
 * Auf dem Tablet stehen die Karten nebeneinander (styles.css .portal-rt).
 */
export const KARTEN_BIS = BREITE.tablet;


type TabellenProps = ComponentProps<typeof AnalyticalTable> & {
  columns: AnalyticalTableColumnDefinition[];
  data: Record<string, any>[];
  /**
   * Filter und Sortierung im Spaltenkopf, gespeichert in der Variante der Seite (tabellenSpeicher.ts) – Standard: an.
   * false: Tabelle wie früher (nur was die Seite selbst einschaltet). Aus ist sie auch, wenn die Seite den Zustand der
   * Tabelle selbst führt (tableInstance oder tableHooks, z. B. useTabellenAnsicht).
   */
  ansicht?: boolean;
  /** Kennung der Tabelle in der Variante; ohne Angabe aus den Spalten gebildet (zwei gleiche Tabellen auf einer Seite: angeben) */
  ansichtId?: string;
};
type Props = TabellenProps & {
  /** wie viele führende Spalten auf dem Handy die Überschrift einer Karte bilden (Standard 1) */
  titelSpalten?: number;
  /** Handy: Aktionen (Spalten ohne Überschrift, z. B. Papierkorb) rechts in der Titelzeile statt in einer eigenen Fußzeile */
  aktionenImTitel?: boolean;
  /** Zeile hervorheben (z. B. Summenzeile) */
  hervorheben?: (r: Record<string, any>) => boolean;
};

function zelle(c: AnalyticalTableColumnDefinition, r: Record<string, any>): ReactNode {
  const acc = c.accessor;
  const value = typeof acc === 'function' ? (acc as (r: Record<string, any>) => unknown)(r) : typeof acc === 'string' ? r[acc] : undefined;
  if (typeof c.Cell === 'function') return (c.Cell as (x: unknown) => ReactNode)({ row: { original: r, values: r }, value, cell: { value } });
  return value == null || value === '' ? '–' : String(value);
}

/** Bedienelemente in einer Karte: ein Tipp darauf öffnet nicht zusätzlich die Zeile */
const BEDIENBAR = 'ui5-button, ui5-checkbox, ui5-switch, ui5-input, ui5-select, ui5-link, ui5-step-input, ui5-date-picker, ui5-combobox, ui5-multi-combobox, ui5-segmented-button, ui5-toggle-button, ui5-radio-button, ui5-textarea, a, button, input, select, textarea, label';
/** so viele Karten auf einmal; weitere über „Weitere anzeigen“ (die Tabelle am Rechner blendet Zeilen selbst ein und aus) */
const SEITE = 100;

/**
 * Zeilenstatus der Tabelle (withRowHighlight + highlightField) auch in der Karte: farbiger Rand links wie am Rechner.
 * Gibt die CSS-Klasse der Karte zurück, leer bei „None“ oder ohne Zeilenstatus.
 */
function kartenStatus(rest: Record<string, unknown>): (r: Record<string, any>) => string {
  const feld = rest.highlightField as string | ((r: Record<string, any>) => unknown) | undefined;
  if (!rest.withRowHighlight || !feld) return () => '';
  return (r) => {
    const s = typeof feld === 'function' ? feld(r) : r[feld];
    return typeof s === 'string' && s !== 'None' ? ` portal-rt__karte--status portal-rt__karte--${s}` : '';
  };
}

/** Überschrift einer Spalte als Beschriftung in der Karte; leer = Spalte ohne Überschrift (Aktionen, Auswahl) */
function beschriftung(c: AnalyticalTableColumnDefinition): ReactNode {
  const h = c.Header as unknown;
  if (typeof h === 'function') { try { return (h as (x: unknown) => ReactNode)({ column: c }); } catch { return ''; } }
  return (h as ReactNode) ?? '';
}

/**
 * Tabelle, die auf Handy und Tablet hochkant (bis KARTEN_BIS) als Kartenliste erscheint: Überschrift aus der/den ersten Spalte(n),
 * darunter je Spalte „Bezeichnung: Wert“ in zwei Spalten. Auf größeren Bildschirmen eine normale AnalyticalTable.
 * Spalten ohne Überschrift (Aktionen, Auswahlkästchen) stehen in der Karte unten als eigene, umbrechende Zeile –
 * früher fielen sie weg, die Funktion fehlte auf dem Telefon; stehen sie ganz vorn (Auswahl), bleiben sie neben dem Titel.
 * `onRowClick` wirkt auch auf die Karte. Sortieren, Filtern und Gruppieren im Spaltenkopf gibt es in der Kartenansicht nicht.
 */
export function ResponsiveTable({ columns, data, titelSpalten = 1, aktionenImTitel, hervorheben, noDataText, ansicht, ansichtId, ...rest }: Props) {
  const klein = useKlein(KARTEN_BIS);
  const [anzahl, setAnzahl] = useState(SEITE);
  const auto = useTabellenAutomatik(columns, rest, ansicht !== false && !klein, ansichtId);
  if (!klein) return auto.rahmen(<ZeilenTabelle minRows={1} columns={auto.spalten} data={data} noDataText={noDataText} {...auto.props} />);
  if (!data.length) return <div className="portal-empty" style={{ padding: '0.75rem 1rem' }}>{noDataText ?? 'Keine Daten'}</div>;
  const mitText = columns.map((c) => ({ c, text: beschriftung(c) }));
  // Titel: führende Spalten ohne Überschrift (Auswahlkästchen) und danach die ersten `titelSpalten` Spalten
  let ende = 0;
  while (ende < mitText.length && !mitText[ende].text && typeof mitText[ende].c.Cell === 'function') ende++;
  ende = Math.min(mitText.length, ende + titelSpalten);
  const kopf = mitText.slice(0, ende);
  const felder = mitText.slice(ende).filter((x) => x.text);
  // Spalten ohne Überschrift mit eigener Zelle: Aktionen, Auswahl – in der Karte als eigene Zeile
  const aktionen = mitText.slice(ende).filter((x) => !x.text && typeof x.c.Cell === 'function');
  const klick = (rest as { onRowClick?: (e: never) => void }).onRowClick;
  const status = kartenStatus(rest);
  return (
    <div className="portal-rt">
      {data.slice(0, anzahl).map((r, i) => (
        <div key={i} className={`portal-rt__karte${hervorheben?.(r) ? ' portal-rt__karte--hervor' : ''}${klick ? ' portal-rt__karte--klick' : ''}${status(r)}`}
             onClick={klick ? (e) => {
               if ((e.target as HTMLElement).closest?.(BEDIENBAR)) return;
               klick({ detail: { row: { original: r, values: r, index: i } } } as never);
             } : undefined}>
          <div className="portal-rt__titel">
            {kopf.map((x, j) => <span key={j}>{zelle(x.c, r)}</span>)}
            {aktionenImTitel && aktionen.length > 0 && <span className="portal-rt__titel-aktionen">{aktionen.map((x, j) => <span key={j}>{zelle(x.c, r)}</span>)}</span>}
          </div>
          <div className="portal-rt__felder">
            {felder.map((x, j) => {
              const w = zelle(x.c, r);
              // leere Zelle (z. B. „kein Feiertag“): keine Beschriftung ohne Wert – die Karte bleibt kurz (iPhone-Prüfung 19.12.2026)
              if (w == null || w === '' || w === false) return null;
              return (
                <div key={j} className="portal-rt__feld">
                  <span className="portal-rt__label">{x.text}</span>
                  <span className="portal-rt__wert">{w}</span>
                </div>
              );
            })}
          </div>
          {!aktionenImTitel && aktionen.length > 0 && <div className="portal-rt__aktionen">{aktionen.map((x, j) => <span key={j}>{zelle(x.c, r)}</span>)}</div>}
        </div>
      ))}
      {data.length > anzahl && (
        <button type="button" className="portal-rt__mehr" onClick={() => setAnzahl(anzahl + SEITE)}>
          Weitere {Math.min(SEITE, data.length - anzahl)} von {data.length - anzahl} anzeigen
        </button>
      )}
    </div>
  );
}

/**
 * Gruppierbare Tabellen: In Gruppenzeilen gibt es kein row.original – Zellen der Seite (row.original.x) liefen dort auf einen
 * Fehler. Die gruppierte Spalte zeigt dort ihren Wert, die übrigen Spalten bleiben leer (sofern die Seite kein Aggregated angibt).
 */
const sicher = new WeakMap<AnalyticalTableColumnDefinition[], AnalyticalTableColumnDefinition[]>();
function gruppenSicher(columns: AnalyticalTableColumnDefinition[]): AnalyticalTableColumnDefinition[] {
  const da = sicher.get(columns);
  if (da) return da;
  const neu = columns.map((c) => {
    const zelle = c.Cell;
    const x: AnalyticalTableColumnDefinition = { ...c, Aggregated: c.Aggregated ?? (() => null) };
    if (typeof zelle === 'function') {
      const sichereZelle = (p: { row?: { original?: unknown }; cell?: { isGrouped?: boolean }; value?: unknown }) => {
        if (!p.row || p.row.original) return (zelle as (p: unknown) => ReactNode)(p);
        const roh = p.value == null ? '' : String(p.value);
        // Gruppenwert selbst (z. B. Datum der Tagesgruppe in FI-Belege): die Zelle der Seite darf ihn formatieren (dat → 17.12.2026
        // statt 2026-12-17) – liest sie row.original, scheitert sie hier und es bleibt beim Rohwert
        if (p.cell?.isGrouped) { try { return (zelle as (p: unknown) => ReactNode)(p); } catch { return roh; } }
        return roh;
      };
      x.Cell = sichereZelle as unknown as AnalyticalTableColumnDefinition['Cell'];
    }
    return x;
  });
  sicher.set(columns, neu);
  return neu;
}

/**
 * Filter und Sortierung für jede Tabelle (Spaltenkopf), Stand in der Variante der Seite. Tabellen in Dialogen und Popovers
 * filtern und sortieren auch, melden sich aber nicht an (ihr Stand bleibt nur bis zum Schließen).
 */
function useTabellenAutomatik(columns: AnalyticalTableColumnDefinition[], rest: Omit<TabellenProps, 'columns' | 'data'>, an: boolean, ansichtId?: string) {
  const speicher = useContext(TabellenSpeicherContext);
  const r = rest as Record<string, unknown>;
  const gesichert = useMemo(() => (r.groupable ? gruppenSicher(columns) : columns), [columns, r.groupable]);
  const aktiv = an && !r.tableInstance && !r.tableHooks;
  const ids = useMemo(() => gesichert.map(spaltenId), [gesichert]);
  const id = ansichtId ?? tabellenKennung(ids);
  const huelle = useRef<HTMLSpanElement>(null);
  // Lage erst nach dem Einhängen bekannt: im Dialog/Popover → nicht anmelden
  const [lage, setLage] = useState<'offen' | 'seite' | 'dialog'>('offen');
  useLayoutEffect(() => {
    setLage(huelle.current?.closest('ui5-dialog, ui5-popover, ui5-responsive-popover') ? 'dialog' : 'seite');
  }, []);
  const gespeichert = aktiv && speicher && lage === 'seite' && !!id;
  useEffect(() => {
    if (!gespeichert) return;
    speicher!.melden(id, true);
    return () => speicher!.melden(id, false);
  }, [gespeichert, id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Vorgabe der Seite (initialState.sortBy/filters/groupBy) gilt, solange die Variante nichts anderes sagt
  const start = (r.reactTableOptions as { initialState?: { sortBy?: unknown; filters?: unknown; groupBy?: unknown } } | undefined)?.initialState;
  const vorgabe = useMemo(() => standLesen({ filter: start?.filters, sortierung: start?.sortBy, gruppierung: r.groupable ? start?.groupBy : undefined }),
    [JSON.stringify(start?.filters ?? null), JSON.stringify(start?.sortBy ?? null), JSON.stringify(start?.groupBy ?? null), r.groupable]); // eslint-disable-line react-hooks/exhaustive-deps
  const [lokal, setLokal] = useState<TabellenStand | null>(null);
  const stand = (gespeichert ? speicher!.stand[id] : lokal) ?? vorgabe;
  const t = useTabellenAnsicht({ spalten: gesichert, stand, onStand: (s) => (gespeichert ? speicher!.setzen(id, s) : setLokal(s)), aktiv });
  if (!aktiv) return { spalten: gesichert, props: rest, rahmen: (x: ReactNode) => x };
  const props = {
    ...t.tabelle, ...rest,
    // was die Seite ausdrücklich abschaltet (sortable={false}), bleibt aus
    filterable: r.filterable === false ? false : true, sortable: r.sortable === false ? false : true,
    reactTableOptions: { ...t.optionen, ...(r.reactTableOptions as object | undefined) },
  };
  return {
    spalten: t.spalten, props,
    // keine Hülle um die Tabelle: mit visibleRowCountMode="Auto" misst die AnalyticalTable die Höhe ihres direkten Elternteils –
    // eine Hülle mit display: contents ist 0 px hoch, die Tabelle zeigte dann nur eine Zeile (Benutzer, 09.12.2026).
    // Für die Prüfung „im Dialog?“ genügt ein unsichtbares Geschwister-Element.
    rahmen: (x: ReactNode) => <><span ref={huelle} hidden />{t.leiste}{x}</>,
  };
}

/** AnalyticalTable mit Filter und Sortierung im Spaltenkopf, gespeichert in der Variante der Seite (wie ResponsiveTable am Rechner) */
export function PortalTabelle({ columns, ansicht, ansichtId, ...rest }: TabellenProps) {
  const auto = useTabellenAutomatik(columns, rest, ansicht !== false, ansichtId);
  return auto.rahmen(<ZeilenTabelle columns={auto.spalten} {...(auto.props as Omit<TabellenProps, 'columns'>)} />);
}

/** höchstens so viele Textzeilen je Tabellenzeile, wenn sich die Höhe nach dem Inhalt richtet */
const MAX_ZEILEN = 4;
const ZEILE_PX = 18;

/**
 * Zeilenhöhe nach dem Inhalt (08.12.2026): Mit der kompakten Dichte am Rechner sind Tabellenzeilen 32 px hoch – Zellen mit
 * umbrechendem Text (Beschluss, Aufgabe, „Sitzung“ mit zweiter Zeile) wurden abgeschnitten und liefen in die nächste Zeile.
 * Gibt die Seite keine feste `rowHeight` vor, misst die Tabelle nach dem Zeichnen, ob Zellen höher sind als die Zeile, und
 * wächst um so viel (höchstens MAX_ZEILEN Textzeilen). Einzeilige Tabellen bleiben kompakt. Neu gemessen wird bei neuen
 * Daten oder Spalten und wenn sich die Breite ändert (Text bricht dann anders um).
 */
function ZeilenTabelle(props: ComponentProps<typeof AnalyticalTable>) {
  const huelle = useRef<AnalyticalTableDomRef>(null);
  const fest = props.rowHeight;
  const [hoehe, setHoehe] = useState<number | undefined>(undefined);
  const [runde, setRunde] = useState(0);
  const grund = useRef(0);
  // andere Zeilen-/Spaltenzahl oder Breite: von vorn messen (nicht bei jeder neuen Referenz – manche Seiten bauen die Listen
  // bei jedem Zeichnen neu; dazwischen wächst die Höhe nur, wenn neuer Inhalt mehr Platz braucht)
  const zeilen = (props.data as unknown[] | undefined)?.length ?? 0;
  const spalten = (props.columns as unknown[] | undefined)?.length ?? 0;
  useEffect(() => { setHoehe(undefined); }, [zeilen, spalten, runde]);
  useEffect(() => {
    const el = huelle.current;
    if (fest || !el || typeof ResizeObserver === 'undefined') return;
    let breite = el.parentElement?.clientWidth ?? 0;
    const ro = new ResizeObserver(() => {
      const b = el.parentElement?.clientWidth ?? 0;
      if (Math.abs(b - breite) > 8) { breite = b; setRunde((n) => n + 1); }
    });
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [fest]);
  // messen, sobald die Tabelle ihre Zeilen gezeichnet hat – sie tut das oft erst nach unserem Zeichnen (eigene Messung der
  // Breite, Nachladen, Blättern): darum bei jeder Änderung im Inneren erneut, gebündelt auf einen Frame
  useEffect(() => {
    const el = huelle.current;
    if (fest || !el) return;
    let f = 0;
    const messen = () => {
      f = 0;
      const zeile = el.querySelector<HTMLElement>('[role="row"][aria-rowindex]:not([aria-rowindex="1"]), [role="row"][aria-rowindex="1"] ~ [role="row"]');
      if (!zeile) return;
      const jetzt = zeile.getBoundingClientRect().height;
      if (!jetzt) return;
      if (hoehe === undefined) grund.current = jetzt; // Höhe einer Zeile ohne Zutun (32 kompakt, 44 Touch)
      // natürliche Höhe des Inhalts jeder Zelle (hängt nicht von der Zeilenhöhe ab) + Innenabstand der Zelle
      let noetig = 0;
      // gemessen an den Textzeilen selbst – Hüllen mit height: 100 % würden sonst mitwachsen
      const r = document.createRange();
      for (const z of el.querySelectorAll<HTMLElement>('[role="gridcell"]')) {
        let oben = Infinity, unten = -Infinity;
        const w = document.createTreeWalker(z, NodeFilter.SHOW_TEXT);
        for (let t = w.nextNode(); t; t = w.nextNode()) {
          if (!t.textContent?.trim()) continue;
          r.selectNodeContents(t);
          const b = r.getBoundingClientRect();
          if (!b.height) continue;
          oben = Math.min(oben, b.top); unten = Math.max(unten, b.bottom);
        }
        if (unten < oben) continue;
        const cs = getComputedStyle(z);
        noetig = Math.max(noetig, unten - oben + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + 6);
      }
      const ziel = Math.min(Math.max(Math.ceil(noetig), grund.current), grund.current + (MAX_ZEILEN - 1) * ZEILE_PX);
      // wachsen nur bei echtem Überstand; einmal gewachsen, auch wieder schrumpfen (breiteres Fenster, anderer Inhalt)
      if (hoehe === undefined ? noetig > jetzt + 1 : Math.abs(ziel - jetzt) > 1) setHoehe(ziel <= grund.current ? undefined : ziel);
    };
    const planen = () => { if (!f) f = requestAnimationFrame(messen); };
    const mo = new MutationObserver(planen);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    planen();
    // die Tabelle verteilt die Spaltenbreiten erst nach dem ersten Zeichnen – dann bricht Text anders um: nachmessen
    const spaeter = [setTimeout(planen, 300), setTimeout(planen, 1200)];
    return () => { mo.disconnect(); if (f) cancelAnimationFrame(f); spaeter.forEach(clearTimeout); };
  }, [fest, hoehe, zeilen, spalten, runde]);
  // Ref direkt an der Tabelle, ohne Hülle: visibleRowCountMode="Auto" richtet die Zeilenzahl nach der Höhe des direkten
  // Elternteils – eine Hülle mit display: contents (0 px) ließ nur eine Zeile übrig
  return <AnalyticalTable {...props} ref={huelle} rowHeight={fest ?? hoehe} headerRowHeight={props.headerRowHeight ?? (hoehe ? grund.current : undefined)} />;
}

const vorn = new WeakMap<AnalyticalTableColumnDefinition[], AnalyticalTableColumnDefinition[]>();
/**
 * Für Tabellen, die auf dem Telefon Tabelle bleiben müssen (Baum, Mehrfachauswahl, Gruppierung): Spalten ohne Überschrift
 * mit eigener Zelle (Zeilenaktionen) rücken dort direkt hinter die erste Spalte – sonst stehen sie ganz rechts und sind
 * erst nach weitem seitlichem Rollen zu sehen. Am Rechner bleibt die Reihenfolge. Das Ergebnis wird je Spaltenliste gemerkt
 * (gleiche Liste → dieselbe Referenz, die Tabelle baut sich nicht bei jedem Zeichnen neu auf).
 */
export function aktionenVorn(columns: AnalyticalTableColumnDefinition[]): AnalyticalTableColumnDefinition[] {
  if (!istKlein(KARTEN_BIS) || columns.length < 3) return columns;
  const da = vorn.get(columns);
  if (da) return da;
  const aktion = (c: AnalyticalTableColumnDefinition, i: number) => i > 0 && !c.Header && typeof c.Cell === 'function' && typeof c.accessor !== 'string';
  const neu = [columns[0], ...columns.filter(aktion), ...columns.filter((c, i) => i > 0 && !aktion(c, i))];
  vorn.set(columns, neu);
  return neu;
}
