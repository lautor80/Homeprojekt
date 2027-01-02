import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Button, Dialog, Icon, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { api } from '../../api';
import { useAblageZiel } from '../../ablage';
import { dateiLesen } from '../../datei';
import { heute } from '../../datum';
import { fehlerMelden } from '../../fehler';
import { DIALOG_BREITE } from '../../geraet';
import { useCan } from '../../session';
import { toast } from '../../toast';
import { eur, zahlOder0 as zahl } from '../../zahlen';
import { preisAnzeige, preisCent, preisEinheit, preisText as preisMitEinheit } from '../../../../server/src/versorgung/preis';
import { AblageZiel } from '../AblageZiel';
import { ANLAGEN_HINWEIS, AnlagenRahmen, type RahmenAnlage } from '../AnlagenRahmen';
import { ChangeHistoryButton } from '../ChangeHistory';
import { ConfirmDialog } from '../ConfirmDialog';
import { FussLeiste } from '../DialogFuss';
import { AuswahlFeld, dat, DatumFeld, JahrAuswahl, Tabelle, ZahlFeld } from '../Felder';
import { CheckField, FormGrid, TextField } from '../FormFields';
import { Empty, Section } from '../Section';
import { useLoad } from '../useLoad';
import { PLAN_SCHWELLE } from './planStand';
import { TrendDiagramm, trendText, trendZeigen, type Trend } from './TrendDiagramm';

/**
 * Versorgungsverträge (19.12.2026, seit 02.01.2027 gemeinsam für Vermietung und Zählerstände des Vereins): je Zähler ein
 * Liefervertrag (Strom, Gas, Wasser …) mit Preisen ab Stichtag, Fristen und Auswertung – Kosten je Jahr aus den Ablesungen, Verbrauch
 * der letzten zwölf Monate, Hochrechnung je Vertrag, Tarifvergleich mit Angeboten (Vorkasse standardmäßig ausgeblendet). Auftrags-
 * und Vertragsbestätigungen (PDF) werden beim Ablegen ausgelesen und füllen den Vertrag vor; die Datei geht nach Paperless. Je
 * Vertrag lässt sich der Online-Zugang zum Kundenportal des Versorgers hinterlegen (Passwort nur auf Abruf und nur mit Pflegerecht).
 * Was die Module unterscheidet, steht in `VertragApp`: Adressen, Rechte, Rahmen der Seite, Kostenarten (Nebenkosten) und Texte.
 */
export interface VertragKostenart { id: number; bezeichnung: string; aktiv: boolean; zaehler_id: number | null }
export interface VertragApp {
  /** Adresse der Verträge, z. B. /api/m/tco/versorgung */
  basis: string;
  recht: string;
  /** Objekttyp der Änderungshistorie */
  objekt: string;
  /** Kostenarten der Nebenkosten (Vermietung); fehlt = die Kosten dienen nur der Auswertung */
  kostenarten?: () => Promise<VertragKostenart[]>;
  /** Rahmen der Seite: eigene Seite oder Reiter */
  rahmen: (x: { untertitel: string; aktionen: ReactNode; children: ReactNode }) => ReactNode;
  /** weitere Aktionen in der Karte eines Zählers (Ausblenden, Löschen) */
  aktionen?: (z: ZaehlerAuswertung, vertraege: number, geaendert: () => void) => ReactNode;
  /** wie ein nicht aktiver Zähler in der App heißt */
  inaktiv: { kurz: string; viele: string };
  /** kein Zähler angelegt */
  leer: string;
  /** Gas in m³ ohne Umrechnung: wo Brennwert und Zustandszahl einzutragen sind */
  umrechnung: string;
  /** Erklärung unter den Karten */
  hinweis: ReactNode;
  /** zusätzlicher Satz vor dem Löschen eines Vertrags */
  loeschHinweis?: string;
}
const App = createContext<VertragApp | null>(null);
const useApp = () => useContext(App)!;

type Status = 'angebot' | 'aktiv' | 'gekuendigt' | 'beendet';
type FristEinheit = 'tage' | 'wochen' | 'monate';
const STATUS: { key: Status; text: string }[] = [{ key: 'aktiv', text: 'aktiv' }, { key: 'gekuendigt', text: 'gekündigt' }, { key: 'beendet', text: 'beendet' }, { key: 'angebot', text: 'Angebot' }];
const STATUS_STATE: Record<Status, 'Positive' | 'Critical' | 'None' | 'Information'> = { aktiv: 'Positive', gekuendigt: 'Critical', beendet: 'None', angebot: 'Information' };
const EINHEITEN: { key: FristEinheit; text: string }[] = [{ key: 'tage', text: 'Tage' }, { key: 'wochen', text: 'Wochen' }, { key: 'monate', text: 'Monate' }];
const AMPEL: Record<'gruen' | 'gelb' | 'rot', { state: 'Positive' | 'Critical' | 'Negative'; text: string }> = {
  gruen: { state: 'Positive', text: 'Fristen ok' }, gelb: { state: 'Critical', text: 'Frist naht' }, rot: { state: 'Negative', text: 'Handeln' },
};

interface Preis { id: number; gueltig_ab: string; arbeitspreis: number; grundpreis: number; abschlag: number | null }
interface Anlage { id: number; dateiname: string; url: string | null; groesse: number | null; paperless_id: number | null; ablage_fehler: string | null; erstellt_von: string | null; erstellt_am: string }
interface Kosten { von: string; bis: string; tage: number; verbrauch: number | null; arbeit: number; grund: number; bonus: number; summe: number; abschlaege: number; effektivpreis: number | null; vollstaendig: boolean; geschaetzt?: boolean }
interface Hochrechnung { von: string; bis: string; abgelesenBis: string | null; shellyBis: string | null; verbrauch: number | null; kosten: number; abschlaege: number; differenz: number; abschlagEmpfohlen: number | null; effektivpreis: number | null }
interface Fristen { naechstesEnde: string | null; kuendigenBis: string | null; sonderkuendigung: { ab: string; bis: string; text: string } | null; ampel: 'gruen' | 'gelb' | 'rot' | null; texte: string[] }
interface Vertrag {
  id: number; zaehler_id: number; zaehler: string; zaehlernummer: string | null; kostenart_id: number | null; kostenart: string | null; status: Status;
  anbieter: string; tarif: string | null; vertragsnummer: string | null; kundennummer: string | null; marktlokation: string | null;
  beginn: string; ende: string | null; mindestlaufzeit_monate: number; frist_wert: number; frist_einheit: FristEinheit; verlaengerung_monate: number;
  preisgarantie_bis: string | null; bonus: number; vorkasse: boolean; notiz: string | null; preise: Preis[];
  /** geplanter Jahresverbrauch laut Vertrag (Verbrauchseinheit) */
  verbrauch_plan: number | null;
  zugang_url: string | null; zugang_benutzer: string | null; zugang_passwort_gesetzt: boolean;
  fristen: Fristen; kosten: Kosten | null; kostenVorjahr: Kosten | null; seitBeginn: Kosten | null; hochrechnung: Hochrechnung | null; anlagen: Anlage[];
}
interface Verbrauch12 { von: string; bis: string; verbrauch: number; rate: number; hochgerechnet: boolean; basisTage: number }
interface Vergleich { id: number; anbieter: string; tarif: string | null; status: Status; vorkasse: boolean; ersteJahr: number; folgejahr: number; arbeitspreis: number; grundpreis: number; bonus: number }
export interface ZaehlerAuswertung {
  id: number; bezeichnung: string; nummer: string | null; masseinheit: string; /** Einheit, auf die sich der Arbeitspreis bezieht (Strom und Gas kWh, Wasser m³) */ preiseinheit: string; aktiv: boolean; art: string;
  /** Gas: Verbrauch in kWh umgerechnet aus der Zählereinheit (m³) */
  umrechnung: { faktor: number; einheit: string } | null; letzteAblesung: { datum: string; stand: number } | null;
  verbrauch12: Verbrauch12 | null; monate: { monat: number; jahr: number | null; vorjahr: number | null }[]; aktuell_id: number | null;
  pruefungen: { art: string; datum: string; text: string }[]; vergleich: Vergleich[];
  /** Trend des Jahres: Saisonprofil aus eigenen Jahren + Standardprofil + aktuelle Entwicklung (Server trend.ts) */
  trend: Trend | null;
}
interface Daten { heute: string; jahr: number; zaehler: ZaehlerAuswertung[]; vertraege: Vertrag[] }
interface Erkannt {
  anbieter?: string; tarif?: string; vertragsnummer?: string; kundennummer?: string; marktlokation?: string; zaehlernummer?: string; beginn?: string;
  arbeitspreis?: number; grundpreis?: number; abschlag?: number; verbrauch_plan?: number; bonus?: number; preisgarantie_monate?: number; preisgarantie_bis?: string;
  mindestlaufzeit_monate?: number; frist_wert?: number; frist_einheit?: FristEinheit; verlaengerung_monate?: number; vorkasse?: boolean;
  bisheriger_anbieter?: string; belege: string[]; hinweise: string[];
}
interface Auslesen { erkannt: Erkannt | null; zaehler_id: number | null; kostenart_id?: number | null; laufend: { id: number; anbieter: string; tarif: string | null } | null; text: string }

const zahlDe = (x: number | null | undefined, nk = 2) => (x == null ? '' : x.toLocaleString('de-DE', { minimumFractionDigits: nk, maximumFractionDigits: nk }));
const kwh = (x: number | null | undefined, einheit = 'kWh') => (x == null ? '–' : `${x.toLocaleString('de-DE', { maximumFractionDigits: 0 })} ${einheit}`);
const preis = (x: number | null | undefined, einheit: string) => (x == null ? '–' : preisMitEinheit(x, einheit));
/** Arbeitspreis als Eingabetext in der Anzeigeeinheit (ct/kWh bzw. €/m³) */
const preisFeld = (x: number | null | undefined, einheit: string) => (x == null ? '' : preisAnzeige(x, einheit).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const name = (v: Pick<Vertrag, 'anbieter' | 'tarif'>) => `${v.anbieter}${v.tarif ? ` · ${v.tarif}` : ''}`;
const anzahlText = (vs: Pick<Vertrag, 'status'>[]) => {
  const angebote = vs.filter((v) => v.status === 'angebot').length, vertraege = vs.length - angebote;
  return `${vertraege} ${vertraege === 1 ? 'Vertrag' : 'Verträge'}${angebote ? `, ${angebote} ${angebote === 1 ? 'Angebot' : 'Angebote'}` : ''}`;
};
const aktuellerPreis = (v: Vertrag, d = heute()) => [...v.preise].sort((a, b) => a.gueltig_ab.localeCompare(b.gueltig_ab)).filter((p, i) => i === 0 || p.gueltig_ab <= d).at(-1) ?? null;
const plusMonate = (d: string, n: number) => {
  const m0 = +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1 + n, y = Math.floor(m0 / 12), m = m0 - y * 12 + 1;
  const letzter = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(+d.slice(8, 10), letzter)).padStart(2, '0')}`;
};
const vortag = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) - 1)).toISOString().slice(0, 10);
const folgetag = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + 1)).toISOString().slice(0, 10);
/**
 * Folgevertrag (20.12.2026, Torsten): abgeschlossen, Lieferbeginn in der Zukunft. Kein eigener gespeicherter Status – ergibt sich
 * aus dem Datum und wird am Startdatum von selbst zum laufenden Vertrag.
 */
const istFolge = (v: Pick<Vertrag, 'status' | 'beginn'>, h = heute()) => (v.status === 'aktiv' || v.status === 'gekuendigt') && v.beginn > h;
/** Beginn eines Folgevertrags: Tag nach dem Ende bzw. nächstmöglichen Ende des laufenden Vertrags */
const folgeBeginn = (v: Vertrag | null | undefined) => (v?.ende ? folgetag(v.ende) : v?.fristen.naechstesEnde ? folgetag(v.fristen.naechstesEnde) : heute());
function StatusAnzeige({ v, h, kurz }: { v: Vertrag; h?: string; kurz?: boolean }) {
  return istFolge(v, h)
    ? <ObjectStatus state="Information">{kurz ? 'Folgevertrag' : `Folgevertrag ab ${dat(v.beginn)}`}</ObjectStatus>
    : <ObjectStatus state={STATUS_STATE[v.status]}>{STATUS.find((s) => s.key === v.status)?.text}</ObjectStatus>;
}
const dateienLesen = (files: File[]) => Promise.all(files.map(async (f) => ({ name: f.name, data: await dateiLesen(f) })));
const istPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

export function Versorgungsvertraege({ app }: { app: VertragApp }) {
  return <App.Provider value={app}><Inhalt /></App.Provider>;
}

function Inhalt() {
  const app = useApp();
  const V = app.basis;
  const can = useCan();
  const [jahr, setJahr] = useState(new Date().getFullYear());
  const d = useLoad(() => api.get<Daten>(`${V}?jahr=${jahr}`), [jahr]);
  const ka = useLoad(() => (app.kostenarten?.() ?? Promise.resolve([])).catch(() => [] as VertragKostenart[]), []);
  const [dialog, setDialog] = useState<{ v: Partial<Vertrag>; dateien?: File[]; erkannt?: Auslesen | null } | null>(null);
  const [detail, setDetail] = useState<number | null>(null);
  const [detailErkannt, setDetailErkannt] = useState<Auslesen | null>(null);
  const [mitVorkasse, setMitVorkasse] = useState(false);
  const [mitAusgeblendeten, setMitAusgeblendeten] = useState(false);
  const daten = d.data;
  /** laufender (liefernder) Vertrag eines Zählers heute */
  const laufendFuer = (zid: number) => (daten?.vertraege ?? []).find((v) => v.zaehler_id === zid && v.status !== 'angebot' && !istFolge(v, daten?.heute) && (!v.ende || v.ende >= (daten?.heute ?? heute())));
  const nAus = daten?.zaehler.filter((z) => !z.aktiv).length ?? 0;
  const vertraege = daten?.vertraege ?? [];
  const neuStart = (zaehler_id: number | null): Partial<Vertrag> => ({ zaehler_id: zaehler_id ?? undefined, status: 'aktiv', beginn: heute(), frist_wert: 1, frist_einheit: 'monate', mindestlaufzeit_monate: 12 });

  /**
   * Dokumente auf Seite oder Zählerkarte: PDF auslesen. Gehört es zum laufenden Vertrag des Zählers (gleicher Anbieter, z. B.
   * Preisänderung), wird es dort nach Paperless abgelegt und das Detail mit den erkannten Werten geöffnet; sonst öffnet
   * „Vertrag anlegen“ vorbelegt, die Dateien sind vorgemerkt und gehen mit dem Sichern nach Paperless.
   */
  async function dokumenteAblegen(files: File[], zaehlerId: number | null): Promise<string> {
    const pdf = files.find(istPdf);
    const r = pdf ? await api.post<Auslesen>(`${V}/auslesen`, { name: pdf.name, data: await dateiLesen(pdf) }) : null;
    const zid = zaehlerId ?? r?.zaehler_id ?? null;
    const kurz = (x: string) => x.toLowerCase().split(/\s+/)[0] ?? '';
    const gleich = r?.laufend && r.erkannt?.anbieter && r.zaehler_id === zid
      && (kurz(r.laufend.anbieter).includes(kurz(r.erkannt.anbieter)) || kurz(r.erkannt.anbieter).includes(kurz(r.laufend.anbieter)));
    if (gleich && r?.laufend) {
      const a = await api.post<{ text: string }>(`${V}/${r.laufend.id}/anlagen`, { dateien: await dateienLesen(files) });
      await d.reload();
      setDetailErkannt(r);
      setDetail(r.laufend.id);
      return `Zum Vertrag ${r.laufend.anbieter}: ${a.text}`;
    }
    setDialog({ v: neuStart(zid), dateien: files, erkannt: r?.erkannt ? r : null });
    return r?.erkannt ? `${r.text} Neuer Vertrag vorbelegt – bitte prüfen und sichern.` : `${files.length} Datei${files.length === 1 ? '' : 'en'} für einen neuen Vertrag vorgemerkt.`;
  }
  // die ganze Seite nimmt Dokumente an (Drag & Drop, Strg+V); offene Dialoge haben ihr eigenes Ziel
  useAblageZiel(can(app.recht) && !dialog && !detail ? { titel: 'Versorgungsverträge', annehmen: (files) => dokumenteAblegen(files, null) } : null);

  return app.rahmen({
    untertitel: anzahlText(vertraege),
    aktionen: <>
      <JahrAuswahl jahr={jahr} onChange={setJahr} />
      {(nAus > 0 || mitAusgeblendeten) && <Button design="Transparent" icon={mitAusgeblendeten ? 'hide' : 'show'} onClick={() => setMitAusgeblendeten(!mitAusgeblendeten)}>
        {mitAusgeblendeten ? `${app.inaktiv.viele} verbergen` : `${app.inaktiv.viele} anzeigen (${nAus})`}
      </Button>}
      {can(app.recht) && <Button icon="add" design="Emphasized" onClick={() => setDialog({ v: neuStart(null) })}>Vertrag anlegen</Button>}
    </>,
    children: <>
      {d.error && <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip>}
      {daten && !daten.zaehler.length && <Empty>{app.leer}</Empty>}
      {daten?.zaehler.filter((z) => z.aktiv || mitAusgeblendeten).map((z) => (
        <ZaehlerKarte key={z.id} z={z} jahr={jahr} heuteTag={daten.heute} vertraege={vertraege.filter((v) => v.zaehler_id === z.id)} mitVorkasse={mitVorkasse} setMitVorkasse={setMitVorkasse}
          onVertrag={(id) => { setDetailErkannt(null); setDetail(id); }} onNeu={can(app.recht) ? () => setDialog({ v: neuStart(z.id) }) : null}
          onDateien={can(app.recht) ? (files) => dokumenteAblegen(files, z.id) : null}
          onAngebot={can(app.recht) ? () => setDialog({ v: { zaehler_id: z.id, status: 'angebot', beginn: heute(), frist_wert: 1, frist_einheit: 'monate', mindestlaufzeit_monate: 12 } }) : null}
          onFolge={can(app.recht) ? (a) => setDialog({ v: { ...neuStart(z.id), beginn: folgeBeginn(a) } }) : null}
          aktionen={app.aktionen?.(z, vertraege.filter((v) => v.zaehler_id === z.id).length, () => { d.reload(); })} />
      ))}
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        {app.hinweis}
      </MessageStrip>
      {dialog && <VertragDialog start={dialog.v} dateienStart={dialog.dateien} erkanntStart={dialog.erkannt ?? null} alle={vertraege} zaehler={daten?.zaehler ?? []} kostenarten={app.kostenarten ? ka.data ?? [] : null}
        onClose={(neu) => { setDialog(null); if (neu) { d.reload(); if (typeof neu === 'number') { setDetailErkannt(null); setDetail(neu); } } }} />}
      {detail && vertraege.find((v) => v.id === detail) && <DetailDialog v={vertraege.find((v) => v.id === detail)!} z={daten?.zaehler.find((z) => z.id === vertraege.find((v) => v.id === detail)!.zaehler_id)} jahr={jahr} edit={can(app.recht)}
        folgeAb={(() => { const x = vertraege.find((v) => v.id === detail)!; return folgeBeginn(laufendFuer(x.zaehler_id)); })()} onGeaendert={d.reload} erkanntStart={detailErkannt}
        onAendern={(v, erkannt) => { setDetail(null); setDialog({ v, erkannt }); }} onClose={() => setDetail(null)} />}
    </>,
  });
}

// ------------------------------------------------------------------ Karte je Zähler
function ZaehlerKarte({ onDateien, ...p }: Parameters<typeof ZaehlerInhalt>[0] & { onDateien: ((files: File[]) => Promise<string>) | null }) {
  return <AblageZiel titel={`Zähler „${p.z.bezeichnung}“`} annehmen={onDateien}><ZaehlerInhalt {...p} /></AblageZiel>;
}

function ZaehlerInhalt({ z, jahr, heuteTag, vertraege, mitVorkasse, setMitVorkasse, onVertrag, onNeu, onAngebot, onFolge, aktionen }: {
  z: ZaehlerAuswertung; jahr: number; heuteTag: string; vertraege: Vertrag[]; mitVorkasse: boolean; setMitVorkasse: (b: boolean) => void;
  onVertrag: (id: number) => void; onNeu: (() => void) | null; onAngebot: (() => void) | null;
  /** Folgevertrag zum laufenden Vertrag anlegen (Beginn = Tag nach dessen Ende bzw. nächstmöglichem Ende) */
  onFolge?: ((aktuell: Vertrag) => void) | null;
  /** Ausblenden/Löschen des Zählers, rechts neben „Angebot“ */
  aktionen?: ReactNode;
}) {
  const app = useApp();
  const ct = (x: number | null | undefined) => preis(x, z.preiseinheit);
  const menge = (x: number | null | undefined) => kwh(x, z.masseinheit);
  const aktuell = vertraege.find((v) => v.id === z.aktuell_id) ?? null;
  const liefernd = vertraege.filter((v) => v.status !== 'angebot');
  const angebote = vertraege.filter((v) => v.status === 'angebot');
  const folge = liefernd.filter((v) => istFolge(v, heuteTag)).sort((a, b) => a.beginn.localeCompare(b.beginn))[0] ?? null;
  // Plan gegen Trend: Prognose des Jahres (Saisonprofil, aktuelle Entwicklung) gegen den geplanten Jahresverbrauch des laufenden
  // Vertrags; ohne Prognose der Verbrauch der letzten 12 Monate
  const plan = aktuell?.verbrauch_plan ?? null;
  const prognose = z.trend?.prognose ?? null;
  const planBasis = prognose ?? z.verbrauch12?.verbrauch ?? null;
  const abw = plan && planBasis !== null ? Math.round((planBasis / plan - 1) * 100) : null;
  const ampel = aktuell?.fristen.ampel ? AMPEL[aktuell.fristen.ampel] : null;
  const vergleich = z.vergleich.filter((x) => mitVorkasse || !x.vorkasse);
  const ausgeblendet = z.vergleich.length - vergleich.length;
  const basis = z.vergleich.find((x) => x.id === aktuell?.id);
  return (
    <Section title={z.bezeichnung} count={liefernd.length}
      status={<>{aktuell ? <ObjectStatus state={STATUS_STATE[aktuell.status]}>{name(aktuell)}</ObjectStatus> : <ObjectStatus state={z.art === 'pv' ? 'None' : 'Critical'}>kein Vertrag</ObjectStatus>}
        {ampel && <ObjectStatus state={ampel.state} showDefaultIcon>{ampel.text}</ObjectStatus>}
        {folge && <ObjectStatus state="Information" showDefaultIcon>{`Folgevertrag ab ${dat(folge.beginn)}: ${name(folge)}`}</ObjectStatus>}
        {!z.aktiv && <ObjectStatus state="Critical">{app.inaktiv.kurz}</ObjectStatus>}</>}
      actions={<>{onNeu && <Button icon="add" onClick={onNeu}>Vertrag</Button>}
        {onFolge && aktuell && !folge && <Button icon="journey-arrive" tooltip={`Folgevertrag ab ${dat(folgeBeginn(aktuell))} – ${name(aktuell)} endet am Vortag`} onClick={() => onFolge(aktuell)}>Folgevertrag</Button>}{onAngebot && <Button design="Transparent" icon="compare" onClick={onAngebot}>Angebot</Button>}{aktionen}</>}>
      <div className="portal-muted" style={{ fontSize: '0.85rem', marginBottom: '0.5rem' }}>
        {[z.nummer && `Zähler ${z.nummer}`, z.letzteAblesung && `zuletzt abgelesen am ${dat(z.letzteAblesung.datum)}`,
          z.umrechnung && `Verbrauch in ${z.masseinheit}: ${z.umrechnung.einheit} × ${z.umrechnung.faktor.toLocaleString('de-DE', { maximumFractionDigits: 3 })}${z.art === 'gas' ? ' (Brennwert × Zustandszahl)' : ''}`].filter(Boolean).join(' · ')}
      </div>
      {z.preiseinheit !== z.masseinheit && liefernd.length + angebote.length > 0 && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Der Zähler zählt {z.masseinheit}, die Preise gelten je {z.preiseinheit} – {app.umrechnung}, sonst stimmen Kosten und Vergleich nicht.
        </MessageStrip>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
        <Kachel titel="Verbrauch letzte 12 Monate" wert={z.verbrauch12 ? kwh(z.verbrauch12.verbrauch, z.masseinheit) : '–'}
          info={z.verbrauch12 ? `${dat(z.verbrauch12.von)} – ${dat(z.verbrauch12.bis)}${z.verbrauch12.hochgerechnet ? ` · hochgerechnet aus ${z.verbrauch12.basisTage} Tagen` : ''}` : 'mindestens zwei Ablesungen nötig'} />
        {aktuell && <Kachel titel="Aktueller Preis" wert={aktuellerPreis(aktuell, heuteTag) ? ct(aktuellerPreis(aktuell, heuteTag)!.arbeitspreis) : '–'}
          info={aktuellerPreis(aktuell, heuteTag) ? `Grundpreis ${eur(aktuellerPreis(aktuell, heuteTag)!.grundpreis)}/Monat${aktuellerPreis(aktuell, heuteTag)!.abschlag != null ? ` · Abschlag ${eur(aktuellerPreis(aktuell, heuteTag)!.abschlag)}` : ''}` : 'kein Preis hinterlegt'} />}
        {aktuell?.hochrechnung && <Kachel titel={`Hochrechnung ${jahr}`} wert={eur(aktuell.hochrechnung.kosten)}
          info={`${aktuell.hochrechnung.differenz > 0 ? 'Nachzahlung' : 'Guthaben'} ca. ${eur(Math.abs(aktuell.hochrechnung.differenz))} · Abschläge ${eur(aktuell.hochrechnung.abschlaege)}${aktuell.hochrechnung.shellyBis ? ` · mit Shelly bis ${dat(aktuell.hochrechnung.shellyBis)}` : ''}`}
          state={aktuell.hochrechnung.differenz > 0 ? 'Critical' : 'Positive'} />}
        {aktuell?.fristen.kuendigenBis && <Kachel titel="Kündbar bis" wert={dat(aktuell.fristen.kuendigenBis)} info={`zum ${dat(aktuell.fristen.naechstesEnde)}`} />}
        {plan && <Kachel titel="Verbrauch gegen Plan" wert={abw === null ? '–' : `${abw > 0 ? '+' : ''}${abw} %`}
          info={`Plan ${menge(plan)}/Jahr${prognose !== null && z.trend ? ` · Prognose ${jahr} ${trendText(z.trend, z.masseinheit)}` : ''}${z.verbrauch12 ? ` · letzte 12 Monate ${kwh(z.verbrauch12.verbrauch, z.masseinheit)}` : ''}`}
          state={abw !== null && abw > PLAN_SCHWELLE ? 'Critical' : abw !== null ? 'Positive' : undefined} />}
      </div>
      {folge && aktuell && <MessageStrip hideCloseButton design="Information" style={{ marginBottom: '0.4rem' }}>
        Wechsel am {dat(folge.beginn)} zu {name(folge)}{aktuell.ende ? ` – ${name(aktuell)} endet am ${dat(aktuell.ende)}` : ''}. Meist kündigt der neue Anbieter den alten Vertrag;
        sonst selbst kündigen. Zum Wechseltag den Zählerstand ablesen.
      </MessageStrip>}
      {abw !== null && abw > PLAN_SCHWELLE && <MessageStrip hideCloseButton design="Critical" style={{ marginBottom: '0.4rem' }}>
        {prognose !== null ? `Die Prognose für ${jahr} (${kwh(prognose, z.masseinheit)})` : 'Der Verbrauch der letzten 12 Monate'} liegt {abw} % über dem geplanten Jahresverbrauch ({menge(plan)}) – Abschlag prüfen
        {aktuell?.hochrechnung?.abschlagEmpfohlen ? ` (kostendeckend ca. ${eur(aktuell.hochrechnung.abschlagEmpfohlen)}/Monat)` : ''}.
      </MessageStrip>}
      {aktuell?.fristen.texte.filter((t) => aktuell.fristen.ampel !== 'gruen' || !t.startsWith('Kündbar')).map((t) => (
        <MessageStrip key={t} hideCloseButton design={aktuell.fristen.ampel === 'rot' ? 'Negative' : aktuell.fristen.ampel === 'gelb' ? 'Critical' : 'Information'} style={{ marginBottom: '0.4rem' }}>{t}</MessageStrip>
      ))}
      {z.pruefungen.map((p) => (
        <MessageStrip key={p.text} hideCloseButton design={p.art === 'ablesung' ? 'Information' : 'Critical'} style={{ marginBottom: '0.4rem' }}>{p.text}</MessageStrip>
      ))}
      <Zeitstrahl vertraege={liefernd} jahr={jahr} heuteTag={heuteTag} onVertrag={onVertrag} />
      <Tabelle<Vertrag> schluessel={(v) => v.id} leer="Noch kein Vertrag – „Vertrag“ anlegen oder eine Auftragsbestätigung hineinziehen." zeilen={liefernd} onZeile={(v) => onVertrag(v.id)} spalten={[
        { titel: 'Status', wert: (v) => <StatusAnzeige v={v} h={heuteTag} kurz /> },
        { titel: 'Anbieter / Tarif', wert: (v) => <><b>{v.anbieter}</b>{v.tarif && <div className="portal-muted">{v.tarif}</div>}</> },
        { titel: 'Zeitraum', fest: true, wert: (v) => `${dat(v.beginn)} – ${v.ende ? dat(v.ende) : 'offen'}` },
        { titel: 'Arbeitspreis', rechts: true, wert: (v) => ct(aktuellerPreis(v, heuteTag)?.arbeitspreis) },
        { titel: `Verbrauch ${jahr}`, rechts: true, wert: (v) => (v.kosten ? `${menge(v.kosten.verbrauch)}${v.kosten.vollstaendig ? '' : ' *'}` : '') },
        { titel: `Kosten ${jahr}`, rechts: true, wert: (v) => (v.kosten ? eur(v.kosten.summe) : ''), summe: (l) => eur(l.reduce((s, v) => s + (v.kosten?.summe ?? 0), 0)) },
        { titel: 'effektiv', rechts: true, wert: (v) => (v.kosten?.effektivpreis ? ct(v.kosten.effektivpreis) : '') },
        { titel: `Vorjahr`, rechts: true, wert: (v) => (v.kostenVorjahr ? eur(v.kostenVorjahr.summe) : '') },
        { titel: 'Plan / Jahr', rechts: true, wert: (v) => (v.verbrauch_plan ? menge(v.verbrauch_plan) : '') },
        { titel: 'Seit Vertragsbeginn', rechts: true, wert: (v) => (v.seitBeginn
          ? <><b>{menge(v.seitBeginn.verbrauch)}{v.seitBeginn.verbrauch === null || v.seitBeginn.geschaetzt ? ' *' : ''}</b><div className="portal-muted">{eur(v.seitBeginn.summe)} · bis {dat(v.seitBeginn.bis)}</div></>
          : <span className="portal-muted">–</span>) },
        ...(app.kostenarten ? [{ titel: 'Nebenkosten', wert: (v: Vertrag) => v.kostenart ?? <span className="portal-muted">nur Auswertung</span> }] : []),
        { titel: '', wert: (v) => (v.anlagen.length ? <span title={`${v.anlagen.length} Anlage(n)`}><Icon name="attachment" /> {v.anlagen.length}</span> : '') },
      ]} />
      {liefernd.some((v) => v.kosten?.geschaetzt || v.seitBeginn?.geschaetzt) && <p className="portal-muted" style={{ fontSize: '0.8rem' }}>* Teilweise geschätzt: Tage ohne Ablesung zählen mit dem Tagesdurchschnitt der letzten 12 Monate.</p>}
      {liefernd.some((v) => v.kosten?.verbrauch === null || v.seitBeginn?.verbrauch === null) && <p className="portal-muted" style={{ fontSize: '0.8rem' }}>* Verbrauch nicht ermittelbar (mindestens zwei Ablesungen nötig) – nur Grundpreis gerechnet.</p>}

      {z.verbrauch12 && (vergleich.length > 1 || angebote.length > 0) && <>
        <h4 style={{ margin: '1rem 0 0.4rem' }}>Tarifvergleich bei {kwh(z.verbrauch12.verbrauch, z.masseinheit)} im Jahr</h4>
        <Tabelle<Vergleich> schluessel={(x) => x.id} zeilen={[...vergleich].sort((a, b) => a.folgejahr - b.folgejahr)} onZeile={(x) => onVertrag(x.id)} spalten={[
          { titel: 'Tarif', wert: (x) => <>{x.id === basis?.id ? <ObjectStatus state="Positive">aktuell</ObjectStatus> : <ObjectStatus state="Information">Angebot</ObjectStatus>} <b>{x.anbieter}</b>{x.tarif ? ` · ${x.tarif}` : ''}{x.vorkasse ? <ObjectStatus state="Negative"> Vorkasse</ObjectStatus> : null}</> },
          { titel: 'Arbeitspreis', rechts: true, wert: (x) => ct(x.arbeitspreis) },
          { titel: 'Grundpreis', rechts: true, wert: (x) => `${eur(x.grundpreis)}/Monat` },
          { titel: 'Bonus', rechts: true, wert: (x) => (x.bonus ? eur(x.bonus) : '') },
          { titel: '1. Jahr', rechts: true, wert: (x) => eur(x.ersteJahr) },
          { titel: 'Folgejahre', rechts: true, wert: (x) => eur(x.folgejahr) },
          { titel: 'gegenüber aktuell', rechts: true, wert: (x) => (basis && x.id !== basis.id ? <Delta wert={x.folgejahr - basis.folgejahr} /> : '') },
        ]} />
        <div style={{ marginTop: '0.25rem' }}>
          <CheckField label={`Angebote mit Vorkasse zeigen${ausgeblendet ? ` (${ausgeblendet} ausgeblendet)` : ''}`} checked={mitVorkasse} onChange={setMitVorkasse} />
        </div>
        <p className="portal-muted" style={{ fontSize: '0.8rem' }}>Aktueller Tarif mit dem jüngsten, auch angekündigten Preis. Folgejahre ohne Bonus.</p>
      </>}

      {z.trend && trendZeigen(z.trend) ? <TrendDiagramm trend={z.trend} einheit={z.masseinheit} /> : <VerbrauchMonate z={z} jahr={jahr} />}
    </Section>
  );
}

function Kachel({ titel, wert, info, state }: { titel: string; wert: ReactNode; info?: ReactNode; state?: 'Critical' | 'Positive' }) {
  const farbe = state === 'Critical' ? 'var(--sapCriticalTextColor)' : state === 'Positive' ? 'var(--sapPositiveTextColor)' : undefined;
  return (
    <div style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.5rem 0.75rem', minWidth: '11rem', flex: '1 1 11rem' }}>
      <div className="portal-muted" style={{ fontSize: '0.8rem' }}>{titel}</div>
      <div style={{ fontSize: '1.25rem', fontWeight: 'bold', color: farbe }}>{wert}</div>
      {info && <div className="portal-muted" style={{ fontSize: '0.8rem' }}>{info}</div>}
    </div>
  );
}

const Delta = ({ wert }: { wert: number }) => (
  <span style={{ color: wert < 0 ? 'var(--sapPositiveTextColor)' : wert > 0 ? 'var(--sapNegativeTextColor)' : undefined, fontWeight: 'bold' }}>{wert > 0 ? '+' : ''}{eur(wert)}</span>
);

/** Zeitstrahl: Vorjahre bis Folgejahr, je Vertrag ein Balken, Preiswechsel als Strich, heute als Linie */
function Zeitstrahl({ vertraege, jahr, heuteTag, onVertrag }: { vertraege: Vertrag[]; jahr: number; heuteTag: string; onVertrag: (id: number) => void }) {
  if (!vertraege.length) return null;
  const von = `${jahr - 2}-01-01`, bis = `${jahr + 1}-12-31`;
  const t = (d: string) => Date.parse(d);
  const pos = (d: string) => Math.max(0, Math.min(100, (t(d) - t(von)) / (t(bis) - t(von)) * 100));
  const farbe: Record<Status, string> = { aktiv: 'var(--sapPositiveColor)', gekuendigt: 'var(--sapCriticalColor)', beendet: 'var(--sapNeutralColor)', angebot: 'var(--sapInformativeColor)' };
  return (
    <div style={{ position: 'relative', margin: '0.5rem 0 1rem', paddingTop: '1.1rem' }}>
      {[jahr - 2, jahr - 1, jahr, jahr + 1].map((j) => (
        <div key={j} className="portal-muted" style={{ position: 'absolute', top: 0, left: `${pos(`${j}-01-01`)}%`, fontSize: '0.75rem', borderLeft: '1px solid var(--sapList_BorderColor)', paddingLeft: 3, height: `${1.1 + vertraege.length * 1.6}rem` }}>{j}</div>
      ))}
      {vertraege.map((v) => {
        const a = pos(v.beginn), e = pos(v.ende ?? bis);
        return (
          <div key={v.id} style={{ position: 'relative', height: '1.6rem' }}>
            <div title={`${name(v)}: ${dat(v.beginn)} – ${v.ende ? dat(v.ende) : 'offen'}`} onClick={() => onVertrag(v.id)}
              style={{ position: 'absolute', left: `${a}%`, width: `${Math.max(0.5, e - a)}%`, top: 3, height: '1.2rem', borderRadius: 4, background: farbe[v.status], opacity: 0.85, cursor: 'pointer',
                color: 'white', fontSize: '0.75rem', overflow: 'hidden', whiteSpace: 'nowrap', paddingLeft: 4, lineHeight: '1.2rem' }}>
              {v.anbieter}
              {v.preise.slice(1).map((p) => <span key={p.id} style={{ position: 'absolute', left: `${(pos(p.gueltig_ab) - a) / Math.max(0.5, e - a) * 100}%`, top: 0, bottom: 0, borderLeft: '2px dashed white' }} />)}
            </div>
          </div>
        );
      })}
      {heuteTag >= von && heuteTag <= bis && <div style={{ position: 'absolute', top: '1rem', bottom: 0, left: `${pos(heuteTag)}%`, borderLeft: '2px solid var(--sapNegativeColor)' }} title={`heute ${dat(heuteTag)}`} />}
    </div>
  );
}

const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
/** Verbrauch je Monat im gewählten Jahr gegen das Vorjahr (linear zwischen den Ablesungen) */
function VerbrauchMonate({ z, jahr }: { z: ZaehlerAuswertung; jahr: number }) {
  if (!z.monate.some((m) => m.jahr != null || m.vorjahr != null)) return null;
  const max = Math.max(1, ...z.monate.flatMap((m) => [m.jahr ?? 0, m.vorjahr ?? 0]));
  return (
    <>
      <h4 style={{ margin: '1rem 0 0.4rem' }}>Verbrauch je Monat ({z.masseinheit}) – <span style={{ color: 'var(--sapChart_OrderedColor_5)' }}>■</span> {jahr} <span style={{ color: 'var(--sapNeutralColor)' }}>■</span> {jahr - 1}</h4>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: '0.25rem', alignItems: 'end', height: '7rem' }}>
        {z.monate.map((m) => (
          <div key={m.monat} style={{ display: 'flex', gap: 2, alignItems: 'end', height: '100%' }}
            title={`${MONATE[m.monat - 1]}: ${m.jahr == null ? '–' : kwh(m.jahr, z.masseinheit)} (${jahr}), ${m.vorjahr == null ? '–' : kwh(m.vorjahr, z.masseinheit)} (${jahr - 1})`}>
            <div style={{ flex: 1, height: `${(m.vorjahr ?? 0) / max * 100}%`, background: 'var(--sapNeutralColor)', opacity: 0.5, borderRadius: '2px 2px 0 0' }} />
            <div style={{ flex: 1, height: `${(m.jahr ?? 0) / max * 100}%`, background: 'var(--sapChart_OrderedColor_5)', borderRadius: '2px 2px 0 0' }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: '0.25rem', fontSize: '0.75rem', textAlign: 'center' }} className="portal-muted">
        {z.monate.map((m) => <div key={m.monat}>{MONATE[m.monat - 1]}<br />{m.jahr == null ? '–' : Math.round(m.jahr).toLocaleString('de-DE')}</div>)}
      </div>
    </>
  );
}

/**
 * Vertrag löschen – aus dem Detail und aus „Ändern“: Preise und Verknüpfungen gehen mit, die Dokumente bleiben in Paperless.
 * Vermietung: Belege derselben Kostenart zählen im Zeitraum wieder (die Vertragskosten ersetzten sie).
 */
function VertragLoeschen({ id, open, onGeloescht, onCancel, onFehler }: { id: number; open: boolean; onGeloescht: () => void; onCancel: () => void; onFehler: (f: string) => void }) {
  const app = useApp();
  async function entfernen(reason: string) {
    try { await api.del(`${app.basis}/${id}`, { reason }); toast('Vertrag gelöscht'); onGeloescht(); } catch (e) { onCancel(); onFehler((e as Error).message); }
  }
  return (
    <ConfirmDialog open={open} danger askReason title="Versorgungsvertrag löschen" confirmText="Löschen"
      text={`Der Vertrag, seine Preise und die Verknüpfungen werden gelöscht (die Dokumente bleiben in Paperless). ${app.loeschHinweis ? `${app.loeschHinweis} ` : ''}Ein beendeter Vertrag sollte stattdessen ein Ende bekommen.`}
      onConfirm={entfernen} onCancel={onCancel} />
  );
}

// ------------------------------------------------------------------ Detail: Preise, Kosten, Hochrechnung, Anlagen
function DetailDialog({ v, z, jahr, edit, onGeaendert, onAendern, onClose, erkanntStart, folgeAb }: {
  v: Vertrag; z: ZaehlerAuswertung | undefined; jahr: number; edit: boolean; onGeaendert: () => void; onAendern: (v: Partial<Vertrag>, erkannt: Auslesen | null) => void; onClose: () => void;
  /** Beginn, wenn ein Angebot als Folgevertrag abgeschlossen wird */
  folgeAb?: string;
  erkanntStart?: Auslesen | null;
}) {
  const app = useApp();
  const V = app.basis, pe = z?.preiseinheit ?? 'kWh';
  const ct = (x: number | null | undefined) => preis(x, pe);
  const menge = (x: number | null | undefined) => kwh(x, z?.masseinheit);
  const letzter = [...v.preise].sort((a, b) => a.gueltig_ab.localeCompare(b.gueltig_ab)).at(-1);
  const [preisId, setPreisId] = useState<number | null>(null);
  const [p, setP] = useState({ gueltig_ab: heute(), arbeitspreis: preisFeld(letzter?.arbeitspreis, pe), grundpreis: zahlDe(letzter?.grundpreis), abschlag: zahlDe(letzter?.abschlag) });
  const [fehler, setFehler] = useState<string | null>(null);
  const [erkannt, setErkannt] = useState<Auslesen | null>(erkanntStart?.erkannt?.belege.length ? erkanntStart : null);
  const [loeschen, setLoeschen] = useState(false);
  const h = v.hochrechnung, k = v.kosten;

  async function preisSichern() {
    try {
      const body = { gueltig_ab: p.gueltig_ab, arbeitspreis: preisCent(zahl(p.arbeitspreis), pe), grundpreis: zahl(p.grundpreis), abschlag: p.abschlag.trim() ? zahl(p.abschlag) : null };
      if (preisId) await api.put(`${V}/preise/${preisId}`, body);
      else await api.post(`${V}/${v.id}/preise`, body);
      toast('Preis gesichert'); setPreisId(null); onGeaendert();
    } catch (e) { setFehler((e as Error).message); }
  }
  async function preisWeg(id: number) {
    try { await api.del(`${V}/preise/${id}`); onGeaendert(); } catch (e) { setFehler((e as Error).message); }
  }
  const anlagen: RahmenAnlage[] = v.anlagen.map((a) => ({
    key: a.id, name: a.dateiname, href: a.url ?? `${V}/anlagen/${a.id}`, link: !!a.url, groesse: a.groesse,
    symbol: !a.url && a.paperless_id ? <Icon name="documents" accessibleName={`In Paperless abgelegt (Dokument ${String(a.paperless_id).padStart(6, '0')})`} showTooltip />
      : !a.url && a.ablage_fehler ? <Icon name="alert" design="Critical" accessibleName={a.ablage_fehler} showTooltip /> : null,
    info: [a.erstellt_von, dat(a.erstellt_am)].filter(Boolean).join(', '),
    entfernen: edit ? async () => { const r = await api.del<{ text: string }>(`${V}/anlagen/${a.id}`); onGeaendert(); return r.text; } : null,
  }));

  return (
    <Dialog open headerText={`${v.zaehler}: ${name(v)}`} style={{ width: DIALOG_BREITE.L }} onClose={onClose}
      footer={<FussLeiste startContent={edit ? <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button> : undefined}
        endContent={<>{edit && v.status === 'angebot' && <Button design="Emphasized" icon="journey-arrive" onClick={() => onAendern({ ...v, status: 'aktiv', beginn: folgeAb ?? v.beginn }, null)}>Als Folgevertrag abschließen</Button>}
          {edit && <Button icon="edit" onClick={() => onAendern(v, null)}>Ändern</Button>}<Button onClick={onClose}>Schließen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {erkannt?.erkannt && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Im Dokument erkannt: {erkannt.erkannt.belege.join(' · ')}.{' '}
        <Button design="Emphasized" onClick={() => onAendern(v, erkannt)}>Erkannte Werte übernehmen</Button>
        {erkannt.erkannt.arbeitspreis != null && pe === 'kWh' && <Button design="Transparent" onClick={() => setP({ gueltig_ab: erkannt.erkannt!.beginn ?? p.gueltig_ab, arbeitspreis: preisFeld(erkannt.erkannt!.arbeitspreis, pe), grundpreis: zahlDe(erkannt.erkannt!.grundpreis ?? zahl(p.grundpreis)), abschlag: zahlDe(erkannt.erkannt!.abschlag ?? (p.abschlag ? zahl(p.abschlag) : null)) })}>als neuen Preis vormerken</Button>}
      </MessageStrip>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
        <StatusAnzeige v={v} />
        {v.fristen.ampel && <ObjectStatus state={AMPEL[v.fristen.ampel].state} showDefaultIcon>{AMPEL[v.fristen.ampel].text}</ObjectStatus>}
        {v.vorkasse && <ObjectStatus state="Negative">Vorkasse</ObjectStatus>}
      </div>
      <Felder zeilen={[
        ['Zeitraum', `${dat(v.beginn)} – ${v.ende ? dat(v.ende) : 'offen'}`],
        ['Mindestlaufzeit', v.mindestlaufzeit_monate ? `${v.mindestlaufzeit_monate} Monate` : '–'],
        ['Kündigungsfrist', `${v.frist_wert} ${EINHEITEN.find((e) => e.key === v.frist_einheit)?.text}${v.verlaengerung_monate ? `, Verlängerung um ${v.verlaengerung_monate} Monate` : ', danach jederzeit'}`],
        ['Preisgarantie bis', v.preisgarantie_bis ? dat(v.preisgarantie_bis) : '–'],
        ['Bonus', v.bonus ? `${eur(v.bonus)} (auf die ersten 12 Monate verteilt)` : '–'],
        ['Geplanter Jahresverbrauch', v.verbrauch_plan ? `${menge(v.verbrauch_plan)}` : '–'],
        ['Vertrags-/Kundennr.', [v.vertragsnummer, v.kundennummer].filter(Boolean).join(' / ') || '–'],
        ['Marktlokation', v.marktlokation ?? '–'],
        ...(app.kostenarten ? [['Nebenkosten', v.kostenart ?? 'nur Auswertung'] as [string, string]] : []),
        ...(v.notiz ? [['Notiz', v.notiz] as [string, string]] : []),
      ]} />
      <OnlineZugang v={v} edit={edit} />
      {v.fristen.texte.map((t) => <MessageStrip key={t} hideCloseButton design={v.fristen.ampel === 'rot' ? 'Negative' : v.fristen.ampel === 'gelb' ? 'Critical' : 'Information'} style={{ marginTop: '0.4rem' }}>{t}</MessageStrip>)}

      {v.status !== 'angebot' && <>
        <h4 style={{ margin: '1rem 0 0.4rem' }}>Kosten {jahr}</h4>
        <Felder zeilen={[
          ['Verbrauch', k ? `${menge(k.verbrauch)}${k.vollstaendig ? '' : k.geschaetzt ? ' (teilweise geschätzt)' : ' (nicht ermittelbar – Ablesungen fehlen)'} · ${dat(k.von)} – ${dat(k.bis)}` : '–'],
          ['Arbeit + Grund − Bonus', k ? `${eur(k.arbeit)} + ${eur(k.grund)} − ${eur(k.bonus)} = ${eur(k.summe)}` : '–'],
          ['effektiv', k?.effektivpreis ? ct(k.effektivpreis) : '–'],
          ['Hochrechnung', h ? `${eur(h.kosten)} bei ${menge(h.verbrauch)}${` (${[h.abgelesenBis && `abgelesen bis ${dat(h.abgelesenBis)}`, h.shellyBis && `Shelly-Tageswerte bis ${dat(h.shellyBis)}`, h.abgelesenBis || h.shellyBis ? 'danach geschätzt nach Saison' : 'geschätzt nach Saison'].filter(Boolean).join(', ')})`}` : '–'],
          ['Abschläge laut Vertrag', h ? eur(h.abschlaege) : '–'],
          ['Ergebnis', h ? <>{h.differenz > 0 ? 'Nachzahlung' : 'Guthaben'} ca. <Delta wert={h.differenz} />{h.abschlagEmpfohlen ? ` · kostendeckender Abschlag ${eur(h.abschlagEmpfohlen)}/Monat` : ''}</> : '–'],
        ]} />
      </>}

      <h4 style={{ margin: '1rem 0 0.4rem' }}>Preise (brutto)</h4>
      <Tabelle<Preis> schluessel={(x) => x.id} zeilen={[...v.preise].reverse()} leer="Noch kein Preis" spalten={[
        { titel: 'Gültig ab', wert: (x) => dat(x.gueltig_ab) },
        { titel: 'Arbeitspreis', rechts: true, wert: (x) => preisMitEinheit(x.arbeitspreis, pe, 4) },
        { titel: 'Grundpreis', rechts: true, wert: (x) => `${eur(x.grundpreis)}/Monat` },
        { titel: 'Abschlag', rechts: true, wert: (x) => (x.abschlag == null ? '' : `${eur(x.abschlag)}/Monat`) },
        ...(edit ? [{ titel: '', wert: (x: Preis) => <>
          <Button design="Transparent" icon="edit" tooltip="Ändern (auch Gültig ab)" onClick={() => { setPreisId(x.id); setP({ gueltig_ab: x.gueltig_ab, arbeitspreis: preisFeld(x.arbeitspreis, pe), grundpreis: zahlDe(x.grundpreis), abschlag: zahlDe(x.abschlag) }); }} />
          <Button design="Transparent" icon="delete" tooltip="Löschen" disabled={v.preise.length <= 1} onClick={() => preisWeg(x.id)} />
        </> }] : []),
      ]} />
      {edit && <>
        <h4 style={{ margin: '1rem 0 0.4rem' }}>{preisId ? `Preis ab ${dat(v.preise.find((x) => x.id === preisId)?.gueltig_ab ?? p.gueltig_ab)} ändern` : 'Neuer Preis ab Stichtag (Preisänderung)'}</h4>
        <FormGrid>
          <DatumFeld label="Gültig ab" required value={p.gueltig_ab} onChange={(x) => setP({ ...p, gueltig_ab: x })} />
          <ZahlFeld label="Arbeitspreis" einheit={preisEinheit(pe)} required value={p.arbeitspreis} onChange={(x) => setP({ ...p, arbeitspreis: x })} />
          <ZahlFeld label="Grundpreis" einheit="€/Monat" value={p.grundpreis} onChange={(x) => setP({ ...p, grundpreis: x })} />
          <ZahlFeld label="Abschlag" einheit="€/Monat" value={p.abschlag} onChange={(x) => setP({ ...p, abschlag: x })} />
        </FormGrid>
        <Button style={{ marginTop: '0.5rem' }} icon="add" disabled={!p.gueltig_ab || !p.arbeitspreis.trim()} onClick={preisSichern}>Preis sichern</Button>
        {preisId && <Button style={{ marginTop: '0.5rem' }} design="Transparent" onClick={() => setPreisId(null)}>Abbrechen</Button>}
        <p className="portal-muted" style={{ fontSize: '0.8rem' }}>Eine Preiserhöhung mit Stichtag in der Zukunft zeigt das Sonderkündigungsrecht bis zum Vortag an.</p>
      </>}

      <AnlagenRahmen ablageTitel={`Vertrag „${name(v)}“`} anlagen={anlagen}
        hinweis={`${ANLAGEN_HINWEIS} PDFs (Auftrags-/Vertragsbestätigung, Preisänderung) werden dabei ausgelesen.`}
        hochladen={edit ? async (files) => {
          const pdf = files.find(istPdf);
          if (pdf) api.post<Auslesen>(`${V}/auslesen`, { name: pdf.name, data: await dateiLesen(pdf) }).then((r) => setErkannt(r.erkannt?.belege.length ? r : null)).catch(fehlerMelden('Vertragsangaben aus dem PDF'));
          const r = await api.post<{ text: string }>(`${V}/${v.id}/anlagen`, { dateien: await dateienLesen(files) });
          onGeaendert();
          return r.text;
        } : null}
        verknuepfen={edit ? async (url, bezeichnung) => { const r = await api.post<{ text: string }>(`${V}/${v.id}/links`, { url, bezeichnung }); onGeaendert(); return r.text; } : null} />
      <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType={app.objekt} objectKey={String(v.id)} /></div>
      <VertragLoeschen id={v.id} open={loeschen} onFehler={setFehler} onCancel={() => setLoeschen(false)} onGeloescht={() => { setLoeschen(false); onGeaendert(); onClose(); }} />
    </Dialog>
  );
}

const kopieren = (text: string, was: string) => {
  navigator.clipboard?.writeText(text).then(() => toast(`${was} kopiert`)).catch(() => toast(`${was} konnte nicht kopiert werden`));
};

/** Online-Zugang zum Kundenportal: Adresse öffnen, Benutzer kopieren, Passwort anzeigen/kopieren (auf Abruf, nur mit Pflegerecht) */
function OnlineZugang({ v, edit }: { v: Vertrag; edit: boolean }) {
  const V = useApp().basis;
  const [passwort, setPasswort] = useState<string | null>(null);
  const [sichtbar, setSichtbar] = useState(false);
  useEffect(() => { setPasswort(null); setSichtbar(false); }, [v.id]);
  if (!v.zugang_url && !v.zugang_benutzer && !v.zugang_passwort_gesetzt) return null;
  const laden = async () => {
    if (passwort != null) return passwort;
    const r = await api.get<{ passwort: string | null }>(`${V}/${v.id}/zugang`);
    setPasswort(r.passwort ?? '');
    return r.passwort ?? '';
  };
  const knopf = { design: 'Transparent' as const, style: { minWidth: 0 } };
  return (
    <>
      <h4 style={{ margin: '1rem 0 0.4rem' }}>Online-Zugang</h4>
      <Felder zeilen={[
        ...(v.zugang_url ? [['Kundenportal', <a key="u" href={v.zugang_url} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-all' }}>{v.zugang_url}</a>] as [string, ReactNode]] : []),
        ...(v.zugang_benutzer ? [['Benutzername', <span key="b">{v.zugang_benutzer}
          <Button {...knopf} icon="copy" tooltip="Benutzername kopieren" accessibleName="Benutzername kopieren" onClick={() => kopieren(v.zugang_benutzer!, 'Benutzername')} /></span>] as [string, ReactNode]] : []),
        ...(v.zugang_passwort_gesetzt ? [['Passwort', edit ? <span key="p" style={{ fontFamily: sichtbar ? 'monospace' : undefined }}>{sichtbar && passwort != null ? passwort : '••••••••'}
          <Button {...knopf} icon={sichtbar ? 'hide' : 'show'} tooltip={sichtbar ? 'Passwort verbergen' : 'Passwort anzeigen'} accessibleName={sichtbar ? 'Passwort verbergen' : 'Passwort anzeigen'}
            onClick={() => (sichtbar ? setSichtbar(false) : laden().then(() => setSichtbar(true)).catch(fehlerMelden('Zugangsdaten')))} />
          <Button {...knopf} icon="copy" tooltip="Passwort kopieren" accessibleName="Passwort kopieren"
            onClick={() => laden().then((p) => kopieren(p, 'Passwort')).catch(fehlerMelden('Zugangsdaten'))} /></span>
          : 'hinterlegt (nur mit Pflegerecht sichtbar)'] as [string, ReactNode]] : []),
      ]} />
    </>
  );
}

function Felder({ zeilen }: { zeilen: [string, ReactNode][] }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(9rem, max-content) 1fr', gap: '0.25rem 1rem', fontSize: '0.9rem' }}>
      {zeilen.map(([l, w]) => <div key={l} style={{ display: 'contents' }}><span className="portal-muted">{l}</span><span>{w}</span></div>)}
    </div>
  );
}

// ------------------------------------------------------------------ Anlegen / Ändern (mit Vorbelegung aus einem Dokument)
function VertragDialog({ start, dateienStart, erkanntStart, alle, zaehler, kostenarten, onClose }: {
  start: Partial<Vertrag>; dateienStart?: File[]; erkanntStart: Auslesen | null; alle: Vertrag[]; zaehler: ZaehlerAuswertung[]; /** null = ohne Nebenkosten */ kostenarten: VertragKostenart[] | null;
  onClose: (neu: boolean | number) => void;
}) {
  const app = useApp();
  const V = app.basis;
  const einheitFuer = (zid: number | null) => zaehler.find((z) => z.id === zid)?.preiseinheit ?? 'kWh';
  const kaFuer = (zid: number | null) => kostenarten?.find((k) => k.zaehler_id === zid && k.aktiv)?.id ?? null;
  const leer = {
    zaehler_id: start.zaehler_id ?? null as number | null, kostenart_id: start.id ? start.kostenart_id ?? null : (start.status === 'angebot' ? null : kaFuer(start.zaehler_id ?? null)) as number | null,
    status: (start.status ?? 'aktiv') as Status, anbieter: start.anbieter ?? '', tarif: start.tarif ?? '', vertragsnummer: start.vertragsnummer ?? '', kundennummer: start.kundennummer ?? '',
    marktlokation: start.marktlokation ?? '', beginn: start.beginn ?? heute(), ende: start.ende ?? '', mindestlaufzeit_monate: String(start.mindestlaufzeit_monate ?? 0),
    frist_wert: String(start.frist_wert ?? 1), frist_einheit: (start.frist_einheit ?? 'monate') as FristEinheit, verlaengerung_monate: String(start.verlaengerung_monate ?? 0),
    preisgarantie_bis: start.preisgarantie_bis ?? '', preisgarantie_monate: '', bonus: zahlDe(start.bonus ?? 0), vorkasse: start.vorkasse ?? false, notiz: start.notiz ?? '',
    arbeitspreis: '', grundpreis: '',
    // beim Ändern: Abschlag des heute gültigen Preises; eine Änderung wird ein neuer Stand „ab“ (Abschlagshistorie bleibt)
    abschlag: start.id && start.preise ? zahlDe(aktuellerPreis(start as Vertrag)?.abschlag ?? null) : '', abschlag_ab: `${heute().slice(0, 7)}-01`,
    verbrauch_plan: start.verbrauch_plan != null ? zahlDe(start.verbrauch_plan, 0) : '', zugang_url: start.zugang_url ?? '', zugang_benutzer: start.zugang_benutzer ?? '',
  };
  const [f, setF] = useState(() => (erkanntStart ? uebernehmen(leer, erkanntStart, !!start.id) : leer));
  const [dateien, setDateien] = useState<File[]>(dateienStart ?? []);
  // Links (z. B. vorhandenes Paperless-Dokument) – vorgemerkt, mit dem Sichern verknüpft
  const [links, setLinks] = useState<{ url: string; bezeichnung: string | null }[]>([]);
  const [erkannt, setErkannt] = useState<Auslesen | null>(erkanntStart);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  const laufend = alle.find((v) => v.id !== start.id && v.zaehler_id === f.zaehler_id && v.status !== 'angebot' && v.beginn < f.beginn && (!v.ende || v.ende >= f.beginn));
  const [vorgaenger, setVorgaenger] = useState(true);
  // Passwort: beim Ändern auf Abruf geladen; undefined = nicht geladen und nicht angefasst → bleibt beim Sichern unverändert
  const [passwort, setPasswort] = useState<string | undefined>(start.id ? undefined : '');
  useEffect(() => {
    if (!start.id || !start.zugang_passwort_gesetzt) { setPasswort(''); return; }
    api.get<{ passwort: string | null }>(`${V}/${start.id}/zugang`).then((r) => setPasswort((p) => p ?? r.passwort ?? '')).catch(fehlerMelden('Zugangsdaten'));
  }, [start.id, start.zugang_passwort_gesetzt, V]);

  function uebernehmen(x: typeof leer, r: Auslesen, ueberschreiben: boolean): typeof leer {
    const e = r.erkannt;
    if (!e) return x;
    const s = <K extends keyof typeof leer>(k: K, w: (typeof leer)[K] | undefined) => (w !== undefined && w !== '' && (ueberschreiben || !x[k] || x[k] === leer[k]) ? w : x[k]);
    const zid = x.zaehler_id ?? r.zaehler_id;
    const beginn = e.beginn ?? x.beginn;
    // erkannt werden nur Preise und Mengen je kWh – nicht für Wasser (€/m³)
    const kwhPreis = einheitFuer(zid) === 'kWh';
    return {
      ...x,
      zaehler_id: zid, kostenart_id: x.kostenart_id ?? (x.status === 'angebot' ? null : r.kostenart_id ?? kaFuer(zid)),
      anbieter: s('anbieter', e.anbieter), tarif: s('tarif', e.tarif), vertragsnummer: s('vertragsnummer', e.vertragsnummer), kundennummer: s('kundennummer', e.kundennummer),
      marktlokation: s('marktlokation', e.marktlokation), beginn,
      mindestlaufzeit_monate: e.mindestlaufzeit_monate != null ? String(e.mindestlaufzeit_monate) : x.mindestlaufzeit_monate,
      frist_wert: e.frist_wert != null ? String(e.frist_wert) : x.frist_wert, frist_einheit: e.frist_einheit ?? x.frist_einheit,
      verlaengerung_monate: e.verlaengerung_monate != null ? String(e.verlaengerung_monate) : x.verlaengerung_monate,
      preisgarantie_monate: e.preisgarantie_monate ? String(e.preisgarantie_monate) : x.preisgarantie_monate,
      preisgarantie_bis: e.preisgarantie_bis ?? (e.preisgarantie_monate ? vortag(plusMonate(beginn, e.preisgarantie_monate)) : x.preisgarantie_bis),
      bonus: e.bonus != null ? zahlDe(e.bonus) : x.bonus, vorkasse: e.vorkasse ?? x.vorkasse,
      arbeitspreis: kwhPreis && e.arbeitspreis != null ? preisFeld(e.arbeitspreis, 'kWh') : x.arbeitspreis, grundpreis: e.grundpreis != null ? zahlDe(e.grundpreis) : x.grundpreis,
      abschlag: e.abschlag != null ? zahlDe(e.abschlag) : x.abschlag,
      verbrauch_plan: s('verbrauch_plan', kwhPreis && e.verbrauch_plan != null ? zahlDe(e.verbrauch_plan, 0) : undefined),
    };
  }

  async function ablegen(files: File[]) {
    setDateien((d) => [...d, ...files]);
    const pdf = files.find(istPdf);
    if (!pdf) return `${files.length} Datei${files.length === 1 ? '' : 'en'} vorgemerkt – ${files.length === 1 ? 'sie wird' : 'sie werden'} mit dem Sichern in Paperless abgelegt.`;
    const r = await api.post<Auslesen>(`${V}/auslesen`, { name: pdf.name, data: await dateiLesen(pdf) });
    setErkannt(r);
    if (r.erkannt) setF((x) => uebernehmen(x, r, !!start.id));
    return `${r.text} Die Datei wird mit dem Sichern in Paperless abgelegt.`;
  }

  const pe = einheitFuer(f.zaehler_id), me = zaehler.find((z) => z.id === f.zaehler_id)?.masseinheit ?? 'kWh';
  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      const body = {
        zaehler_id: f.zaehler_id, ...(kostenarten ? { kostenart_id: f.kostenart_id } : {}), status: f.status, anbieter: f.anbieter, tarif: f.tarif, vertragsnummer: f.vertragsnummer, kundennummer: f.kundennummer,
        marktlokation: f.marktlokation, beginn: f.beginn, ende: f.ende || null, mindestlaufzeit_monate: zahl(f.mindestlaufzeit_monate), frist_wert: zahl(f.frist_wert), frist_einheit: f.frist_einheit,
        verlaengerung_monate: zahl(f.verlaengerung_monate), preisgarantie_bis: f.preisgarantie_bis || null, bonus: zahl(f.bonus), vorkasse: f.vorkasse, notiz: f.notiz,
        verbrauch_plan: f.verbrauch_plan.trim() ? zahl(f.verbrauch_plan) : null,
        zugang_url: f.zugang_url, zugang_benutzer: f.zugang_benutzer, ...(passwort !== undefined ? { zugang_passwort: passwort } : {}),
        vorgaengerBeenden: !!laufend && vorgaenger,
      };
      let id = start.id ?? null;
      let meldung: string | null = null;
      if (id) {
        const r = await api.put<{ vorgaenger: string | null }>(`${V}/${id}`, body);
        meldung = r.vorgaenger;
      } else {
        const r = await api.post<{ id: number; vorgaenger: string | null }>(V, { ...body, preis: f.arbeitspreis.trim() ? { arbeitspreis: preisCent(zahl(f.arbeitspreis), pe), grundpreis: zahl(f.grundpreis), abschlag: f.abschlag.trim() ? zahl(f.abschlag) : null } : null });
        id = r.id; meldung = r.vorgaenger;
      }
      // geänderte Preise aus dem Dokument bei bestehendem Vertrag: als Preis ab Beginn bzw. ab erkanntem Lieferbeginn
      if (start.id && erkannt?.erkannt?.arbeitspreis != null && f.arbeitspreis.trim()) {
        await api.post(`${V}/${id}/preise`, { gueltig_ab: f.beginn, arbeitspreis: preisCent(zahl(f.arbeitspreis), pe), grundpreis: zahl(f.grundpreis), abschlag: f.abschlag.trim() ? zahl(f.abschlag) : null });
      } else if (abschlagGeaendert && basisPreis) {
        // neuer Abschlag: neuer Stand ab „gilt ab“ mit unverändertem Arbeits- und Grundpreis (gleicher Stichtag = ändern)
        await api.post(`${V}/${id}/preise`, { gueltig_ab: f.abschlag_ab, arbeitspreis: basisPreis.arbeitspreis, grundpreis: basisPreis.grundpreis, abschlag: f.abschlag.trim() ? zahl(f.abschlag) : null });
        meldung = [meldung, `Abschlag ab ${dat(f.abschlag_ab)} gesichert.`].filter(Boolean).join(' ');
      }
      if (dateien.length) {
        try {
          const r = await api.post<{ text: string }>(`${V}/${id}/anlagen`, { dateien: await dateienLesen(dateien) });
          meldung = [meldung, r.text].filter(Boolean).join(' ');
        } catch (e) { meldung = [meldung, `Vertrag gesichert, Ablage in Paperless fehlgeschlagen: ${(e as Error).message}`].filter(Boolean).join(' '); }
      }
      for (const l of links) {
        try { await api.post(`${V}/${id}/links`, l); } catch (e) { meldung = [meldung, `Link „${l.bezeichnung ?? l.url}“ nicht verknüpft: ${(e as Error).message}`].filter(Boolean).join(' '); }
      }
      if (links.length) meldung = [meldung, `${links.length} Link${links.length === 1 ? '' : 's'} verknüpft.`].filter(Boolean).join(' ');
      toast(meldung ? `Vertrag gesichert. ${meldung}` : 'Vertrag gesichert');
      onClose(start.id ? true : id!);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  const vorgemerkt: RahmenAnlage[] = [
    ...dateien.map((d, i) => ({ key: `d${i}`, name: d.name, groesse: d.size, info: 'vorgemerkt', entfernen: () => setDateien(dateien.filter((_, j) => j !== i)) })),
    ...links.map((l, i) => ({ key: `l${i}`, name: l.bezeichnung ?? l.url, href: l.url, link: true, info: 'vorgemerkt', entfernen: () => setLinks(links.filter((_, j) => j !== i)) })),
  ];
  const e = erkannt?.erkannt;
  // Abschlag beim Ändern (ohne Preisblock): geändert gegenüber dem heute gültigen Stand?
  const preisBlock = !start.id || e?.arbeitspreis != null;
  const altAbschlag = start.id && start.preise ? aktuellerPreis(start as Vertrag)?.abschlag ?? null : null;
  const abschlagGeaendert = !preisBlock && (f.abschlag.trim() ? zahl(f.abschlag) : null) !== altAbschlag;
  const basisPreis = start.id && start.preise ? aktuellerPreis(start as Vertrag, f.abschlag_ab) : null;
  return (
    <Dialog open headerText={start.id ? `Vertrag ändern – ${name(start as Vertrag)}` : f.status === 'angebot' ? 'Angebot erfassen' : 'Versorgungsvertrag anlegen'} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(false)}
      footer={<FussLeiste startContent={start.id ? <Button design="Transparent" icon="delete" disabled={busy} onClick={() => setLoeschen(true)}>Löschen</Button> : undefined}
        endContent={<><Button design="Emphasized" disabled={busy || !f.anbieter.trim() || !f.zaehler_id || !f.beginn || (!start.id && !f.arbeitspreis.trim()) || (abschlagGeaendert && (!basisPreis || !f.abschlag_ab))} onClick={sichern}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {start.id && <VertragLoeschen id={start.id} open={loeschen} onFehler={setFehler} onCancel={() => setLoeschen(false)} onGeloescht={() => { setLoeschen(false); onClose(true); }} />}
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {e && <MessageStrip design="Positive" hideCloseButton style={{ marginBottom: '0.5rem' }}>Aus dem Dokument übernommen: {e.belege.join(' · ')}. Bitte prüfen.</MessageStrip>}
      {e?.hinweise.map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}
      {laufend && <div style={{ marginBottom: '0.5rem' }}>
        <CheckField label={`Laufenden Vertrag ${name(laufend)} zum ${dat(vortag(f.beginn))} beenden`} checked={vorgaenger} onChange={setVorgaenger} />
      </div>}
      <FormGrid>
        <AuswahlFeld label="Zähler" required value={f.zaehler_id} onChange={(x) => setF({ ...f, zaehler_id: x, kostenart_id: f.status === 'angebot' ? null : kaFuer(x) ?? f.kostenart_id })}
          optionen={zaehler.map((z) => ({ key: z.id, text: `${z.bezeichnung}${z.nummer ? ` (${z.nummer})` : ''}${z.aktiv ? '' : ` – ${app.inaktiv.kurz}`}` }))} />
        <AuswahlFeld label="Status" value={f.status} optionen={STATUS} onChange={(x) => setF({ ...f, status: x ?? 'aktiv', kostenart_id: x === 'angebot' ? null : f.kostenart_id ?? kaFuer(f.zaehler_id) })} />
        <TextField label="Anbieter" required value={f.anbieter} onChange={(x) => setF({ ...f, anbieter: x })} placeholder="z. B. EnBW" />
        <TextField label="Tarif" value={f.tarif} onChange={(x) => setF({ ...f, tarif: x })} placeholder="z. B. Strom Wärmepumpe M" />
        <DatumFeld label={f.status === 'angebot' ? 'Möglicher Beginn' : 'Lieferbeginn'} required value={f.beginn}
          onChange={(x) => setF({ ...f, beginn: x, preisgarantie_bis: f.preisgarantie_monate ? vortag(plusMonate(x, +f.preisgarantie_monate)) : f.preisgarantie_bis })} />
        <DatumFeld label="Ende (leer = läuft)" value={f.ende} onChange={(x) => setF({ ...f, ende: x })} />
        {preisBlock ? <>
          <ZahlFeld label={start.id ? `Arbeitspreis ab ${dat(f.beginn)}` : 'Arbeitspreis'} einheit={preisEinheit(pe)} required value={f.arbeitspreis} onChange={(x) => setF({ ...f, arbeitspreis: x })} />
          <ZahlFeld label="Grundpreis" einheit="€/Monat" value={f.grundpreis} onChange={(x) => setF({ ...f, grundpreis: x })} />
          <ZahlFeld label="Monatlicher Abschlag" einheit="€/Monat" value={f.abschlag} onChange={(x) => setF({ ...f, abschlag: x })} />
        </> : f.status !== 'angebot' && <>
          <ZahlFeld label="Monatlicher Abschlag" einheit="€/Monat" value={f.abschlag} onChange={(x) => setF({ ...f, abschlag: x })} />
          {abschlagGeaendert && <DatumFeld label="Neuer Abschlag gilt ab" required value={f.abschlag_ab} onChange={(x) => setF({ ...f, abschlag_ab: x })} />}
        </>}
        <ZahlFeld label="Bonus gesamt" value={f.bonus} onChange={(x) => setF({ ...f, bonus: x })} />
        <ZahlFeld label="Geplanter Jahresverbrauch" einheit={`${me}/Jahr`} value={f.verbrauch_plan} onChange={(x) => setF({ ...f, verbrauch_plan: x })} />
        <ZahlFeld label="Mindestlaufzeit" einheit="Monate" value={f.mindestlaufzeit_monate} onChange={(x) => setF({ ...f, mindestlaufzeit_monate: x })} />
        <ZahlFeld label="Verlängerung danach (0 = jederzeit kündbar)" einheit="Monate" value={f.verlaengerung_monate} onChange={(x) => setF({ ...f, verlaengerung_monate: x })} />
        <ZahlFeld label="Kündigungsfrist" einheit="" value={f.frist_wert} onChange={(x) => setF({ ...f, frist_wert: x })} />
        <AuswahlFeld label="Frist in" value={f.frist_einheit} optionen={EINHEITEN} onChange={(x) => setF({ ...f, frist_einheit: x ?? 'monate' })} />
        <DatumFeld label="Preisgarantie bis" value={f.preisgarantie_bis} onChange={(x) => setF({ ...f, preisgarantie_bis: x, preisgarantie_monate: '' })} />
        {kostenarten && <AuswahlFeld label="In die Nebenkosten als Kostenart" value={f.kostenart_id} leer="(keine – nur Auswertung)" onChange={(x) => setF({ ...f, kostenart_id: x })}
          optionen={kostenarten.filter((k) => k.aktiv || k.id === f.kostenart_id).map((k) => ({ key: k.id, text: k.bezeichnung }))} />}
        <TextField label="Vertrags-/Auftragsnummer" value={f.vertragsnummer} onChange={(x) => setF({ ...f, vertragsnummer: x })} />
        <TextField label="Kundennummer" value={f.kundennummer} onChange={(x) => setF({ ...f, kundennummer: x })} />
        <TextField label="Marktlokation (MaLo-ID)" value={f.marktlokation} onChange={(x) => setF({ ...f, marktlokation: x })} />
        <CheckField label="Vorkasse (Zahlung im Voraus)" checked={f.vorkasse} onChange={(x) => setF({ ...f, vorkasse: x })} />
        <TextField label="Notiz" wide multiline value={f.notiz} onChange={(x) => setF({ ...f, notiz: x })} />
        <TextField label="Kundenportal (Adresse)" wide value={f.zugang_url} onChange={(x) => setF({ ...f, zugang_url: x })} placeholder="z. B. www.enbw.com/kundenportal" />
        <TextField label="Benutzername" value={f.zugang_benutzer} onChange={(x) => setF({ ...f, zugang_benutzer: x })} />
        <TextField label="Passwort" type="Password" value={passwort ?? ''} onChange={setPasswort} placeholder={passwort === undefined ? 'wird geladen …' : undefined} />
      </FormGrid>
      {abschlagGeaendert && (basisPreis
        ? <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.5rem' }}>
            Neuer Abschlag {f.abschlag.trim() ? `${f.abschlag} €` : '(keiner)'} ab {dat(f.abschlag_ab)} – Arbeitspreis {preis(basisPreis.arbeitspreis, pe)} und Grundpreis {eur(basisPreis.grundpreis)}/Monat bleiben.
            Er erscheint unter „Preise ab Stichtag“; Hochrechnung und Nachzahlung rechnen ab diesem Tag mit dem neuen Abschlag.
          </MessageStrip>
        : <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>Für den Abschlag fehlt ein Preis – zuerst im Detail unter „Preise ab Stichtag“ den Arbeitspreis erfassen.</MessageStrip>)}
      {kostenarten && f.kostenart_id && f.status !== 'angebot' && <p className="portal-muted" style={{ fontSize: '0.8rem' }}>
        Die berechneten Kosten ersetzen in Übersicht und Nebenkostenabrechnung die Belege der Kostenart „{kostenarten.find((k) => k.id === f.kostenart_id)?.bezeichnung}“ im Vertragszeitraum.
      </p>}
      <AnlagenRahmen ablageTitel={start.id ? `Vertrag „${name(start as Vertrag)}“` : 'den neuen Vertrag'} anlagen={vorgemerkt} hochladen={ablegen}
        verknuepfen={async (url, bezeichnung) => { setLinks((l) => [...l, { url, bezeichnung }]); return 'Link vorgemerkt – er wird mit dem Sichern verknüpft.'; }}
        hinweis={`${ANLAGEN_HINWEIS} Auftrags- oder Vertragsbestätigung (PDF) hineinziehen – erkannte Angaben werden vorbelegt.`} />
    </Dialog>
  );
}
