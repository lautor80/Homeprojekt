import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { MeineAngebote, PlatzAmpel } from '../instandhaltung/Ampel';
import { volltippText } from '../../server/halle/auswertung-regeln';
import { istKlein, DIALOG_BREITE } from '@core/geraet';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Icon, Input, Label, Link, MessageStrip, ObjectStatus, Option, SegmentedButton,
  SegmentedButtonItem, Select, Tab, TabContainer, Text, ToggleButton,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { useSperre } from '@core/sperre';
import { useCan } from '@core/session';
import { TCO, dat, eur } from '../util';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { PdfDialog } from '@core/components/PdfDialog';
import '../jt/meine.css';
import './platz.css';
import { AboBewerbung } from './AboBewerbung';
import { AushangInPlatzBuchen } from './Aushang';
import { PlatzSperreDialog } from './PlatzSperre';
import { AngebotDialog, FreieZeitDialog, MeineWarteliste, useWarteliste, WartelisteDialog, WartelistenAngebote } from './Frei';
import { heute as isoHeute } from '@core/datum';
import { JetztBezahlen } from '../zahlung/JetztBezahlen';
// Farben der Preise wie im Wochenplan der Hallenpreise (portal-hpw__f0 … f4)
import '../hallenpreise.css';

/**
 * „Platz buchen“ – Freiplätze und Halle, fürs Handy und das Portal.
 * Kalender: je Platz eine Spalte; eigene Buchungen mit Preis, fremde nur „belegt“.
 * Meine Buchungen: Einzelbuchungen (anlegen, ändern, stornieren) und Abos (Anlage über die Platzverwaltung; bei Abos mit
 * Einzelabrechnung storniert der Nutzer einzelne Termine selbst, #83).
 */
const PB = `${TCO}/platz`;

export type FestArt = 'TRAINING' | 'SCHNUPPER' | 'SPERRE' | 'VERANSTALTUNG';
export const FEST_ARTEN: Record<FestArt, string> = { TRAINING: 'Training', SCHNUPPER: 'Schnuppertraining', SPERRE: 'Sperrzeit', VERANSTALTUNG: 'Veranstaltung' };
export interface Belegt {
  von: string; bis: string; eigen: boolean; reserviert?: boolean; abo?: boolean;
  /** Warteliste: bis wann die Zeit jemandem angeboten ist (Uhrzeit); angebot = mir angeboten */
  warteliste?: string; angebot?: number;
  /** kein Termin, sondern die gerade gewählte Zeit (Spielpartner finden): hervorgehoben wie eine eigene Buchung, mit diesem Text */
  auswahl?: string;
  /** id/einmalig/portal nur in der Platzverwaltung (#11): einzelne Termine ändern, alle kopieren */
  fest?: { art: FestArt; bezeichnung: string; hinweis: string | null; id?: number; einmalig?: boolean; portal?: boolean };
  bid?: string; art?: 'Einzel' | 'Abo'; betrag?: number | null; aenderbar?: boolean; kunde?: string; text?: string | null;
  /** Platzverwaltung: Portalbuchung (änderbar) bzw. bereits abgerechnet */
  portal?: boolean; abgerechnet?: boolean;
  /** Platzverwaltung (#11): Anlage der Buchung – Zeitpunkt (ältere nur Datum), angelegt von, Benutzer der Buchung, geändert am */
  angelegt?: { am: string | null; um: string | null; von: string | null; benutzer: string | null; geaendert: string | null };
  /** Platzverwaltung: Abo-Wunsch hinter einer Abo-Reservierung */
  wunsch?: AboWunschInfo;
}
export interface AboWunschInfo {
  id: number; art: 'BESTAETIGUNG' | 'BEWERBUNG'; status: string; name: string; mitglied: boolean; adrnr: string | null;
  saison: string; saison_von: string; saison_bis: string; angelegt: string | null; angeboten_am: string | null; vorjahr_bid: string | null;
}
export interface TagPlatz {
  id: number; name: string; art: 'HALLE' | 'FREI'; hinweis: string | null; zeit_von: string; zeit_bis: string; raster: number;
  dauer_min: number; dauer_max: number; vorlauf_min: number; vorlauf_max: number; storno_frist: number; abrechnen: boolean;
  geschlossen: string | null; belegt: Belegt[];
}
/** Preisklasse im Tagesverlauf (Einzelbuchung): Zeitraum mit einem Stundenpreis */
export interface Preiszone { prodKey: string; text: string; von: string; bis: string; stundenpreis: number; /** Farbe wie in den Hallenpreisen (0–4) */ farbe: number }
interface Tag {
  datum: string; heute: string; jetzt: string; ich: { name: string }; plaetze: TagPlatz[]; preiszonen?: Preiszone[];
  /** Halle verschlossen (#11): Hinweis, solange am Tag kein Hallenschlüssel ausgegeben ist */
  hallenhinweis?: string | null;
  /** Buchungssperre aus dem Mahnwesen: keine neuen Hallenstunden bis zur Zahlung der angemahnten Rechnungen */
  buchungssperre?: string | null;
  /** für wen sich buchen lässt: ich und meine Familie; rechnung = wer die Rechnung bekommt (Person oder ihr abweichender Zahler) */
  personen?: { adrnr: string; name: string; ich: boolean; rechnung: string }[];
  /** Admin/Hallenwart (tco.platzbuchung:verwalten, #11): Namen sehen, für andere buchen, Training & Co. eintragen */
  rechte?: { verwalten: boolean };
  /** belegte Zeit: Warteliste – false, wenn der Verein die Nachricht abgeschaltet hat */
  vormerken?: boolean;
  /** „Freie Stunden anbieten lassen“ ist im Verein eingeschaltet */
  angebote?: boolean;
  /** Hallenauswertung: Stunden dieses Wochentags, die meist schon `tage` Tage vorher voll sind */
  volltipps?: { wochentag: number; stunde: number; tage: number }[];
}
/** „Meine Hallensaison“: nur die eigenen Zahlen */
interface Hallensaison { saison: string; stunden: number; buchungen: number; meist: string | null }


/** Preisklassen für die Legende: je Preis einmal, in der Reihenfolge und mit den Farben der Hallenpreise */
export function preisklassen(zonen: Preiszone[]): Pick<Preiszone, 'prodKey' | 'text' | 'stundenpreis' | 'farbe'>[] {
  const je = new Map<string, Preiszone>();
  for (const z of zonen) if (!je.has(z.prodKey)) je.set(z.prodKey, z);
  return [...je.values()].sort((a, b) => a.prodKey.localeCompare(b.prodKey))
    .map((z) => ({ prodKey: z.prodKey, text: z.text, stundenpreis: z.stundenpreis, farbe: z.farbe }));
}
interface PreisTeil { text: string; von: string; bis: string; minuten: number; stundenpreis: number; betrag: number }
interface Preis { betrag: number | null; kostenfrei: boolean; fehler: string | null; text: string; teile?: PreisTeil[] }
interface Einzel {
  bid: string; datum: string; von: string; bis: string; platz: string; platz_id: number | null; art: string; status: string;
  preis: Preis; aenderbar: boolean; aenderbar_bis: string | null; quelle: string; text: string | null; abgerechnet: boolean;
  /** Vorkasse (Erstkunden): Zahlung offen bis …, bezahlt, bestätigt, nicht bezahlt – null ohne Vorkasse */
  vorkasse?: Vorkasse | null;
}
interface Vorkasse {
  bid: string; betrag: number; status: 'OFFEN' | 'BEZAHLT' | 'BESTAETIGT' | 'VERFALLEN' | 'STORNIERT'; status_text: string; bis: string;
  /** Vorkasse wegen Mahnung: mitbezahlte Rechnungen, Gesamtbetrag, gemahnter abweichender Zahler */
  mahn?: { nr: string; betrag: number }[]; gesamt?: number; mahn_zahler?: string | null;
}
/** Hinweis bei der Buchung: überfällige Rechnungen lösen die Vorkasse aus (Mahnwesen, Folge „Vorkasse“) */
interface MahnHinweis { rechnungen: { nr: string; betrag: number }[]; summe: number; zahler: string | null }

/** Text zu überfälligen Rechnungen – jede Rechnungsnummer öffnet das PDF */
function MahnText({ m, stunde, onRechnung }: { m: MahnHinweis; stunde: number | null; onRechnung: (nr: string) => void }) {
  if (m.zahler) return <>Beim Rechnungsempfänger {m.zahler} sind überfällige Rechnungen offen – deshalb bezahlst du diese Stunde gleich online.</>;
  const eine = m.rechnungen.length === 1;
  return (
    <>
      {eine ? 'Es ist eine überfällige Rechnung offen: ' : 'Es sind überfällige Rechnungen offen: '}
      {m.rechnungen.map((r, i) => (
        <span key={r.nr}>{i > 0 && ', '}<Link onClick={() => onRechnung(r.nr)}>{r.nr}</Link> ({eur(r.betrag)})</span>
      ))}
      . Deshalb bezahlst du diese Stunde gleich online und begleichst dabei {eine ? 'die Rechnung' : 'die Rechnungen'} mit
      {stunde != null ? `: Stunde ${eur(stunde)} + ${eur(m.summe)} = ${eur(Math.round((stunde + m.summe) * 100) / 100)}` : ''}. Danach buchst du wieder auf Rechnung.
    </>
  );
}
interface Abo {
  bid: string; platz: string; wochentag: string; von: string; bis: string; erster: string; letzter: string;
  termine: number; kommend: number; naechster: string | null; preis: Preis; text: string | null; quelle: string;
  /** #83: Abo mit Einzelabrechnung – kommende Termine einzeln stornierbar */
  einzelabrechnung: boolean; storniert: number; kommende_termine: AboTermin[];
  /** Abo für den Rest der Saison: fester Betrag, einmalige Abrechnung, kein Storno einzelner Termine */
  festpreis?: boolean;
}
interface AboTermin { datum: string; von: string; bis: string; storniert: boolean; stornierbar: boolean; stornierbar_bis: string | null; abgerechnet: boolean }
interface Meine { ich: { name: string }; einzel: Einzel[]; abos: Abo[] }
interface Rechnung { rgnr: string; jahr: number; betrag: number; datum: string | null; bezahlt: string | null; status: string; dokument: boolean; aktuell: boolean; entwurf: boolean; online_offen?: number | null; gemahnt?: boolean; baum?: { titel: string; summe: number; positionen: { text: string; menge: string; betrag: number; storno: boolean; hinweis?: string }[] }[] }
/** Antwort von /platz/pruefen: Vorkasse als Pflicht oder – ohne Pflicht – die Wahl „gleich online bezahlen“ */
interface Pruefung { fehler: string | null; preis: Preis; hinweis?: string | null; vorkasse?: { minuten: number; mahnung?: MahnHinweis | null } | null; vorkasse_wahl?: { minuten: number } | null }
interface Entwurf { bid?: string; platz_id: number; datum: string; von: string; dauer: number; text: string; vorkasse?: Vorkasse | null }

export const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export function tagPlus(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const tageZwischen = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
const WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const tagText = (iso: string) => `${WT_LANG[new Date(`${iso}T12:00:00Z`).getUTCDay()]}, ${dat(iso)}`;
const preisText = (p: Preis | { betrag?: number | null; kostenfrei?: boolean }) =>
  (p.kostenfrei ? 'kostenfrei' : p.betrag === null || p.betrag === undefined ? 'Preis folgt' : eur(p.betrag));
/** „1 Std. 30 Min.“ → kompakt für Buttons: „1:30 Std.“ */
const dauerKurz = (m: number) => (m % 60 ? (m < 60 ? `${m} Min.` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} Std.`) : `${m / 60} Std.`);
const minText = (m: number) => (m % 60 ? (m < 60 ? `${m} Min.` : `${Math.floor(m / 60)} Std. ${m % 60} Min.`) : `${m / 60} Std.`);

/** Wie der Preis zustande kommt: je Preisklasse Zeitraum, Dauer × Stundenpreis = Betrag */
export function PreisAufschluesselung({ preis, kompakt = false }: { preis: Preis; kompakt?: boolean }) {
  const t = preis.teile ?? [];
  if (preis.kostenfrei || !t.length) return null;
  const mehrere = t.length > 1;
  return (
    <div className={`portal-pb__aufschl${kompakt ? ' portal-pb__aufschl--kompakt' : ''}`}>
      {mehrere && !kompakt && <div className="portal-pb__aufschl-titel">Gebucht über {t.length} Preisklassen:</div>}
      {t.map((x, i) => (
        <div key={i} className="portal-pb__aufschl-zeile">
          <span className="portal-pb__aufschl-zeit">{x.von}–{x.bis}</span>
          <span className="portal-pb__aufschl-text">{x.text}</span>
          <span className="portal-pb__aufschl-rechnung">{minText(x.minuten)} × {eur(x.stundenpreis)}/Std.</span>
          <span className="portal-pb__aufschl-betrag">{eur(x.betrag)}</span>
        </div>
      ))}
      {mehrere && (
        <div className="portal-pb__aufschl-zeile portal-pb__aufschl-summe">
          <span className="portal-pb__aufschl-zeit" /><span className="portal-pb__aufschl-text">Gesamt</span><span className="portal-pb__aufschl-rechnung" />
          <span className="portal-pb__aufschl-betrag">{eur(preis.betrag)}</span>
        </div>
      )}
    </div>
  );
}

const dauerText = (m: number) => (m % 60 ? `${Math.floor(m / 60) ? `${Math.floor(m / 60)} Std. ` : ''}${m % 60} Min.` : `${m / 60} Std.`);

export function PlatzBuchen() {
  const can = useCan();
  const navigate = useNavigate();
  // ?ansicht=abo bzw. ?ansicht=meine&art=rechnung (Rückkehr von der Online-Zahlung)
  const [ansicht, setAnsicht] = useState<'kalender' | 'meine' | 'abo'>(() => { const a = new URLSearchParams(window.location.search).get('ansicht'); return a === 'abo' || a === 'meine' ? a : 'kalender'; });
  // Absprung aus dem Arbeitsvorrat: ?datum=JJJJ-MM-TT
  const [datum, setDatum] = useState(() => { const d = new URLSearchParams(window.location.search).get('datum'); return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : isoHeute(); });
  const [tag, setTag] = useState<Tag | null>(null);
  const [filter, setFilter] = useState<'ALLE' | 'HALLE' | 'FREI'>('ALLE');
  const [meine, setMeine] = useState<Meine | null>(null);
  const [art, setArt] = useState<'einzel' | 'abo' | 'rechnung'>(() => (new URLSearchParams(window.location.search).get('art') === 'rechnung' ? 'rechnung' : 'einzel'));
  // Meine Rechnungen: jüngste obenan, ältere als Baum nach Jahren
  const [rechnungen, setRechnungen] = useState<Rechnung[] | null>(null);
  const [rgPdf, setRgPdf] = useState<Rechnung | null>(null);
  useEffect(() => {
    if (ansicht === 'meine' && art === 'rechnung') api.get<{ rechnungen: Rechnung[] }>(`${PB}/rechnungen`).then((r) => setRechnungen(r.rechnungen)).catch(fehler);
  }, [ansicht, art]);  
  const rgZeile = (r: Rechnung) => (
    <Fragment key={r.rgnr}>
    <div className="portal-mz__eintrag portal-mz__eintrag--gesperrt portal-pb__rechnung">
      <Icon name="receipt" />
      <div style={{ minWidth: 0 }}>
        <div className="portal-mz__art">Rechnung {r.rgnr}</div>
        <div className="portal-mz__info">
          <span>{r.datum ? dat(r.datum) : ''}</span>
          <ObjectStatus state={r.status === 'bezahlt' ? 'Positive' : r.status === 'ausgebucht' ? 'None' : 'Critical'}>{r.status}{r.bezahlt ? ` am ${dat(r.bezahlt)}` : ''}</ObjectStatus>
          {r.dokument
            ? <Button design="Transparent" icon="pdf-attachment" onClick={() => setRgPdf(r)}>Rechnung öffnen</Button>
            : <span>{r.entwurf ? 'Dokument folgt mit dem Versand' : 'kein Dokument abgelegt'}</span>}
        </div>
      </div>
      <div className="portal-mz__dauer"><div className="portal-mz__dauer-min">{eur(r.betrag)}</div></div>
    </div>
    {/* Online-Zahlung: offene, gestellte Rechnung sofort über SumUp bzw. PayPal bezahlen */}
    {r.online_offen ? (
      <div style={{ padding: '0.25rem 1rem 0.5rem' }}>
        {r.gemahnt && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.25rem' }}>Diese Rechnung ist überfällig. Bis sie bezahlt ist, bezahlst du neue Hallenstunden gleich online.</MessageStrip>}
        <JetztBezahlen ziel="RECHNUNG" bezug={r.rgnr} betrag={r.online_offen} onError={(t) => setError(t)} immer={r.gemahnt} />
      </div>
    ) : null}
    {/* aktuelle Rechnung: alle Positionen als Baum – Gruppe mit Anzahl und Summe, darunter die Positionen */}
    {r.baum && (r.baum.length ? (
      <div className="portal-pb__rgbaum">
        {r.baum.map((g) => (
          <details key={g.titel} className="portal-pb__rgjahr" open>
            <summary><b>{g.titel}</b><span className="portal-muted"> · {g.positionen.length === 1 ? '1 Position' : `${g.positionen.length} Positionen`}</span><span className="portal-pb__rgbetrag">{eur(g.summe)}</span></summary>
            {g.positionen.map((p, n) => (
              <div key={n} className={`portal-pb__rgpos${p.storno ? ' portal-pb__rgpos--storno' : ''}`}>
                <span className="portal-pb__rgtext">{p.text}{p.hinweis && <span className="portal-muted portal-small" style={{ display: 'block' }}>{p.hinweis}</span>}</span>
                <span className="portal-muted portal-small">{p.menge}</span>
                <span className="portal-pb__rgbetrag">{eur(p.betrag)}</span>
              </div>
            ))}
          </details>
        ))}
      </div>
    ) : <div className="portal-pb__rgbaum portal-muted portal-small" style={{ padding: '0.5rem 1rem' }}>Diese Rechnung hat noch keine Positionen.</div>)}
    </Fragment>
  );
  const [zeitraum, setZeitraum] = useState<'kommend' | 'vergangen'>('kommend');
  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kein, setKein] = useState<string | null>(null);
  const [preisliste, setPreisliste] = useState(false);
  const [aboOffen, setAboOffen] = useState<string | null>(null);
  const [aboStorno, setAboStorno] = useState<{ abo: Abo; t: AboTermin } | null>(null);
  const [sperre, setSperre] = useState(false);
  const [suche, setSuche] = useState(false);
  const [angebot, setAngebot] = useState(false);
  const [vormerk, setVormerk] = useState<{ p: TagPlatz; b: Belegt } | null>(null);
  const warteliste = useWarteliste(tag);
  const [hs, setHs] = useState<Hallensaison | null>(null);
  useEffect(() => { if (ansicht === 'meine') api.get<Hallensaison>(`${PB}/hallensaison`).then(setHs).catch(() => setHs(null)); }, [ansicht]);

  const fehler = (e: unknown) => { const x = e as { status?: number; message: string }; if (x.status === 403) setKein(x.message); else setError(x.message); };
  const tagLaden = (d = datum) => api.get<Tag>(`${PB}/tag?datum=${d}`).then(setTag).catch(fehler);
  const meineLaden = () => api.get<Meine>(`${PB}/meine?zeitraum=${zeitraum}`).then(setMeine).catch(fehler);
  useEffect(() => { setTag(null); tagLaden(datum); }, [datum]); // eslint-disable-line react-hooks/exhaustive-deps
  // „vorbei“ und gerade ausgewählte Zeiten anderer laufen mit: Tagesansicht alle 30 Sekunden still neu laden (nicht während des Buchens)
  useEffect(() => { if (entwurf) return; const t = setInterval(() => tagLaden(datum), 30_000); return () => clearInterval(t); }, [datum, entwurf]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ansicht === 'meine') { setMeine(null); meineLaden(); } }, [ansicht, zeitraum]); // eslint-disable-line react-hooks/exhaustive-deps

  const neuLaden = async () => { await Promise.all([tagLaden(), ansicht === 'meine' ? meineLaden() : null]); };
  const verwalten = !!tag?.rechte?.verwalten;
  const arten = new Set((tag?.plaetze ?? []).map((p) => p.art));
  const plaetze = (tag?.plaetze ?? []).filter((p) => filter === 'ALLE' || p.art === filter);
  // Preisklassen nur zeigen, wenn ein kostenpflichtiger Platz zu sehen ist
  const zonen = plaetze.some((p) => p.abrechnen && !p.geschlossen) ? tag?.preiszonen ?? [] : [];

  if (kein) {
    return (
      <AppPage title="Platz buchen">
        <div className="portal-mz"><MessageStrip design="Critical" hideCloseButton>{kein}</MessageStrip></div>
      </AppPage>
    );
  }

  /** angebotene Zeit der Warteliste: Buchungsdialog mit genau dieser Zeit */
  const angebotBuchen = (d: string, platz_id: number, von: string, bis: string) => setEntwurf({ platz_id, datum: d, von, dauer: (min(bis) || 1440) - min(von), text: '' });
  const bearbeiten = (b: { bid: string; datum: string; von: string; bis: string; text: string | null; vorkasse?: Vorkasse | null }, platzId: number) =>
    setEntwurf({ bid: b.bid, platz_id: platzId, datum: b.datum, von: b.von, dauer: min(b.bis) - min(b.von), text: b.text ?? '', vorkasse: b.vorkasse ?? null });

  return (
    <AppPage title="Platz buchen" subtitle={tag ? `${tag.ich.name} · Freiplätze und Halle` : undefined}>
      <div className="portal-pb">
        {/* Reiter für die Teile der App, Umschalter nur für Sichten derselben Daten (#232, B2); der Inhalt steht darunter */}
        <TabContainer className="portal-pb__reiter" collapsed tabLayout="Inline" onTabSelect={(e) => setAnsicht((e.detail.tab as HTMLElement).dataset.k as 'kalender')}>
          <Tab data-k="kalender" icon="calendar" text="Kalender" selected={ansicht === 'kalender'} />
          <Tab data-k="meine" icon="customer" text="Meine Buchungen" selected={ansicht === 'meine'} />
          <Tab data-k="abo" icon="repost" text="Abo-Bewerbung" selected={ansicht === 'abo'} />
        </TabContainer>

        {/* Aushang: Hinweise des Vereins (Platzverwaltung → Aushang), fällige öffnen sich beim Aufruf */}
        <AushangInPlatzBuchen />
        {/* Platzampel je Platz (#805) und wieder angebotene, abgesagte Termine */}
        <PlatzAmpel />
        <MeineAngebote onChanged={() => { void neuLaden(); }} />
        <WartelistenAngebote liste={warteliste.liste} onGeaendert={() => { void neuLaden(); }}
                             onBuchen={(d, a) => angebotBuchen(d, a.platz_id, a.von, a.bis)} />
        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}

        {ansicht === 'kalender' && (
          <>
            <div className="portal-mz__monat">
              <Button icon="navigation-left-arrow" design="Transparent" tooltip="Vortag" onClick={() => setDatum(tagPlus(datum, -1))} />
              <div>
                <div className="portal-mz__monat-titel">{tagText(datum)}</div>
                <div className="portal-row" style={{ justifyContent: 'center' }}>
                  <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={datum} style={{ width: '9.5rem' }}
                              onChange={(e) => e.detail.valid && e.detail.value && setDatum(e.detail.value)} />
                  {datum !== isoHeute() && <Button design="Transparent" onClick={() => setDatum(isoHeute())}>Heute</Button>}
                  <Button design="Transparent" icon="search" tooltip="Freie Zeit in den nächsten Tagen suchen" onClick={() => setSuche(true)}>Freie Zeit suchen</Button>
                  {tag?.angebote && plaetze.some((p) => p.art === 'HALLE') && <Button design="Transparent" icon="bell" tooltip="Nachricht bekommen, wenn morgen zu deinen Zeiten die Halle frei ist" onClick={() => setAngebot(true)}>Freie Stunden anbieten lassen</Button>}
                  {verwalten && !!tag?.plaetze.length && <Button design="Transparent" icon="locked" tooltip="Plätze sperren (z. B. Regen) – Buchungen werden abgesagt, die Buchenden benachrichtigt" onClick={() => setSperre(true)}>Sperren</Button>}
                </div>
              </div>
              <Button icon="navigation-right-arrow" design="Transparent" tooltip="Folgetag" onClick={() => setDatum(tagPlus(datum, 1))} />
            </div>

            {arten.size > 1 && (
              <div className="portal-mz__chips" style={{ justifyContent: 'center', marginBottom: '0.75rem' }}>
                {([['ALLE', 'Alle Plätze'], ['HALLE', 'Halle'], ['FREI', 'Freiplätze']] as const).map(([k, t]) => (
                  <ToggleButton key={k} pressed={filter === k} design={filter === k ? 'Emphasized' : 'Default'} onClick={() => setFilter(k)}>{t}</ToggleButton>
                ))}
              </div>
            )}

            {tag?.buchungssperre && plaetze.some((p) => p.art === 'HALLE') && (
              <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>
                <b>Buchungssperre Halle:</b> {tag.buchungssperre}
              </MessageStrip>
            )}
            {tag?.hallenhinweis && plaetze.some((p) => p.art === 'HALLE') && (
              <MessageStrip design="Critical" hideCloseButton className="portal-pb__hallenhinweis" style={{ marginBottom: '0.75rem' }}>
                <b>Halle verschlossen:</b> {tag.hallenhinweis}
              </MessageStrip>
            )}
            {!!tag?.volltipps?.length && plaetze.some((p) => p.art === 'HALLE') && (
              <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
                <b>Tipp:</b> {['Montags', 'Dienstags', 'Mittwochs', 'Donnerstags', 'Freitags', 'Samstags', 'Sonntags'][tag.volltipps[0].wochentag]} ist die Halle {volltippText(tag.volltipps)}. Lieber früh buchen.
              </MessageStrip>
            )}
            <div className="portal-pb__legende">
              <span><i className="portal-pb__punkt portal-pb__punkt--frei" />frei – antippen zum Buchen{verwalten ? ' oder Training eintragen' : ''}</span>
              <span><i className="portal-pb__punkt portal-pb__punkt--eigen" />meine Buchung</span>
              {verwalten ? <>
                <span><i className="portal-pb__punkt portal-pb__punkt--belegt" />Buchung (mit Name)</span>
                <span><i className="portal-pb__punkt portal-pb__punkt--training" />Training / Veranstaltung</span>
                <span><i className="portal-pb__punkt portal-pb__punkt--schnupper" />Schnuppertraining</span>
                <span><i className="portal-pb__punkt portal-pb__punkt--sperre" />Sperrzeit</span>
              </> : <span><i className="portal-pb__punkt portal-pb__punkt--belegt" />belegt / Training / Sperrzeit – antippen für die Warteliste</span>}
              <span><i className="portal-pb__punkt portal-pb__punkt--reserviert" />reserviert / wird gerade gebucht</span>
              <span><i className="portal-pb__punkt portal-pb__punkt--vorbei" />vorbei / nicht buchbar</span>
            </div>

            {zonen.length > 0 && (
              <div className="portal-pb__legende portal-pb__legende--preise">
                <span>Preis je Stunde (Farbe der Zeitspalte):</span>
                {preisklassen(zonen).map((k) => (
                  <span key={k.prodKey}><i className={`portal-pb__zonenpunkt portal-hpw__f${k.farbe}`} />{k.text} · {eur(k.stundenpreis)}</span>
                ))}
                <Button design="Transparent" icon="lead" onClick={() => setPreisliste(true)}>Preisliste</Button>
              </div>
            )}

            {!tag && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
            {tag && !plaetze.length && <Empty>Es sind noch keine Plätze eingerichtet.</Empty>}
            {tag && plaetze.length > 0 && (
              <Kalender tag={tag} plaetze={plaetze} preiszonen={zonen} namen={verwalten}
                        onFrei={(p, von) => setEntwurf({ platz_id: p.id, datum: tag.datum, von, dauer: p.dauer_min, text: '' })}
                        onEigen={(p, b) => b.bid && b.aenderbar && bearbeiten({ bid: b.bid, datum: tag.datum, von: b.von, bis: b.bis, text: b.text ?? null }, p.id)}
                        onAngebot={(p, b) => angebotBuchen(tag.datum, p.id, b.von, b.bis)}
                        onBelegt={tag.vormerken ? (p, b) => setVormerk({ p, b }) : undefined} />
            )}
          </>
        )}

        {ansicht === 'abo' && <AboBewerbung />}

        {ansicht === 'meine' && (
          <>
            <div className="portal-mz__aktionen">
              <SegmentedButton onSelectionChange={(e) => setArt((e.detail.selectedItems[0] as HTMLElement).dataset.k as 'einzel')}>
                <SegmentedButtonItem data-k="einzel" selected={art === 'einzel'}>Einzelbuchung</SegmentedButtonItem>
                <SegmentedButtonItem data-k="abo" selected={art === 'abo'}>Abo</SegmentedButtonItem>
                <SegmentedButtonItem data-k="rechnung" selected={art === 'rechnung'}>Rechnungen</SegmentedButtonItem>
              </SegmentedButton>
              <SegmentedButton style={{ display: art === 'rechnung' ? 'none' : undefined }} onSelectionChange={(e) => setZeitraum((e.detail.selectedItems[0] as HTMLElement).dataset.k as 'kommend')}>
                <SegmentedButtonItem data-k="kommend" selected={zeitraum === 'kommend'}>Kommend</SegmentedButtonItem>
                <SegmentedButtonItem data-k="vergangen" selected={zeitraum === 'vergangen'}>Vergangen</SegmentedButtonItem>
              </SegmentedButton>
              {/* alle kommenden Termine (Einzel und Abo) als Kalenderdatei – das Handy bietet „Alle hinzufügen“ an */}
              {art !== 'rechnung' && <Button design="Transparent" icon="appointment-2" onClick={() => { window.location.href = `${PB}/kalender.ics`; }}
                                             tooltip="Alle kommenden Buchungen in den Kalender des Handys oder in Outlook übernehmen">In Kalender übernehmen</Button>}
            </div>
            {/* Meine Hallensaison: nur die eigenen Zahlen der laufenden Hallensaison */}
            {art !== 'rechnung' && hs && hs.buchungen > 0 && (
              <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
                <b>Meine Hallensaison {hs.saison}:</b> {hs.stunden.toLocaleString('de-DE')} Std. in {hs.buchungen === 1 ? '1 Buchung' : `${hs.buchungen} Buchungen`}{hs.meist ? `, meist ${hs.meist}` : ''}.
              </MessageStrip>
            )}
            {art === 'rechnung' && (!rechnungen ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
              <>
                <Section title="Aktuelle Rechnung" flush>
                  {rechnungen.some((r) => r.aktuell)
                    ? <div className="portal-mz__liste">{rechnungen.filter((r) => r.aktuell).map(rgZeile)}</div>
                    : <Empty>{rechnungen.length ? 'Derzeit ist keine Rechnung offen.' : 'Es gibt noch keine Rechnung.'}</Empty>}
                </Section>
                {rechnungen.some((r) => !r.aktuell) && (
                  <Section title="Frühere Rechnungen" count={rechnungen.filter((r) => !r.aktuell).length} flush>
                    {[...new Set(rechnungen.filter((r) => !r.aktuell).map((r) => r.jahr))].map((jahr, n) => {
                      const liste = rechnungen.filter((r) => !r.aktuell && r.jahr === jahr);
                      return (
                        <details key={jahr} className="portal-pb__rgjahr" open={n === 0}>
                          <summary><b>{jahr}</b><span className="portal-muted"> · {liste.length === 1 ? '1 Rechnung' : `${liste.length} Rechnungen`} · {eur(liste.reduce((s, r) => s + r.betrag, 0))}</span></summary>
                          <div className="portal-mz__liste">{liste.map(rgZeile)}</div>
                        </details>
                      );
                    })}
                  </Section>
                )}
              </>
            ))}
            {art !== 'rechnung' && !meine && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
            {meine && art === 'einzel' && zeitraum === 'kommend' && <MeineWarteliste liste={warteliste.liste} onGeaendert={() => { void warteliste.laden(); }} />}
            {meine && art === 'einzel' && (
              <Section title="Einzelbuchungen" count={meine.einzel.length} flush
                       actions={can('tco.verleih:edit') && zeitraum === 'kommend' && meine.einzel.length > 0
                         ? <Button design="Transparent" icon="add-equipment" tooltip="Ballmaschine oder Leihschläger zu einer Buchung reservieren" onClick={() => navigate('/tco/ausleihe?buchung=1')}>Ballmaschine dazu</Button>
                         : undefined}>
                {meine.einzel.length ? (
                  <div className="portal-mz__liste">
                    {meine.einzel.map((b) => (
                      <button key={`${b.bid}|${b.datum}`} type="button"
                              className={`portal-mz__eintrag${b.aenderbar ? '' : ' portal-mz__eintrag--gesperrt'}${b.status === '2' ? ' portal-pb__storniert' : ''}`}
                              onClick={() => b.aenderbar && b.platz_id && bearbeiten(b, b.platz_id)}>
                        <div className="portal-mz__tag">
                          <span className="portal-mz__tag-nr">{Number(b.datum.slice(8, 10))}</span>
                          <span className="portal-mz__tag-wt">{tagText(b.datum).slice(0, 2)}</span>
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div className="portal-mz__art">{b.platz} · {b.von}–{b.bis} Uhr</div>
                          <div className="portal-mz__info">
                            <span>{dat(b.datum)}</span>
                            {b.art && <span>{b.art}</span>}
                            {b.status === '2' && <ObjectStatus state="Negative">storniert</ObjectStatus>}
                            {b.quelle === 'EP3' && <ObjectStatus state="Information">aus EP3</ObjectStatus>}
                            {b.vorkasse && b.status !== '2' && (
                              <ObjectStatus state={b.vorkasse.status === 'OFFEN' ? 'Critical' : b.vorkasse.status === 'VERFALLEN' ? 'Negative' : 'Positive'}>
                                {b.vorkasse.status === 'OFFEN' ? `Zahlung offen bis ${b.vorkasse.bis} Uhr` : b.vorkasse.status_text}
                              </ObjectStatus>
                            )}
                            {b.abgerechnet && !(b.vorkasse?.status === 'BEZAHLT') && <ObjectStatus state="Positive">abgerechnet</ObjectStatus>}
                            {b.aenderbar_bis && <span>änderbar bis {b.aenderbar_bis}</span>}
                            {b.text && <span>„{b.text}“</span>}
                          </div>
                          {b.status !== '2' && <PreisAufschluesselung preis={b.preis} kompakt />}
                        </div>
                        <div className="portal-mz__dauer">
                          <div className="portal-mz__dauer-std">{b.status === '2' ? '–' : preisText(b.preis)}</div>
                          {b.preis.fehler && <div className="portal-mz__dauer-eur">{b.preis.text}</div>}
                          {b.aenderbar && <Icon name="edit" style={{ color: 'var(--sapContent_IconColor)' }} />}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : <Empty>{zeitraum === 'kommend' ? 'Keine kommenden Einzelbuchungen – im Kalender einen freien Platz antippen.' : 'Keine vergangenen Einzelbuchungen.'}</Empty>}
              </Section>
            )}
            {meine && art === 'abo' && (
              <>
                <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
                  Ein neues Abo beantragst du unter „Abo-Bewerbung“ – es gilt nach der Freigabe durch den Kassenwart.
                  Ein Abo gilt fest für die Saison bzw. für den Rest der laufenden Saison: Der Betrag steht fest und wird einmalig
                  in einer Rechnung abgerechnet, einzelne Termine lassen sich nicht stornieren.
                  Nur bei Abos mit dem Hinweis „Einzelabrechnung“ kannst du einzelne Termine selbst stornieren.
                </MessageStrip>
                <Section title="Abos" count={meine.abos.length} flush>
                  {meine.abos.length ? (
                    <div className="portal-mz__liste">
                      {meine.abos.map((a) => (
                        <Fragment key={a.bid}>
                        <div className="portal-mz__eintrag portal-mz__eintrag--gesperrt" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
                          <div style={{ minWidth: 0 }}>
                            <div className="portal-mz__art">{a.wochentag}s {a.von}–{a.bis} Uhr · {a.platz}</div>
                            <div className="portal-mz__info">
                              <span>{dat(a.erster)} – {dat(a.letzter)}</span>
                              <span>{a.termine} Termine{a.kommend ? `, ${a.kommend} kommend` : ''}</span>
                              {a.naechster && <ObjectStatus state="Information">nächster {dat(a.naechster)}</ObjectStatus>}
                              {a.quelle === 'EP3' && <ObjectStatus state="Information">aus EP3</ObjectStatus>}
                              {a.einzelabrechnung && <ObjectStatus state="Information">Einzelabrechnung</ObjectStatus>}
                              {a.festpreis && <ObjectStatus state="Information">Rest der Saison – fester Betrag, eine Rechnung</ObjectStatus>}
                              {a.storniert > 0 && <ObjectStatus state="Negative">{a.storniert} storniert</ObjectStatus>}
                              {a.text && <span>„{a.text}“</span>}
                            </div>
                            <PreisAufschluesselung preis={a.preis} kompakt />
                            {a.einzelabrechnung && a.kommende_termine.length > 0 && (
                              <Button design="Transparent" icon={aboOffen === a.bid ? 'navigation-up-arrow' : 'navigation-down-arrow'}
                                      onClick={() => setAboOffen(aboOffen === a.bid ? null : a.bid)}>
                                {aboOffen === a.bid ? 'Termine ausblenden' : a.kommende_termine.some((t) => t.stornierbar) ? 'Termine anzeigen / einzeln stornieren' : 'Termine anzeigen'}
                              </Button>
                            )}
                          </div>
                          <div className="portal-mz__dauer">
                            <div className="portal-mz__dauer-std">{preisText(a.preis)}</div>
                            <div className="portal-mz__dauer-eur">{a.preis.kostenfrei ? '' : a.einzelabrechnung ? 'je Termin' : a.festpreis ? 'fester Betrag' : 'Abo-Preis'}</div>
                          </div>
                        </div>
                        {aboOffen === a.bid && a.kommende_termine.map((t) => (
                          <div key={t.datum} className={`portal-mz__eintrag portal-pb__abo-termin${t.storniert ? ' portal-pb__storniert' : ''}`}>
                            <div className="portal-mz__tag">
                              <span className="portal-mz__tag-nr">{Number(t.datum.slice(8, 10))}</span>
                              <span className="portal-mz__tag-wt">{tagText(t.datum).slice(0, 2)}</span>
                            </div>
                            <div style={{ minWidth: 0 }}>
                              <div className="portal-mz__art">{dat(t.datum)} · {t.von}–{t.bis} Uhr</div>
                              <div className="portal-mz__info">
                                {t.storniert && <ObjectStatus state="Negative">storniert</ObjectStatus>}
                                {t.abgerechnet && <ObjectStatus state="Positive">abgerechnet</ObjectStatus>}
                                {t.stornierbar_bis && <span>stornierbar bis {t.stornierbar_bis}</span>}
                                {!t.storniert && !t.stornierbar && !t.abgerechnet && <span>Stornofrist abgelaufen</span>}
                              </div>
                            </div>
                            <div className="portal-mz__dauer">
                              {t.stornierbar && <Button design="Transparent" icon="cancel" onClick={() => setAboStorno({ abo: a, t })}>Stornieren</Button>}
                            </div>
                          </div>
                        ))}
                        </Fragment>
                      ))}
                    </div>
                  ) : <Empty>{zeitraum === 'kommend' ? 'Keine laufenden Abos.' : 'Keine abgelaufenen Abos.'}</Empty>}
                </Section>
              </>
            )}
          </>
        )}
      </div>

      {suche && <FreieZeitDialog arten={[...arten] as ('HALLE' | 'FREI')[]} onClose={() => setSuche(false)}
                                 onWahl={(t, dauer) => { setSuche(false); setAnsicht('kalender'); setDatum(t.datum); setEntwurf({ platz_id: t.platz_id, datum: t.datum, von: t.von, dauer, text: '' }); }} />}
      {angebot && <AngebotDialog onClose={() => setAngebot(false)} />}
      {vormerk && tag && <WartelisteDialog platz={vormerk.p.name} platzId={vormerk.p.id} art={vormerk.p.art} datum={tag.datum} von={vormerk.b.von} bis={vormerk.b.bis}
                                        raster={vormerk.p.raster} dauerMin={vormerk.p.dauer_min} dauerMax={vormerk.p.dauer_max}
                                        ab={min(tag.jetzt) + vormerk.p.vorlauf_min * 60 - tageZwischen(tag.heute, tag.datum) * 1440}
                                        onClose={(neu) => { setVormerk(null); if (neu) void warteliste.laden(); }} />}
      {sperre && tag && <PlatzSperreDialog verwalten plaetze={tag.plaetze} datum={datum} onClose={() => setSperre(false)}
                                           onFertig={(text) => { setSperre(false); toast(text, 6000); tagLaden(); }} />}
      {preisliste && <PreislisteDialog datum={datum} onClose={() => setPreisliste(false)} />}
      {rgPdf && <PdfDialog url={`${PB}/rechnungen/${encodeURIComponent(rgPdf.rgnr)}/pdf`} title={`Rechnung ${rgPdf.rgnr}`} filename={`Rechnung_${rgPdf.rgnr}.pdf`} onClose={() => setRgPdf(null)} />}
      {aboStorno && (
        <AboTerminStorno abo={aboStorno.abo} termin={aboStorno.t} onClose={() => setAboStorno(null)}
                         onFertig={async (text) => { toast(text); setAboStorno(null); await neuLaden(); }} />
      )}
      {entwurf && (
        <BuchungDialog entwurf={entwurf} verwalten={verwalten} onClose={() => { setEntwurf(null); tagLaden(); }}
                       onFertig={async (text) => { toast(text, text.includes('verschlossen') ? 12000 : 3000); setEntwurf(null); await neuLaden(); }} />
      )}
    </AppPage>
  );
}

// ---------------------------------------------------------------- #83: einzelnen Abo-Termin stornieren (Abo bleibt)
function AboTerminStorno({ abo, termin, onClose, onFertig }: { abo: Abo; termin: AboTermin; onClose: () => void; onFertig: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const los = async () => {
    setBusy(true); setFehler(null);
    try { onFertig((await api.del<{ text: string }>(`${PB}/buchungen/${encodeURIComponent(abo.bid)}/termine/${termin.datum}`)).text); }
    catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open headerText="Abo-Termin stornieren" onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Negative" disabled={busy} onClick={los}>Termin stornieren</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <Text>
        Termin am {tagText(termin.datum)} von {termin.von} bis {termin.bis} Uhr ({abo.platz}) stornieren?
        Nur dieser Termin entfällt und wird nicht berechnet – dein Abo {abo.wochentag}s bleibt bestehen.
      </Text>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Preisliste der Woche (nur lesend, Darstellung wie Hallenpreise)
const WOCHENTAG_KURZ = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
function PreislisteDialog({ datum, onClose }: { datum: string; onClose: () => void }) {
  const can = useCan();
  const navigate = useNavigate();
  const [woche, setWoche] = useState<{ datum: string; zonen: Preiszone[] }[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => { api.get<{ woche: { datum: string; zonen: Preiszone[] }[] }>(`${PB}/preisliste?datum=${datum}`).then((r) => setWoche(r.woche)).catch((e) => setFehler(e.message)); }, [datum]);
  const alle = (woche ?? []).flatMap((t) => t.zonen);
  const von0 = Math.min(7 * 60, ...alle.map((z) => Math.floor(min(z.von) / 60) * 60));
  const bis0 = Math.max(22 * 60, ...alle.map((z) => Math.ceil((min(z.bis) || 1440) / 60) * 60));
  const REM = 2.25;
  const y = (m: number) => `${((m - von0) / 60) * REM}rem`;
  const h = (m: number) => `${(m / 60) * REM}rem`;
  const stunden: number[] = [];
  for (let m = von0; m <= bis0; m += 60) stunden.push(m);
  return createPortal(
    <Dialog open stretch={istKlein()} headerText={woche ? `Preisliste Halle – Woche vom ${dat(woche[0].datum)}` : 'Preisliste Halle'} onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<>
              {can('tco.halle:display') && <Button icon="lead" onClick={() => navigate('/tco/hallenpreise')}>Hallenpreise öffnen</Button>}
              <Button design="Emphasized" onClick={onClose}>Schließen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {!woche && !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      {woche && !alle.length && <Empty>Für diese Woche sind keine Hallenpreise hinterlegt.</Empty>}
      {woche && alle.length > 0 && (
        <>
          <div className="portal-pb__legende" style={{ justifyContent: 'flex-start' }}>
            <span>Einzelbuchung, Preis je Stunde:</span>
            {preisklassen(alle).map((k) => <span key={k.prodKey}><i className={`portal-pb__zonenpunkt portal-hpw__f${k.farbe}`} />{k.text} · {eur(k.stundenpreis)}</span>)}
          </div>
          <div className="portal-hpw__plan">
            <div className="portal-hpw__kopf">
              <div />
              {woche.map((t, i) => <div key={t.datum} className="portal-hpw__tag" style={t.datum === datum ? { color: 'var(--sapSelectedColor, #0064d9)' } : undefined}>{WOCHENTAG_KURZ[i]} {dat(t.datum).slice(0, 6)}</div>)}
            </div>
            <div className="portal-hpw__raster" style={{ height: h(bis0 - von0) }}>
              <div className="portal-hpw__zeiten">
                {stunden.map((m) => <div key={m} className="portal-hpw__stunde" style={{ top: y(m) }}>{hhmm(m)}</div>)}
              </div>
              {woche.map((t) => (
                <div key={t.datum} className="portal-hpw__spalte">
                  {stunden.slice(0, -1).map((m) => <div key={m} className="portal-hpw__linie" style={{ top: y(m) }} />)}
                  {t.zonen.map((z) => {
                    const a = min(z.von), b = min(z.bis) || 1440;
                    return (
                      <div key={z.von} className={`portal-hpw__block portal-hpw__f${z.farbe}${b - a <= 60 ? ' portal-hpw__block--kurz' : ''}`} style={{ top: y(a), height: h(b - a) }}>
                        <b>{z.von}–{z.bis}</b>
                        <b>{z.text}</b>
                        {b - a > 60 && <span>{eur(z.stundenpreis)} je Stunde</span>}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <Text className="portal-muted portal-small">Preise für Einzelbuchungen in der Halle. Freiplätze sind kostenfrei; Zeiten ohne Block haben keinen hinterlegten Preis.</Text>
        </>
      )}
    </Dialog>,
    document.body,
  );
}

// ---------------------------------------------------------------- Tageskalender: Plätze × Uhrzeit
const REM_JE_STD = 3.5;
export function Kalender({ tag, plaetze, onFrei, onEigen, onBelegt, onAngebot, onKopieren, onDetails, admin, preiszonen, namen }: {
  tag: { datum: string; heute?: string; jetzt?: string }; plaetze: TagPlatz[];
  onFrei?: (p: TagPlatz, von: string) => void; onEigen?: (p: TagPlatz, b: Belegt) => void; admin?: boolean;
  /**
   * Platzverwaltung: Doppelklick auf einen Termin zeigt die Details (einfacher Klick wie bisher onEigen). Abo-Reservierungen
   * (noch kein Abo, nur der Abo-Wunsch) öffnen schon mit einem Klick die Details.
   */
  onDetails?: (p: TagPlatz, b: Belegt) => void;
  /** Platz buchen: Zeit der Warteliste, die gerade mir angeboten ist – antippen zum Buchen */
  onAngebot?: (p: TagPlatz, b: Belegt) => void;
  /** Platz buchen: belegte Zeit (fremde Buchung, Training, Sperre) antippen – auf die Warteliste */
  onBelegt?: (p: TagPlatz, b: Belegt) => void;
  /** Platzverwaltung (#11): Kopier-Knopf je Buchung bzw. Belegung */
  onKopieren?: (p: TagPlatz, b: Belegt) => void;
  /** Admin/Hallenwart in „Platz buchen“: Namen fremder Buchungen, Training & Co. farbig (#11) */
  namen?: boolean;
  /** Preisklassen im Tagesverlauf: Zeitspalte farbig hinterlegt, Rand links und rechts der Uhrzeit */
  preiszonen?: Preiszone[];
}) {
  const offen = plaetze.filter((p) => !p.geschlossen);
  // Einfach- und Doppelklick unterscheiden: der einfache Klick wartet kurz, ein zweiter Klick zeigt stattdessen die Details
  const klickZeit = useRef<number | null>(null);
  useEffect(() => () => { if (klickZeit.current) window.clearTimeout(klickZeit.current); }, []);
  const blockKlick = (ev: { detail: number }, p: TagPlatz, b: Belegt, klickbar: boolean) => {
    if (klickZeit.current) { window.clearTimeout(klickZeit.current); klickZeit.current = null; }
    if (!onDetails) { if (klickbar) (b.angebot ? onAngebot : b.eigen || admin || !onBelegt ? onEigen : onBelegt)?.(p, b); return; }
    if (ev.detail >= 2 || !klickbar) { onDetails(p, b); return; }
    // Tastatur (detail 0): sofort
    if (ev.detail === 0) { onEigen?.(p, b); return; }
    klickZeit.current = window.setTimeout(() => { klickZeit.current = null; onEigen?.(p, b); }, 250);
  };
  const start = Math.floor(Math.min(...(offen.length ? offen : plaetze).map((p) => min(p.zeit_von))) / 60) * 60;
  const ende = Math.ceil(Math.max(...(offen.length ? offen : plaetze).map((p) => min(p.zeit_bis))) / 60) * 60;
  // Maßstab (#11): jedes Rasterfeld mindestens 1,5rem hoch, damit „Frei“ hineinpasst und kein Feld ein anderes verdeckt
  // (15-Minuten-Raster ⇒ 6rem je Stunde, 30 Minuten und mehr ⇒ 3,5rem wie bisher)
  const kleinstesRaster = Math.min(60, ...offen.map((p) => p.raster).filter((r) => r > 0));
  const remJeStd = Math.max(REM_JE_STD, (1.5 * 60) / kleinstesRaster);
  const y = (m: number) => `${((m - start) / 60) * remJeStd}rem`;
  const h = (m: number) => `${(m / 60) * remJeStd}rem`;
  // Minuten seit Tagesbeginn, ab denen gebucht werden kann (vorbei + Mindestvorlauf); −∞/∞ für ganze Tage
  const tageBis = tag.heute ? Math.round((Date.parse(`${tag.datum}T12:00:00Z`) - Date.parse(`${tag.heute}T12:00:00Z`)) / 86_400_000) : 0;
  const jetztMin = min(tag.jetzt ?? '00:00');
  const grenze = (p: TagPlatz) => {
    if (admin || !tag.heute) return -Infinity;
    if (tageBis > p.vorlauf_max) return Infinity;
    return jetztMin + p.vorlauf_min * 60 - tageBis * 1440;
  };
  const vorbeiBis = admin || !tag.heute ? -Infinity : tageBis < 0 ? Infinity : tageBis === 0 ? jetztMin : -Infinity;
  const stunden: number[] = [];
  for (let m = start; m < ende; m += 60) stunden.push(m);
  // mit Preisklassen ist die Zeitspalte breiter: farbiger Rand links und rechts der Uhrzeit
  const spalten = `${preiszonen?.length ? '4rem' : '3rem'} repeat(${plaetze.length}, minmax(${plaetze.length > 2 ? '7.5rem' : '9rem'}, 1fr))`;

  return (
    <div className="portal-pb__scroll">
      <div className="portal-pb__kopf" style={{ gridTemplateColumns: spalten }}>
        <div />
        {plaetze.map((p) => (
          <div key={p.id} className="portal-pb__platzkopf" title={p.hinweis ?? undefined}>
            <div className="portal-pb__platzname">{p.name}</div>
            <div className="portal-pb__platzinfo">{p.art === 'HALLE' ? 'Halle' : 'Freiplatz'}{p.abrechnen ? '' : ' · kostenfrei'}</div>
          </div>
        ))}
      </div>
      <div className="portal-pb__raster" style={{ gridTemplateColumns: spalten, height: h(ende - start) }}>
        <div className={`portal-pb__zeiten${preiszonen?.length ? ' portal-pb__zeiten--preise' : ''}`}>
          {(preiszonen ?? []).map((z) => {
            const von = Math.max(min(z.von), start);
            const bis = Math.min(min(z.bis) || 1440, ende);
            return bis > von
              ? <div key={z.von} className={`portal-pb__zone portal-hpw__f${z.farbe}`} style={{ top: y(von), height: h(bis - von) }}
                     title={`${z.von}–${z.bis} Uhr: ${z.text} · ${eur(z.stundenpreis)} je Stunde`} />
              : null;
          })}
          {stunden.map((m) => <div key={m} className="portal-pb__stunde" style={{ top: y(m) }}>{hhmm(m)}</div>)}
        </div>
        {plaetze.map((p) => {
          const auf = min(p.zeit_von);
          const zu = min(p.zeit_bis);
          const ab = grenze(p);
          const slots: number[] = [];
          // Platzverwaltung (admin mit onFrei): jede freie Rasterzeit anklickbar, ohne Mindestdauer und Vorlauf (#11)
          const minDauer = admin ? p.raster : p.dauer_min;
          if (!p.geschlossen && (!admin || onFrei)) {
            for (let m = auf; m + minDauer <= zu; m += p.raster) {
              const frei = !p.belegt.some((b) => min(b.von) < m + p.raster && (min(b.bis) || 1440) > m);
              if (frei && m >= ab) slots.push(m);
            }
          }
          // grauer Bereich: vorbei bzw. wegen Vorlauf nicht mehr (oder noch nicht) buchbar
          const grauBis = p.geschlossen ? start : Math.min(Math.max(ab, start), ende);
          const grauText = ab === Infinity ? `buchbar höchstens ${p.vorlauf_max} Tage im Voraus`
            : tageBis < 0 || (tageBis === 0 && !p.vorlauf_min) ? 'vorbei' : 'nicht mehr buchbar';
          const grauGanz = grauBis >= ende;
          return (
            <div key={p.id} className="portal-pb__spalte">
              {stunden.map((m) => <div key={m} className="portal-pb__linie" style={{ top: y(m) }} />)}
              {p.geschlossen
                ? <div className="portal-pb__zu" style={{ top: 0, height: '100%' }}><span>{p.geschlossen}</span></div>
                : <>
                    {auf > start && <div className="portal-pb__zu" style={{ top: 0, height: h(auf - start) }} />}
                    {zu < ende && <div className="portal-pb__zu" style={{ top: y(zu), height: h(ende - zu) }} />}
                    {grauBis > start && (
                      <div className={`portal-pb__vorbei${grauGanz ? ' portal-pb__vorbei--ganz' : ''}`} style={{ top: 0, height: h(grauBis - start) }}>
                        {(grauGanz || grauBis - start >= 60) && <span>{grauText}</span>}
                      </div>
                    )}
                  </>}
              {slots.map((m) => (
                <button key={m} type="button" className="portal-pb__frei" style={{ top: y(m), height: h(p.raster) }}
                        aria-label={`${p.name} ab ${hhmm(m)} Uhr ${admin ? 'eintragen' : 'buchen'}`} onClick={() => onFrei?.(p, hhmm(m))}>
                  <span>{hhmm(m)}</span>
                  <span className="portal-pb__frei-text">Frei</span>
                </button>
              ))}
              {p.belegt.map((b, i) => {
                const von = Math.max(min(b.von), start);
                const bis = min(b.bis) || 1440;
                const alt = bis <= vorbeiBis; // für normale Nutzer: vergangene Stunde grau, nicht änderbar
                // Training/Sperrzeit: in „Platz buchen“ grau wie „belegt“ (die Bezeichnung bleibt), in der Platzverwaltung farbig
                const cls = (b.angebot ? 'portal-pb__block--eigen' : b.fest ? (admin || namen ? `portal-pb__block--training${b.fest.art === 'SPERRE' ? ' portal-pb__block--sperre' : b.fest.art === 'SCHNUPPER' ? ' portal-pb__block--schnupper' : ''}` : 'portal-pb__block--belegt') : b.eigen ? 'portal-pb__block--eigen' : b.reserviert ? 'portal-pb__block--reserviert' : admin ? `portal-pb__block--admin${b.art === 'Abo' ? ' portal-pb__block--abo' : ''}` : 'portal-pb__block--belegt')
                  + (alt ? ' portal-pb__block--vorbei' : '');
                // Platzverwaltung: Buchungen und Belegungen (Training & Co.) anklickbar – ändern, kopieren, stornieren (#11)
                const klickbar = (!b.reserviert && (b.fest ? admin && !!b.fest.id && !!onEigen : (b.eigen && b.aenderbar && !alt) || (admin && !!b.bid)))
                  || (b.angebot ? !!onAngebot : !!onBelegt && !admin && !b.eigen && !alt);
                const kopierbar = !!onKopieren && !b.reserviert && (!!b.bid || !!b.fest);
                // Details (Platzverwaltung): Buchungen und Abo-Reservierungen
                const details = !!onDetails && (!!b.bid || !!b.wunsch);
                return (
                  <Fragment key={i}>
                  {kopierbar && (
                    <button type="button" className="portal-pb__kopie" style={{ top: y(von) }} title="Termin kopieren"
                            aria-label={`${b.fest ? b.fest.bezeichnung : b.kunde ?? 'Termin'} ${b.von}–${b.bis} kopieren`} onClick={() => onKopieren!(p, b)}>
                      <Icon name="copy" />
                    </button>
                  )}
                  <button type="button" className={`portal-pb__block ${cls}${kopierbar ? ' portal-pb__block--kopierbar' : ''}`} disabled={!klickbar && !details}
                          title={details ? (b.wunsch ? 'Klicken: Abo-Wunsch anzeigen' : 'Klicken: ändern · Doppelklick: Details') : undefined}
                          style={{ top: y(von), height: h(Math.max(bis - von, 15)) }} onClick={(ev) => blockKlick(ev, p, b, !!klickbar)}>
                    <span className="portal-pb__block-zeit">{b.von}–{b.bis}</span>
                    {b.auswahl && <span className="portal-pb__block-text">{b.auswahl}</span>}
                    {b.eigen && !b.auswahl && <span className="portal-pb__block-text">{b.art === 'Abo' ? 'Mein Abo' : 'Meine Buchung'} · {preisText(b)}</span>}
                    {b.fest && <span className="portal-pb__block-text" title={b.fest.hinweis ?? undefined}>{b.fest.bezeichnung}</span>}
                    {b.fest?.hinweis && <span className="portal-pb__block-text portal-pb__block-notiz">{b.fest.hinweis}</span>}
                    {b.angebot && <span className="portal-pb__block-text">Für dich reserviert bis {b.warteliste} – jetzt buchen</span>}
                    {b.reserviert && <span className="portal-pb__block-text">{b.warteliste ? `Warteliste, reserviert bis ${b.warteliste}` : b.abo ? 'Reserviert' : 'Wird gerade gebucht'}{admin && b.kunde ? ` · ${b.abo ? 'Abo ' : ''}${b.kunde}` : ''}</span>}
                    {!b.fest && !b.reserviert && !b.eigen && !b.angebot && !admin && <span className="portal-pb__block-text">{b.kunde ? `${b.art === 'Abo' ? 'Abo · ' : ''}${b.kunde}` : 'Belegt'}</span>}
                    {!b.fest && !b.reserviert && admin && <span className="portal-pb__block-text">{b.art === 'Abo' ? 'Abo · ' : ''}{b.kunde || '–'}</span>}
                    {(b.eigen || admin || namen) && b.text && <span className="portal-pb__block-text portal-pb__block-notiz">{b.text}</span>}
                  </button>
                  </Fragment>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Buchen / Ändern
/** Admin/Hallenwart (#11): wofür der freie Termin eingetragen wird */
type Fuer = 'ICH' | 'MITGLIED' | FestArt;
const FEST_VORGABE: Record<FestArt, string> = { TRAINING: 'Jugendtraining', SCHNUPPER: 'Schnuppertraining', SPERRE: 'Sperrzeit', VERANSTALTUNG: 'Veranstaltung' };

/** Kennung: Buchung mit Vorkasse angelegt – der Dialog wechselt zum Bezahlen statt sich zu schließen */
const ZAHLEN = Symbol('zahlen');

function BuchungDialog({ entwurf, verwalten, onClose, onFertig }: { entwurf: Entwurf; verwalten?: boolean; onClose: () => void; onFertig: (text: string) => void }) {
  const [e, setE] = useState<Entwurf>(entwurf);
  // nur bei neuen Terminen: für mich (wie bisher), für ein Mitglied/vereinsintern oder als Training, Schnuppertraining, Sperrzeit, Veranstaltung
  const [fuer, setFuer] = useState<Fuer>('ICH');
  const [adrnr, setAdrnr] = useState<string | null>(null);
  const [intern, setIntern] = useState('');
  // Buchung für ein Familienmitglied (Adressnummer) – leer = für mich
  const [person, setPerson] = useState('');
  const [bezeichnung, setBezeichnung] = useState('');
  const [mitglieder, setMitglieder] = useState<{ adrnr: string; name: string }[]>([]);
  const ich = fuer === 'ICH';
  const festArt = !ich && fuer !== 'MITGLIED' ? fuer : null;
  useEffect(() => {
    if (verwalten && fuer === 'MITGLIED' && !mitglieder.length) {
      api.get<{ adrnr: string; name: string }[]>(`${PB}/verwalten/mitglieder`).then(setMitglieder).catch((x) => setMeldung((x as Error).message));
    }
  }, [verwalten, fuer]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tag, setTag] = useState<Tag | null>(null);
  const [pruefung, setPruefung] = useState<Pruefung | null>(null);
  const [rgNr, setRgNr] = useState<string | null>(null);
  // Vorkasse (Erstkunden): nach dem Reservieren direkt bezahlen – die Buchung gilt erst mit der Zahlung
  const [zahlen, setZahlen] = useState<{ vorkasse: Vorkasse; text: string } | null>(null);
  // freiwillig gleich online bezahlen statt auf Rechnung (nur, wenn die Einstellung das anbietet und keine Pflicht besteht)
  const [online, setOnline] = useState(false);
  // bestehende Buchung mit Vorkasse: offen → bezahlen oder stornieren, bezahlt → nur stornieren
  const vkStatus = entwurf.vorkasse?.status;
  const nurStorno = !!e.bid && (vkStatus === 'OFFEN' || vkStatus === 'BEZAHLT');
  const [busy, setBusy] = useState(false);
  const [storno, setStorno] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);

  useEffect(() => { api.get<Tag>(`${PB}/tag?datum=${e.datum}`).then(setTag).catch((x) => setMeldung((x as Error).message)); }, [e.datum]);
  const p = tag?.plaetze.find((x) => x.id === e.platz_id) ?? null;
  const bis = hhmm(min(e.von) + e.dauer);
  // gewählte Zeit sofort für andere sperren – auch solange die Buchung noch nicht gesichert ist
  const sperre = useSperre('PLATZZEIT', String(e.platz_id), true, { von: `${e.datum}T${e.von}`, bis: `${e.datum}T${bis}`, bezeichnung: p?.name ?? 'Platz' });
  useEffect(() => {
    setPruefung(null);
    if (!p || !ich) return;
    const t = setTimeout(() => {
      api.post<Pruefung>(`${PB}/pruefen`, { platz_id: e.platz_id, datum: e.datum, von: e.von, bis, bid: e.bid ?? null, fuer: person || null })
        .then(setPruefung).catch((x) => setMeldung((x as Error).message));
    }, 200);
    return () => clearTimeout(t);
  }, [e.platz_id, e.datum, e.von, e.dauer, p?.id, sperre.zustand, ich, person]); // eslint-disable-line react-hooks/exhaustive-deps

  const beginne = useMemo(() => {
    if (!p) return [] as string[];
    const out: string[] = [];
    for (let m = min(p.zeit_von); m + p.dauer_min <= min(p.zeit_bis); m += p.raster) out.push(hhmm(m));
    if (!out.includes(e.von)) out.unshift(e.von);
    return out;
  }, [p, e.von]);
  const dauern = useMemo(() => {
    if (!p) return [e.dauer];
    const out: number[] = [];
    // für andere bzw. Training & Co.: ohne Mindest-/Höchstdauer, bis zum Ende der Öffnungszeit
    if (!ich) for (let d = p.raster; min(e.von) + d <= min(p.zeit_bis); d += p.raster) out.push(d);
    else for (let d = p.dauer_min; d <= p.dauer_max; d += p.raster) out.push(d);
    return out.length ? out : [e.dauer];
  }, [p, e.dauer, e.von, ich]);

  async function ausfuehren(fn: () => Promise<{ text: string; hinweis?: string }>) {
    setBusy(true); setMeldung(null);
    try { const r = await fn(); onFertig(r.hinweis ? `${r.text} ${r.hinweis}` : r.text); } catch (x) { if (x !== ZAHLEN) setMeldung((x as Error).message); } finally { setBusy(false); }
  }
  const body = { platz_id: e.platz_id, datum: e.datum, von: e.von, bis, text: e.text.trim() || null };
  const speichern = () => ausfuehren(() => {
    if (e.bid) return api.put<{ text: string }>(`${PB}/buchungen/${e.bid}`, body);
    if (fuer === 'MITGLIED') return api.post<{ text: string }>(`${PB}/verwalten/buchung`, { ...body, adrnr, intern: adrnr ? null : intern.trim() || null });
    if (festArt) return api.post<{ text: string }>(`${PB}/verwalten/belegung`, { ...body, art: festArt, bezeichnung: bezeichnung.trim() });
    return api.post<{ text: string; hinweis?: string; vorkasse?: Vorkasse | null }>(`${PB}/buchungen`, { ...body, fuer: person || null, online_zahlen: !!wahl && online })
      .then((r) => { if (r.vorkasse) { setZahlen({ vorkasse: r.vorkasse, text: r.text }); throw ZAHLEN; } return r; });
  });
  const bereit = ich ? !!pruefung && !pruefung.fehler : fuer === 'MITGLIED' ? !!adrnr || !!intern.trim() : !!bezeichnung.trim();
  const vorkasse = ich && !e.bid ? pruefung?.vorkasse ?? null : null;
  const wahl = ich && !e.bid && !vorkasse ? pruefung?.vorkasse_wahl ?? null : null;
  const sofort = !!vorkasse || (!!wahl && online);

  // Vorkasse: Reservierung angelegt – jetzt bezahlen (oder später unter „Meine Buchungen“, solange die Frist läuft)
  if (zahlen) {
    return createPortal(
      <Dialog open stretch={istKlein()} headerText="Jetzt bezahlen" onClose={() => onFertig(zahlen.text)}
              footer={<FussLeiste endContent={<Button onClick={() => onFertig(zahlen.text)}>Später bezahlen</Button>} />}>
        <div className="portal-mz__form">
          {meldung && <MessageStrip design="Negative" onClose={() => setMeldung(null)}>{meldung}</MessageStrip>}
          <MessageStrip design="Critical" hideCloseButton>{zahlen.text}</MessageStrip>
          <Text>Die Stunde ist für dich vorläufig reserviert. Verbindlich ist die Buchung erst, wenn die Zahlung bestätigt ist – dann bekommst du die Buchungsbestätigung.</Text>
          {!!zahlen.vorkasse.mahn?.length && (
            <Text>Mitbezahlt werden die überfälligen Rechnungen {zahlen.vorkasse.mahn.map((r) => `${r.nr} (${eur(r.betrag)})`).join(', ')} – danach buchst du wieder auf Rechnung.</Text>
          )}
          <JetztBezahlen ziel="BUCHUNG" bezug={zahlen.vorkasse.bid} betrag={zahlen.vorkasse.gesamt ?? zahlen.vorkasse.betrag} onError={(t) => setMeldung(t)} />
        </div>
      </Dialog>,
      document.body,
    );
  }

  return createPortal(
    <Dialog open stretch={istKlein()} headerText={e.bid ? 'Buchung ändern' : festArt ? `${FEST_ARTEN[festArt]} eintragen` : 'Platz buchen'} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {e.bid && <Button design="Negative" icon="cancel" disabled={busy} onClick={() => setStorno(true)}>Stornieren</Button>}
              {!nurStorno && <Button design="Emphasized" disabled={busy || !bereit || sperre.zustand !== 'eigen'} onClick={speichern}>{e.bid ? 'Speichern' : festArt ? 'Eintragen' : sofort ? 'Reservieren und bezahlen' : 'Verbindlich buchen'}</Button>}
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-mz__form">
        {meldung && <MessageStrip design="Negative" onClose={() => setMeldung(null)}>{meldung}</MessageStrip>}
        {vkStatus === 'OFFEN' && e.bid && (
          <MessageStrip design="Critical" hideCloseButton>
            <b>Zahlung offen:</b> Die Buchung gilt erst nach der Zahlung – bitte bis {entwurf.vorkasse!.bis} Uhr bezahlen, sonst wird die Stunde wieder frei.
            <div style={{ marginTop: '0.5rem' }}><JetztBezahlen ziel="BUCHUNG" bezug={e.bid} betrag={entwurf.vorkasse!.gesamt ?? entwurf.vorkasse!.betrag} onError={(t) => setMeldung(t)} kompakt /></div>
          </MessageStrip>
        )}
        {vkStatus === 'BEZAHLT' && (
          <MessageStrip design="Information" hideCloseButton>Die Buchung ist bezahlt. Ändern geht nicht mehr – du kannst sie bis zur Stornofrist stornieren; den Betrag erstattet der Verein.</MessageStrip>
        )}
        {vorkasse && (
          <MessageStrip design="Information" hideCloseButton>
            <b>Vorkasse:</b> Diese Hallenstunde bezahlst du gleich online. Die Stunde ist danach {vorkasse.minuten} Minuten (höchstens bis Spielbeginn) für dich
            reserviert und wird mit der Zahlung verbindlich – ohne Zahlung wird sie wieder frei. Du bekommst dazu eine E-Mail mit allen Angaben.
          </MessageStrip>
        )}
        {wahl && (
          <div>
            <CheckBox text="Gleich online bezahlen (statt auf Rechnung)" checked={online} onChange={(ev) => setOnline(ev.target.checked)} />
            {online && (
              <MessageStrip design="Information" hideCloseButton>
                Du bezahlst diese Hallenstunde gleich online. Die Stunde ist danach {wahl.minuten} Minuten (höchstens bis Spielbeginn) für dich reserviert
                und wird mit der Zahlung verbindlich – ohne Zahlung wird sie wieder frei. Du bekommst dazu eine E-Mail mit allen Angaben.
              </MessageStrip>
            )}
          </div>
        )}
        {vorkasse?.mahnung && (
          <MessageStrip design="Critical" hideCloseButton>
            <b>Überfällige Rechnung:</b> <MahnText m={vorkasse.mahnung} stunde={pruefung?.preis?.betrag ?? null} onRechnung={setRgNr} />
          </MessageStrip>
        )}
        {rgNr && <PdfDialog url={`${PB}/rechnungen/${encodeURIComponent(rgNr)}/pdf`} title={`Rechnung ${rgNr}`} filename={`Rechnung_${rgNr}.pdf`} onClose={() => setRgNr(null)} />}
        {ich && !e.bid && p?.art === 'HALLE' && tag?.buchungssperre && (
          <MessageStrip design="Negative" hideCloseButton><b>Buchungssperre Halle:</b> {tag.buchungssperre}</MessageStrip>
        )}
        {ich && !e.bid && p?.art === 'HALLE' && tag?.hallenhinweis && (
          <MessageStrip design="Critical" hideCloseButton><b>Halle verschlossen:</b> {tag.hallenhinweis}</MessageStrip>
        )}
        {(sperre.zustand === 'fremd' || sperre.zustand === 'fehler' || sperre.zustand === 'inaktiv') && (
          <MessageStrip design="Critical" hideCloseButton>
            {sperre.zustand === 'fremd' ? `${sperre.text} Bitte eine andere Zeit oder einen anderen Platz wählen.` : sperre.text}
            {sperre.zustand !== 'fremd' && <> <Button design="Transparent" icon="refresh" onClick={sperre.erneut}>Erneut reservieren</Button></>}
          </MessageStrip>
        )}
        {verwalten && !e.bid && (
          <div className="portal-mz__feld">
            <Label required>Eintragen als</Label>
            <Select style={{ width: '100%' }} onChange={(x) => {
              const f = (x.detail.selectedOption as HTMLElement).dataset.f as Fuer;
              setFuer(f);
              if (f !== 'ICH' && f !== 'MITGLIED') setBezeichnung(FEST_VORGABE[f]);
            }}>
              <Option data-f="ICH" selected={fuer === 'ICH'}>Buchung für mich</Option>
              <Option data-f="MITGLIED" selected={fuer === 'MITGLIED'}>Buchung für ein Mitglied / eine Person</Option>
              {(Object.keys(FEST_ARTEN) as FestArt[]).map((a) => <Option key={a} data-f={a} selected={fuer === a}>{FEST_ARTEN[a]}</Option>)}
            </Select>
          </div>
        )}
        {verwalten && fuer === 'MITGLIED' && (
          <>
            <div className="portal-mz__feld">
              <Label>Mitglied</Label>
              <AuswahlBox wert={adrnr ?? ''} placeholder="Mitglied suchen" max={50} style={{ width: '100%' }}
                          eintraege={mitglieder.map((m) => ({ key: m.adrnr, text: m.name, zusatz: m.adrnr }))} onWaehle={(k) => setAdrnr(k)} />
            </div>
            {!adrnr && (
              <div className="portal-mz__feld">
                <Label>oder Name (vereinsintern, ohne Rechnung)</Label>
                <Input value={intern} maxlength={60} style={{ width: '100%' }} placeholder="z. B. Vorstand, Gastspieler Müller" onInput={(x) => setIntern(x.target.value)} />
              </div>
            )}
          </>
        )}
        {festArt && (
          <div className="portal-mz__feld">
            <Label required>Bezeichnung</Label>
            <Input value={bezeichnung} maxlength={80} style={{ width: '100%' }} onInput={(x) => setBezeichnung(x.target.value)} />
          </div>
        )}
        <div className="portal-mz__feld">
          <Label required>Datum</Label>
          <DatePicker formatPattern="EEEE, dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={e.datum} style={{ width: '100%' }}
                      onChange={(x) => x.detail.valid && x.detail.value && setE({ ...e, datum: x.detail.value })} />
        </div>
        <div className="portal-mz__feld">
          <Label required>Platz</Label>
          <Select style={{ width: '100%' }} onChange={(x) => setE({ ...e, platz_id: Number((x.detail.selectedOption as HTMLElement).dataset.id) })}>
            {(tag?.plaetze ?? []).map((x) => (
              <Option key={x.id} data-id={x.id} selected={x.id === e.platz_id}>{x.name}{x.geschlossen ? ` (${x.geschlossen})` : ''}</Option>
            ))}
          </Select>
          {p?.hinweis && <Text className="portal-muted portal-small">{p.hinweis}</Text>}
        </div>
        <div className="portal-mz__feld">
          <Label required>Beginn</Label>
          <Select style={{ width: '100%' }} onChange={(x) => setE({ ...e, von: (x.detail.selectedOption as HTMLElement).dataset.v! })}>
            {beginne.map((v) => <Option key={v} data-v={v} selected={v === e.von}>{v} Uhr</Option>)}
          </Select>
        </div>
        <div className="portal-mz__feld">
          <Label required>Dauer</Label>
          {/* eigene Buttons statt ToggleButton: zweizeilig (Dauer + Endzeit), brechen nicht ab und umbrechen auf dem Handy */}
          <div className="portal-pb__dauern" role="radiogroup" aria-label="Dauer">
            {dauern.map((d) => (
              <button key={d} type="button" role="radio" aria-checked={e.dauer === d} title={dauerText(d)}
                      className={`portal-pb__dauer${e.dauer === d ? ' portal-pb__dauer--an' : ''}`} onClick={() => setE({ ...e, dauer: d })}>
                <span className="portal-pb__dauer-wert">{dauerKurz(d)}</span>
                <span className="portal-pb__dauer-bis">bis {hhmm(Math.min(min(e.von) + d, 1440))}</span>
              </button>
            ))}
          </div>
          <Text className="portal-muted portal-small">{e.von}–{bis} Uhr · {dauerText(e.dauer)}</Text>
        </div>
        {ich && !e.bid && (tag?.personen?.length ?? 0) > 1 && (
          <div className="portal-mz__feld">
            <Label>Für wen?</Label>
            <Select style={{ width: '100%' }} onChange={(x) => setPerson((x.detail.selectedOption as HTMLElement).dataset.a ?? '')}>
              {tag!.personen!.map((f) => <Option key={f.adrnr} data-a={f.ich ? '' : f.adrnr} selected={f.ich ? !person : person === f.adrnr}>{f.name}{f.ich ? ' (ich)' : ''}</Option>)}
            </Select>
          </div>
        )}
        {ich && !e.bid && p?.abrechnen && (() => {
          const f = tag?.personen?.find((x) => (person ? x.adrnr === person : x.ich));
          return f && (!f.ich || f.rechnung !== f.name)
            ? <MessageStrip hideCloseButton design="Information">Die Rechnung geht an {f.rechnung}{f.rechnung !== f.name ? ` (Zahler von ${f.name})` : ''}.</MessageStrip> : null;
        })()}
        <div className="portal-mz__feld">
          <Label>{festArt ? 'Hinweis im Kalender (z. B. Gruppe, Trainer)' : 'Notiz (z. B. Spielpartner)'}</Label>
          <Input value={e.text} maxlength={200} style={{ width: '100%' }} onInput={(x) => setE({ ...e, text: x.target.value })} />
        </div>

        {!ich && (
          <MessageStrip hideCloseButton design="Information">
            {fuer === 'MITGLIED'
              ? 'Einzelbuchung wie in der Serienbuchung: für ein Mitglied mit Preis laut Hallenpreisen, vereinsintern ohne Rechnung.'
              : 'Wird als feste Belegung für diesen Termin angelegt – für alle mit Bezeichnung sichtbar, Pflege unter Platzverwaltung → Feste Zeiten.'}
          </MessageStrip>
        )}
        {ich && <div className="portal-pb__preis">
          {(!pruefung || sperre.zustand === 'laden') && <BusyIndicator active size="S" />}
          {pruefung?.fehler && <ObjectStatus state="Negative" showDefaultIcon>{pruefung.fehler}</ObjectStatus>}
          {pruefung && !pruefung.fehler && (
            <>
              <div style={{ minWidth: 0, flex: 1 }}>
                <ObjectStatus state={sperre.zustand === 'eigen' ? 'Positive' : 'Critical'} showDefaultIcon style={{ display: 'block', marginBottom: '0.25rem' }}>
                  {sperre.zustand === 'eigen' ? 'für dich reserviert' : sperre.zustand === 'fremd' ? 'wird gerade gebucht' : 'frei'}
                </ObjectStatus>
                <div className="portal-pb__preis-wert">{preisText(pruefung.preis)}</div>
                <div className="portal-muted portal-small">{pruefung.preis.kostenfrei ? 'Freiplatz ohne Gebühr' : pruefung.preis.fehler ? 'Preis ermittelt die App „Rechnungen verwalten“' : pruefung.preis.text}</div>
                {pruefung.hinweis && <div className="portal-small">{pruefung.hinweis}</div>}
                <PreisAufschluesselung preis={pruefung.preis} />
              </div>
            </>
          )}
        </div>}
        {p && (
          <Text className="portal-muted portal-small">
            Buchbar {p.vorlauf_min ? `bis ${p.vorlauf_min} Std. vor Beginn, ` : ''}höchstens {p.vorlauf_max} Tage im Voraus.
            {p.storno_frist ? ` Ändern und Stornieren bis ${p.storno_frist} Std. vor Beginn.` : ' Ändern und Stornieren bis zum Beginn.'}
          </Text>
        )}
        {p?.abrechnen && !sofort && !vkStatus && (
          <Text className="portal-muted portal-small">
            {ich && pruefung?.preis.betrag === 0
              ? 'Du bekommst dafür eine Rechnung über 0 € per E-Mail, zu zahlen ist nichts.'
              : 'Die Bezahlung erfolgt per Rechnung: Gebuchte Stunden werden gesammelt abgerechnet, die Rechnung erhältst du per E-Mail.'}
          </Text>
        )}
      </div>
      {storno && createPortal(
        <Dialog open headerText="Buchung stornieren" onClose={() => setStorno(false)}
                footer={<FussLeiste endContent={<>
                  <Button design="Negative" disabled={busy} onClick={() => ausfuehren(() => api.del<{ text: string }>(`${PB}/buchungen/${e.bid}`))}>Stornieren</Button>
                  <Button onClick={() => setStorno(false)}>Abbrechen</Button>
                </>} />}>
          <Text>Buchung am {dat(entwurf.datum)} von {entwurf.von} bis {hhmm(min(entwurf.von) + entwurf.dauer)} Uhr wirklich stornieren?</Text>
        </Dialog>,
        document.body,
      )}
    </Dialog>,
    document.body,
  );
}
