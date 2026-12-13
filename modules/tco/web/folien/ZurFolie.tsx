/**
 * „Zur Folie“ (Vertrag Teil 2, Abschnitt 4): kleiner Knopf an jedem Diagramm des Vereinsmoduls. Er legt im gewählten
 * Tagesordnungspunkt einer offenen Vorstandssitzung eine Folie (Eintragsart FOLIE) mit diesem Diagramm an –
 * als Katalog-Diagramm (`schluessel`, Live-Daten zum Sitzungsjahr) oder mit den Festwerten der Grafik (`daten`, Stand heute).
 * Mit `typ` KENNZAHL bzw. TABELLE auch für Kacheln und Tabellen aus dem Katalog (immer mit `schluessel`): Layouts mit
 * passendem Bereich (Kennzahl: L13 Große Zahl, L03, L06, L09; Tabelle: L08, L05, L07, L23), Bereich = der erste passende.
 * Dazu die gesicherten eigenen Layouts (#655), die einen Bereich dieser Art haben (`eigenePassend`): dort zählt der beim
 * Sichern gewählte Typ je Bereich.
 *
 * Sichtbar nur mit tco.vorstand:folie und tco.vorstand:edit (Funktionsschalter „Folien in Sitzungen“ wirkt über die Rechte).
 * `FolienEcke` setzt den Knopf absolut in die rechte obere Ecke einer Grafik, ohne deren Layout zu verschieben;
 * `festwerte` baut die Festwerte aus den Daten einer Grafik (Grenzen wie der Server: 120 Kategorien, 8 Reihen).
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Button, Dialog, Input, MessageStrip, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { fehlerMelden } from '@core/fehler';
import { DIAGRAMM_ERSATZ } from '@core/components/diagramm';
import {
  DIAGRAMM_LAYOUTS, FESTWERTE_MAX, FREI_CODE, eigenesLayoutFest, folienUrl, kommentarBereich, layoutVon, mitKommentar,
  type BereichTyp, type DiagrammArt, type EigenesLayout, type FolieBereich, type Layout, type FolieDiagrammDaten, type FolienZiel, type ReihenTyp,
} from './folien';
import { LayoutMini } from './FolieVoransicht';
import './folien.css';
import { DIALOG_BREITE } from '@core/geraet';

/** Festwerte direkt oder erst beim Klick gebaut (spart die Arbeit bei jedem Zeichnen der Grafik) */
export type FestwerteQuelle = FolieDiagrammDaten | (() => FolieDiagrammDaten | null);
/** Angaben einer Grafik für „Zur Folie“: Katalog-Diagramm (`schluessel`) oder Festwerte (`daten`); Titel, App (`quelle`) */
export interface ZurFolieInfo {
  schluessel?: string; daten?: FestwerteQuelle; titel?: string; quelle?: string;
  /** Art des Inhalts (Vorgabe DIAGRAMM); KENNZAHL und TABELLE nur aus dem Katalog (`schluessel`) */
  typ?: ZielTyp;
  /** vorgewähltes Layout (muss zu `typ` passen, sonst gilt die Vorgabe), z. B. L05 „Diagramm + Kommentar“ für die Top-5-Konten */
  layout?: string;
  /**
   * mehrere Kennzahlen aus dem Katalog untereinander, je mit eigenem Kommentar daneben (Layout L26) – z. B. die Top-Konten
   * Platz 1 … 5; `text` beschriftet das Kommentarfeld im Dialog (z. B. „Platz 1: 8100 Beiträge“). Hat Vorrang vor `schluessel`.
   */
  kennzahlen?: { schluessel: string; text: string }[];
}
/** Art des Inhalts, den „Zur Folie“ anlegt */
export type ZielTyp = 'DIAGRAMM' | 'KENNZAHL' | 'TABELLE';
/** Layouts für mehrere Kennzahlen mit je einem Kommentar (`kennzahlen`) */
export const KENNZAHLEN_LAYOUTS = ['L26'] as const;
/** Kennzahl i in den i-ten Kennzahl-Bereich des Layouts (überzählige fallen weg) */
export function kennzahlenBereiche(l: Layout, schluessel: readonly string[]): FolieBereich[] {
  const ziele = l.bereiche.filter((b) => b.typen.includes('KENNZAHL'));
  return schluessel.slice(0, ziele.length).map((k, i) => ({ z: ziele[i].z, typ: 'KENNZAHL', schluessel: k }));
}

/** Schlüssel eines eigenen Layouts in der Auswahl */
const eigenSchluessel = (id: number) => `eigen:${id}`;
/**
 * Gesicherte eigene Layouts, die den Inhalt aufnehmen können: mindestens ein Bereich mit dem passenden Typ
 * (Diagramm; Kennzahl oder Große Zahl; Tabelle). Bei mehreren Kennzahlen muss jede einen Kennzahl-Bereich finden.
 */
export function eigenePassend(eigene: readonly EigenesLayout[], typ: ZielTyp, anzahl = 1): EigenesLayout[] {
  return eigene.filter((e) => {
    const l = eigenesLayoutFest(e);
    if (anzahl > 1) return l.bereiche.filter((b) => b.typen.includes('KENNZAHL')).length >= anzahl;
    return typ === 'DIAGRAMM' ? diagrammZiele(l, false).length > 0 : !!inhaltZiel(l, typ);
  });
}

/** Layouts je Art (die erste ist die Vorgabe) */
export const ZIEL_LAYOUTS: Record<ZielTyp, readonly string[]> = {
  DIAGRAMM: DIAGRAMM_LAYOUTS,
  KENNZAHL: ['L13', 'L03', 'L06', 'L09'],
  TABELLE: ['L08', 'L05', 'L07', 'L23'],
};
const ZIEL_TEXT: Record<ZielTyp, string> = { DIAGRAMM: 'Diagramm', KENNZAHL: 'Kennzahl', TABELLE: 'Tabelle' };

/** Farben der Vorlage (wie die Vereinsübersicht) – Festwerte brauchen Hex-Farben statt Theme-Variablen */
export const FOLIEN_FARBE = { blau: '#0070F2', orange: '#E76500', gruen: '#188918', rot: '#BB0000', lila: '#7800A4' } as const;
/** Ersatzfarben der Theme-Reihenfarben sapChart_OrderedColor_1…11 */
export const REIHEN_FARBEN = DIAGRAMM_ERSATZ;

const kuerzen = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);

export interface FestReihe { name: string; werte: readonly (number | null | undefined)[]; typ?: ReihenTyp; farbe?: string; gestrichelt?: boolean }

/**
 * Festwerte aus den Daten einer Grafik: Kategorien = x-Beschriftungen, je Reihe die Werte. Lücken am Ende fallen weg
 * (Linie endet), Lücken davor zählen 0. Mehr als 120 Kategorien: die letzten 120; mehr als 8 Reihen: die ersten 8.
 * Texte werden auf die Längen des Route-Schemas gekürzt (FESTWERTE_MAX in layouts.ts). `gestapelt`: Säulen übereinander.
 */
export function festwerte(titel: string, art: DiagrammArt, kategorien: readonly string[], reihen: readonly FestReihe[], optionen?: { gestapelt?: boolean }): FolieDiagrammDaten {
  const ab = Math.max(0, kategorien.length - FESTWERTE_MAX.kategorien);
  const werte = (w: FestReihe['werte']) => {
    const x = w.slice(ab, kategorien.length);
    let ende = x.length;
    while (ende > 0 && (x[ende - 1] === null || x[ende - 1] === undefined || Number.isNaN(x[ende - 1]))) ende--;
    return x.slice(0, ende).map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10_000) / 10_000 : 0));
  };
  return {
    titel: kuerzen(titel, FESTWERTE_MAX.titel), art,
    kategorien: kategorien.slice(ab).map((k) => kuerzen(String(k), FESTWERTE_MAX.kategorie)),
    serien: reihen.slice(0, FESTWERTE_MAX.serien).map((r) => ({
      name: kuerzen(r.name, FESTWERTE_MAX.name), werte: werte(r.werte),
      ...(r.typ ? { typ: r.typ } : {}), ...(r.farbe ? { farbe: r.farbe } : {}), ...(r.gestrichelt ? { gestrichelt: true } : {}),
    })),
    ...(optionen?.gestapelt ? { gestapelt: true } : {}),
  };
}

/** Eigene Angaben des Aufrufers über die Vorgaben der Grafik legen; `false` = kein Knopf */
export function folieInfo(eigen: ZurFolieInfo | false | undefined, vorgabe: ZurFolieInfo): ZurFolieInfo | null {
  if (eigen === false) return null;
  return { ...vorgabe, ...eigen, titel: eigen?.titel || vorgabe.titel, quelle: eigen?.quelle ?? vorgabe.quelle };
}

/** „Zur Folie“-Knopf in der rechten oberen Ecke einer Grafik (Rahmen position: relative, Knopf absolut) */
export function FolienEcke({ zurFolie, maxWidth, fuellen, children }: {
  zurFolie: ZurFolieInfo | null | undefined; maxWidth?: number | string;
  /** Inhalt (Karte) füllt die Höhe des Rahmens – z. B. Kacheln in einem Raster mit gleich hohen Zeilen */
  fuellen?: boolean;
  children: ReactNode;
}) {
  if (!zurFolie) return <>{children}</>;
  return (
    <div className={`portal-vs__zf-rahmen${fuellen ? ' portal-vs__zf-rahmen--fuellen' : ''}`} style={maxWidth !== undefined ? { maxWidth } : undefined}>
      {children}
      <ZurFolie {...zurFolie} titel={zurFolie.titel || ZIEL_TEXT[zurFolie.typ ?? 'DIAGRAMM']} className="portal-vs__zf-ecke" />
    </div>
  );
}

/**
 * Bereiche, die das Diagramm bekommen: der erste Diagrammbereich, der das aktuelle Jahr zeigt (L15: rechts); bei einem
 * Katalog-Diagramm im Vorjahresvergleich (L15) zusätzlich der Vorjahresbereich mit demselben Schlüssel.
 */
export function diagrammZiele(l: Layout, katalog: boolean): string[] {
  const moeglich = l.bereiche.filter((b) => b.typen.includes('DIAGRAMM'));
  const aktuell = moeglich.find((b) => b.versatz !== -1) ?? moeglich[0];
  if (!aktuell) return [];
  const vorjahr = katalog ? moeglich.filter((b) => b.versatz === -1 && b.z !== aktuell.z).map((b) => b.z) : [];
  return [...vorjahr, aktuell.z];
}

/**
 * Bereich und Bereichstyp für eine Kennzahl bzw. Tabelle: der erste Bereich, der den Typ erlaubt (Kennzahl auch als
 * Große Zahl, z. B. L13); null = das Layout hat keinen passenden Bereich.
 */
export function inhaltZiel(l: Layout, typ: 'KENNZAHL' | 'TABELLE'): { z: string; typ: BereichTyp } | null {
  const erlaubt: BereichTyp[] = typ === 'KENNZAHL' ? ['KENNZAHL', 'ZAHL'] : ['TABELLE'];
  const b = l.bereiche.find((x) => x.versatz !== -1 && erlaubt.some((t) => x.typen.includes(t))) ?? l.bereiche.find((x) => erlaubt.some((t) => x.typen.includes(t)));
  if (!b) return null;
  return { z: b.z, typ: erlaubt.find((t) => b.typen.includes(t))! };
}

/** Bereiche der neuen Folie für einen Katalog-Inhalt (Kennzahl, Tabelle oder Diagramm) */
export function katalogBereiche(l: Layout, typ: ZielTyp, schluessel: string): FolieBereich[] {
  if (typ === 'DIAGRAMM') return diagrammZiele(l, true).map((z) => ({ z, typ: 'DIAGRAMM', schluessel }));
  const z = inhaltZiel(l, typ);
  return z ? [{ z: z.z, typ: z.typ, schluessel }] : [];
}

/** Typ je Bereich für die Miniatur: die Zielbereiche mit dem Typ des Inhalts, die übrigen mit ihrer Vorgabe */
function zielTypen(l: Layout, typ: ZielTyp, katalog: boolean): Partial<Record<string, BereichTyp>> {
  if (typ !== 'DIAGRAMM') {
    const z = inhaltZiel(l, typ);
    return Object.fromEntries(l.bereiche.map((b) => [b.z, z && b.z === z.z ? z.typ : b.vorgabe]));
  }
  const z = diagrammZiele(l, katalog);
  return Object.fromEntries(l.bereiche.map((b) => [b.z, z.includes(b.z) ? 'DIAGRAMM' : b.vorgabe]));
}

const heuteIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
/** heute als TT.MM.JJJJ (Stand der Festwerte) */
const heuteText = () => new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' });
const datumText = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);

/** Knopf „Zur Folie“ – nur mit tco.vorstand:folie und tco.vorstand:edit; mit `text` als beschrifteter Knopf (z. B. „Auf Folie“) */
export function ZurFolie({ className, text, disabled, ...info }: ZurFolieInfo & { titel: string; className?: string; text?: string; disabled?: boolean }) {
  const can = useCan();
  const [offen, setOffen] = useState(false);
  if (!can('tco.vorstand:folie') || !can('tco.vorstand:edit')) return null;
  return (
    <>
      <Button design={text ? 'Default' : 'Transparent'} icon="add-coursebook" tooltip="Zur Folie" accessibleName={`Zur Folie: ${info.titel}`}
              className={text ? className : `portal-vs__zf-knopf${className ? ` ${className}` : ''}`} disabled={disabled}
              onClick={(e) => { e.stopPropagation(); setOffen(true); }}>{text}</Button>
      {offen && createPortal(<ZurFolieDialog info={info} onClose={() => setOffen(false)} />, document.body)}
    </>
  );
}

function ZurFolieDialog({ info, onClose }: { info: ZurFolieInfo & { titel: string }; onClose: () => void }) {
  const navigate = useNavigate();
  const [ziele, setZiele] = useState<FolienZiel[] | null>(null);
  const [sitzungId, setSitzungId] = useState<number | null>(null);
  const [topId, setTopId] = useState<number | null>(null);
  const mehrere = info.kennzahlen?.length ? info.kennzahlen : null;
  const katalog = !!(info.schluessel || mehrere);
  const typ: ZielTyp = mehrere ? 'KENNZAHL' : info.schluessel ? info.typ ?? 'DIAGRAMM' : 'DIAGRAMM';
  const moeglich: readonly string[] = mehrere ? KENNZAHLEN_LAYOUTS : ZIEL_LAYOUTS[typ];
  const [layout, setLayout] = useState<string>(info.layout && moeglich.includes(info.layout) ? info.layout : moeglich[0]);
  /** gesicherte eigene Layouts mit passendem Bereich; ein Fehler beim Laden lässt nur die festen Layouts übrig */
  const [eigene, setEigene] = useState<EigenesLayout[]>([]);
  useEffect(() => {
    let aktiv = true;
    api.get<{ eigene: EigenesLayout[] }>(folienUrl.layouts).then((r) => { if (aktiv) setEigene(eigenePassend(r.eigene ?? [], typ, mehrere?.length ?? 1)); }).catch(fehlerMelden('Eigene Layouts laden'));
    return () => { aktiv = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** gewähltes Layout: festes Layout oder eigenes (Bereiche nur mit ihrem gesicherten Typ) */
  const eigenGewaehlt = eigene.find((e) => eigenSchluessel(e.id) === layout) ?? null;
  const gewaehlt = (): Layout => (eigenGewaehlt ? eigenesLayoutFest(eigenGewaehlt) : layoutVon(layout));
  // ein Kommentar je Kennzahl (mehrere) bzw. einer für die Folie
  const [kommentare, setKommentare] = useState<string[]>(() => (mehrere ?? [null]).map(() => ''));
  const kommentarSetzen = (i: number, t: string) => setKommentare((k) => k.map((x, j) => (j === i ? t : x)));
  const [titel, setTitel] = useState(info.titel);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [fertig, setFertig] = useState<{ sitzung: FolienZiel; text: string } | null>(null);

  useEffect(() => {
    let aktiv = true;
    api.get<{ sitzungen: FolienZiel[] }>(folienUrl.ziele).then((r) => {
      if (!aktiv) return;
      const liste = r.sitzungen ?? [];
      setZiele(liste);
      // Vorgabe: nächste anstehende Sitzung (ab heute, früheste), sonst die neueste
      const heute = heuteIso();
      const naechste = liste.filter((s) => s.datum.slice(0, 10) >= heute).sort((a, b) => a.datum.localeCompare(b.datum))[0] ?? liste[0];
      if (naechste) { setSitzungId(naechste.id); setTopId(naechste.tops[0]?.id ?? null); }
    }).catch((e: Error) => { if (aktiv) { setZiele([]); setFehler(e.message); } });
    return () => { aktiv = false; };
  }, []);

  const sitzung = ziele?.find((s) => s.id === sitzungId) ?? null;
  const top = sitzung?.tops.find((t) => t.id === topId) ?? null;
  const layouts = useMemo(() => moeglich.map((c) => layoutVon(c)), [moeglich]);
  const nameVon = (l: Layout) => (l.code === FREI_CODE ? `„${l.name}“` : l.code);
  /** Bereiche des Inhalts (ohne Kommentar) für ein Layout */
  const inhalt = (l: Layout): FolieBereich[] => (mehrere
    ? kennzahlenBereiche(l, mehrere.map((k) => k.schluessel))
    : info.schluessel ? katalogBereiche(l, typ, info.schluessel) : diagrammZiele(l, false).slice(-1).map((z) => ({ z, typ: 'DIAGRAMM' as const })));
  const art = mehrere ? 'Katalog-Kennzahlen (aktuelle Daten zum Sitzungsjahr), je mit Kommentar' : info.schluessel ? `Katalog-${ZIEL_TEXT[typ]} (aktuelle Daten zum Sitzungsjahr)` : `Festwerte der Grafik, Stand ${heuteText()}`;

  async function anlegen() {
    if (!sitzung || !top) return;
    setBusy(true); setFehler(null);
    try {
      const l = gewaehlt();
      const ziele = diagrammZiele(l, !!info.schluessel);
      let bereiche: FolieBereich[];
      if (mehrere) {
        bereiche = kennzahlenBereiche(l, mehrere.map((k) => k.schluessel));
        if (!bereiche.length) throw new Error(`Layout ${nameVon(l)} hat keinen Bereich für Kennzahlen.`);
      } else if (info.schluessel) {
        bereiche = katalogBereiche(l, typ, info.schluessel);
        if (!bereiche.length) throw new Error(`Layout ${nameVon(l)} hat keinen Bereich für ${typ === 'KENNZAHL' ? 'Kennzahlen' : 'Tabellen'}.`);
      } else {
        if (!ziele.length) throw new Error(`Layout ${nameVon(l)} hat keinen Bereich für Diagramme.`);
        const z = ziele[ziele.length - 1];
        const d = typeof info.daten === 'function' ? info.daten() : info.daten;
        if (!d || !d.kategorien.length || !d.serien.length) throw new Error('Die Grafik hat keine Werte für eine Folie.');
        bereiche = [{ z, typ: 'DIAGRAMM', schluessel: null, daten: { ...d, stand: heuteText(), quelle: kuerzen(info.quelle ?? d.quelle ?? '', FESTWERTE_MAX.quelle) || null } }];
      }
      const t = titel.trim();
      const mk = mitKommentar(l, bereiche, kommentare);
      await api.post(folienUrl.eintraege(top.id), {
        art: 'FOLIE', text: t,
        folie: {
          layout: l.code, titel: t, kopf: `TOP ${top.nr} · ${top.titel}`, bereiche: mk.bereiche, notizen: mk.notizen,
          ...(eigenGewaehlt ? { eigen: { name: eigenGewaehlt.name, bereiche: eigenGewaehlt.bereiche } } : {}),
        },
      });
      const text = `Folie „${t}“ in ${sitzung.nr}, TOP ${top.nr} ${top.titel} angelegt.`;
      toast(`${text} Weiter mit „Zur Sitzung“.`, 5000);
      setFertig({ sitzung, text });
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  // Wohin der Kommentar kommt: freier Textbereich des Layouts oder (ohne Textbereich) die Notizen der Folie
  const lGewaehlt = gewaehlt();
  const kommentarImText = !!kommentarBereich(lGewaehlt, inhalt(lGewaehlt).map((b) => b.z));
  const textLayout = layouts.find((l) => kommentarBereich(l, inhalt(l).map((b) => b.z)));

  const zurSitzung = () => { const id = fertig?.sitzung.id; onClose(); if (id) navigate(`/tco/vorstand/${id}`); };

  return (
    <Dialog open headerText={`Zur Folie – ${info.titel}`} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={fertig ? <>
              <Button design="Emphasized" icon="meeting-room" onClick={zurSitzung}>Zur Sitzung</Button>
              <Button onClick={onClose}>Schließen</Button>
            </> : <>
              <Button design="Emphasized" disabled={busy || !top || !titel.trim()} onClick={anlegen}>Folie anlegen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {fertig ? (
        <MessageStrip design="Positive" hideCloseButton>{fertig.text} Die Folie lässt sich in der Sitzung bearbeiten, als Voransicht zeigen und herunterladen.</MessageStrip>
      ) : !ziele ? (
        <BusyIndicator active size="S" style={{ display: 'block' }} />
      ) : !ziele.length ? (
        <MessageStrip design="Information" hideCloseButton>
          Keine offene Sitzung – Folien lassen sich nur in Sitzungen anlegen, die noch nicht freigegeben sind. Bitte zuerst unter
          „Vorstandssitzungen“ eine Sitzung mit Tagesordnung anlegen.
        </MessageStrip>
      ) : (
        <div className="portal-vs__zf-dialog">
          <Text className="portal-muted portal-vs__folie-hilfe">
            {ZIEL_TEXT[typ]}: {info.titel} · {art}{info.quelle ? ` · aus „${info.quelle}“` : ''}
          </Text>
          <FormGrid>
            <FieldBox label="Sitzung" required>
              <Select accessibleName="Sitzung" onChange={(e) => {
                const id = Number((e.detail.selectedOption as HTMLElement).dataset.id);
                setSitzungId(id);
                setTopId(ziele.find((s) => s.id === id)?.tops[0]?.id ?? null);
              }}>
                {ziele.map((s) => <Option key={s.id} data-id={String(s.id)} selected={s.id === sitzungId}>{`${s.nr} · ${datumText(s.datum)} · ${s.titel}`}</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="Tagesordnungspunkt" required>
              {sitzung && sitzung.tops.length ? (
                <Select accessibleName="Tagesordnungspunkt" onChange={(e) => setTopId(Number((e.detail.selectedOption as HTMLElement).dataset.id))}>
                  {sitzung.tops.map((t) => <Option key={t.id} data-id={String(t.id)} selected={t.id === topId}>{`TOP ${t.nr} · ${t.titel}`}</Option>)}
                </Select>
              ) : <Text className="portal-muted">Die Sitzung hat noch keine Tagesordnungspunkte.</Text>}
            </FieldBox>
            <FieldBox label="Titel der Folie" required wide>
              <Input value={titel} maxlength={200} placeholder="Überschrift der Folie" valueState={titel.trim() ? 'None' : 'Negative'}
                     onInput={(e) => setTitel(e.target.value)} />
            </FieldBox>
          </FormGrid>
          <div className="portal-vs__folie-abschnitt">Layout</div>
          <div className="portal-vs__folie-layouts" role="radiogroup" aria-label="Layout">
            {layouts.map((l) => (
              <button key={l.code} type="button" role="radio" aria-checked={l.code === layout}
                      className={`portal-vs__folie-lwahl${l.code === layout ? ' portal-vs__folie-lwahl--an' : ''}`}
                      title={l.beschreibung} onClick={() => setLayout(l.code)}>
                <LayoutMini layout={l} typen={zielTypen(l, typ, katalog)} breite={96} />
                <span className="portal-vs__folie-lcode">{l.code}</span>
                <span className="portal-vs__folie-lname">{l.name}</span>
              </button>
            ))}
            {eigene.map((e) => {
              const k = eigenSchluessel(e.id);
              const l = eigenesLayoutFest(e);
              return (
                <button key={k} type="button" role="radio" aria-checked={k === layout}
                        className={`portal-vs__folie-lwahl portal-vs__folie-lwahl--eigen${k === layout ? ' portal-vs__folie-lwahl--an' : ''}`}
                        title={`Eigenes Layout${e.von ? ` von ${e.von}` : ''}`} onClick={() => setLayout(k)}>
                  <LayoutMini layout={l} breite={96} />
                  <span className="portal-vs__folie-lcode">eigen</span>
                  <span className="portal-vs__folie-lname">{e.name}</span>
                </button>
              );
            })}
          </div>
          <div className="portal-vs__folie-abschnitt">{mehrere ? 'Kommentar je Kennzahl (optional, steht daneben)' : 'Kommentar (optional)'}</div>
          {mehrere ? mehrere.map((k, i) => (
            <div key={k.schluessel} className="portal-vs__zf-kommentar">
              <Text className="portal-vs__zf-kommentar-text">{k.text}</Text>
              <TextArea rows={2} value={kommentare[i]} maxlength={10_000} accessibleName={`Kommentar zu ${k.text}`} placeholder="z. B. höher wegen Sommerfest"
                        onInput={(e) => kommentarSetzen(i, e.target.value)} />
            </div>
          )) : (
            <TextArea rows={3} value={kommentare[0]} maxlength={10_000} accessibleName="Kommentar auf der Folie" style={{ width: '100%' }}
                      placeholder="Was soll man sehen? z. B. „Bewirtung höher wegen Sommerfest“ – eine Zeile je Punkt"
                      onInput={(e) => kommentarSetzen(0, e.target.value)} />
          )}
          {!mehrere && kommentare[0].trim() && !kommentarImText && (
            <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.25rem' }}>
              {`${nameVon(lGewaehlt)} hat keinen Textbereich – der Kommentar steht in den Notizen der Folie.`}
              {textLayout && <> <Button design="Transparent" onClick={() => setLayout(textLayout.code)}>{`${textLayout.code} „${textLayout.name}“ nehmen`}</Button></>}
            </MessageStrip>
          )}
          <Text className="portal-muted portal-vs__folie-hilfe">
            {mehrere
              ? 'Die Kennzahlen stehen untereinander, jeder Kommentar rechts neben seiner Kennzahl; Werte und Kommentare lassen sich in der Sitzung ändern.'
              : typ === 'DIAGRAMM'
              ? 'Das Diagramm kommt in den ersten Diagrammbereich (Vorjahresvergleich L15: rechts, ein Katalog-Diagramm links zusätzlich als Vorjahr); weitere Bereiche (Kennzahlen, Text) bleiben leer und lassen sich in der Sitzung füllen.'
              : `Die ${ZIEL_TEXT[typ]} kommt in den ersten passenden Bereich${typ === 'KENNZAHL' ? ' (L13: als Große Zahl)' : ''}; weitere Bereiche bleiben leer und lassen sich in der Sitzung füllen.`}
          </Text>
        </div>
      )}
    </Dialog>
  );
}
