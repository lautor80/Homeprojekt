import { Suspense, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { useKlein } from '@core/geraet';
import { useRestHoehe } from '@core/components/restHoehe';
import { feld } from '@core/components/Varianten';
import { useNavigate } from 'react-router-dom';
import {
  AnalyticalTable, Button, CheckBox, DatePicker, Dialog, FlexBox, Icon, Input, Label, Link, MessageStrip, ObjectStatus, Option, SegmentedButton,
  SegmentedButtonItem, Select, Text, Title,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Filter, Filters, HeaderKpi } from '@core/components/Filters';
import { einstellungLink } from '@core/einstellungen';
import { belegeText } from './belege';
import { useCan, useFunktion } from '@core/session';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { toast } from '@core/toast';
import { DocsDialog, InfoDialog, MailDialog, XRechnungDialog, type Doc, type MailRow, type XRes } from './dialogs';
import { MenuButton, T, betrag, dat, type KeyText, type ListRow } from './util';
import { ordnerBereit, ordnerMoeglich, ordnerStatus } from './ordner';
import { auftragAblegen } from './auftragAblage';
import { useAblage } from '@core/ablage';
import { nachAblegen, type NachablageArt } from './nachablage';
import { AblageOrdnerEinstellung } from './Ablageordner';
import { VersandDialog } from './VersandDialog';
import { BelegNeuDialog } from './beleg/BelegNeuDialog';
import { F_BELEG, R_BELEG } from './beleg/api';
import { symbole, terminText, type SymbolZustand } from './termin';
import { LEERER_STAND, standLesen, useTabellenAnsicht, type TabellenStand } from '@core/components/TabellenAnsicht';
import { nachSeite } from '@core/nachladen';
import { auswahlVorschlaege, hinderungsgrund, jeAuftrag, markenText, type AuftragVorschlag } from './eingang/auftragsvorschlag';
import { bestaetigen, vorschlaegeLaden } from './eingang/auftragsvorschlag-laden';
import { eingangInOrdner, uebernahmeText } from './eingang/uebernahme';
import { bereitZeilen, papiereText, type Papiere } from './bereit';
import { FAHRT_FILTER, istFahrtId, mitFahrten, passtZumFahrtFilter, rechnungenStand, zeilenId, type FahrtFilter, type FahrtZeile } from './fahrten';
import { FahrtHaken, FahrtStand } from './FahrtHaken';
import { RUECKMELDUNG_FILTER, passtZurRueckmeldung, rueckmeldungenStand, type RueckmeldungArt, type RueckmeldungFilter } from './rueckmeldung';
import { RueckmeldungFeld, RueckmeldungKarten, useRueckmeldung, type RueckmeldungSetzen } from './RueckmeldungFeld';
import { MONATE_ALLE, imMonat, monatsAuswahl } from './monat';
import './bereit.css';

// Detailansicht des Posteingangs für die Marke „Posteingang“ – erst beim ersten Öffnen geladen (eigenes Stück wie die App Posteingang)
const VorschlagDialog = nachSeite(() => import('./eingang/VorschlagDialog'), 'VorschlagDialog');

// Filter und Auswahl bleiben beim Wechsel ins Detail und zurück erhalten
const merk = {
  jahr: String(new Date().getFullYear()),
  monat: MONATE_ALLE,
  fakt: 'ALL',
  status: 'OPEN' as 'ALL' | 'OPEN' | 'READY' | 'DONE' | 'CLOSED',
  suche: '',
  ansicht: 'LIST' as 'LIST' | 'TREE',
  zahlung: 'ALL' as ZahlungFilter,
  // Filter „Posteingang“: nur Aufträge mit sicherem Zuordnungsvorschlag aus dem Posteingang
  posteingang: 'ALL' as PosteingangFilter,
  // Filter „Unternehmerrechnung“ und aufgeklappte Aufträge mit mehreren Fahrten
  fahrtRechnung: 'ALL' as FahrtFilter,
  // Filter „Rückmeldung“ der Frachtführer (Funktion transport.erinnerung) und das Geschäftsjahr davor
  rueckmeldung: 'ALL' as RueckmeldungFilter,
  jahrVorher: null as string | null,
  offeneFahrten: new Set<string>(),
  auswahl: new Set<string>(),
  // Tabellenansicht (Spalten, Filter, Sortierung) je Darstellung – Funktion transport.tabellen
  spaltenListe: { ...LEERER_STAND } as TabellenStand,
  spaltenBaum: { ...LEERER_STAND } as TabellenStand,
};

type PosteingangFilter = 'ALL' | 'VORSCHLAG';

/**
 * Posteingang-Vorschläge je Auftrag (Funktion „Posteingang“ + Rechte Posteingang bearbeiten und Aufträge ansehen): über einen Kontext,
 * damit die Spalten der Tabelle nicht neu gebaut werden müssen, wenn die Vorschläge (getrennt von den Zeilen) eintreffen.
 */
const VorschlagKontext = createContext<{ je: Map<string, AuftragVorschlag[]>; oeffnen: (nr: string) => void } | null>(null);

/** Marke „Posteingang“ neben der Auftragsnummer: Anzahl bzw. Trefferwert; Klick öffnet die Detailansicht des Posteingangs (nicht den Auftrag) */
function VorschlagMarke({ nr }: { nr: string }) {
  const k = useContext(VorschlagKontext);
  const l = k?.je.get(nr);
  if (!k || !l?.length) return null;
  const warn = l.some((v) => hinderungsgrund(v));
  const text = `Posteingang: ${l.length === 1 ? `E-Mail „${markenText(l)}“ (Trefferwert ${l[0].punkte})` : `${l.length} E-Mails`} passt zu diesem Auftrag – klicken zum Prüfen und Bestätigen`
    + (warn ? ` · ${l.map(hinderungsgrund).filter(Boolean).join(', ')}` : '');
  const auf = (e: MouseEvent | KeyboardEvent) => { e.stopPropagation(); e.preventDefault(); k.oeffnen(nr); };
  return (
    <span role="button" tabIndex={0} aria-label={text} title={text} className="ef-vorschlag-marke"
          onClick={auf} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') auf(e); }}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 3, height: 18, padding: '0 5px', borderRadius: 9, boxSizing: 'border-box', cursor: 'pointer',
            fontSize: 'var(--sapFontSmallSize)', lineHeight: 1, fontWeight: 'bold',
            color: 'var(--sapCriticalTextColor)', background: 'var(--sapWarningBackground)', border: '1px solid var(--sapCriticalColor)',
          }}>
      <Icon name={warn ? 'alert' : 'email'} aria-hidden="true" style={{ width: 12, height: 12, color: 'inherit' }} />
      {l.length > 1 ? l.length : l[0].punkte}
    </span>
  );
}

// Filter „Zahlung“ (Spalte Abrechnung, Recht transport.abrechnung:display)
type ZahlungFilter = 'ALL' | 'ANGELEGT' | 'OFFEN' | 'UEBERFAELLIG' | 'BEZAHLT';
const ZAHLUNG: { key: ZahlungFilter; text: string }[] = [
  { key: 'ALL', text: 'Alle' },
  { key: 'ANGELEGT', text: 'Nur angelegt' },
  { key: 'OFFEN', text: 'Abgerechnet, nicht bezahlt' },
  { key: 'UEBERFAELLIG', text: 'Zahlung überfällig' },
  { key: 'BEZAHLT', text: 'Bezahlt' },
];

/** Aussehen der Symbole angelegt · abgerechnet · bezahlt – Farben aus dem Theme, offen gestrichelt (nicht nur über die Farbe erkennbar) */
const SYMBOL_STIL: Record<SymbolZustand, CSSProperties> = {
  erledigt: { color: 'var(--sapInformativeColor, var(--sapInformationColor))', background: 'var(--sapInformationBackground)', border: '1px solid var(--sapInformationBorderColor)' },
  bezahlt: { color: 'var(--sapPositiveColor)', background: 'var(--sapSuccessBackground)', border: '1px solid var(--sapSuccessBorderColor)' },
  offen: { color: 'var(--sapContent_LabelColor)', background: 'transparent', border: '1px dashed var(--sapContent_LabelColor)' },
  ueberfaellig: { color: 'var(--sapCriticalColor)', background: 'var(--sapWarningBackground)', border: '1px solid var(--sapWarningBorderColor)' },
};
const SYMBOL_ICON = ['create-form', 'receipt', 'money-bills'];
const HINWEIS_FARBE: Partial<Record<SymbolZustand, string>> = { bezahlt: 'var(--sapPositiveTextColor)', ueberfaellig: 'var(--sapCriticalTextColor)' };

/** Zelle „Abrechnung“: drei Symbole, darunter ein kurzer Hinweis; Tooltip mit Datum bzw. Rechnungsnummer */
function AbrechnungZelle({ r }: { r: ListRow }) {
  if (!r.abrechnung) return null;
  const s = symbole(r.abrechnung, r.faktura, r.fakturadatum, r.anlagedatum);
  return (
    <FlexBox direction="Column" style={{ gap: '2px' }}>
      <FlexBox style={{ gap: '4px' }}>
        {s.symbole.map((x, i) => (
          <span key={i} role="img" aria-label={x.text} title={x.text}
                style={{ ...SYMBOL_STIL[x.zustand], display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 22, borderRadius: 6, boxSizing: 'border-box' }}>
            <Icon name={SYMBOL_ICON[i]} aria-hidden="true" style={{ width: 14, height: 14, color: 'inherit' }} />
          </span>
        ))}
      </FlexBox>
      <span style={{ fontSize: 'var(--sapFontSmallSize)', color: HINWEIS_FARBE[s.symbole[2].zustand] ?? 'var(--sapContent_LabelColor)', whiteSpace: 'nowrap' }}>{s.hinweis}</span>
    </FlexBox>
  );
}

/** Aufgeklappte Fahrten und das Abhaken: über einen Kontext, damit die Spalten der Tabelle nicht neu gebaut werden */
const FahrtKontext = createContext<{ offen: Set<string>; umschalten: (nr: string) => void; abhaken?: (nr: string, pos: number, da: boolean) => Promise<void> } | null>(null);
/** Zeile der Liste: Auftrag oder – aufgeklappt darunter – eine seiner Fahrten */
type Zeile = ListRow & { fahrt?: FahrtZeile };

const RueckmeldungKontext = createContext<RueckmeldungSetzen | undefined>(undefined);
/** Zelle „Rückmeldung Laden/Entladen“: Auswahl je Fahrt; beim Auftrag mit mehreren Fahrten der Stand */
function RueckmeldungZelle({ r, art }: { r: Zeile; art: RueckmeldungArt }) {
  const setzen = useContext(RueckmeldungKontext);
  const l = r.rueckmeldungen;
  if (!l) return null;
  if (r.fahrtenListe && !r.fahrt) {
    const s = rueckmeldungenStand(l, art);
    return s ? <ObjectStatus state={s.problem ? 'Negative' : s.da === s.alle ? 'Positive' : 'Critical'}>{s.da} von {s.alle} in Ordnung</ObjectStatus> : null;
  }
  const f = l.find((x) => x.pos === (r.fahrt?.pos ?? 1));
  const s = f && (art === 'L' ? f.laden : f.entladen);
  if (!f || !s?.status) return <span className="portal-muted">{s?.datum ? `Termin ${dat(s.datum)}` : ''}</span>;
  return <RueckmeldungFeld s={s} mail={f.mail} nr={r.auftragsnr} pos={f.pos} name={r.fahrt ? `${r.auftragsnr}-${f.pos}` : r.auftragsnr} art={art} onSetzen={setzen} />;
}

/** „▸ 4 Fahrten“ unter der Auftragsnummer: klappt die Fahrten auf und zu (öffnet nicht den Auftrag) */
function FahrtenKlappe({ r }: { r: ListRow }) {
  const k = useContext(FahrtKontext);
  const auf = !!k?.offen.has(r.auftragsnr);
  return (
    <button type="button" className="ef-klappe" aria-expanded={auf} title={auf ? 'Fahrten zuklappen' : 'Fahrten mit ihren Unternehmern zeigen'}
            onClick={(e) => { e.stopPropagation(); k?.umschalten(r.auftragsnr); }} onKeyDown={(e) => e.stopPropagation()}>
      <Icon name={auf ? 'navigation-down-arrow' : 'navigation-right-arrow'} aria-hidden="true" /> {r.fahrten} Fahrten
    </button>
  );
}

function FahrtRechnungZelle({ r, kurz }: { r: Zeile; kurz?: boolean }) {
  const k = useContext(FahrtKontext);
  const f = r.fahrt!;
  return <FahrtHaken kurz={kurz} da={f.rechnungDa} name={`${r.auftragsnr}-${f.pos}`} onChange={k?.abhaken ? (da) => k.abhaken!(r.auftragsnr, f.pos, da) : undefined} />;
}

/** Belege in Paperless (Recht transport.belege:display): kleine Marken neben der Auftragsnummer, nur wenn etwas da ist */
function BelegMarke({ icon, anzahl, text }: { icon: string; anzahl: number; text: string }) {
  if (!anzahl) return null;
  return (
    <span role="img" aria-label={text} title={text}
          style={{ ...SYMBOL_STIL.erledigt, display: 'inline-flex', alignItems: 'center', gap: 2, height: 18, padding: '0 4px', borderRadius: 6, boxSizing: 'border-box', fontSize: 'var(--sapFontSmallSize)', lineHeight: 1 }}>
      <Icon name={icon} aria-hidden="true" style={{ width: 12, height: 12, color: 'inherit' }} />{anzahl}
    </span>
  );
}

/** Zelle „Auftrag“: Nummer (mit Belegen in Paperless: Posteingang · eigene Ablage), darunter Fahrten bzw. Kennzeichen */
function AuftragZelle({ r }: { r: Zeile }) {
  const klein = useKlein();
  // Handy: Unternehmer und Haken stehen gleich hier – die Spalten dafür liegen außerhalb des Bildschirms
  if (r.fahrt && klein) return <div data-auftrag={r.auftragsnr} className="ef-fahrt__handy"><span><b>-{r.fahrt.pos}</b> {r.fahrt.unternehmer || '–'}<br /><span className="portal-muted">{r.fahrt.kennzeichen}</span></span><FahrtRechnungZelle r={r} kurz /></div>;
  if (r.fahrt) return <div data-auftrag={r.auftragsnr} className="ef-fahrt__nr">{r.auftragsnr}-{r.fahrt.pos}<br /><Text className="portal-muted">{r.fahrt.kennzeichen}</Text></div>;
  const b = r.belege;
  return (
    <div data-auftrag={r.auftragsnr}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }} title={b ? belegeText(b) : undefined}>
        <b>{r.auftragsnr}</b>
        {b && <BelegMarke icon="inbox" anzahl={b.eingang} text={`Posteingang: ${b.eingang} ${b.eingang === 1 ? 'Beleg' : 'Belege'} in Paperless`} />}
        {b && <BelegMarke icon="documents" anzahl={b.eigen} text={`Eigene Ablage: ${b.eigen} ${b.eigen === 1 ? 'Beleg' : 'Belege'} in Paperless`} />}
        <VorschlagMarke nr={r.auftragsnr} />
      </span>
      <br />{r.fahrtenListe ? <><FahrtenKlappe r={r} />{klein && <FahrtStand {...rechnungenStand(r.fahrtenListe)} kurz />}</> : <Text>{r.kennzeichen}</Text>}
    </div>
  );
}

/** Zelle „Route“: Orte, darunter Lade- und Entladezeit (Recht transport.ladezeiten:display) */
function RouteZelle({ r }: { r: ListRow }) {
  const laden = terminText(r.laden);
  const entladen = terminText(r.entladen);
  if (!laden && !entladen) return <Text>{r.route}</Text>;
  return (
    <FlexBox direction="Column" style={{ minWidth: 0 }}>
      <Text style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.route}</Text>
      <span className="portal-muted" style={{ fontSize: 'var(--sapFontSmallSize)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            title={`Laden ${laden || '–'} · Entladen ${entladen || '–'}`}>
        {laden && <><Icon name="arrow-top" aria-label="Laden" style={{ width: 12, height: 12, color: 'var(--sapInformativeColor, var(--sapInformationColor))', verticalAlign: 'middle' }} /> {laden}</>}
        {laden && entladen && <span style={{ margin: '0 0.5rem' }}>·</span>}
        {entladen && <><Icon name="arrow-bottom" aria-label="Entladen" style={{ width: 12, height: 12, color: 'var(--sapPositiveColor)', verticalAlign: 'middle' }} /> {entladen}</>}
      </span>
    </FlexBox>
  );
}

const FAKT: KeyText[] = [
  { key: 'ALL', text: 'Alle' },
  { key: '1', text: 'Seit Vortag' },
  { key: '30', text: 'Letzte 30 Tage' },
  { key: '90', text: 'Letzte 3 Monate' },
];

interface TreeRow {
  id: string;
  text: string;
  icon?: string;
  isPos: boolean;
  auftragsnr?: string;
  anlagedatum?: string | null;
  unternehmer?: string;
  route?: string;
  ladedatum?: string | null;
  rechnung?: string;
  rechnungState?: 'Positive' | 'Critical' | 'Information';
  einnahmen: number | null;
  ausgaben: number | null;
  saldo: number;
  bereit?: Papiere | null;
  subRows?: TreeRow[];
}

/**
 * Baumansicht: Ebene 1 = Auftragsart, Ebene 2 = Kunde, Ebene 3 = Aufträge (wie TREE_BUILD)
 *   Einnahmen = Rechnungsbetrag netto, Ausgaben = Frachtpreis VK aller Fahrten (Preis an die Unternehmer), Saldo = Einnahmen - Ausgaben.
 *   Frachtpreis EK ist der Preis des Kunden und steckt schon in den Einnahmen (bis 23.12.2026 irrtümlich als Ausgabe abgezogen).
 */
function baum(list: ListRow[]): { rows: TreeRow[]; saldo: number } {
  const arten = new Map<string, Map<string, ListRow[]>>();
  for (const r of list) {
    if (!arten.has(r.art)) arten.set(r.art, new Map());
    const k = arten.get(r.art)!;
    if (!k.has(r.kunde)) k.set(r.kunde, []);
    k.get(r.kunde)!.push(r);
  }
  let gesamt = 0;
  const rows: TreeRow[] = [...arten.entries()].sort(([a], [b]) => a.localeCompare(b, 'de')).map(([art, kunden]) => {
    let ein = 0;
    let aus = 0;
    let anz = 0;
    const sub = [...kunden.entries()].map(([kunde, pos]) => {
      const kEin = pos.reduce((s, p) => s + p.netto, 0);
      const kAus = pos.reduce((s, p) => s + p.vk, 0);
      ein += kEin;
      aus += kAus;
      anz += pos.length;
      return {
        id: `${art}|${kunde}`,
        text: `${kunde || 'Ohne Kunde'} (${pos.length})`,
        icon: 'customer',
        isPos: false,
        einnahmen: kEin,
        ausgaben: kAus,
        saldo: kEin - kAus,
        subRows: [...pos].sort((a, b) => a.auftragsnr.localeCompare(b.auftragsnr)).map((p) => ({
          id: p.auftragsnr,
          text: p.auftragsnr,
          isPos: true,
          auftragsnr: p.auftragsnr,
          anlagedatum: p.anlagedatum,
          unternehmer: p.unternehmer,
          route: p.route,
          ladedatum: p.ladedatum,
          rechnung: p.faktura ? `Rechnung ${p.faktura} vom ${dat(p.fakturadatum)}` : p.fakturaReserviert ? `Rechnung ${p.fakturaReserviert} zur Korrektur geöffnet` : p.status === 'Ohne Rechnung' ? `Ohne Rechnung abgeschlossen am ${dat(p.abgeschlossenAm)}` : p.bereit ? 'Bereit zur Rechnung' : 'Rechnung offen',
          rechnungState: p.faktura ? 'Positive' as const : p.fakturaReserviert ? 'Critical' as const : p.status === 'Ohne Rechnung' ? 'Information' as const : p.bereit ? 'Positive' as const : 'Critical' as const,
          bereit: p.bereit,
          einnahmen: p.netto || null,
          ausgaben: p.vk || null,
          saldo: p.netto - p.vk,
        })),
      };
    }).sort((a, b) => a.text.localeCompare(b.text, 'de'));
    gesamt += ein - aus;
    return { id: art, text: `${art || 'Ohne Auftragsart'} (${anz})`, icon: 'shipping-status', isPos: false, einnahmen: ein, ausgaben: aus, saldo: ein - aus, subRows: sub };
  });
  return { rows, saldo: gesamt };
}

const Saldo = ({ v }: { v: number }) => <ObjectStatus state={v < 0 ? 'Negative' : 'Positive'}><b>{betrag(v)} EUR</b></ObjectStatus>;

/** Spalten, die der Filter „Rückmeldung“ ausblendet – hier zählt, wer sich gemeldet hat, nicht der Betrag */
const OHNE_BEI_RUECKMELDUNG = ['art', 'anlagedatum', 'ladedatum', 'ek', 'vk', 'betrag', 'faktura', 'abrechnung'];

const EINZEILIG: CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
/** Warum die Zeile grün ist: bei mehreren Fahrten die Haken, sonst die Papiere aus dem Posteingang */
const bereitText = (r: ListRow) => (r.fahrtenListe ? 'die Rechnungen aller Unternehmer sind da' : `Papiere geprüft und in Paperless: ${papiereText(r.bereit!)}`);

export function AuftraegeListe() {
  const navigate = useNavigate();
  const can = useCan();
  // Sammelversand „Versenden…“ über Outlook 365 (Funktion transport.versand.sammel); aus = bisheriges Menü „Versenden“ (EML je Dokument)
  const funktion = useFunktion();
  const sammelversand = funktion('transport.versand.sammel');
  const [jahre, setJahre] = useState<KeyText[]>([]);
  const [jahr, setJahr] = useState(merk.jahr);
  const [monat, setMonat] = useState(merk.monat);
  const [fakt, setFakt] = useState(merk.fakt);
  const [status, setStatus] = useState(merk.status);
  const [suche, setSuche] = useState(merk.suche);
  const [ansicht, setAnsicht] = useState(merk.ansicht);
  const [zahlung, setZahlung] = useState<ZahlungFilter>(merk.zahlung);
  // Spalte „Abrechnung“, Filter „Zahlung“ und Lade-/Entladezeiten: Recht + Funktionsschalter (Funktion aus = Recht nicht vorhanden)
  const mitAbrechnung = can('transport.abrechnung:display');
  const mitZeiten = can('transport.ladezeiten:display');
  // Belege in Paperless je Auftrag in der Spalte „Auftrag“ (Recht + Funktion transport.liste.belege)
  const mitBelege = can('transport.belege:display');
  // Posteingang-Vorschläge (Funktion + Rechte): getrennt von den Zeilen geladen – die Liste wartet nie darauf
  const mitPosteingang = funktion('transport.eingang') && can('transport.eingang:edit') && can('transport.auftraege:display');
  const [posteingang, setPosteingang] = useState<PosteingangFilter>(merk.posteingang);
  const [fahrtRechnung, setFahrtRechnung] = useState<FahrtFilter>(merk.fahrtRechnung);
  // Rückmeldung der Frachtführer (Funktion transport.erinnerung): Filter und – solange er gesetzt ist – eigene Spalten statt der Beträge
  const mitErinnerung = funktion('transport.erinnerung');
  const [rueckmeldung, setRueckmeldung] = useState<RueckmeldungFilter>(merk.rueckmeldung);
  const rueckKarten = useKlein() && mitErinnerung && rueckmeldung !== 'ALL';
  const rueckAnsicht = mitErinnerung && rueckmeldung !== 'ALL';
  const [rueckHeute, setRueckHeute] = useState<{ fehlt: number; problem: number; antworten: number } | null>(null);
  const [erinnernFrage, setErinnernFrage] = useState<string[] | null>(null);
  const [offeneFahrten, setOffeneFahrten] = useState<Set<string>>(merk.offeneFahrten);
  const [vorschlaege, setVorschlaege] = useState<{ liste: AuftragVorschlag[]; schwelle: number; ablageziel: string | null }>({ liste: [], schwelle: 0, ablageziel: null });
  const [vorschlagNr, setVorschlagNr] = useState<string | null>(null);
  // im Dialog etwas abgelegt: die Liste (Belege je Auftrag) erst beim Schließen einmal neu laden, nicht nach jeder Aktion
  const dialogGeaendert = useRef(false);
  const dialogOffen = useRef(false);
  dialogOffen.current = vorschlagNr != null;
  const [bestaetigenFrage, setBestaetigenFrage] = useState<{ ok: AuftragVorschlag[]; pruefen: AuftragVorschlag[] } | null>(null);
  const vorschlaegeNeu = useCallback(async () => {
    if (!mitPosteingang) return;
    try {
      const r = await vorschlaegeLaden();
      setVorschlaege({ liste: r.vorschlaege, schwelle: r.schwelle, ablageziel: r.ablageziel });
    } catch { /* ohne Vorschläge bleibt die Liste, wie sie ist */ }
  }, [mitPosteingang]);
  useEffect(() => { void vorschlaegeNeu(); }, [vorschlaegeNeu]);
  const je = useMemo(() => jeAuftrag(vorschlaege.liste), [vorschlaege.liste]);
  const vorschlagKontext = useMemo(() => (mitPosteingang ? { je, oeffnen: setVorschlagNr } : null), [mitPosteingang, je]);
  const [basis, setBasis] = useState<ListRow[]>([]);
  const [auswahl, setAuswahlState] = useState<Set<string>>(merk.auswahl);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [firmaFehlt, setFirmaFehlt] = useState(false);
  const [baumEbene, setBaumEbene] = useState<'auf' | 'zu' | null>(null);

  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [mails, setMails] = useState<{ art: 'T' | 'L' | 'R'; rows: MailRow[] } | null>(null);
  const [versand, setVersand] = useState<string[] | null>(null);
  /** beim Öffnen von „Versenden…“: alle gewählten Aufträge fakturiert → Transportauftrag nicht vorausgewählt */
  const [versandFakturiert, setVersandFakturiert] = useState(false);
  const [xr, setXr] = useState<XRes | null>(null);
  const [info, setInfo] = useState<{ title: string; text: string } | null>(null);
  // „Neu ablegen“: läuft gerade (Text des aktuellen Schritts)
  const [ablage, setAblage] = useState<string | null>(null);
  // Tabellen anpassen (Recht transport.tabellen:edit): Spalten ein-/ausblenden, Filter, Sortierung – in der Variante gespeichert
  const anpassen = can('transport.tabellen:edit');
  const [spaltenListe, setSpaltenListeState] = useState<TabellenStand>(merk.spaltenListe);
  const [spaltenBaum, setSpaltenBaumState] = useState<TabellenStand>(merk.spaltenBaum);
  const setSpaltenListe = (s: TabellenStand) => { merk.spaltenListe = s; setSpaltenListeState(s); };
  const setSpaltenBaum = (s: TabellenStand) => { merk.spaltenBaum = s; setSpaltenBaumState(s); };

  const setAuswahl = (s: Set<string>) => {
    merk.auswahl = s;
    setAuswahlState(s);
  };

  const ladeInit = useCallback(async () => {
    const r = await api.get<{ jahre: KeyText[]; firmaUnvollstaendig: boolean }>(`${T}/init`);
    setJahre([...r.jahre, { key: 'ALL', text: 'Alle Jahre' }]);
    setFirmaFehlt(r.firmaUnvollstaendig);
    if (!r.jahre.some((j) => j.key === merk.jahr) && merk.jahr !== 'ALL') {
      merk.jahr = r.jahre.length ? 'ALL' : merk.jahr;
      setJahr(merk.jahr);
    }
  }, []);

  const lade = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setBasis(await api.get<ListRow[]>(`${T}/auftraege${qs({ jahr: merk.jahr, fakt: merk.fakt })}`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  /** Hinweis „heute fehlen noch …“ – über alle Jahre, unabhängig von den Filtern der Liste */
  const rueckHeuteLaden = useCallback(async () => {
    if (mitErinnerung) setRueckHeute(await api.get<{ fehlt: number; problem: number; antworten: number }>(`${T}/erinnerungen/heute`).catch(() => null));
  }, [mitErinnerung]);
  useEffect(() => { void rueckHeuteLaden(); }, [rueckHeuteLaden]);

  useEffect(() => {
    ladeInit().catch((e) => setError(e.message));
  }, [ladeInit]);
  useEffect(() => {
    merk.jahr = jahr;
    merk.fakt = fakt;
    lade();
  }, [jahr, fakt, lade]);
  useEffect(() => {
    merk.monat = monat;
    merk.status = status;
    merk.suche = suche;
    merk.ansicht = ansicht;
    merk.zahlung = zahlung;
    merk.posteingang = posteingang;
    merk.fahrtRechnung = fahrtRechnung;
    merk.rueckmeldung = rueckmeldung;
    merk.offeneFahrten = offeneFahrten;
  }, [monat, status, suche, ansicht, zahlung, posteingang, fahrtRechnung, rueckmeldung, offeneFahrten]);

  // Status- und Suchfilter (wie LIST_FILTER)
  const liste = useMemo(() => {
    const q = suche.trim().toUpperCase();
    return basis.filter((r) => {
      if (!imMonat(r.anlagedatum, monat)) return false;
      // „Offen“ = weder Rechnung noch ohne Rechnung abgeschlossen (ersetzt das frühere Ausbuchen mit 0 Euro)
      if (status === 'OPEN' && r.status !== 'Offen') return false;
      if (status === 'READY' && (mitBelege ? !r.bereit : r.status !== 'Offen')) return false;
      if (status === 'DONE' && !r.faktura) return false;
      if (status === 'CLOSED' && r.status !== 'Ohne Rechnung') return false;
      if (mitAbrechnung && zahlung !== 'ALL' && r.abrechnung) {
        const z = r.abrechnung.status;
        if (zahlung === 'ANGELEGT' && z !== 'angelegt') return false;
        if (zahlung === 'OFFEN' && z !== 'abgerechnet' && z !== 'ueberfaellig') return false;
        if (zahlung === 'UEBERFAELLIG' && z !== 'ueberfaellig') return false;
        if (zahlung === 'BEZAHLT' && z !== 'bezahlt') return false;
      }
      if (mitPosteingang && posteingang === 'VORSCHLAG' && !je.has(r.auftragsnr)) return false;
      if (!passtZumFahrtFilter(r.fahrtenListe, fahrtRechnung)) return false;
      if (mitErinnerung && !passtZurRueckmeldung(r.rueckmeldungen, rueckmeldung)) return false;
      if (q && !`${r.auftragsnr} ${r.kennzeichen ?? ''} ${r.kunde} ${r.unternehmer} ${r.unternehmerNamen ?? ''} ${r.route} ${r.faktura ?? r.fakturaReserviert ?? ''}`.toUpperCase().includes(q)) return false;
      return true;
    });
  }, [basis, monat, status, suche, zahlung, mitBelege, mitAbrechnung, mitPosteingang, posteingang, je, fahrtRechnung, mitErinnerung, rueckmeldung]);
  const zeilen = useMemo(() => mitFahrten(liste, offeneFahrten), [liste, offeneFahrten]);

  const summe = useMemo(() => liste.reduce((s, r) => ({ ek: s.ek + r.ek, vk: s.vk + r.vk, betrag: s.betrag + r.betrag }), { ek: 0, vk: 0, betrag: 0 }), [liste]);
  const sel = useMemo(() => liste.filter((r) => auswahl.has(r.auftragsnr)), [liste, auswahl]);
  const offen = sel.filter((r) => r.status === 'Offen').length;
  const ohneRechnung = sel.filter((r) => r.status === 'Ohne Rechnung').length;
  const mitRechnung = sel.filter((r) => r.faktura || r.fakturaReserviert).length;
  const fakturiert = sel.filter((r) => r.faktura).length;
  const zahlbar = sel.filter((r) => r.faktura && r.abrechnung && r.abrechnung.status !== 'bezahlt').length;
  const bezahlt = sel.filter((r) => r.faktura && r.abrechnung?.status === 'bezahlt').length;
  const tree = useMemo(() => baum(liste), [liste]);
  // E-Mails mit Vorschlag zu Aufträgen dieser Liste (Hinweis oben) und zu den markierten Aufträgen („Vorschläge bestätigen“)
  const vorschlaegeInListe = useMemo(() => (je.size ? liste.reduce((n, r) => n + (je.get(r.auftragsnr)?.length ?? 0), 0) : 0), [liste, je]);
  const selVorschlaege = useMemo(() => auswahlVorschlaege(sel.map((s) => s.auftragsnr), je), [sel, je]);
  const [bestaetigung, setBestaetigung] = useState<string | null>(null);

  useEffect(() => {
    if (baumEbene && tBaum.ref.current?.toggleAllRowsExpanded) tBaum.ref.current.toggleAllRowsExpanded(baumEbene === 'auf');
  }, [baumEbene, tree]);

  // Rechnung des Unternehmers einer Fahrt abhaken: sofort gespeichert, danach die Liste neu („bereit“ rechnet der Server)
  const darfAbhaken = can('transport.auftraege:edit');
  const abhaken = useCallback(async (nr: string, pos: number, da: boolean) => {
    try {
      await api.put(`${T}/auftraege/${nr}/fahrten/${pos}/rechnung`, { da });
      setBasis(await api.get<ListRow[]>(`${T}/auftraege${qs({ jahr: merk.jahr, fakt: merk.fakt })}`));
    } catch (e) { setError((e as Error).message); }
  }, []);
  const { setzen: rueckSetzen, dialog: rueckDialog } = useRueckmeldung(async () => {
    setBasis(await api.get<ListRow[]>(`${T}/auftraege${qs({ jahr: merk.jahr, fakt: merk.fakt })}`));
    await rueckHeuteLaden();
  }, setError);
  /**
   * Filter „Rückmeldung“: Lade- und Entladetage richten sich nicht nach dem Anlagejahr (im Januar entladen auch Aufträge aus dem Dezember) –
   * solange er gesetzt ist, gelten deshalb alle Jahre; danach kommt das vorherige Geschäftsjahr zurück.
   */
  const rueckFilter = (f: RueckmeldungFilter) => {
    if (f !== 'ALL') {
      if (rueckmeldung === 'ALL') merk.jahrVorher = jahr;
      setJahr('ALL'); setMonat(MONATE_ALLE); setFakt('ALL'); setAnsicht('LIST');
      if (status !== 'ALL' && status !== 'OPEN') setStatus('OPEN');
    } else if (merk.jahrVorher) { setJahr(merk.jahrVorher); merk.jahrVorher = null; }
    setRueckmeldung(f);
  };
  // mehrere LKW gleich aufgeklappt: abgehakt wird je Fahrt
  useEffect(() => {
    if (rueckAnsicht) setOffeneFahrten((alt) => new Set([...alt, ...basis.filter((r) => r.fahrtenListe && passtZurRueckmeldung(r.rueckmeldungen, rueckmeldung)).map((r) => r.auftragsnr)]));
  }, [rueckAnsicht, rueckmeldung, basis]);
  async function nochmalErinnern() {
    const auftraege = erinnernFrage ?? [];
    setErinnernFrage(null);
    try {
      const r = await api.post<{ text: string; fehler: string[] }>(`${T}/erinnerungen`, { auftraege });
      if (r.text) toast(r.text, 6000);
      if (r.fehler.length) setError(`Nicht erinnert: ${r.fehler.join(' · ')}`);
      await lade();
    } catch (e) { setError((e as Error).message); }
  }
  const fahrtKontext = useMemo(() => ({
    offen: offeneFahrten,
    umschalten: (nr: string) => setOffeneFahrten((alt) => { const s = new Set(alt); if (!s.delete(nr)) s.add(nr); return s; }),
    abhaken: darfAbhaken ? abhaken : undefined,
  }), [offeneFahrten, darfAbhaken, abhaken]);

  const [ordnerDialog, setOrdnerDialog] = useState(false);
  // Neu → „Frachtauftrag aus Beleg…“ (Recht transport.belegerfassung:create, Funktion transport.beleg.erfassung): Dialog mit Ablagezone
  const belegErlaubt = can(R_BELEG) && funktion(F_BELEG);
  const [belegDialog, setBelegDialog] = useState(false);

  // ---------------------------------------------------------------- Dateien auf eine Zeile ziehen
  // Ablage beim Auftrag der Zeile wie auf der Objektseite (Paperless mit Feld „Auftrag“ und/oder Ablageordner) – Recht Aufträge ändern
  const { ablegen: ablageStarten } = useAblage();
  const zielZeile = useRef<HTMLElement | null>(null);
  const markieren = (el: HTMLElement | null) => {
    if (zielZeile.current === el) return;
    if (zielZeile.current) { zielZeile.current.style.outline = ''; zielZeile.current.style.outlineOffset = ''; }
    zielZeile.current = el;
    if (el) { el.style.outline = '2px dashed var(--sapContent_DragAndDropActiveColor, var(--sapBrandColor))'; el.style.outlineOffset = '-2px'; }
  };
  /** Zeile unter dem Mauszeiger und ihr Auftrag (Gruppen- und Summenzeilen haben keinen) */
  const zeileVon = (e: DragEvent): { el: HTMLElement; nr: string } | null => {
    const el = (e.target as HTMLElement).closest?.('[role="row"]') as HTMLElement | null;
    const nr = el?.querySelector<HTMLElement>('[data-auftrag]')?.dataset.auftrag;
    return el && nr ? { el, nr } : null;
  };
  const zeilenAblage = can('transport.auftraege:edit') ? {
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      const z = zeileVon(e);
      markieren(z?.el ?? null);
      if (z) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
    },
    onDragLeave: (e: DragEvent) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) markieren(null); },
    onDrop: (e: DragEvent) => {
      const z = zeileVon(e);
      markieren(null);
      if (!z || !e.dataTransfer.files.length) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files);
      void ablageStarten(files, {
        titel: `Auftrag ${z.nr}`,
        annehmen: async (f) => {
          const [d, o] = await Promise.all([api.get<{ paperless: boolean }>(`${T}/auftraege/${z.nr}/dokumente`), ordnerStatus().catch(() => null)]);
          if (!d.paperless && !o) throw new Error('Weder Paperless noch ein Ablageordner ist eingerichtet.');
          return auftragAblegen(z.nr, f, { paperless: d.paperless, ordner: !!o });
        },
      });
    },
  } : {};

  // ---------------------------------------------------------------- Aktionen
  /**
   * Sammelrechnung mit verschiedenen Rechnungsempfängern (Konzept Rechnungen, Abschnitt 6): keine Sperre, sondern eine Warnung
   * beim Erstellen – wer auf der Rechnung steht und welche Aufträge damit an ihn berechnet werden; erstellt wird nach Bestätigung.
   */
  const [empfaengerWarnung, setEmpfaengerWarnung] = useState<string | null>(null);
  async function sammelrechnung() {
    try {
      await ordnerBereit(true); // Zugriff auf den Ablageordner noch mit dem Klick erfragen – vor der Prüfung
      const p = await api.post<{ verschieden: boolean; text: string }>(`${T}/rechnungen/sammel-pruefen`, { auftraege: sel.map((s) => s.auftragsnr) });
      if (p.verschieden) { setEmpfaengerWarnung(p.text); return; }
    } catch (e) { setError((e as Error).message); return; }
    await rechnungen(true);
  }

  async function rechnungen(sammel: boolean, empfaengerBestaetigt = false) {
    try {
      await ordnerBereit(true); // Ablageordner: Zugriff jetzt (beim Klick) erfragen
      // zur Korrektur geöffnete Rechnungen kommen mit ihrer bisherigen Nummer zurück (Server: zuerst, dann neue Nummern)
      const nrs = sel.filter((s) => s.status === 'Offen' && !s.fakturaReserviert).map((s) => s.auftragsnr).sort(); // Server vergibt die Nummern in dieser Reihenfolge
      const r = await api.post<{ fakturen: string[]; ignoriert: number; korrigiert: { faktura: string; auftraege: string[] }[] }>(`${T}/rechnungen`, { auftraege: sel.map((s) => s.auftragsnr), sammel, empfaengerBestaetigt });
      setAuswahl(new Set());
      await lade();
      await ladeInit();
      if (r.ignoriert) toast(`Aufgrund bereits bestehender Rechnungen wurden ${r.ignoriert} Aufträge nicht bearbeitet.`);
      if (r.korrigiert.length) toast(`Korrigiert mit unveränderter Nummer: ${r.korrigiert.map((k) => k.faktura).join(', ')}.`, 6000);
      const korr = r.korrigiert.map((k) => ({ url: `${T}/pdf/R/${encodeURIComponent(k.faktura)}`, filename: `Rechnung_${k.faktura}.pdf`, ablage: k.auftraege }));
      const neue = r.fakturen.slice(r.korrigiert.length);
      // Einzelrechnungen: je Auftrag eine Rechnung (gleiche Reihenfolge), Sammelrechnung: in jeden Auftragsordner
      setDocs([...korr, ...neue.map((f, i) => ({ url: `${T}/pdf/R/${encodeURIComponent(f)}`, filename: `Rechnung_${f}.pdf`, ablage: sammel ? nrs : nrs[i] ? [nrs[i]] : [] }))]);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Rechnungen entfernen (#170, Recht transport.rechnungen:delete): erst prüfen, was betroffen ist, dann mit Grund bestätigen
  const [entfernen, setEntfernen] = useState<{ text: string; nrs: string[] } | null>(null);
  async function entfernenPruefen() {
    try {
      const nrs = sel.map((s) => s.auftragsnr);
      const r = await api.post<{ rechnungen: { faktura: string; auftraege: string[] }[]; zusaetzlich: string[] }>(`${T}/rechnungen/entfernen`, { auftraege: nrs, pruefen: true });
      if (!r.rechnungen.length) return toast('Unter der Auswahl ist kein fakturierter Auftrag.');
      const liste = r.rechnungen.map((x) => `${x.faktura} (Auftrag ${x.auftraege.join(', ')})`).join('; ');
      setEntfernen({
        nrs,
        text: `${r.rechnungen.length === 1 ? 'Rechnung' : `${r.rechnungen.length} Rechnungen`} ${liste} werden aus der Datenbank entfernt; die Aufträge sind danach wieder offen.`
          + (r.zusaetzlich.length ? ` Achtung: Sammelrechnung – auch Auftrag ${r.zusaetzlich.join(', ')} wird wieder offen.` : '')
          + ' Die Rechnungsnummer wird nicht neu vergeben. Bereits versendete oder in Paperless abgelegte Rechnungen bleiben dort bestehen.',
      });
    } catch (e) { setError((e as Error).message); }
  }
  // Ohne Rechnung abschließen / wieder öffnen (Recht transport.auftraege:edit)
  const [abschliessen, setAbschliessen] = useState<string[] | null>(null);
  async function abschliessenAusfuehren(grund: string) {
    const nrs = abschliessen ?? [];
    setAbschliessen(null);
    try {
      const r = await api.post<{ abgeschlossen: string[] }>(`${T}/auftraege/abschliessen`, { auftraege: nrs, grund });
      setAuswahl(new Set());
      await lade();
      toast(`${r.abgeschlossen.length === 1 ? `Auftrag ${r.abgeschlossen[0]}` : `${r.abgeschlossen.length} Aufträge`} ohne Rechnung abgeschlossen – zu finden unter Status „Ohne Rechnung“.`, 6000);
    } catch (e) { setError((e as Error).message); }
  }
  async function oeffnen() {
    try {
      const r = await api.post<{ geoeffnet: string[] }>(`${T}/auftraege/oeffnen`, { auftraege: sel.filter((s) => s.status === 'Ohne Rechnung').map((s) => s.auftragsnr) });
      setAuswahl(new Set());
      await lade();
      toast(`${r.geoeffnet.length === 1 ? `Auftrag ${r.geoeffnet[0]} ist` : `${r.geoeffnet.length} Aufträge sind`} wieder offen.`);
    } catch (e) { setError((e as Error).message); }
  }

  // Zusammenführen: mehrere offene Aufträge desselben Transports werden ein Auftrag mit mehreren Fahrten – erst prüfen, dann bestätigen
  const [zusammen, setZusammen] = useState<{ text: string; nrs: string[] } | null>(null);
  async function zusammenPruefen() {
    try {
      const nrs = sel.filter((s) => s.status === 'Offen').map((s) => s.auftragsnr);
      const r = await api.post<{ ziel: string; quellen: string[]; fehler: string[]; hinweise: string[]; fahrten: number }>(`${T}/auftraege/zusammenfuehren`, { auftraege: nrs, pruefen: true });
      if (r.fehler.length) return setError(`Zusammenführen nicht möglich: ${r.fehler.join(' ')}`);
      setZusammen({
        nrs,
        text: `Auftrag ${r.ziel} bleibt und hat danach ${r.fahrten} Fahrten. ${r.quellen.length === 1 ? `Auftrag ${r.quellen[0]} wird` : `Die Aufträge ${r.quellen.join(', ')} werden`} zu Fahrten von ${r.ziel} `
          + '(Unternehmer, Kennzeichen, Fahrzeugtyp, Frachtpreis VK, Ladedatum); Frachtpreis EK wird addiert, Besonderheiten und zugeordnete Dokumente ziehen um. '
          + `${r.quellen.length === 1 ? 'Der Auftrag entfällt' : 'Die Aufträge entfallen'} danach als eigene Aufträge – die ${r.quellen.length === 1 ? 'Nummer wird' : 'Nummern werden'} nicht neu vergeben, `
          + 'Dateien im Ablageordner bleiben dort liegen. Das lässt sich nicht automatisch rückgängig machen.'
          + (r.hinweise.length ? ` Hinweis: ${r.hinweise.join(' ')}` : ''),
      });
    } catch (e) { setError((e as Error).message); }
  }
  async function zusammenAusfuehren() {
    const nrs = zusammen?.nrs ?? [];
    setZusammen(null);
    try {
      const r = await api.post<{ ziel: string; fahrten: number }>(`${T}/auftraege/zusammenfuehren`, { auftraege: nrs });
      setAuswahl(new Set());
      await lade();
      await ladeInit();
      toast(`Auftrag ${r.ziel} hat jetzt ${r.fahrten} Fahrten.`, 6000);
    } catch (e) { setError((e as Error).message); }
  }

  // Zahlungseingang (Recht transport.zahlungen:edit): Datum wählen, gilt für die ganze Rechnung (auch Sammelrechnung)
  const [zahlDialog, setZahlDialog] = useState<string | null>(null);
  async function zahlungSetzen(bezahltAm: string | null) {
    setZahlDialog(null);
    try {
      const nrs = sel.filter((s) => s.faktura && (bezahltAm ? s.abrechnung?.status !== 'bezahlt' : s.abrechnung?.status === 'bezahlt')).map((s) => s.auftragsnr);
      const r = await api.post<{ rechnungen: string[]; auftraege: string[] }>(`${T}/zahlungen`, { auftraege: nrs, bezahltAm });
      setAuswahl(new Set());
      await lade();
      toast(`${r.rechnungen.length === 1 ? `Rechnung ${r.rechnungen[0]}` : `${r.rechnungen.length} Rechnungen`} ${bezahltAm ? `als bezahlt am ${dat(bezahltAm)} erfasst` : '– Zahlung zurückgenommen'}.`, 6000);
    } catch (e) { setError((e as Error).message); }
  }

  // Rechnung zur Korrektur öffnen (Recht transport.rechnungen:create): ganze Rechnung, Nummer bleibt vorgemerkt, Vermerk Pflicht
  const [korrektur, setKorrektur] = useState<{ text: string; nrs: string[] } | null>(null);
  async function korrekturPruefen() {
    const nrs = sel.filter((s) => s.faktura).map((s) => s.auftragsnr);
    try {
      const r = await api.post<{ rechnungen: { faktura: string; auftraege: string[] }[]; zusaetzlich: string[] }>(`${T}/rechnungen/korrigieren`, { auftraege: nrs, pruefen: true });
      if (!r.rechnungen.length) return toast('Unter der Auswahl ist kein fakturierter Auftrag.');
      const liste = r.rechnungen.map((x) => `${x.faktura} (Auftrag ${x.auftraege.join(', ')})`).join('; ');
      setKorrektur({
        nrs,
        text: `${r.rechnungen.length === 1 ? 'Rechnung' : `${r.rechnungen.length} Rechnungen`} ${liste} ${r.rechnungen.length === 1 ? 'wird' : 'werden'} zur Korrektur geöffnet: Die Aufträge lassen sich wieder bearbeiten.`
          + (r.zusaetzlich.length ? ` Mit dabei (Sammelrechnung): ${r.zusaetzlich.join(', ')}.` : '')
          + '\n\nDanach „Einzelrechnungen“ wählen – die Rechnung bekommt dieselbe Nummer und dasselbe Rechnungsdatum zurück. Der Vermerk steht mit dem Datum der Korrektur auf der neuen Rechnung und im Änderungsbeleg.',
      });
    } catch (e) { setError((e as Error).message); }
  }
  async function korrekturAusfuehren(vermerk: string) {
    const nrs = korrektur?.nrs ?? [];
    setKorrektur(null);
    try {
      const r = await api.post<{ rechnungen: { faktura: string }[] }>(`${T}/rechnungen/korrigieren`, { auftraege: nrs, vermerk });
      setAuswahl(new Set());
      await lade();
      toast(`Rechnung ${r.rechnungen.map((x) => x.faktura).join(', ')} zur Korrektur geöffnet – Aufträge bearbeiten, dann neu erzeugen.`, 6000);
    } catch (e) { setError((e as Error).message); }
  }

  async function entfernenAusfuehren(grund: string) {
    const nrs = entfernen?.nrs ?? [];
    setEntfernen(null);
    try {
      const r = await api.post<{ rechnungen: { faktura: string }[] }>(`${T}/rechnungen/entfernen`, { auftraege: nrs, grund });
      setAuswahl(new Set());
      await lade();
      toast(`Rechnung ${r.rechnungen.map((x) => x.faktura).join(', ')} entfernt – Aufträge wieder offen.`, 6000);
    } catch (e) { setError((e as Error).message); }
  }

  async function drucken(art: 'T' | 'L' | 'R') {
    if (!sel.length) return toast('Bitte mindestens einen Auftrag auswählen.');
    await ordnerBereit(true); // Ablageordner: Zugriff jetzt (beim Klick) erfragen
    if (art === 'R') {
      const f = [...new Set(sel.filter((s) => s.faktura).map((s) => s.faktura!))];
      if (!f.length) return toast('Unter der Auswahl ist kein fakturierter Auftrag.');
      return setDocs(f.map((x) => ({
        url: `${T}/pdf/R/${encodeURIComponent(x)}`, filename: `Rechnung_${x}.pdf`,
        // in den Ordner jedes Auftrags der Rechnung – auch der nicht markierten (Sammelrechnung)
        ablage: [...new Set([...liste.filter((s) => s.faktura === x), ...sel.filter((s) => s.faktura === x)].map((s) => s.auftragsnr))],
      })));
    }
    // Transportauftrag: bei mehreren Fahrten je Fahrt ein PDF (Nummer „Auftrag-Fahrt“), abgelegt im Ordner des Auftrags
    setDocs(sel.flatMap((s) => (art === 'T' && s.fahrten > 1 ? Array.from({ length: s.fahrten }, (_, i) => `${s.auftragsnr}-${i + 1}`) : [s.auftragsnr]).map((id) => ({
      url: `${T}/pdf/${art}/${encodeURIComponent(id)}`,
      filename: `${art === 'T' ? 'Transportauftrag' : 'Lieferschein'}_${id}.pdf`,
      ablage: [s.auftragsnr],
    }))));
  }

  /** Markierte Aufträge noch einmal drucken und im Ablageordner speichern (Ordner wird angelegt), E-Mail-Belege nachziehen */
  async function neuAblegen(art: NachablageArt) {
    if (!sel.length) return toast('Bitte mindestens einen Auftrag auswählen.');
    if (art === 'rechnung' && !sel.some((s) => s.faktura)) return toast('Unter der Auswahl ist kein fakturierter Auftrag.');
    setError(null);
    setAblage('Ablageordner wird geprüft …');
    try {
      const r = await nachAblegen(sel, liste, art, { eingang: funktion('transport.eingang'), schritt: setAblage });
      const e = r.eingang;
      const kopf = [
        `${r.gespeichert} von ${r.pdfs} PDF(s) im Ablageordner gespeichert (Ordner bei Bedarf angelegt).`,
        e.uebernommen || e.paperless || e.vorhanden ? `E-Mail-Belege: ${[e.uebernommen ? `${e.uebernommen} übernommen` : '', e.paperless ? `${e.paperless} aus Paperless nachgeladen` : '', e.vorhanden ? `${e.vorhanden} schon vorhanden` : ''].filter(Boolean).join(', ')}.` : '',
      ].filter(Boolean).join('\n');
      if (r.meldungen.length) setInfo({ title: 'Neu ablegen', text: `${kopf}\n\nHinweise:\n${r.meldungen.join('\n')}` });
      else toast(kopf.replace('\n', ' '), 7000);
      if (r.vorschau.length) setDocs(r.vorschau); // zum Drucken: die gespeicherten PDFs
    } catch (x) { setError((x as Error).message); } finally { setAblage(null); }
  }

  async function versenden(art: 'T' | 'L' | 'R') {
    const s = art === 'R' ? sel.filter((x) => x.faktura) : sel;
    if (!s.length) return toast(art === 'R' ? 'Unter der Auswahl ist kein fakturierter Auftrag.' : 'Bitte mindestens einen Auftrag auswählen.');
    try {
      setMails({ art, rows: await api.post<MailRow[]>(`${T}/mails`, { art, auftraege: s.map((x) => x.auftragsnr) }) });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function erechnung() {
    const offenNr = sel.filter((s) => !s.faktura).map((s) => s.auftragsnr);
    const fakturen = [...new Set(sel.filter((s) => s.faktura).map((s) => s.faktura!))];
    if (!fakturen.length) {
      return setInfo({ title: 'E-Rechnung', text: offenNr.length
        ? `Markiert ${offenNr.length === 1 ? 'ist' : 'sind'} nur nicht fakturierte Aufträge: ${offenNr.join(', ')}. Eine E-Rechnung gibt es erst nach der Rechnungserstellung.`
        : 'Bitte eine fakturierte Rechnung markieren.' });
    }
    if (fakturen.length > 1) {
      return setInfo({ title: 'E-Rechnung', text: `Es sind ${fakturen.length} Rechnungen markiert: ${sel.filter((s) => s.faktura).map((s) => `${s.faktura} (Auftrag ${s.auftragsnr})`).join(', ')}. Bitte nur eine Rechnung markieren.` });
    }
    try {
      const r = await api.get<XRes>(`${T}/xrechnung/${encodeURIComponent(fakturen[0])}`);
      const markiert = sel.filter((s) => s.faktura === fakturen[0]).length;
      if (r.anzahlAuftraege > markiert) {
        r.hinweise.unshift(`Rechnung ${r.faktura} ist eine Sammelrechnung über ${r.anzahlAuftraege} Aufträge - die E-Rechnung enthält wie die PDF-Rechnung alle ${r.anzahlAuftraege} Aufträge.`);
      }
      setXr(r);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // ---------------------------------------------------------------- Posteingang-Vorschläge bestätigen
  /**
   * Markierte Aufträge: ihre sicheren Posteingang-Vorschläge ablegen – je E-Mail dieselbe Ablage wie „Ablage bestätigen“ im Posteingang.
   * Vorgemerkte E-Mails und solche mit Firmierungswarnung bleiben für die Detailansicht (Marke anklicken). Mit Ablageziel „lokal“ gehen
   * die Dateien danach wie dort in den Ablageordner des Auftrags (Unterordner „Eingang“).
   */
  async function vorschlaegeBestaetigen() {
    const l = bestaetigenFrage?.ok ?? [];
    setBestaetigenFrage(null);
    if (!l.length) return;
    const ordner = vorschlaege.ablageziel === 'lokal' && ordnerMoeglich && can('transport.auftraege:edit');
    try {
      if (ordner) await ordnerBereit(true); // Zugriff jetzt (beim Klick) erfragen
      const r = await bestaetigen(l, (i, n) => setBestaetigung(`E-Mail ${i} von ${n} wird abgelegt …`));
      const meldungen: string[] = [];
      if (ordner) {
        const nrs = [...new Set(r.ok.map((v) => v.auftragsnr))];
        for (const [i, nr] of nrs.entries()) {
          setBestaetigung(`Auftrag ${nr}: Dateien in den Ablageordner (${i + 1} von ${nrs.length}) …`);
          try {
            const e = await eingangInOrdner(nr, null, { anfordern: false });
            if (e.fehler.length || e.fehlt.length) meldungen.push(uebernahmeText(e, nr));
          } catch (x) { meldungen.push(`${nr}: ${(x as Error).message}`); }
        }
      }
      if (r.ok.length) toast(`${r.ok.length === 1 ? '1 E-Mail' : `${r.ok.length} E-Mails`} aus dem Posteingang an ${new Set(r.ok.map((v) => v.auftragsnr)).size === 1 ? `Auftrag ${r.ok[0].auftragsnr}` : 'den Aufträgen'} abgelegt.`, 6000);
      if (r.fehler.length || meldungen.length) setError([...r.fehler.map((f) => `Nicht abgelegt: ${f}`), ...meldungen].join(' · '));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBestaetigung(null);
      // nur die bestätigten Aufträge abwählen – währenddessen kann schon anderes markiert sein
      setAuswahl(new Set([...merk.auswahl].filter((nr) => !l.some((v) => v.auftragsnr === nr))));
      await Promise.all([vorschlaegeNeu(), lade()]);
    }
  }

  async function paperless() {
    const f = [...new Set(sel.filter((s) => s.faktura).map((s) => s.faktura!))];
    if (!f.length) return toast('Unter der Auswahl ist kein fakturierter Auftrag.');
    try {
      const r = await api.post<{ faktura: string; ok: boolean; message: string }[]>(`${T}/paperless`, { fakturen: f });
      setInfo({ title: 'Paperless', text: r.map((x) => `${x.faktura}: ${x.message}`).join('\n') });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // ---------------------------------------------------------------- Tabelle
  const columns: AnalyticalTableColumnDefinition[] = useMemo(() => ([
    { Header: 'Status', accessor: 'status', id: 'status', width: 110, disableGroupBy: false, Cell: ({ row, value }: Cell) => (row.original?.fahrt ? null : value) },
    {
      Header: 'Auftrag', accessor: 'auftragsnr', width: (mitBelege ? 175 : 120) + (mitPosteingang ? 50 : 0), disableGroupBy: true,
      ...(mitBelege || mitPosteingang ? { headerTooltip: [mitBelege ? 'Belege in Paperless: Posteingang (Eingangskorb) · eigene Ablage (Dokumente)' : '', mitPosteingang ? 'Orange Marke: E-Mail im Posteingang passt sicher zu diesem Auftrag – klicken zum Prüfen' : ''].filter(Boolean).join(' – ') } : {}),
      Cell: ({ row }: Cell) => row.isGrouped ? null : <AuftragZelle r={row.original} />,
    },
    { Header: 'Art', accessor: 'art', width: 85, responsiveMinWidth: 1350, Cell: ({ row, value }: Cell) => (row.original?.fahrt ? null : value) },
    { Header: 'Angelegt', accessor: 'anlagedatum', width: 95, responsiveMinWidth: 1450, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Kunde', accessor: 'kunde', minWidth: 120, Cell: ({ row, value }: Cell) => (row.original?.fahrt ? <Text className="portal-muted">Transportauftrag</Text> : <Text style={EINZEILIG}>{value}</Text>) },
    { Header: 'Unternehmer', accessor: 'unternehmer', minWidth: 110, responsiveMinWidth: 1250, Cell: ({ row, value }: Cell) => <Text style={EINZEILIG}>{row.original?.fahrt ? row.original.fahrt.unternehmer || '–' : value}</Text> },
    {
      Header: mitZeiten ? 'Route · Laden / Entladen' : 'Route', accessor: 'route', minWidth: mitZeiten ? 260 : 140,
      Cell: ({ row }: Cell) => row.isGrouped ? null : row.original.fahrt ? <Text className="portal-muted">{row.original.fahrt.ladedatum ? `Laden ${dat(row.original.fahrt.ladedatum)}` : ''}</Text> : <RouteZelle r={row.original} />,
    },
    ...(rueckAnsicht ? (['L', 'E'] as const).map((art) => ({
      Header: art === 'L' ? 'Rückmeldung Laden' : 'Rückmeldung Entladen', id: `rueckmeldung${art}`, accessor: 'auftragsnr', width: 190, disableGroupBy: true, disableFilters: true, disableSortBy: true,
      Cell: ({ row }: Cell) => (row.isGrouped ? null : <RueckmeldungZelle r={row.original} art={art} />),
    })) : []),
    // Ladedatum steht mit Lade-/Entladezeiten schon in der Spalte Route
    ...(mitZeiten ? [] : [{ Header: 'Ladedatum', accessor: 'ladedatum', width: 95, responsiveMinWidth: 1150, Cell: ({ value }: Cell) => dat(value) }]),
    { Header: 'Fracht EK', accessor: 'ek', width: 105, hAlign: 'End', disableGroupBy: true, Cell: ({ row }: Cell) => row.isGrouped || row.original.fahrt ? null : `${betrag(row.original.ek)} EUR` },
    { Header: 'Fracht VK', accessor: 'vk', width: 105, responsiveMinWidth: 1350, hAlign: 'End', disableGroupBy: true, Cell: ({ row }: Cell) => row.isGrouped ? null : `${betrag(row.original.fahrt?.vk ?? row.original.vk)} EUR` },
    { Header: 'Betrag', accessor: 'betrag', width: 115, hAlign: 'End', disableGroupBy: true, Cell: ({ row }: Cell) => row.isGrouped || row.original.fahrt ? null : <b>{betrag(row.original.betrag)} EUR</b> },
    {
      Header: 'Rechnung', accessor: 'faktura', width: 180, disableGroupBy: true,
      Cell: ({ row }: Cell) => row.isGrouped ? null : row.original.fahrt ? <FahrtRechnungZelle r={row.original} /> : (
        <FlexBox direction="Column">
          <ObjectStatus state={row.original.faktura || row.original.bereit ? 'Positive' : row.original.status === 'Ohne Rechnung' ? 'Information' : 'Critical'}
                        icon={row.original.bereit ? <Icon name="accept" /> : undefined}
                        title={row.original.bereit ? `Bereit zur Rechnung – ${bereitText(row.original)}` : row.original.abgeschlossenGrund ?? row.original.rechnungVermerk ?? undefined}>
            {row.original.faktura ? `${row.original.faktura} vom ${dat(row.original.fakturadatum)}`
              : row.original.fakturaReserviert ? `${row.original.fakturaReserviert} in Korrektur`
              : row.original.status === 'Ohne Rechnung' ? `ohne Rechnung, ${dat(row.original.abgeschlossenAm)}` : row.original.bereit ? 'bereit' : 'offen'}
          </ObjectStatus>
          {row.original.dokFehlen && <ObjectStatus state="Critical" icon={<Icon name="alert" />}>Dokumente fehlen</ObjectStatus>}
          {row.original.fahrtenListe && <FahrtStand {...rechnungenStand(row.original.fahrtenListe)} />}
        </FlexBox>
      ),
    },
    ...(mitAbrechnung ? [{
      Header: 'Abrechnung', id: 'abrechnung', accessor: (r: Record<string, unknown>) => (r as unknown as ListRow).abrechnung?.status ?? '', width: 120, disableGroupBy: true, disableFilters: true,
      headerTooltip: 'angelegt · abgerechnet · bezahlt – überfällig erst 3 Tage nach Fälligkeit; ohne Rechnung abgeschlossen gilt als bezahlt',
      Cell: ({ row }: Cell) => row.isGrouped || row.original.fahrt ? null : <AbrechnungZelle r={row.original} />,
    }] : []),
  ] as AnalyticalTableColumnDefinition[]).filter((s) => !rueckAnsicht || !OHNE_BEI_RUECKMELDUNG.includes(String(s.id ?? s.accessor))), [mitZeiten, mitAbrechnung, mitBelege, mitPosteingang, rueckAnsicht]);

  const groupBy = useMemo(() => ['status'], []);
  const selectedRowIds = useMemo(() => Object.fromEntries([...auswahl, ...zeilen.filter((z) => z.fahrt && auswahl.has(z.auftragsnr)).map(zeilenId)].map((k) => [k, true])), [auswahl, zeilen]);
  const tableOptions = useMemo(() => ({
    getRowId: zeilenId,
    autoResetExpanded: false,
    initialState: { groupBy: ['status'], expanded: { 'status:Offen': true, 'status:Fakturiert': true, 'status:Ohne Rechnung': true } },
  }), []);

  const treeColumns: AnalyticalTableColumnDefinition[] = useMemo(() => [
    {
      Header: 'Art / Kunde / Auftrag', accessor: 'text', minWidth: 300,
      Cell: ({ row }: Cell) => {
        const r = row.original as TreeRow;
        return (
          <FlexBox alignItems="Center" style={{ gap: '0.25rem' }} {...(r.isPos ? { 'data-auftrag': r.auftragsnr } : {})}>
            {r.isPos && (
              <CheckBox checked={auswahl.has(r.auftragsnr!)} onChange={(e) => {
                const s = new Set(auswahl);
                if (e.target.checked) s.add(r.auftragsnr!); else s.delete(r.auftragsnr!);
                setAuswahl(s);
              }} />
            )}
            {r.icon && <Icon name={r.icon} style={{ marginRight: '0.25rem' }} />}
            <FlexBox direction="Column">
              {r.isPos ? <Link onClick={() => navigate(`/transport/auftraege/${r.auftragsnr}`)}>{r.text}</Link> : <Text><b>{r.text}</b></Text>}
              {r.rechnung && <ObjectStatus state={r.rechnungState} icon={<Icon name={r.bereit ? 'accept' : r.rechnungState === 'Positive' ? 'receipt' : 'money-bills'} />}>{r.rechnung}</ObjectStatus>}
            </FlexBox>
          </FlexBox>
        );
      },
    },
    { Header: 'Angelegt', accessor: 'anlagedatum', width: 95, responsiveMinWidth: 1450, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Unternehmer', accessor: 'unternehmer', width: 180 },
    { Header: 'Route', accessor: 'route', width: 230 },
    { Header: 'Ladedatum', accessor: 'ladedatum', width: 100, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Einnahmen netto', accessor: 'einnahmen', width: 140, hAlign: 'End', Cell: ({ value }: Cell) => (value ? betrag(value) : '') },
    { Header: 'Ausgaben', accessor: 'ausgaben', width: 120, hAlign: 'End', Cell: ({ value }: Cell) => (value ? betrag(value) : '') },
    { Header: 'Saldo', accessor: 'saldo', width: 150, hAlign: 'End', Cell: ({ value }: Cell) => <Saldo v={value} /> },
  ], [auswahl, navigate]);  

  // Ebene 1 (Auftragsart) ist beim Öffnen aufgeklappt
  const treeOptions = useMemo(() => ({
    autoResetExpanded: false,
    getRowId: (r: TreeRow) => r.id,
    initialState: { expanded: { Fracht: true, 'Holzträger': true } },
  }), []);

  const tListe = useTabellenAnsicht({ spalten: columns, stand: spaltenListe, onStand: setSpaltenListe, aktiv: anpassen, pflicht: ['status', 'auftragsnr'], titel: 'Auftragsliste anpassen' });
  const tBaum = useTabellenAnsicht({ spalten: treeColumns, stand: spaltenBaum, onStand: setSpaltenBaum, aktiv: anpassen, pflicht: ['text'], titel: 'Baumansicht anpassen' });
  // Zeilenfarbe „bereit zur Rechnung“ zusätzlich zum Plugin der Tabellenansicht (feste Listen: die Tabelle darf ihre Hooks nicht wechseln)
  const [hooksListe] = useState(() => [...tListe.tabelle.tableHooks, bereitZeilen as never]);
  const [hooksBaum] = useState(() => [...tBaum.tabelle.tableHooks, bereitZeilen as never]);
  const tAktiv = ansicht === 'LIST' ? tListe : tBaum;
  const listeOptionen = useMemo(() => ({ ...tableOptions, ...tListe.optionen }), [tableOptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const baumOptionen = useMemo(() => ({ ...treeOptions, ...tBaum.optionen }), [treeOptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const rahmen = useRestHoehe([ansicht, firmaFehlt, !!error, !!tAktiv.leiste]);

  // ---------------------------------------------------------------- Kopf
  const monate = useMemo(() => monatsAuswahl(basis.map((r) => r.anlagedatum)), [basis]);
  const header = (
    <Filters>
      <Filter label="Geschäftsjahr" width="11rem">
        <Select style={{ width: '100%' }} onChange={(e) => setJahr(e.detail.selectedOption.dataset.key!)}>
          {jahre.map((j) => <Option key={j.key} data-key={j.key} selected={j.key === jahr}>{j.text}</Option>)}
          {!jahre.some((j) => j.key === jahr) && <Option data-key={jahr} selected>{jahr}</Option>}
        </Select>
      </Filter>
      <Filter label="Monat" width="11rem">
        <Select style={{ width: '100%' }} tooltip="Monat, in dem der Auftrag angelegt wurde" onChange={(e) => setMonat(e.detail.selectedOption.dataset.key!)}>
          {monate.map((m) => <Option key={m.key} data-key={m.key} selected={m.key === monat}>{m.text}</Option>)}
        </Select>
      </Filter>
      <Filter label="Fakturadatum" width="11rem">
        <Select style={{ width: '100%' }} onChange={(e) => setFakt(e.detail.selectedOption.dataset.key!)}>
          {FAKT.map((f) => <Option key={f.key} data-key={f.key} selected={f.key === fakt}>{f.text}</Option>)}
        </Select>
      </Filter>
      <Filter label="Status">
        <SegmentedButton onSelectionChange={(e) => setStatus((e.detail.selectedItems[0] as HTMLElement).dataset.key as typeof status)}>
          <SegmentedButtonItem data-key="ALL" selected={status === 'ALL'}>Alle</SegmentedButtonItem>
          <SegmentedButtonItem data-key="OPEN" selected={status === 'OPEN'}>Offen</SegmentedButtonItem>
          {mitBelege && <SegmentedButtonItem data-key="READY" selected={status === 'READY'}
                                             tooltip="Offene Aufträge, deren Papiere geprüft und in Paperless abgelegt sind">Bereit zur Rechnung</SegmentedButtonItem>}
          <SegmentedButtonItem data-key="DONE" selected={status === 'DONE'}>Fakturiert</SegmentedButtonItem>
          <SegmentedButtonItem data-key="CLOSED" selected={status === 'CLOSED'}>Ohne Rechnung</SegmentedButtonItem>
        </SegmentedButton>
      </Filter>
      {mitAbrechnung && (
        <Filter label="Zahlung" width="13rem">
          <Select style={{ width: '100%' }} onChange={(e) => setZahlung(e.detail.selectedOption.dataset.key as ZahlungFilter)}>
            {ZAHLUNG.map((f) => <Option key={f.key} data-key={f.key} selected={f.key === zahlung}>{f.text}</Option>)}
          </Select>
        </Filter>
      )}
      {mitPosteingang && (
        <Filter label="Posteingang" width="13rem">
          <Select style={{ width: '100%' }} onChange={(e) => setPosteingang(e.detail.selectedOption.dataset.key as PosteingangFilter)}>
            <Option data-key="ALL" selected={posteingang === 'ALL'}>Alle</Option>
            <Option data-key="VORSCHLAG" selected={posteingang === 'VORSCHLAG'}>Mit Vorschlag</Option>
          </Select>
        </Filter>
      )}
      <Filter label="Unternehmerrechnung" width="14rem">
        <Select style={{ width: '100%' }} accessibleName="Unternehmerrechnung" onChange={(e) => setFahrtRechnung(e.detail.selectedOption.dataset.key as FahrtFilter)}>
          {FAHRT_FILTER.map((f) => <Option key={f.key} data-key={f.key} selected={f.key === fahrtRechnung}>{f.text}</Option>)}
        </Select>
      </Filter>
      {mitErinnerung && (
        <Filter label="Rückmeldung" width="11rem">
          <Select style={{ width: '100%' }} accessibleName="Rückmeldung" tooltip="Rückmeldung der Frachtführer am Lade- und Entladetag" onChange={(e) => rueckFilter(e.detail.selectedOption.dataset.key as RueckmeldungFilter)}>
            {RUECKMELDUNG_FILTER.map((f) => <Option key={f.key} data-key={f.key} selected={f.key === rueckmeldung}>{f.text}</Option>)}
          </Select>
        </Filter>
      )}
      <Filter label="Suche" width="min(20rem, 100%)">
        <Input style={{ width: '100%' }} placeholder="Auftrag, Kunde, Kennzeichen, Ort …" value={suche} showClearIcon
               icon={<Icon name="search" />} onInput={(e) => setSuche(e.target.value)} />
      </Filter>
      <HeaderKpi label="Frachtpreis EK" value={`${betrag(summe.ek)} €`} />
      <HeaderKpi label="Frachtpreis VK" value={`${betrag(summe.vk)} €`} />
      <HeaderKpi label="Rechnungsbetrag" value={`${betrag(summe.betrag)} €`} />
      {ansicht === 'TREE' && <HeaderKpi label="Saldo netto" value={`${betrag(tree.saldo)} €`} state={tree.saldo < 0 ? 'Negative' : 'Positive'} />}
    </Filters>
  );

  const toolbar = (
    <FussLeiste
      startContent={<>
        <Title level="H5">Aufträge ({liste.length.toLocaleString('de-DE')})</Title>
        {sel.length > 0 && (
          <span className="portal-muted" style={{ whiteSpace: 'nowrap' }}>
            · {sel.length} ausgewählt{offen ? `, davon ${offen} offen` : ''}
            {' '}<Link onClick={() => setAuswahl(new Set())}>Auswahl aufheben</Link>
          </span>
        )}
      </>}
      endContent={<>
        {tAktiv.knopf}
        <Button design="Transparent" icon="open-folder" tooltip="Mein Ablageordner auf diesem PC: Ordner für Ausdrucke und abgelegte Dateien festlegen" onClick={() => setOrdnerDialog(true)}>Ablageordner</Button>
        <SegmentedButton onSelectionChange={(e) => setAnsicht((e.detail.selectedItems[0] as HTMLElement).dataset.key as typeof ansicht)}>
          <SegmentedButtonItem data-key="LIST" icon="list" selected={ansicht === 'LIST'} />
          <SegmentedButtonItem data-key="TREE" icon="tree" selected={ansicht === 'TREE'} />
        </SegmentedButton>
        {ansicht === 'TREE' && <>
          <Button icon="expand-all" design="Transparent" onClick={() => setBaumEbene('auf')} />
          <Button icon="collapse-all" design="Transparent" onClick={() => setBaumEbene('zu')} />
        </>}
        {can('transport.auftraege:edit') && (
          <MenuButton text="Neu" icon="create" design="Emphasized" items={[
            { text: 'Frachtauftrag', icon: 'shipping-status', onClick: () => navigate('/transport/auftraege/neu/F') },
            ...(belegErlaubt ? [{ text: 'Frachtauftrag aus Beleg…', icon: 'add-document', onClick: () => setBelegDialog(true) }] : []),
            { text: 'Holzträgerauftrag', icon: 'product', onClick: () => navigate('/transport/auftraege/neu/H') },
          ]} />
        )}
        {can('transport.auftraege:edit') && (
          <MenuButton text="Auftrag" icon="shipping-status" disabled={!sel.length} items={[
            { text: 'Zusammenführen (mehrere Fahrten) …', icon: 'combine', disabled: offen < 2, onClick: zusammenPruefen },
            { text: 'Ausblenden (ohne Rechnung abschließen) …', icon: 'hide', disabled: offen < 1, onClick: () => setAbschliessen(sel.filter((s) => s.status === 'Offen' && !s.fakturaReserviert).map((s) => s.auftragsnr)) },
            { text: 'Wieder öffnen', icon: 'undo', disabled: ohneRechnung < 1, onClick: oeffnen },
          ]} />
        )}
        {mitPosteingang && vorschlaege.liste.length > 0 && (
          <Button icon="email" disabled={!selVorschlaege.ok.length || !!bestaetigung} onClick={() => setBestaetigenFrage(selVorschlaege)}
                  tooltip="Sichere Vorschläge aus dem Posteingang zu den markierten Aufträgen ablegen – wie „Ablage bestätigen“ im Posteingang">
            Vorschläge bestätigen{selVorschlaege.ok.length ? ` (${selVorschlaege.ok.length})` : ''}
          </Button>
        )}
        {rueckAnsicht && can('transport.versand:execute') && (
          <Button icon="bell" disabled={!(rueckKarten ? zeilen.length : sel.length)} onClick={() => setErinnernFrage([...new Set((rueckKarten ? zeilen : sel).map((s) => s.auftragsnr))])}
                  tooltip="Frachtführer der markierten Aufträge, die heute laden oder entladen, noch einmal um ein Update bitten">Nochmal erinnern</Button>
        )}
        {can('transport.rechnungen:create') && <>
          <Button icon="lead" disabled={offen < 1} onClick={() => rechnungen(false)}>Einzelrechnungen</Button>
          <Button icon="collections-insight" disabled={offen < 2} onClick={() => { void sammelrechnung(); }}>Sammelrechnung</Button>
          <Button icon="edit" design="Transparent" disabled={fakturiert < 1} onClick={korrekturPruefen}
                  tooltip="Rechnung wieder öffnen, Aufträge bearbeiten und mit derselben Rechnungsnummer neu erzeugen">Rechnung korrigieren</Button>
        </>}
        {can('transport.rechnungen:delete') && (
          <Button icon="delete" design="Transparent" disabled={mitRechnung < 1} onClick={entfernenPruefen} tooltip="Rechnung der ausgewählten Aufträge entfernen">Rechnung entfernen</Button>
        )}
        {can('transport.zahlungen:edit') && (
          <MenuButton text="Zahlung" icon="money-bills" disabled={!zahlbar && !bezahlt} items={[
            { text: 'Als bezahlt markieren …', icon: 'accept', disabled: zahlbar < 1, onClick: () => setZahlDialog(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)) },
            { text: 'Zahlung zurücknehmen', icon: 'undo', disabled: bezahlt < 1, onClick: () => zahlungSetzen(null) },
          ]} />
        )}
        <MenuButton text="Drucken" icon="print" disabled={!sel.length} items={[
          { text: 'Transportauftrag', icon: 'shipping-status', onClick: () => drucken('T') },
          { text: 'Lieferschein', icon: 'document-text', onClick: () => drucken('L') },
          { text: 'Rechnung', icon: 'lead', onClick: () => drucken('R') },
        ]} />
        <MenuButton text={ablage ? 'Ablage läuft …' : 'Neu ablegen'} icon="save" disabled={!sel.length || !!ablage} items={[
          { text: 'Aufträge (Transportauftrag, Lieferschein)', icon: 'shipping-status', onClick: () => neuAblegen('auftrag') },
          { text: 'Rechnungen', icon: 'lead', onClick: () => neuAblegen('rechnung') },
          { text: 'Aufträge und Rechnungen', icon: 'documents', onClick: () => neuAblegen('alles') },
        ]} />
        {sammelversand && can('transport.versand:execute') && (
          <Button icon="paper-plane" disabled={!sel.length} onClick={() => { setVersandFakturiert(sel.every((s) => !!s.faktura)); setVersand(sel.map((s) => s.auftragsnr)); }}
                  tooltip="Ausgewählte Dokumente als E-Mails je Auftrag und Empfänger über Outlook 365">Versenden…</Button>
        )}
        {sammelversand ? (
          <MenuButton text="E-Rechnung / Paperless" icon="attachment-text-file" disabled={!sel.length || !can('transport.versand:execute')} items={[
            { text: 'E-Rechnung (ZUGFeRD / XRechnung)', icon: 'attachment-text-file', onClick: erechnung },
            { text: 'Rechnung an Paperless senden', icon: 'cloud', onClick: paperless },
          ]} />
        ) : (
          <MenuButton text="Versenden" icon="email" disabled={!sel.length || !can('transport.versand:execute')} items={[
            { text: 'Transportauftrag versenden', onClick: () => versenden('T') },
            { text: 'Lieferschein versenden', onClick: () => versenden('L') },
            { text: 'Rechnung versenden', onClick: () => versenden('R') },
            { text: 'E-Rechnung (ZUGFeRD / XRechnung)', icon: 'attachment-text-file', onClick: erechnung },
            { text: 'Rechnung an Paperless senden', icon: 'cloud', onClick: paperless },
          ]} />
        )}
      </>}
    />
  );

  return (
    <AppPage varianten={{ repid: 'transport.auftraege', ansicht: { jahr, monat, fakt, status, suche, ansicht, zahlung, posteingang, fahrtRechnung, rueckmeldung, ...(anpassen ? { spalten: { liste: spaltenListe, baum: spaltenBaum } } : {}) }, onAnwenden: (a) => {
      setJahr(feld(a, 'jahr', jahr)); setMonat(feld(a, 'monat', MONATE_ALLE)); setFakt(feld(a, 'fakt', fakt)); setStatus(feld(a, 'status', status)); setSuche(feld(a, 'suche', suche)); setAnsicht(feld(a, 'ansicht', ansicht)); setZahlung(feld(a, 'zahlung', zahlung)); setPosteingang(feld(a, 'posteingang', posteingang)); setFahrtRechnung(feld(a, 'fahrtRechnung', fahrtRechnung)); setRueckmeldung(feld(a, 'rueckmeldung', 'ALL'));
      // Spalten, Filter, Sortierung – nur mit Recht; Varianten ohne diese Angaben lassen die Tabelle, wie sie ist
      if (anpassen && a.spalten && typeof a.spalten === 'object') {
        const sp = a.spalten as { liste?: unknown; baum?: unknown };
        setSpaltenListe(standLesen(sp.liste)); setSpaltenBaum(standLesen(sp.baum));
      }
    } }} title="Auftragsverwaltung" header={header}>
      {firmaFehlt && can('transport.stammdaten:edit') && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Firmendaten (Name, Bank) fehlen noch – sie werden für Rechnungen und E-Rechnungen benötigt:
          {' '}<Link onClick={() => navigate(einstellungLink('transport', 'firma'))}>Einstellungen öffnen</Link>
        </MessageStrip>
      )}
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {ablage && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Neu ablegen: {ablage}</MessageStrip>}
      {bestaetigung && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Vorschläge bestätigen: {bestaetigung}</MessageStrip>}
      {mitPosteingang && (vorschlaegeInListe > 0 || posteingang === 'VORSCHLAG') && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          {vorschlaegeInListe > 0
            ? <><b>{vorschlaegeInListe === 1 ? '1 E-Mail' : `${vorschlaegeInListe} E-Mails`} aus dem Posteingang</b> {vorschlaegeInListe === 1 ? 'passt' : 'passen'} sicher (eindeutig, Trefferwert ab {vorschlaege.schwelle}) zu Aufträgen in dieser Liste – orange Marke anklicken zum Prüfen, oder Aufträge markieren und „Vorschläge bestätigen“.</>
            : 'Keine Aufträge mit Vorschlag aus dem Posteingang in dieser Auswahl.'}
          {' '}{posteingang === 'VORSCHLAG'
            ? <Link onClick={() => setPosteingang('ALL')}>Alle Aufträge zeigen</Link>
            : <Link onClick={() => setPosteingang('VORSCHLAG')}>Nur diese Aufträge zeigen</Link>}
          {' · '}<Link onClick={() => navigate('/transport/posteingang')}>Zum Posteingang</Link>
        </MessageStrip>
      )}
      {rueckHeute && (rueckHeute.fehlt > 0 || rueckHeute.problem > 0 || rueckHeute.antworten > 0) && !rueckAnsicht && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Heute laden oder entladen: {[rueckHeute.fehlt ? `${rueckHeute.fehlt} ${rueckHeute.fehlt === 1 ? 'Rückmeldung fehlt' : 'Rückmeldungen fehlen'} noch` : '', rueckHeute.problem ? `${rueckHeute.problem} ${rueckHeute.problem === 1 ? 'Problem' : 'Probleme'}` : '', rueckHeute.antworten ? `${rueckHeute.antworten} ${rueckHeute.antworten === 1 ? 'Antwort' : 'Antworten'} zu prüfen` : ''].filter(Boolean).join(', ')}.
          {' '}<Link onClick={() => rueckFilter('HEUTE')}>Heute fällige Aufträge zeigen</Link>
        </MessageStrip>
      )}
      <Dialog open={ordnerDialog} headerText="Ablageordner" onClose={() => setOrdnerDialog(false)} footer={<FussLeiste endContent={<Button onClick={() => setOrdnerDialog(false)}>Schließen</Button>} />}>
        <div style={{ width: 'min(46rem, 88vw)' }}>{ordnerDialog && <AblageOrdnerEinstellung />}</div>
      </Dialog>
      {toolbar}
      {!rueckKarten && tAktiv.leiste}
      <VorschlagKontext.Provider value={vorschlagKontext}>
      <FahrtKontext.Provider value={fahrtKontext}>
      <RueckmeldungKontext.Provider value={darfAbhaken ? rueckSetzen : undefined}>
      {rueckKarten && <RueckmeldungKarten rows={zeilen.filter((z) => !z.fahrt)} onSetzen={darfAbhaken ? rueckSetzen : undefined} onOeffnen={(nr) => navigate(`/transport/auftraege/${nr}`)} />}
      <div style={rueckKarten ? { display: 'none' } : undefined}>
      <div ref={rahmen.ref} style={{ height: rahmen.hoehe }} {...zeilenAblage}>
      {rueckKarten ? null : ansicht === 'LIST' ? (
        <AnalyticalTable minRows={1}
          columns={tListe.spalten}
          data={zeilen}
          loading={loading}
          groupBy={groupBy}
          groupable
          sortable
          filterable
          {...tListe.tabelle}
          tableHooks={hooksListe}
          selectionMode="Multiple"
          selectionBehavior="RowSelector"
          selectedRowIds={selectedRowIds}
          reactTableOptions={listeOptionen}
          onRowSelect={(e) => setAuswahl(new Set(Object.keys(e.detail.selectedRowIds).filter((k) => e.detail.selectedRowIds[k] && !k.includes(':') && !istFahrtId(k))))}
          onRowClick={(e) => {
            const r = e.detail.row;
            if (!r.isGrouped && (e.target as HTMLElement).closest('[data-column-id-cell="__ui5wcr__internal_selection_column"]') === null) {
              navigate(`/transport/auftraege/${r.original.auftragsnr}`);
            }
          }}
          rowHeight={52}
          visibleRowCountMode="Auto"
          noDataText="Keine Aufträge für die Auswahl"
        />
      ) : (
        <AnalyticalTable minRows={1}
          columns={tBaum.spalten}
          data={tree.rows}
          isTreeTable
          loading={loading}
          {...tBaum.tabelle}
          tableHooks={hooksBaum}
          reactTableOptions={baumOptionen}
          rowHeight={52}
          visibleRowCountMode="Auto"
          noDataText="Keine Aufträge für die Auswahl"
        />
      )}
      </div>
      </div>
      </RueckmeldungKontext.Provider>
      </FahrtKontext.Provider>
      </VorschlagKontext.Provider>

      {vorschlagNr && (
        <Suspense fallback={null}>
          <VorschlagDialog key={vorschlagNr} auftragsnr={vorschlagNr} vorschlaege={je.get(vorschlagNr) ?? []} schwelle={vorschlaege.schwelle}
                           onClose={() => { setVorschlagNr(null); if (dialogGeaendert.current) { dialogGeaendert.current = false; void lade(); } }}
                           onGeaendert={() => {
                             void vorschlaegeNeu();
                             // Ablage erst nach dem Schließen fertig: gleich neu laden, sonst beim Schließen des offenen Dialogs
                             if (dialogOffen.current) dialogGeaendert.current = true; else void lade();
                           }}
                           onFehler={setError} />
        </Suspense>
      )}
      <ConfirmDialog open={!!bestaetigenFrage} title="Vorschläge aus dem Posteingang bestätigen" confirmText="Bestätigen und ablegen"
                     text={bestaetigenFrage ? `${bestaetigenFrage.ok.length === 1 ? '1 E-Mail wird' : `${bestaetigenFrage.ok.length} E-Mails werden`} am vorgeschlagenen Auftrag abgelegt – wie „Ablage bestätigen“ im Posteingang (alle offenen Dateien der E-Mail): `
                       + bestaetigenFrage.ok.map((v) => `${v.auftragsnr} ← „${v.betreff || 'ohne Betreff'}“ (${v.punkte})`).join('; ') + '.'
                       + (bestaetigenFrage.pruefen.length ? ` Nicht dabei (bitte über die orange Marke prüfen): ${bestaetigenFrage.pruefen.map((v) => `${v.auftragsnr} – ${hinderungsgrund(v)}`).join('; ')}.` : '') : ''}
                     onConfirm={vorschlaegeBestaetigen} onCancel={() => setBestaetigenFrage(null)} />

      {rueckDialog}
      <ConfirmDialog open={!!erinnernFrage} title="Nochmal erinnern" confirmText="Erinnern"
                     text={`Die Frachtführer ${erinnernFrage?.length === 1 ? `von Auftrag ${erinnernFrage[0]}` : `der ${erinnernFrage?.length ?? 0} ${rueckKarten ? 'angezeigten' : 'markierten'} Aufträge`} werden noch einmal um ein Update gebeten, wenn sie heute laden oder entladen und noch nicht „in Ordnung“ sind. Entwurf oder Senden richtet sich nach den Einstellungen der Mail-Workflows.`}
                     onConfirm={() => { void nochmalErinnern(); }} onCancel={() => setErinnernFrage(null)} />
      <DocsDialog docs={docs} onClose={() => { docs?.forEach((d) => d.lokal && URL.revokeObjectURL(d.url)); setDocs(null); }} />
      <MailDialog art={mails?.art ?? 'T'} mails={mails?.rows ?? null} onClose={() => setMails(null)} />
      <VersandDialog auftraege={versand ?? []} fakturiert={versandFakturiert} open={!!versand} onClose={() => setVersand(null)} />
      <XRechnungDialog data={xr} onClose={() => setXr(null)} />
      <InfoDialog title={info?.title ?? ''} text={info?.text ?? null} onClose={() => setInfo(null)} />
      <BelegNeuDialog open={belegDialog} onClose={() => setBelegDialog(false)} />
      <ConfirmDialog open={!!abschliessen} title="Ausblenden (ohne Rechnung abschließen)" confirmText="Abschließen" askReason
                     text={`${abschliessen?.length === 1 ? `Auftrag ${abschliessen[0]} bekommt` : `${abschliessen?.length ?? 0} Aufträge (${(abschliessen ?? []).join(', ')}) bekommen`} keine Rechnung und ${abschliessen?.length === 1 ? 'gilt' : 'gelten'} nicht mehr als offen. Nichts wird gelöscht – „Auftrag → Wieder öffnen“ macht es rückgängig. Der Grund steht im Änderungsbeleg und in der Liste.`}
                     onConfirm={abschliessenAusfuehren} onCancel={() => setAbschliessen(null)} />
      <ConfirmDialog open={!!zusammen} title="Aufträge zusammenführen" text={zusammen?.text ?? ''} confirmText="Zusammenführen" danger
                     onConfirm={zusammenAusfuehren} onCancel={() => setZusammen(null)} />
      <Dialog open={zahlDialog !== null} headerText="Zahlungseingang erfassen" onClose={() => setZahlDialog(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={!zahlDialog} onClick={() => zahlungSetzen(zahlDialog)}>Als bezahlt markieren</Button>
                <Button onClick={() => setZahlDialog(null)}>Abbrechen</Button>
              </>} />}>
        <FlexBox direction="Column" style={{ gap: '0.75rem', width: 'min(26rem, 80vw)' }}>
          <Text>
            {(() => {
              const f = [...new Set(sel.filter((s) => s.faktura && s.abrechnung?.status !== 'bezahlt').map((s) => s.faktura!))];
              return `${f.length === 1 ? `Rechnung ${f[0]} gilt` : `${f.length} Rechnungen (${f.join(', ')}) gelten`} ab dem gewählten Datum als bezahlt – bei einer Sammelrechnung alle ihre Aufträge. „Zahlung → Zahlung zurücknehmen“ macht es rückgängig.`;
            })()}
          </Text>
          <FlexBox direction="Column" style={{ gap: '0.25rem' }}>
            <Label for="ef-zahldatum">Bezahlt am</Label>
            <DatePicker id="ef-zahldatum" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={zahlDialog ?? ''} onChange={(e) => setZahlDialog(e.detail.value)} />
          </FlexBox>
        </FlexBox>
      </Dialog>
      <ConfirmDialog open={!!korrektur} title="Rechnung korrigieren" text={korrektur?.text ?? ''} confirmText="Zur Korrektur öffnen" askReason
                     onConfirm={korrekturAusfuehren} onCancel={() => setKorrektur(null)} />
      <ConfirmDialog open={!!empfaengerWarnung} title="Sammelrechnung: verschiedene Rechnungsempfänger" text={empfaengerWarnung ?? ''}
                     confirmText="Trotzdem erstellen" onCancel={() => setEmpfaengerWarnung(null)}
                     onConfirm={() => { setEmpfaengerWarnung(null); void rechnungen(true, true); }} />
      <ConfirmDialog open={!!entfernen} title="Rechnung entfernen" text={entfernen?.text ?? ''} confirmText="Entfernen" askReason danger
                     onConfirm={entfernenAusfuehren} onCancel={() => setEntfernen(null)} />
    </AppPage>
  );
}
