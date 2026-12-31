import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { feld } from '@core/components/Varianten';
import {
  Button, DateRangePicker, FlexBox, Label, Link, MessageStrip, ObjectStatus, Option, Popover, SegmentedButton,
  SegmentedButtonItem, Select, Text, Title,
} from '@ui5/webcomponents-react';
import { aktionenVorn, KARTEN_BIS, PortalTabelle } from '@core/components/ResponsiveTable';
import { BREITE, useKlein } from '@core/geraet';
import type { MenuEntry } from '@core/components/MenuButton';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ImportKnopf } from '@core/components/ImportDialog';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { MenuButton } from '@core/components/MenuButton';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { dat, eur, wtag } from '../util';
import {
  BelegeDialog, GegenkontoDialog, KontoBox, NotizenDialog, StornoDialog, ZahlungenDialog, ZuordnenDialog, useWarnungen,
  FiProjektDialog,
} from './FiDialoge';
import { BankimportDialog } from './FiBankimport';
import { KontoblattDialog } from './FiKontoblatt';
import { PeriodenDialog } from './FiPerioden';
import { KontoauszuegeDialog } from './FiAuszuege';
import { auszuegeOeffnen, useAuszuegeGespeichert, useAuszugBuchen, type AuszugWunsch } from './auszug';
import { TrefferDialog } from './FiTreffer';
import { AutomatikDialog } from './FiAutomatik';
import { UeberweisungDialog } from './FiUeberweisung';
import { GeldkontoDialog } from './FiGeldkonto';
import { KontierungDialog } from './FiKontierung';
import { kassenKonten, KassensturzDialog } from './FiKassensturz';
import { TKontenDialog, TKontenSicht } from './FiTKonten';
import { AblageFlaeche, useAblageZiel } from '@core/ablage';
import { fiBelegZiel } from './ablage';
import { F, ZEITRAEUME, betragFarbe, rechnungsKonto, zeitraum, type FiInit, type Liste, type RgStand, type Zeile } from './typen';
import { blattStart, zeitraumAusWert } from './zeitraumwert';
import { useEinstellung } from '@core/benutzerEinstellungen';
import { FiNeu } from './neu/FiNeu';
import { postenArt, postenOffen, postenText } from './neu/regeln';
import { AnsichtKnopf } from './neu/teile';
import './fi.css';

/** Kassensturz zu einem Tag (Übersicht): Hinweis „Gezählt“ in der Tageszeile */
interface GezaehltTag { id: number; stichtag: string; soll: number; gezaehlt: number; differenz: number; bemerkung: string | null; gezaehlt_von: string; zeuge: string | null }

/** Beschreibung: höchstens so viele Zeichen sichtbar (Spaltenbreite danach), voller Text im Tooltip (Benutzer, 14.12.2026) */
const TEXT_ZEICHEN = 60;
/** Breite eines Aktionssymbols am Rechner (Button + Abstand) */
const SYMBOL_PX = 36;
/** Karten auf dem Handy: so viele Buchungen auf einmal */
const KARTEN_SEITE = 100;

/**
 * Zahlungsstand einer Rechnung direkt unter der Rechnungsnummer (Benutzer, 15.12.2026: Teilzahlungen an der Zeile mit der
 * zugeordneten Rechnung statt über den Knopf „Teilzahlungen“ im App-Kopf). Nur bei mehreren Zahlungen, offenem Rest oder
 * Überzahlung – eine Rechnung, die mit einer Zahlung bezahlt ist, bleibt ohne Zusatz. Der Klick auf die Nummer zeigt die Zahlungen.
 */
function standText(s: RgStand | undefined): { text: string; state: 'Critical' | 'Information' | 'Positive' } | null {
  if (!s || !s.zahlungen) return null;
  if (s.offen > 0) return { text: `Teilzahlung · offen ${eur(s.offen)}`, state: 'Critical' };
  if (s.offen < 0) return { text: `Überzahlung ${eur(-s.offen)}`, state: 'Information' };
  if (s.zahlungen > 1) return { text: `bezahlt in ${s.zahlungen} Zahlungen`, state: 'Positive' };
  return null;
}

function RechnungMitStand({ rg, stand, onRechnung }: { rg: string; stand?: RgStand; onRechnung: (rg: string) => void }) {
  const t = standText(stand);
  const tip = stand ? `Gesamt ${eur(stand.betrag)} · gezahlt ${eur(stand.gezahlt)} · ${stand.zahlungen} ${stand.zahlungen === 1 ? 'Zahlung' : 'Zahlungen'}` : undefined;
  return (
    <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      <Link tooltip={tip} onClick={() => onRechnung(rg)}>{rg}</Link>
      {t && <div style={{ fontSize: 'var(--sapFontSmallSize)' }}><ObjectStatus state={t.state}>{t.text}</ObjectStatus></div>}
    </div>
  );
}

/**
 * Rechnungen einer Buchung: je Rechnung eine eigene Zeile (Benutzer, 14.12.2026). In die Tabellenzeile passen zwei –
 * bei mehr steht dort die erste und „+N weitere“, das alle untereinander in einem Popover zeigt.
 */
function RechnungsListe({ rechnungen, stand, onRechnung }: { rechnungen: string[]; stand: Record<string, RgStand>; onRechnung: (rg: string) => void }) {
  const id = `fi-rg-${useId().replace(/:/g, '')}`;
  const [offen, setOffen] = useState(false);
  const zeile = (rg: string) => <RechnungMitStand key={rg} rg={rg} stand={stand[rg]} onRechnung={(x) => { setOffen(false); onRechnung(x); }} />;
  if (rechnungen.length <= 2) return <div style={{ lineHeight: 1.3 }}>{rechnungen.map(zeile)}</div>;
  return (
    <div style={{ lineHeight: 1.3 }}>
      {zeile(rechnungen[0])}
      <Link id={id} tooltip={rechnungen.join('\n')} onClick={() => setOffen(true)}>+{rechnungen.length - 1} weitere</Link>
      {offen && (
        <Popover open opener={id} placement="Bottom" headerText={`${rechnungen.length} Rechnungen`} onClose={() => setOffen(false)}>
          <div style={{ lineHeight: 1.8, padding: '0 0.25rem' }}>{rechnungen.map(zeile)}</div>
        </Popover>
      )}
    </div>
  );
}

/**
 * Zeilenaktionen am Rechner direkt als Symbole mit Tooltip statt hinter „…“ (Benutzer, 14.12.2026). Ausgeblendete Aktionen
 * behalten ihren Platz, damit die Symbole von Zeile zu Zeile untereinander stehen.
 */
function AktionsSymbole({ items }: { items: MenuEntry[] }) {
  return (
    <FlexBox alignItems="Center" style={{ gap: '0.125rem' }}>
      {items.map((it) => (it.hidden
        ? <span key={it.text} style={{ width: SYMBOL_PX - 2, flex: 'none' }} />
        : <Button key={it.text} design="Transparent" icon={it.icon} tooltip={it.text} accessibleName={it.text} disabled={it.disabled}
                  onClick={(e) => { e.stopPropagation(); it.onClick(); }} />))}
    </FlexBox>
  );
}

/** Filter bleiben beim Seitenwechsel erhalten; Start: aktueller Monat, Konto 1200 */
const merk = { zr: 'monat', von: zeitraum('monat')![0], bis: zeitraum('monat')![1], konto: '1200', tab: 'alle' as 'alle' | 'ohne' | 'mit' | 'kontierung' | 'offen', sicht: 'liste' as 'liste' | 'tkonten' };

/** Bisherige oder neue Ansicht – jeder Benutzer schaltet selbst um (Knopf im Kopf), Vorgabe ist die bisherige */
export function FiBelege() {
  const ansicht = useEinstellung('fi.ansicht') === 'neu' ? <FiNeu /> : <FiBisher />;
  return <>{ansicht}<KontoauszuegeDialog /></>;
}

function FiBisher() {
  const can = useCan();
  const buchen = can('tco.fi:buchen');
  const storno = can('tco.fi:storno');
  /** Funktionsschalter (#232, F1): Bankimport und manuelle Buchung lassen sich einzeln abschalten */
  const an = useFunktion();
  const [init, setInit] = useState<FiInit | null>(null);
  const [zr, setZr] = useState(merk.zr);
  const [von, setVon] = useState(merk.von);
  const [bis, setBis] = useState(merk.bis);
  const [konto, setKonto] = useState(merk.konto);
  const [tab, setTab] = useState(merk.tab);
  /** Anzeigeoption: Buchungsliste oder T-Konten */
  const [sicht, setSicht] = useState(merk.sicht);
  /** Absprung aus der Zeile: T-Konten einer Buchung mit mehreren Gegenkontierungen */
  const [tkNr, setTkNr] = useState<string | null>(null);
  const [stand, setStand] = useState(0);
  const [liste, setListe] = useState<Liste | null>(null);
  const [geladen, setGeladen] = useState<{ von: string; bis: string; konto: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { warnungen, schliessen } = useWarnungen();
  /** Rechner: Zeilenaktionen als Symbole; Handy/Tablet hochkant: weiter das Menü „…“ */
  const symbole = !useKlein(KARTEN_BIS);
  /** Spalte „Notiz“ ist unter 1350 px Tabellenbreite ausgeblendet – dann gehört „Notizen“ zu den Symbolen */
  const notizSymbol = useKlein(1450);
  /** Handy: gekürzter Kopf (siehe actions) */
  const handy = useKlein(BREITE.handy);

  // Absprung aus verknüpften Objekten (z. B. Schadensmeldung): /tco/fi?buchung=<interne Nummer> öffnet die Belege der Buchung
  const [belege, setBelege] = useState<string | null>(() => new URLSearchParams(window.location.search).get('buchung'));
  const [belegRg, setBelegRg] = useState<string | null>(null);
  const [zuordnen, setZuordnen] = useState<string[] | null>(null);
  const [kontNr, setKontNr] = useState<string | null>(null);
  const [stornoZ, setStornoZ] = useState<Zeile | null>(null);
  const [notizZ, setNotizZ] = useState<Zeile | null>(null);
  const [projektZ, setProjektZ] = useState<Zeile | null>(null);
  const [gkZ, setGkZ] = useState<Zeile | null>(null);
  const [zahlRg, setZahlRg] = useState<string | undefined>(undefined);
  const [bank, setBank] = useState<false | 'bank' | 'manuell'>(false);
  const [auszugWunsch, setAuszugWunsch] = useState<AuszugWunsch | null>(null);
  useAuszugBuchen((k) => { setAuszugWunsch((w) => ({ konto: k, n: (w?.n ?? 0) + 1 })); setBank('bank'); });
  const [ok, setOk] = useState<string | null>(null);
  const [perioden, setPerioden] = useState(false);
  const [kontoblatt, setKontoblatt] = useState(false);
  const [treffer, setTreffer] = useState(false);
  /** Kontrollliste der Automatik; der Arbeitsvorrat springt mit ?automatik=1 bzw. ?automatik=belege direkt hinein */
  const [automatik, setAutomatik] = useState<false | 'zahlungen' | 'belege'>(() => {
    const q = new URLSearchParams(window.location.search).get('automatik');
    return q === '1' ? 'zahlungen' : q === 'belege' ? 'belege' : false;
  });
  const [ueberweisung, setUeberweisung] = useState(false);
  const [geldkonto, setGeldkonto] = useState(false);
  /** Kassensturz der Vereinskasse (Konto 1000) mit Zählhilfe; Differenz → manuelle Buchung vorbelegt */
  const [sturz, setSturz] = useState<false | { konto: string; stichtag?: string }>(false);
  /** Kassenstürze im geladenen Zeitraum je Stichtag (Hinweis „Gezählt“ in der Tageszeile); neu laden nach dem Dialog */
  const [stuerze, setStuerze] = useState<Record<string, GezaehltTag[]>>({});
  const [stuerzeStand, setStuerzeStand] = useState(0);
  /** Karten: höchstens so viele Buchungen auf einmal, weitere über „Weitere anzeigen“ (wie ResponsiveTable) */
  const [kartenAnzahl, setKartenAnzahl] = useState(KARTEN_SEITE);
  const [vorlage, setVorlage] = useState<{ konto: string; datum: string; text: string; betrag: number } | null>(null);
  /** #3: Datum liegt in einer abgeschlossenen Periode */
  const gesperrt = (d: string) => !!init?.abgeschlossenBis && d.slice(0, 7) <= init.abgeschlossenBis;

  Object.assign(merk, { zr, von, bis, konto, tab, sicht });

  useEffect(() => {
    api.get<FiInit>(`${F}/init${qs({ jahr: Number(bis.slice(0, 4)) })}`).then((i) => {
      setInit(i);
      if (konto && !i.konten.some((k) => k.konto === konto)) setKonto('');
    }).catch((e) => setError(e.message));
  }, [bis.slice(0, 4)]); // eslint-disable-line react-hooks/exhaustive-deps

  const laden = useCallback(async (p = { von, bis, konto }) => {
    if (!p.von || !p.bis) { setError('Bitte einen vollständigen Zeitraum angeben'); return; }
    setLoading(true); setError(null);
    try {
      setListe(await api.get<Liste>(`${F}/buchungen${qs(p)}`));
      setGeladen(p);
      setStand((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [von, bis, konto]);
  useEffect(() => { laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const neuLaden = () => geladen && laden(geladen);
  useAuszuegeGespeichert(() => { void neuLaden(); });

  const zeilen = liste?.zeilen ?? [];
  const ohne = zeilen.filter((z) => !z.anhaenge).length;
  const unvollstaendig = zeilen.filter((z) => !!z.rest).length;
  const gefiltert = zeilen.filter((z) => tab === 'alle' || (tab === 'ohne' ? !z.anhaenge : tab === 'kontierung' ? !!z.rest : tab === 'offen' ? postenOffen(z) : z.anhaenge > 0));
  const tage = [...new Set(gefiltert.map((z) => z.datum))];
  const salden = liste?.salden;
  const kontoName = init?.konten.find((k) => k.konto === geladen?.konto)?.name;
  const kasse = init ? kassenKonten(init.konten, init.manuellKonten) : [];
  const kasseStart = kasse.some((k) => k.konto === konto) ? konto : kasse.some((k) => k.konto === '1000') ? '1000' : kasse[0]?.konto ?? '';
  const istKasse = !!geladen?.konto && kasse.some((k) => k.konto === geladen.konto);
  useEffect(() => {
    if (!geladen || !istKasse) { setStuerze({}); return; }
    api.get<GezaehltTag[]>(`${F}/kassensturz/zeitraum${qs({ konto: geladen.konto, von: geladen.von, bis: geladen.bis })}`).then((l) => {
      const je: Record<string, GezaehltTag[]> = {};
      for (const p of l) (je[p.stichtag] ??= []).push(p);
      setStuerze(je);
    }).catch(() => setStuerze({}));
  }, [geladen, istKasse, stuerzeStand]);

  async function rechnungWaehlen(z: Zeile, rgnr: string) {
    if (!rgnr || !z.internenr) return;
    try {
      // Liste von Konto 8003/8009: genau diese Zeile. Sonst (Geldkonto): die ganze Buchung mit ihren Zeilen auf 8003/8009
      const r = await api.post<{ text: string; warnungen: string[] }>(`${F}/rechnung`, rechnungsKonto(z.konto) ? { internenr: z.internenr, konto: z.konto, posnr: z.posnr, rgnr } : { internenr: z.internenr, rgnr });
      setOk(r.text);
      if (r.warnungen.length) setError(r.warnungen.join('\n'));
      neuLaden();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Ablage (Drag & Drop, Strg+V): geöffnete Buchung bzw. offener Beleg für den Bankimport
  useAblageZiel(!buchen || !init?.paperless ? null
    : belege ? fiBelegZiel([belege], `Buchung ${belege}`, () => neuLaden())
    : fiBelegZiel([], 'FI-Beleg (offen, für den Bankimport)'));

  /** Zuordnen markiert alle Zeilen mit gleicher ext. Belegnummer am selben Tag (Sammelbeleg), sonst die interne Nummer */
  const ziele = (z: Zeile) => [...new Set(zeilen.filter((x) => x.internenr && (z.belnr ? x.belnr === z.belnr && x.datum === z.datum && x.konto === z.konto : x.internenr === z.internenr)).map((x) => x.internenr!))];

  /** Inhalt der Spalte „Rechnung“ – auch in der Karte auf dem Handy */
  function rechnungInhalt(z: Zeile) {
    const stand = liste?.rgStand ?? {};
    if (z.rgnr_txt) return <div style={{ lineHeight: 1.3 }}><RechnungMitStand rg={z.rgnr_txt} stand={stand[z.rgnr_txt]} onRechnung={setZahlRg} /></div>;
    // Aufteilung auf mehrere Rechnungen: Die Geldkonto-Zeile trägt selbst keine – alle Rechnungen der Buchung zeigen.
    // Eine weitere lässt sich nur zuordnen, solange eine Erlöszeile der Buchung noch keine hat.
    if (z.rechnungen?.length && !z.rechnungFrei) {
      return <RechnungsListe rechnungen={z.rechnungen} stand={stand} onRechnung={setZahlRg} />;
    }
    if (!z.rechnungMoeglich || !z.internenr || z.storniert || z.stornoZu || !buchen || z.betrag === 0) return '';
    if ((rechnungsKonto(z.konto) ? z.betrag > 0 : z.betrag < 0)) return ''; // nur Zahlungseingänge
    return (
      <Select style={{ width: '100%' }} onChange={(e) => rechnungWaehlen(z, (e.detail.selectedOption as HTMLElement).dataset.key ?? '')}>
        <Option data-key="" selected>{z.rechnungen?.length ? `${z.rechnungen.join(', ')} · weitere zuordnen …` : 'Rechnung zuordnen …'}</Option>
        {(liste?.rechnungen ?? []).map((r) => (
          <Option key={r.rgnr_txt} data-key={r.rgnr_txt}>{r.rgnr_txt} – {r.kunde} · offen {eur(r.offen)}</Option>
        ))}
      </Select>
    );
  }

  /** Zusätze unter der Beschreibung: Aufteilung, Gegenkontierungen, Storno, Projekt – Tabelle und Karte */
  function zusatz(z: Zeile) {
    return <>
      {z.split && <Label>{z.split}</Label>}
      {!!z.rest && <><br /><ObjectStatus state="Critical" showDefaultIcon>Kontierung unvollständig: {eur(Math.abs(z.rest))} offen</ObjectStatus></>}
      {z.gegen > 1 && z.internenr && <><br /><Link onClick={() => setTkNr(z.internenr)}>{z.gegen} Gegenkontierungen · T-Konten</Link></>}
      {postenText(z) && <><br />{postenOffen(z) ? <ObjectStatus state="Critical" showDefaultIcon>{postenArt(z)} offen</ObjectStatus> : <Label>{postenText(z)}</Label>}</>}
      {z.storniert && <ObjectStatus state="Negative"> storniert durch {z.storniert}</ObjectStatus>}
      {z.stornoZu && <ObjectStatus state="Critical"> Storno zu {z.stornoZu}</ObjectStatus>}
      {z.keinBeleg && <><br /><Label title={`${z.keinBeleg.von}, ${dat(z.keinBeleg.am.slice(0, 10))}`}>Kein Beleg nötig: {z.keinBeleg.grund}</Label></>}
      {z.projekt && <><br /><Link onClick={() => (buchen ? setProjektZ(z) : undefined)} tooltip="Mit diesem Projekt verknüpft">Projekt: {z.projekt.bezeichnung ?? z.projekt.projektnr}</Link></>}
    </>;
  }

  /** Zeilenaktionen – am Rechner Symbole bzw. Menü „…“, auf dem Handy Knöpfe und Menü in der Karte */
  function zeilenAktionen(z: Zeile) {
    const zuordnenE: MenuEntry = { text: 'Beleg zuordnen', icon: 'add-document', hidden: !buchen, onClick: () => setZuordnen(ziele(z)) };
    const anzeigenE: MenuEntry = { text: 'Belege anzeigen', icon: 'attachment', onClick: () => { setBelegRg(z.rgnr_txt); setBelege(z.internenr); } };
    const tkontenE: MenuEntry = { text: 'T-Konten der Buchung', icon: 'table-view', hidden: z.gegen < 2, onClick: () => setTkNr(z.internenr) };
    const frueherE: MenuEntry = { text: 'Beleg einer früheren Zahlung übernehmen', icon: 'history', hidden: !buchen || !z.gkonto, onClick: () => setGkZ(z) };
    const notizE: MenuEntry = { text: 'Notizen', icon: 'notes', onClick: () => setNotizZ(z) };
    const projektE: MenuEntry = { text: z.projekt ? 'Projekt ändern' : 'Mit Projekt verknüpfen', icon: 'chain-link', hidden: !buchen || !!z.stornoZu, onClick: () => setProjektZ(z) };
    const kontierungE: MenuEntry = {
      text: 'Kontierung ändern', icon: 'edit', hidden: !can('tco.fi:kontieren') || !z.internenr || !!z.storniert || !!z.stornoZu || gesperrt(z.datum), onClick: () => setKontNr(z.internenr),
    };
    const stornoE: MenuEntry = {
      text: gesperrt(z.datum) ? 'Stornieren (Periode abgeschlossen)' : 'Stornieren', icon: 'undo', hidden: !storno,
      disabled: !!z.storniert || !!z.stornoZu || gesperrt(z.datum), onClick: () => setStornoZ(z),
    };
    return { zuordnenE, anzeigenE, tkontenE, frueherE, notizE, projektE, kontierungE, stornoE };
  }

  /** Tageszeile eines Kassenkontos: Kassensturz zu diesem Tag (Stichtag = Tag der Gruppe) – Tabelle und Karten */
  function zaehlenKnopf(tag: string) {
    if (!geladen?.konto || !istKasse) return null;
    const oeffnen = (e: { stopPropagation: () => void }) => { e.stopPropagation(); setSturz({ konto: geladen.konto, stichtag: tag }); };
    // Hinweis (Torsten 21.12.2026): zu diesem Tag gibt es schon einen Kassensturz – maßgeblich ist der zuletzt gespeicherte
    const ps = stuerze[tag];
    const p = ps?.[ps.length - 1];
    if (p) {
      const saldo = salden?.art === 'bestand' ? salden.tag[tag] : undefined;
      // Buchbestand hat sich seit der Zählung geändert (z. B. Buchung nachträglich zu diesem Tag erfasst oder storniert)
      const veraltet = saldo !== undefined && Math.abs(saldo - p.soll) >= 0.01;
      const stimmt = Math.abs(p.differenz) < 0.01;
      const tip = [
        `Kassensturz zum ${dat(tag)}${ps.length > 1 ? ` (${ps.length}×, zuletzt gespeichert)` : ''}: gezählt ${eur(p.gezaehlt)} von ${p.gezaehlt_von}${p.zeuge ? `, Zeuge ${p.zeuge}` : ''}`,
        stimmt ? 'Kasse stimmte mit dem Buchbestand überein.' : `Differenz ${p.differenz > 0 ? '+' : ''}${eur(p.differenz)} zum damaligen Buchbestand ${eur(p.soll)}${p.bemerkung ? ` – ${p.bemerkung}` : ''}.`,
        veraltet ? `Achtung: Der Saldo dieses Tages ist inzwischen ${eur(saldo!)} (bei der Zählung ${eur(p.soll)}) – seitdem wurde zu diesem Tag gebucht oder storniert.` : '',
        buchen ? 'Klicken: Kassensturz öffnen (frühere Zählungen, PDF, erneut zählen).' : '',
      ].filter(Boolean).join('\n');
      // Spalte ist schmal: immer „Gezählt“, Differenz bzw. geänderter Saldo über Farbe/Symbol und Tooltip
      const text = 'Gezählt';
      const design = stimmt && !veraltet ? 'Positive' : 'Critical';
      return buchen
        ? <Button design={design === 'Positive' ? 'Positive' : 'Attention'} icon={stimmt && !veraltet ? 'accept' : 'alert'} tooltip={tip} onClick={oeffnen}>{text}</Button>
        : <span title={tip}><ObjectStatus state={design} showDefaultIcon>{text}</ObjectStatus></span>;
    }
    if (!buchen) return null;
    return <Button design="Transparent" icon="money-bills" tooltip={`Kassensturz zum ${dat(tag)}: Bargeld zählen und mit dem Saldo dieses Tages vergleichen`}
                   onClick={oeffnen}>Zählen</Button>;
  }

  /**
   * Handy und Tablet hochkant (bis KARTEN_BIS): Buchungen als Karten, nach Tagen gruppiert wie die Tabelle am Rechner
   * (Benutzer, 21.12.2026: „FI-Belege passen überhaupt nicht in die mobile Ansicht“ – die gruppierte Tabelle war nur mit
   * seitlichem Rollen lesbar, Betrag und Belege lagen außerhalb des Bildschirms). Karte im Stil der Kartenansicht
   * (.portal-rt): Beschreibung mit Betrag, Beleg- und Gegenkonto-Angaben, Rechnung, darunter die Zeilenaktionen.
   */
  function karte(z: Zeile, i: number) {
    const a = zeilenAktionen(z);
    const rg = rechnungInhalt(z);
    const zus = (z.split || z.gegen > 1 || z.storniert || z.stornoZu || z.projekt || z.keinBeleg) ? zusatz(z) : null;
    const gk = z.gkonto ? (buchen && z.internenr
      ? <Link onClick={() => setGkZ(z)} wrappingType="Normal">{z.gkonto} {z.gkontoName}</Link>
      : <>{z.gkonto} {z.gkontoName}</>) : null;
    return (
      <div key={`${z.internenr ?? 's'}-${z.konto}-${z.posnr ?? i}`} className={`portal-rt__karte fi-karte${z.storniert || z.stornoZu ? ' portal-rt__karte--status portal-rt__karte--Negative' : ''}`}>
        <div className="fi-karte__kopf">
          <Text maxLines={3} className="fi-karte__text">{z.text}</Text>
          <ObjectStatus state={betragFarbe(z.konto, z.betrag)} className="fi-karte__betrag">{eur(Math.abs(z.betrag))}</ObjectStatus>
        </div>
        <div className="fi-karte__info">
          <span>Beleg {z.internenr ?? '–'} · ext. {z.belnr || '–'}{geladen?.konto ? '' : ` · Konto ${z.konto}`}</span>
          {gk && <span>Gegenkonto {gk}</span>}
        </div>
        {zus && <div className="fi-karte__zusatz">{zus}</div>}
        {rg && <div className="fi-karte__rechnung">{rg}</div>}
        {z.letzteNotiz && <div className="fi-karte__notiz"><Text maxLines={2} style={{ color: 'inherit', fontSize: 'inherit' }}>Notiz: {z.letzteNotiz}</Text></div>}
        {z.sammel
          ? <div className="portal-rt__aktionen"><Label>{z.sammel} Buchungen</Label></div>
          : z.internenr && (
            <div className="portal-rt__aktionen fi-karte__aktionen">
              <Button design={z.anhaenge ? 'Positive' : 'Negative'} icon="attachment" tooltip="Belege anzeigen" onClick={() => { setBelegRg(z.rgnr_txt); setBelege(z.internenr); }}>{z.anhaenge} {z.anhaenge === 1 ? 'Beleg' : 'Belege'}</Button>
              {buchen && <Button design="Transparent" icon="add-document" tooltip="Beleg zuordnen" accessibleName="Beleg zuordnen" onClick={() => setZuordnen(ziele(z))} />}
              <Button design="Transparent" icon="notes" tooltip="Notizen" accessibleName="Notizen" onClick={() => setNotizZ(z)}>{z.notizen || ''}</Button>
              <span className="fi-karte__mehr"><MenuButton icon="overflow" design="Transparent" items={[a.tkontenE, a.frueherE, a.projektE, a.kontierungE, a.stornoE]} /></span>
            </div>
          )}
      </div>
    );
  }

  function kartenListe() {
    if (loading && !gefiltert.length) return <div className="portal-empty" style={{ padding: '0.75rem 1rem' }}>Lädt …</div>;
    if (!gefiltert.length) return <div className="portal-empty" style={{ padding: '0.75rem 1rem' }}>{geladen ? 'Keine Buchungen im Zeitraum' : 'Zeitraum und Konto wählen, dann „Go“'}</div>;
    const sortiert = [...gefiltert].sort((x, y) => (x.datum < y.datum ? 1 : x.datum > y.datum ? -1 : 0));
    const sichtbar = sortiert.slice(0, kartenAnzahl);
    const gruppen = new Map<string, Zeile[]>();
    for (const z of sichtbar) gruppen.set(z.datum, [...(gruppen.get(z.datum) ?? []), z]);
    return (
      <div className="portal-rt fi-karten">
        {[...gruppen].map(([tag, zs]) => (
          <section key={tag} className="fi-tag">
            <div className="fi-tag__kopf">
              <span className="fi-tag__datum">{wtag(tag)}, {dat(tag)} <Label>({sortiert.filter((z) => z.datum === tag).length})</Label></span>
              {salden && salden.tag[tag] !== undefined && <span className="fi-tag__saldo">{salden.art === 'bestand' ? 'Saldo' : 'Summe'} {eur(salden.tag[tag])}</span>}
              {zaehlenKnopf(tag)}
            </div>
            <div className="fi-tag__karten">{zs.map(karte)}</div>
          </section>
        ))}
        {sortiert.length > kartenAnzahl && (
          <button type="button" className="portal-rt__mehr" onClick={() => setKartenAnzahl(kartenAnzahl + KARTEN_SEITE)}>
            Weitere {Math.min(KARTEN_SEITE, sortiert.length - kartenAnzahl)} von {sortiert.length - kartenAnzahl} anzeigen
          </button>
        )}
      </div>
    );
  }

  const columns: AnalyticalTableColumnDefinition[] = useMemo(() => [
    {
      Header: 'Datum', accessor: 'datum', id: 'datum', width: 140, disableGroupBy: false,
      Cell: ({ value, row }: Cell) => (row.isGrouped
        ? <Text style={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{dat(value)} ({row.subRows.length})</Text>
        : dat(value)),
    },
    {
      // feste Breite für rund TEXT_ZEICHEN Zeichen; den übrigen Platz bekommt die Notiz
      Header: 'Beschreibung', accessor: 'text', width: Math.round(TEXT_ZEICHEN * 7.2) + 16, minWidth: 220,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        return (
          <div style={{ lineHeight: 1.3, padding: '0.25rem 0', overflow: 'hidden' }} title={z.text}>
            <Text maxLines={1}>{z.text}</Text>
            {(z.split || z.storniert || z.stornoZu) && <br />}
            {zusatz(z)}
          </div>
        );
      },
    },
    {
      Header: 'Gegenkonto', accessor: 'gkonto', width: 170, responsiveMinWidth: 1100,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (!z.gkonto) return '';
        return buchen && z.internenr
          ? <Link onClick={() => setGkZ(z)} wrappingType="Normal">{z.gkonto} {z.gkontoName}</Link>
          : <Text>{z.gkonto} {z.gkontoName}</Text>;
      },
    },
    {
      Header: 'Beleg', accessor: 'internenr', width: 115,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        return <div style={{ lineHeight: 1.3 }}><Text>{z.internenr ?? '–'}</Text><br /><Label>ext. {z.belnr || '–'}{geladen?.konto ? '' : ` · ${z.konto}`}</Label></div>;
      },
    },
    {
      Header: 'Betrag', accessor: 'betrag', width: 150, hAlign: 'End',
      Aggregated: ({ row }: Cell) => (salden && salden.tag[row.groupByVal] !== undefined
        ? <Text style={{ fontWeight: 'bold', whiteSpace: 'nowrap' }}>{salden.art === 'bestand' ? 'Saldo' : 'Summe'} {eur(salden.tag[row.groupByVal])}</Text> : null),
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        return <ObjectStatus state={betragFarbe(z.konto, z.betrag)}>{eur(Math.abs(z.betrag))}</ObjectStatus>;
      },
    },
    {
      Header: 'Belege', accessor: 'anhaenge', width: 120,
      // Tageszeile eines Kassenkontos: Kassensturz zu diesem Tag (Stichtag = Tag der Gruppe)
      Aggregated: ({ row }: Cell) => zaehlenKnopf(row.groupByVal),
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (z.sammel) return <Label>{z.sammel} Buchungen</Label>;
        const inhalt = (
          <FlexBox style={{ gap: '0.25rem' }}>
            <Button design={z.anhaenge ? 'Positive' : 'Negative'} icon="attachment" onClick={() => { setBelegRg(z.rgnr_txt); setBelege(z.internenr); }}>{z.anhaenge}</Button>
            {buchen && <Button design="Transparent" icon="add-document" tooltip="Beleg zuordnen – oder Datei hierher ziehen" onClick={() => setZuordnen(ziele(z))} />}
          </FlexBox>
        );
        // Datei direkt auf die Belegspalte ziehen → ablegen und dieser Buchung (bzw. dem Sammelbeleg) zuordnen
        return buchen && z.internenr && init?.paperless
          ? <AblageFlaeche ziel={fiBelegZiel(ziele(z), `Buchung ${z.internenr}`, () => neuLaden())}>{inhalt}</AblageFlaeche>
          : inhalt;
      },
    },
    {
      Header: 'Rechnung', accessor: 'rgnr_txt', width: 200, responsiveMinWidth: 1250,
      Cell: ({ row }: Cell) => rechnungInhalt(row.original as Zeile),
    },
    {
      // ohne feste Breite: nimmt den Platz, der neben der (jetzt schmaleren) Beschreibung frei bleibt
      Header: 'Notiz', accessor: 'notizen', minWidth: 160, responsiveMinWidth: 1350,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (!z.internenr) return '';
        return (
          <FlexBox alignItems="Center" style={{ gap: '0.25rem', overflow: 'hidden' }}>
            <Button design="Transparent" icon="notes" onClick={() => setNotizZ(z)}>{z.notizen || ''}</Button>
            <Text maxLines={2} style={{ fontSize: 'var(--sapFontSmallSize)' }}>{z.letzteNotiz ?? ''}</Text>
          </FlexBox>
        );
      },
    },
    {
      // Rechner: die Aktionen, die nicht schon als Knopf in der Zeile stehen (Belege zuordnen/anzeigen: Spalte „Belege“)
      Header: '', id: 'aktion', width: symbole ? (notizSymbol ? 5 : 4) * SYMBOL_PX + 12 : 60, disableSortBy: true,
      Cell: ({ row }: Cell) => {
        const z = row.original as Zeile;
        if (!z.internenr) return '';
        const { zuordnenE, anzeigenE, tkontenE, frueherE, notizE, projektE, kontierungE, stornoE } = zeilenAktionen(z);
        if (symbole) return <AktionsSymbole items={[tkontenE, frueherE, ...(notizSymbol ? [notizE] : []), projektE, kontierungE, stornoE]} />;
        return <MenuButton icon="overflow" design="Transparent" items={[zuordnenE, anzeigenE, tkontenE, frueherE, notizE, projektE, kontierungE, stornoE]} />;
      },
    },
  ].map((c) => (c.id === 'datum' || c.Aggregated ? c : { ...c, Aggregated: () => null })) as AnalyticalTableColumnDefinition[], [salden, liste, buchen, storno, geladen, init?.paperless, init?.abgeschlossenBis, init?.konten, init?.manuellKonten, symbole, notizSymbol, stuerze, istKasse]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <FlexBox direction="Column" style={{ gap: '0.5rem' }}>
      <FlexBox wrap="Wrap" alignItems="End" style={{ gap: '1rem' }}>
        <FlexBox direction="Column">
          <Label>Buchungszeitraum</Label>
          <FlexBox wrap="Wrap" style={{ gap: '0.5rem' }}>
            <Select style={{ width: '12rem' }} onChange={(e) => {
              const k = (e.detail.selectedOption as HTMLElement).dataset.key!;
              setZr(k);
              const z = zeitraum(k);
              if (z) { setVon(z[0]); setBis(z[1]); }
            }}>
              {ZEITRAEUME.map((z) => <Option key={z.key} data-key={z.key} selected={z.key === zr}>{z.text}</Option>)}
            </Select>
            <DateRangePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" delimiter=" – " placeholder="Von – Bis" style={{ width: '15rem', maxWidth: '100%' }}
                             value={von && bis ? `${von} – ${bis}` : ''} readonly={zr !== 'frei'}
                             onChange={(e) => {
                               const z = zeitraumAusWert(e.detail.value);
                               if (z) { setVon(z[0]); setBis(z[1]); } else { setVon(''); setBis(''); }
                             }} />
          </FlexBox>
        </FlexBox>
        <FlexBox direction="Column">
          <Label>Konto</Label>
          <KontoBox konten={init?.konten ?? []} value={konto} alle onChange={setKonto} style={{ width: '20rem', maxWidth: '100%' }} />
        </FlexBox>
        <Button design="Emphasized" icon="search" onClick={() => laden()}>Go</Button>
        <div style={{ flex: 1 }} />
        {salden && (
          <FlexBox style={{ gap: '2rem' }}>
            {salden.art === 'bestand' && <FlexBox direction="Column"><Label>Jahresanfang ({salden.quelle})</Label><Text>{eur(salden.jahresanfang)}</Text></FlexBox>}
            <FlexBox direction="Column">
              {/* Geldkonten: Bestand über die Jahre – alle anderen Konten: nur die Buchungen des Zeitraums */}
              <Label>{salden.art === 'bestand'
                ? `Saldo aktuell${salden.aktuellDatum ? ` (${dat(salden.aktuellDatum)})` : ''}`
                : `Summe im Zeitraum${geladen ? ` (${dat(geladen.von)} – ${dat(geladen.bis)})` : ''}`}</Label>
              <ObjectStatus state={salden.aktuell < 0 ? 'Negative' : 'Positive'}><b>{eur(salden.aktuell)}</b></ObjectStatus>
            </FlexBox>
          </FlexBox>
        )}
      </FlexBox>
    </FlexBox>
  );

  /**
   * Handy (bis 600 px): Kopf gekürzt auf Ansehen, Belege, Kasse, Kontrolle der Automatik (Benutzer, 21.12.2026: „kannst du gerne kürzen“) –
   * Bankimport (CSV-Datei), Geldkonto tauschen, Perioden und Trefferqualität bleiben am Rechner/Tablet.
   */
  const rechnerKopf = !handy;
  const actions = <>
    <AnsichtKnopf nach="neu" />
    {rechnerKopf && buchen && an('tco.fi.bankimport') && <ImportKnopf tooltip="Bankimport: Kontoauszug einlesen und neue Umsätze kontieren" onClick={() => setBank('bank')} />}
    {buchen && an('tco.fi.manuell') && <Button icon="add" onClick={() => setBank('manuell')}>Manuelle Buchung</Button>}
    {buchen && kasse.length > 0 && <Button icon="money-bills" tooltip="Bargeld der Vereinskasse nach Scheinen und Münzen zählen und mit dem Buchbestand vergleichen" onClick={() => setSturz({ konto: kasseStart })}>Kassensturz</Button>}
    {init?.paperless && <Button icon="qr-code" tooltip="Paperless-Belege mit Folgeaktion „Überweisung an Einreicher“: Vorschau und QR-Code zur Überweisung" onClick={() => setUeberweisung(true)}>Überweisung an Einreicher</Button>}
    {rechnerKopf && can('tco.fi:geldkonto') && <Button icon="journey-change" tooltip="Markierte Belege auf ein anderes Geldkonto umkontieren" onClick={() => setGeldkonto(true)}>Geldkonto tauschen</Button>}
    {rechnerKopf && <Button icon="monitor-payments" tooltip="Kontoauszüge als PDF ablegen und den Buchungen zuordnen" onClick={() => auszuegeOeffnen(null)}>Kontoauszüge</Button>}
    <Button icon="pdf-attachment" tooltip="Alle Einzelposten je Konto nach Buchungsdatum als PDF" onClick={() => setKontoblatt(true)}>Kontoblätter</Button>
    {rechnerKopf && <Button icon="locked" onClick={() => setPerioden(true)}>Perioden</Button>}
    {rechnerKopf && an('tco.fi.bankimport') && <Button icon="target-group" tooltip="Wie oft die Kontierungsvorschläge des Bankimports übernommen oder geändert wurden" onClick={() => setTreffer(true)}>Trefferqualität</Button>}
    {an('tco.fi.bankimport') && <Button icon="complete" tooltip="Zahlungseingänge buchen und Belege zuordnen lassen: Einstellung und Kontrollliste" onClick={() => setAutomatik('zahlungen')}>Automatik</Button>}
    <ChangeHistoryButton objectType="FIBELEG" objectKey={stornoZ?.internenr ?? belege ?? ''} />
  </>;

  return (
    <AppPage varianten={{ repid: 'tco.fi', ansicht: { zr, von, bis, konto, tab, sicht }, onAnwenden: (a) => { setSicht(feld(a, 'sicht', sicht)); setZr(feld(a, 'zr', zr)); setVon(feld(a, 'von', von)); setBis(feld(a, 'bis', bis)); setKonto(feld(a, 'konto', konto)); setTab(feld(a, 'tab', tab)); } }} title="FI-Belege" subtitle="Kontobewegungen, Belege aus Paperless, Bankimport und Storno" header={header} actions={actions}>
      {ueberweisung && <UeberweisungDialog onClose={() => setUeberweisung(false)} />}
      {geldkonto && <GeldkontoDialog onClose={(g) => { setGeldkonto(false); if (g) laden(); }} />}
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {ok && <MessageStrip design="Positive" onClose={() => setOk(null)} style={{ marginBottom: '0.5rem' }}>{ok}</MessageStrip>}
      {warnungen.length > 0 && <MessageStrip design="Critical" onClose={schliessen} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{warnungen.join('\n')}</MessageStrip>}
      {init?.abgeschlossenBis && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Perioden bis {init.abgeschlossenBis.slice(5, 7)}/{init.abgeschlossenBis.slice(0, 4)} sind abgeschlossen – darin keine Buchungen, Stornos oder Änderungen mehr.</MessageStrip>}
      {init && !init.paperless && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Paperless ist nicht eingerichtet – Belege können nicht angezeigt oder zugeordnet werden (TC Oberthal → Stammdaten).</MessageStrip>}

      <FlexBox alignItems="Center" justifyContent="SpaceBetween" style={{ margin: '0.25rem 0 0.5rem', gap: '1rem' }} wrap="Wrap">
        <Title level="H5">{geladen?.konto ? `${geladen.konto} ${kontoName ?? ''}` : 'Alle Konten'} · {dat(geladen?.von)} – {dat(geladen?.bis)}</Title>
        <FlexBox wrap="Wrap" style={{ gap: '1rem' }}>
          {sicht === 'liste' && (
            <SegmentedButton onSelectionChange={(e) => setTab((e.detail.selectedItems[0] as HTMLElement).dataset.key as typeof tab)}>
              <SegmentedButtonItem data-key="alle" selected={tab === 'alle'}>Alle ({zeilen.length})</SegmentedButtonItem>
              <SegmentedButtonItem data-key="ohne" selected={tab === 'ohne'}>Ohne Belege ({ohne})</SegmentedButtonItem>
              <SegmentedButtonItem data-key="mit" selected={tab === 'mit'}>Mit Belegen ({zeilen.length - ohne})</SegmentedButtonItem>
              {(unvollstaendig > 0 || tab === 'kontierung') && <SegmentedButtonItem data-key="kontierung" selected={tab === 'kontierung'}>Kontierung unvollständig ({unvollstaendig})</SegmentedButtonItem>}
              {(liste?.onlineOffen || tab === 'offen') && <SegmentedButtonItem data-key="offen" selected={tab === 'offen'}>Offen ({zeilen.filter(postenOffen).length})</SegmentedButtonItem>}
            </SegmentedButton>
          )}
          <SegmentedButton accessibleName="Anzeige" onSelectionChange={(e) => setSicht((e.detail.selectedItems[0] as HTMLElement).dataset.key as typeof sicht)}>
            <SegmentedButtonItem data-key="liste" icon="list" selected={sicht === 'liste'}>Liste</SegmentedButtonItem>
            <SegmentedButtonItem data-key="tkonten" icon="table-view" selected={sicht === 'tkonten'}>T-Konten</SegmentedButtonItem>
          </SegmentedButton>
        </FlexBox>
      </FlexBox>

      {sicht === 'tkonten' && <TKontenSicht filter={geladen} stand={stand} onBeleg={setBelege} />}

      {sicht === 'liste' && symbole && buchen && init?.paperless && (
        <Label wrappingType="Normal" style={{ display: 'block', marginBottom: '0.25rem' }}>
          Belege ablegen: Datei auf die Spalte „Belege“ einer Buchung ziehen – oder Belege öffnen und Screenshot mit Strg+V einfügen.
          Ohne Buchung (Strg+V auf dieser Seite, Ablagefeld links) entsteht ein offener Beleg, den der Bankimport vorschlägt.
        </Label>
      )}
      {sicht === 'liste' && !symbole && kartenListe()}
      {sicht === 'liste' && symbole && <PortalTabelle minRows={1}
        key={`${geladen?.von}|${geladen?.bis}|${geladen?.konto}|${tab}|${tage.length}`}
        columns={aktionenVorn(columns)}
        data={gefiltert}
        loading={loading}
        sortable
        groupable
        rowHeight={52}
        reactTableOptions={{
          initialState: { groupBy: ['datum'], sortBy: [{ id: 'datum', desc: true }], expanded: Object.fromEntries(tage.map((t) => [`datum:${t}`, true])) },
          autoResetExpanded: false,
        }}
        visibleRows={Math.max(gefiltert.length + tage.length, 1)}
        noDataText={geladen ? 'Keine Buchungen im Zeitraum' : 'Zeitraum und Konto wählen, dann „Go“'}
      />}

      {init && (
        <BankimportDialog open={!!bank} modus={bank || 'bank'} start={vorlage?.konto ?? konto} konten={init.konten} bankkonten={init.bankkonten} manuellKonten={init.manuellKonten} auszugKonten={init.auszugKonten} auszugWunsch={auszugWunsch}
                          rechnungen={liste?.rechnungen ?? []} vorlage={vorlage} onClose={() => { setBank(false); setAuszugWunsch(null); setVorlage(null); }}
                          onDone={(t, w) => { setOk(t); if (w.length) setError(w.join('\n')); neuLaden(); }} />
      )}
      {init && <KassensturzDialog open={!!sturz} konten={kasse} start={sturz ? sturz.konto : kasseStart} stichtag={sturz ? sturz.stichtag : undefined} buchen={buchen} differenz={buchen && an('tco.fi.manuell')} onClose={() => { setSturz(false); setStuerzeStand((n) => n + 1); }}
                                  onDifferenz={(k, d) => { setSturz(false); setStuerzeStand((n) => n + 1); setVorlage({ konto: k, ...d }); setBank('manuell'); }} />}
      <BelegeDialog internenr={belege} rgnr={belegRg} edit={buchen} onClose={() => { setBelege(null); setBelegRg(null); }} onChanged={neuLaden} />
      <ZuordnenDialog open={!!zuordnen} ziele={zuordnen ?? []} titel={`Dokumente zuordnen – ${zuordnen?.length ?? 0} Buchung(en) markiert`}
                      onClose={() => setZuordnen(null)} onDone={neuLaden} />
      <StornoDialog zeile={stornoZ} onClose={() => setStornoZ(null)} onDone={(t) => { toast(t); setOk(t); neuLaden(); }} />
      <KontierungDialog internenr={kontNr} onClose={() => setKontNr(null)} onDone={(t) => { toast(t); setOk(t); neuLaden(); }} />
      <TKontenDialog internenr={tkNr} onClose={() => setTkNr(null)} onBeleg={setBelege} />
      <NotizenDialog zeile={notizZ} onClose={() => setNotizZ(null)} onChanged={neuLaden} />
      <FiProjektDialog zeile={projektZ} projekte={init?.projekte ?? []} onClose={() => setProjektZ(null)} onDone={(t) => { toast(t); neuLaden(); }} />
      <GegenkontoDialog zeile={gkZ} onClose={() => setGkZ(null)} onDone={neuLaden} />
      <AutomatikDialog open={!!automatik} start={automatik || 'zahlungen'} edit={buchen} onClose={() => { setAutomatik(false); neuLaden(); }} />
      <TrefferDialog open={treffer} edit={buchen} onClose={() => setTreffer(false)} />
      {kontoblatt && <KontoblattDialog basis={F} start={blattStart(von, bis, konto)} onClose={() => setKontoblatt(false)} />}
      <PeriodenDialog open={perioden} jahr={Number(bis.slice(0, 4)) || new Date().getFullYear()} edit={can('tco.fi:periode')}
                      onClose={() => setPerioden(false)}
                      onChanged={(bis2) => setInit((i) => (i ? { ...i, abgeschlossenBis: bis2 } : i))} />
      <ZahlungenDialog open={zahlRg !== undefined} rgnr={zahlRg ?? null} onClose={() => setZahlRg(undefined)} />
    </AppPage>
  );
}
