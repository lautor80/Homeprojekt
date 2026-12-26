import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Navigate } from 'react-router-dom';
import {
  Button, CheckBox, DatePicker, Dialog, Icon, Input, Label, MessageStrip, MultiComboBox, MultiComboBoxItem,
  ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, StepInput, Switch, Text, ToggleButton,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO, dat, eur } from '../util';
import { hhmm, min, tagPlus } from './PlatzBuchen';
import './platz.css';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { AbrechnungFeld } from './AboAbrechnung';
import { WT_KURZ } from './AboRaster';
import { FERIEN_LABEL, FERIEN_TEXT, type GemeinsamerStand } from './TrainingDialog';

/**
 * Serienbuchung: mehrere Plätze über mehrere Stunden, einmalig oder wiederholt (wöchentlich, zweiwöchentlich, monatlich) –
 * vor allem für den Spielbetrieb im Sommer auf den Freiplätzen. Vorab Übersicht Termine × Plätze und Vorschläge,
 * welche Plätze gemeinsam frei sind (z. B. „Platz 1, 2, 5 – an allen Terminen frei“).
 *
 * Seit 15.12.2026 keine eigene App mehr, sondern ein Dialog der Platzverwaltung. Seit 26.12.2026 der Teil „Mannschaft“ bzw.
 * „Mitglied“ von „Feste Zeit anlegen“ (FesteZeitDialog): Für wen gebucht wird, wählt dort die Kachel „Was ist es?“. Die frühere Wahl
 * „Verein (ohne Rechnung)“ gibt es nicht mehr – Vereinseigenes ist eine Sperrzeit bzw. Veranstaltung (`onIntern` wechselt dorthin).
 * Neu: mehrere Wochentage auf einmal (je Platz und Wochentag eine Abo-Serie). Die alte Adresse /tco/serienbuchung öffnet den Dialog.
 */
const S = `${TCO}/platz/serie`;
export type Rhythmus = 'EINMALIG' | 'WOECHENTLICH' | 'ZWEIWOECHENTLICH' | 'MONATLICH';
/** Vorbelegung aus der Platzverwaltung (freie Zeit in der Belegung, „Verlängern“ eines Abos) */
export interface SerienVorgabe {
  plaetze?: number[];
  /** Platzname statt Id (Abo-Liste kennt nur den Namen) */
  platzNamen?: string[];
  ab?: string; von?: string; bis?: string; rhythmus?: Rhythmus;
  adrnr?: string | null;
  /** Name aus der Abo-Liste: passt er zu einem Mitglied, wird für das Mitglied gebucht, sonst vereinsintern */
  kunde?: string;
  intern?: string;
  /** Mannschaft bzw. Mitgliedergruppe (Abo einer Mannschaft verlängern) */
  gruppe_id?: number | null;
  text?: string | null;
  /** Ende der Serie und Wochentage (ISO 1–7) – beim Wechsel aus „Training“ bzw. „Sperrzeit / Veranstaltung“ */
  bis_datum?: string; wochentage?: string;
}
export type Fuer = 'MITGLIED' | 'MANNSCHAFT';
interface StammGruppe { id: number; name: string; pfad: string; mannschaft: string | null }
interface StammPlatz { id: number; name: string; art: 'HALLE' | 'FREI'; raster: number; zeit_von: string; zeit_bis: string; abrechnen: boolean }
interface Stamm { plaetze: StammPlatz[]; mitglieder: { adrnr: string; name: string }[]; gruppen: StammGruppe[]; rhythmen: Record<Rhythmus, string>; heute: string }
interface Preis { betrag: number | null; kostenfrei: boolean; fehler: string | null; text: string }
interface PlatzV { id: number; name: string; art: string; abrechnen: boolean; termine: (string | null)[]; frei: number; preis: Preis }
interface Kombi { plaetze: number[]; namen: string[]; frei: number; vollstaendig: boolean; text: string }
interface Pruefung { termine: { datum: string; wochentag: string }[]; ausgelassen?: string[]; rhythmus: string; plaetze: PlatzV[]; kombinationen: Kombi[] }

const zeiten = () => { const o: string[] = []; for (let m = 6 * 60; m <= 24 * 60; m += 30) o.push(m === 1440 ? '24:00' : hhmm(m)); return o; };
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const wt = (iso: string) => WT[new Date(`${iso}T12:00:00Z`).getUTCDay()];

/** Alte Adresse (Favoriten, Lesezeichen): Platzverwaltung mit offenem Serien-Dialog */
export function Serienbuchung() {
  return <Navigate to="/tco/platzverwaltung?tab=belegung&serie=1" replace />;
}

const isoWt = (iso: string) => ((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;
/** Uhrzeit auf das Raster der Serie (halbe Stunden ab 06:00) bringen – z. B. beim Wechsel aus dem Training (Viertelstunden) */
const aufRaster = (z: string, mindestens: number) => { const m = Math.max(mindestens, Math.min(1440, Math.round(min(z === '24:00' ? '23:59' : z) / 30) * 30)); return z === '24:00' || m === 1440 ? '24:00' : hhmm(m); };

export function SerienbuchungDialog({ vorgabe, fuer, kopf, onFuer, onIntern, onStand, onClose, onFertig }: {
  vorgabe?: SerienVorgabe;
  /** für wen gebucht wird – die Kachel in „Feste Zeit anlegen“ */
  fuer: Fuer;
  /** Auswahl „Was ist es?“ über den Feldern */
  kopf?: ReactNode;
  /** die Vorbelegung gehört zu einer Mannschaft bzw. einem Mitglied: Kachel umstellen */
  onFuer?: (f: Fuer) => void;
  /** die Vorbelegung ist vereinsintern (kein Mitglied, keine Mannschaft): als Sperrzeit / Veranstaltung weiter */
  onIntern?: (bezeichnung: string) => void;
  onStand?: (g: GemeinsamerStand) => void;
  onClose: () => void; onFertig: (text: string) => void;
}) {
  const [stamm, setStamm] = useState<Stamm | null>(null);
  const [adrnr, setAdrnr] = useState('');
  const [gruppeId, setGruppeId] = useState('');
  const [anzahl, setAnzahl] = useState(1);
  /** Wochentage (ISO 1–7) – nur wöchentlich und zweiwöchentlich; leer = Wochentag des ersten Termins */
  const [tage, setTage] = useState('');
  // Spielbetrieb im Sommer: Freiplätze (Platz 1–5) als Vorgabe
  const [art, setArt] = useState<'' | 'HALLE' | 'FREI'>('FREI');
  const [kandidaten, setKandidaten] = useState<number[]>([]);
  const [ab, setAb] = useState('');
  const [bisDatum, setBisDatum] = useState('');
  const [von, setVon] = useState('18:00');
  const [bis, setBis] = useState('20:00');
  const [rhythmus, setRhythmus] = useState<Rhythmus>('WOECHENTLICH');
  /** Feld „Abrechnung“ (20.12.2026): Abo der Folgesaison je Termin abrechnen – in der laufenden Saison lehnt der Server ab */
  const [einzel, setEinzel] = useState(false);
  /** Termine in den Ferien und an Feiertagen (laut Trainingsplan) weglassen */
  const [ferienAus, setFerienAus] = useState(false);
  const [text, setText] = useState('');
  const [pruefung, setPruefung] = useState<Pruefung | null>(null);
  const [auswahl, setAuswahl] = useState<number[]>([]);
  const [ueberspringen, setUeberspringen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<Stamm>(`${S}/stamm`).then((s) => { setStamm(s); vorbelegen(s); })
      .catch((e) => setError((e as Error).message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function vorbelegen(s: Stamm) {
    const v = vorgabe ?? {};
    const start = v.ab && v.ab > s.heute ? v.ab : tagPlus(s.heute, 1);
    setAb(start); setBisDatum(v.bis_datum && v.bis_datum > start ? v.bis_datum : tagPlus(start, 7 * 12));
    if (v.von) setVon(aufRaster(v.von, 6 * 60));
    if (v.bis) setBis(aufRaster(v.bis, 6 * 60 + 30));
    if (v.wochentage) setTage(v.wochentage);
    if (v.rhythmus) setRhythmus(v.rhythmus);
    if (v.text) setText(v.text);
    const ids = v.plaetze?.length ? v.plaetze
      : (v.platzNamen ?? []).map((n) => s.plaetze.find((p) => p.name === n)?.id).filter((x): x is number => !!x);
    const gewaehlte = s.plaetze.filter((p) => ids.includes(p.id));
    if (gewaehlte.length) {
      const arten = new Set(gewaehlte.map((p) => p.art));
      setArt(arten.size === 1 ? gewaehlte[0].art : '');
      setKandidaten(gewaehlte.map((p) => p.id));
      setAnzahl(gewaehlte.length);
    }
    const gruppe = v.gruppe_id ? s.gruppen.find((g) => g.id === v.gruppe_id) : undefined;
    // Abo-Liste: der Buchende steht dort in Großschrift („ANNA ACKER“), das Mitglied als „Anna Acker“ – ohne Vergleich in gleicher
    // Schreibweise galt jedes Mitglieder-Abo beim Verlängern als vereinsintern (ohne Rechnung)
    const gleich = (x: string) => x.trim().replace(/\s+/g, ' ').toLocaleUpperCase('de');
    const mitglied = v.adrnr ? s.mitglieder.find((m) => m.adrnr === v.adrnr) : v.kunde ? s.mitglieder.find((m) => gleich(m.name) === gleich(v.kunde!)) : undefined;
    if (gruppe) { onFuer?.('MANNSCHAFT'); setGruppeId(String(gruppe.id)); } else if (mitglied) { onFuer?.('MITGLIED'); setAdrnr(mitglied.adrnr); } else if (v.intern || v.kunde) onIntern?.((v.intern || v.kunde)!.slice(0, 80));
  }
  // mehrere Wochentage gibt es wöchentlich und zweiwöchentlich; gewählt ist immer mindestens der Wochentag des ersten Termins
  const mitTagen = rhythmus === 'WOECHENTLICH' || rhythmus === 'ZWEIWOECHENTLICH';
  const tagWahl = mitTagen && ab ? (tage || String(isoWt(ab))) : '';
  const mehrereTage = tagWahl.length > 1;
  // jede Änderung der Anfrage macht die Prüfung ungültig
  useEffect(() => { setPruefung(null); setAuswahl([]); }, [anzahl, art, kandidaten, ab, bisDatum, von, bis, rhythmus, ferienAus, tagWahl]);
  useEffect(() => {
    if (ab) onStand?.({ ab, bis_datum: rhythmus === 'EINMALIG' ? ab : bisDatum, von, bis, wochentage: rhythmus === 'EINMALIG' ? '' : tagWahl || String(isoWt(ab)), plaetze: kandidaten });
  }, [ab, bisDatum, von, bis, rhythmus, tagWahl, kandidaten.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const anfrage = () => ({
    ab, bis_datum: rhythmus === 'EINMALIG' ? null : bisDatum, von, bis, rhythmus, anzahl, art: art || null, plaetze: kandidaten, ferien_auslassen: rhythmus !== 'EINMALIG' && ferienAus,
    wochentage: mitTagen && ab && tagWahl !== String(isoWt(ab)) ? tagWahl : null,
  });
  async function pruefen() {
    setBusy(true); setError(null);
    try {
      const p = await api.post<Pruefung>(`${S}/pruefen`, anfrage());
      setPruefung(p);
      setAuswahl(p.kombinationen[0]?.plaetze ?? []);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function buchen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string }>(S, {
        ...anfrage(), plaetze: auswahl, adrnr: fuer === 'MITGLIED' ? adrnr : null, intern: null,
        gruppe_id: fuer === 'MANNSCHAFT' ? Number(gruppeId) : null,
        text: text.trim() || null, ueberspringen, einzel: rhythmus !== 'EINMALIG' && fuer === 'MITGLIED' && einzel,
      });
      onFertig(r.text);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const gewaehlt = useMemo(() => (pruefung?.plaetze ?? []).filter((p) => auswahl.includes(p.id)), [pruefung, auswahl]);
  const belegt = gewaehlt.reduce((s, p) => s + p.termine.filter(Boolean).length, 0);
  const anzahlBuchungen = gewaehlt.reduce((s, p) => s + p.frei, 0);
  const ohneRechnung = fuer !== 'MITGLIED';
  const summe = ohneRechnung ? 0 : gewaehlt.reduce((s, p) => s + (p.preis.betrag ?? 0), 0);
  const gruppe = stamm?.gruppen.find((g) => String(g.id) === gruppeId);
  const kunde = fuer === 'MITGLIED' ? stamm?.mitglieder.find((m) => m.adrnr === adrnr)?.name : gruppe?.name;
  const serien = gewaehlt.length * (mehrereTage ? tagWahl.length : 1);
  const dauer = (bis === '24:00' ? 1440 : min(bis)) - min(von);
  const plaetzeFilter = (stamm?.plaetze ?? []).filter((p) => !art || p.art === art);

  const buchbar = !busy && !!auswahl.length && (fuer === 'MITGLIED' ? !!adrnr : !!gruppe) && !(belegt > 0 && !ueberspringen);
  return createPortal(
    <Dialog open headerText="Feste Zeit anlegen" style={{ width: DIALOG_BREITE.XL }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {pruefung && (
                <Button design="Emphasized" icon="accept" disabled={!buchbar} onClick={buchen}>
                  {rhythmus === 'EINMALIG' ? 'Verbindlich buchen' : `${serien} Abo-Serie(n) anlegen`}
                </Button>
              )}
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}

      <Section title="1 · Was ist es?">
        {kopf}
        <FormGrid>
          {fuer === 'MITGLIED'
            ? <FieldBox label="Mitglied" required wide>
                <AuswahlBox wert={adrnr} placeholder="Mitglied suchen" style={{ width: '100%' }}
                            eintraege={(stamm?.mitglieder ?? []).map((m) => ({ key: m.adrnr, text: m.name, zusatz: m.adrnr }))}
                            onWaehle={(k) => setAdrnr(k ?? '')} />
              </FieldBox>
            : <FieldBox label="Mannschaft / Gruppe" required wide>
                <AuswahlBox wert={gruppeId} placeholder="Mannschaft oder Mitgliedergruppe suchen" style={{ width: '100%' }}
                            eintraege={(stamm?.gruppen ?? []).map((g) => ({ key: String(g.id), text: g.name, zusatz: g.mannschaft ? `${g.mannschaft} · ${g.pfad}` : g.pfad }))}
                            onWaehle={(k) => setGruppeId(k ?? '')} />
              </FieldBox>}
          <FieldBox label="Notiz"><Input style={{ width: '100%' }} value={text} maxlength={200} onInput={(e) => setText(e.target.value)} /></FieldBox>
        </FormGrid>
        <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
          {fuer === 'MITGLIED' ? 'Es entstehen Buchungen mit Rechnung (Abo-Preis je Serie). Gebucht wird nur, was frei ist.' : 'Es entstehen Buchungen ohne Rechnung auf den Namen der Mannschaft. Gebucht wird nur, was frei ist.'}
        </Text>
      </Section>

      <Section title="2 · Wann und wo?">
        <FormGrid>
          <FieldBox label="Wiederholung" required wide>
            <SegmentedButton onSelectionChange={(e) => setRhythmus((e.detail.selectedItems[0] as HTMLElement).dataset.k as Rhythmus)}>
              {(Object.keys(stamm?.rhythmen ?? { EINMALIG: '', WOECHENTLICH: '', ZWEIWOECHENTLICH: '', MONATLICH: '' }) as Rhythmus[]).map((r) => (
                <SegmentedButtonItem key={r} data-k={r} selected={rhythmus === r}>
                  {{ EINMALIG: 'Einmalig', WOECHENTLICH: 'Wöchentlich', ZWEIWOECHENTLICH: '2-wöchentlich', MONATLICH: 'Monatlich' }[r]}
                </SegmentedButtonItem>
              ))}
            </SegmentedButton>
          </FieldBox>
          <FieldBox label={rhythmus === 'EINMALIG' ? 'Datum' : mitTagen ? 'Ab (Datum)' : 'Erster Termin (legt den Wochentag fest)'} required>
            <DatePicker formatPattern="EEEE, dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ab} onChange={(e) => { if (e.detail.value) { setAb(e.detail.value); if (tage.length < 2) setTage(''); } }} />
          </FieldBox>
          {rhythmus !== 'EINMALIG' && (
            <FieldBox label="Letzter Termin spätestens" required>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={bisDatum} onChange={(e) => e.detail.value && setBisDatum(e.detail.value)} />
            </FieldBox>
          )}
          <FieldBox label="Uhrzeit" required>
            <div className="portal-row" style={{ flexWrap: 'nowrap' }}>
              <Select style={{ width: '7rem' }} onChange={(e) => setVon((e.detail.selectedOption as HTMLElement).dataset.k!)}>
                {zeiten().slice(0, -1).map((z) => <Option key={z} data-k={z} selected={von === z}>{z}</Option>)}
              </Select>
              <Text style={{ whiteSpace: 'nowrap' }}>bis</Text>
              <Select style={{ width: '7rem' }} onChange={(e) => setBis((e.detail.selectedOption as HTMLElement).dataset.k!)}>
                {zeiten().slice(1).map((z) => <Option key={z} data-k={z} selected={bis === z}>{z}</Option>)}
              </Select>
              <Text className="portal-muted">{dauer > 0 ? `${dauer / 60} Std.` : 'Ende vor Beginn'}</Text>
            </div>
          </FieldBox>
          {mitTagen && (
            <FieldBox label="Wochentage" required>
              <div className="portal-row">
                {[1, 2, 3, 4, 5, 6, 7].map((w) => {
                  const k = String(w), an = tagWahl.includes(k);
                  // der letzte gewählte Tag bleibt: ohne Wochentag gäbe es keinen Termin
                  return <ToggleButton key={k} pressed={an} onClick={() => { const n = an ? tagWahl.replace(k, '') : [...tagWahl, k].sort().join(''); if (n) setTage(n); }}>{WT_KURZ[w]}</ToggleButton>;
                })}
              </div>
            </FieldBox>
          )}
          <FieldBox label="Anzahl Plätze" required>
            <StepInput value={anzahl} min={1} max={Math.max(1, plaetzeFilter.length)} onChange={(e) => setAnzahl(Number(e.target.value))} />
          </FieldBox>
          <FieldBox label="Platzart">
            <SegmentedButton accessibleName="Platzart" onSelectionChange={(e) => { setArt((e.detail.selectedItems[0] as HTMLElement).dataset.k as ''); setKandidaten([]); }}>
              <SegmentedButtonItem data-k="" selected={art === ''}>Alle</SegmentedButtonItem>
              <SegmentedButtonItem data-k="HALLE" selected={art === 'HALLE'}>Halle</SegmentedButtonItem>
              <SegmentedButtonItem data-k="FREI" selected={art === 'FREI'}>Freiplätze</SegmentedButtonItem>
            </SegmentedButton>
          </FieldBox>
          <FieldBox label="Nur diese Plätze berücksichtigen (leer = alle)">
            <MultiComboBox style={{ width: '100%' }} placeholder="alle passenden Plätze"
                           onSelectionChange={(e) => setKandidaten(e.detail.items.map((i) => Number((i as HTMLElement).dataset.id)))}>
              {plaetzeFilter.map((p) => <MultiComboBoxItem key={p.id} data-id={p.id} text={p.name} selected={kandidaten.includes(p.id)} />)}
            </MultiComboBox>
          </FieldBox>
          {rhythmus !== 'EINMALIG' && (
            <FieldBox label={FERIEN_LABEL} wide>
              <div className="portal-row">
                <Switch accessibleName={FERIEN_LABEL} checked={ferienAus} onChange={(e) => setFerienAus(e.target.checked)} />
                <Text className="portal-muted">{FERIEN_TEXT}</Text>
              </div>
            </FieldBox>
          )}
        </FormGrid>
        <div className="portal-row" style={{ marginTop: '1rem' }}>
          <Button design="Emphasized" icon="search" disabled={busy || dauer <= 0 || !ab} onClick={pruefen}>Verfügbarkeit prüfen</Button>
          {rhythmus === 'MONATLICH' && ab && <Text className="portal-muted">Monatlich = gleicher Wochentag im Monat (z. B. jeder 2. Dienstag), wie der erste Termin.</Text>}
          {mehrereTage && <Text className="portal-muted">Je Platz und Wochentag entsteht eine eigene Abo-Serie.</Text>}
        </div>
      </Section>

      {pruefung && (
        <>
          <Section title={`3 · Prüfung: Vorschläge für ${anzahl} Platz/Plätze`} count={pruefung.kombinationen.length}>
            <Text className="portal-muted">{pruefung.rhythmus}, {von}–{bis} Uhr · {pruefung.termine.length} Termin(e)
              {pruefung.termine.length > 1 ? ` (${dat(pruefung.termine[0].datum)} – ${dat(pruefung.termine[pruefung.termine.length - 1].datum)})` : ''}
              {pruefung.ausgelassen?.length ? ` · ausgelassen (Ferien, Feiertage): ${pruefung.ausgelassen.map((d) => dat(d).slice(0, 6)).join(', ')}` : ''}</Text>
            <div className="portal-sb__kombis">
              {pruefung.kombinationen.map((k, i) => {
                const aktiv = k.plaetze.length === auswahl.length && k.plaetze.every((id) => auswahl.includes(id));
                return (
                  <button key={i} type="button" className={`portal-sb__kombi${aktiv ? ' portal-sb__kombi--aktiv' : ''}${k.vollstaendig ? '' : ' portal-sb__kombi--teil'}`}
                          onClick={() => setAuswahl(k.plaetze)}>
                    <Icon name={k.vollstaendig ? 'accept' : 'alert'} />
                    <span><b>{k.namen.join(', ')}</b><br /><small>{k.text}</small></span>
                    {aktiv && <ObjectStatus state="Information" inverted>gewählt</ObjectStatus>}
                  </button>
                );
              })}
            </div>
            {!pruefung.kombinationen.some((k) => k.vollstaendig) && (
              <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>
                Keine Kombination ist an allen Terminen frei. Plätze in der Übersicht selbst wählen und belegte Termine auslassen – oder Zeit/Zeitraum ändern.
              </MessageStrip>
            )}
          </Section>

          <Section title="Übersicht Termine × Plätze" flush status={<Text className="portal-muted">Platz per Klick im Kopf an- oder abwählen</Text>}>
            <div className="portal-sb__matrix-scroll">
              <table className="portal-sb__matrix">
                <thead>
                  <tr>
                    <th>Termin</th>
                    {pruefung.plaetze.map((p) => {
                      const an = auswahl.includes(p.id);
                      return (
                        <th key={p.id} className={an ? 'portal-sb__an' : ''}>
                          <CheckBox text={p.name} checked={an} onChange={(e) => setAuswahl(e.target.checked ? [...auswahl, p.id] : auswahl.filter((x) => x !== p.id))} />
                          <div className="portal-sb__kopfinfo">{p.frei}/{pruefung.termine.length} frei · {p.preis.kostenfrei ? 'kostenfrei' : p.preis.betrag === null ? 'Preis ?' : eur(p.preis.betrag)}</div>
                        </th>
                      );
                    })}
                    <th>gewählt frei</th>
                  </tr>
                </thead>
                <tbody>
                  {pruefung.termine.map((t, i) => {
                    const freiGew = gewaehlt.filter((p) => !p.termine[i]).length;
                    return (
                      <tr key={t.datum}>
                        <td className="portal-sb__datum"><b>{wt(t.datum)}</b> {dat(t.datum)}</td>
                        {pruefung.plaetze.map((p) => {
                          const k = p.termine[i];
                          return (
                            <td key={p.id} className={`${k ? 'portal-sb__belegt' : 'portal-sb__frei'}${auswahl.includes(p.id) ? ' portal-sb__an' : ''}`} title={k ?? 'frei'}>
                              {k ? <><Icon name="decline" /> <span>{k.startsWith('belegt') ? 'belegt' : k}</span></> : <Icon name="accept" />}
                            </td>
                          );
                        })}
                        <td>
                          <ObjectStatus state={!auswahl.length ? 'None' : freiGew === auswahl.length ? 'Positive' : freiGew ? 'Critical' : 'Negative'}>
                            {auswahl.length ? `${freiGew} von ${auswahl.length}` : '–'}
                          </ObjectStatus>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="4 · Buchen">
            <div className="portal-sb__summe">
              <div><Label>Gebucht für</Label><Text>{kunde || '–'}{fuer === 'MANNSCHAFT' ? ' (Mannschaft, ohne Rechnung)' : ''}</Text></div>
              <div><Label>Plätze</Label><Text>{gewaehlt.map((p) => p.name).join(', ') || '–'}</Text></div>
              <div><Label>Art</Label><Text>{rhythmus === 'EINMALIG' ? 'Einzelbuchung' : `Abo – ${pruefung.rhythmus}`}</Text></div>
              <div><Label>Buchungen</Label><Text>{anzahlBuchungen}{belegt ? ` (+ ${belegt} belegt)` : ''}</Text></div>
              <div><Label>{rhythmus === 'EINMALIG' ? 'Preis gesamt' : `Abo-Preis (Summe über ${serien} Serie${serien === 1 ? '' : 'n'})`}</Label><Text>{ohneRechnung ? 'ohne Rechnung' : eur(summe)}</Text></div>
            </div>
            {rhythmus !== 'EINMALIG' && fuer === 'MITGLIED' && (
              <div style={{ margin: '0.5rem 0' }}>
                <AbrechnungFeld einzel={einzel} onWahl={setEinzel} hinweis={false} />
                <Text className="portal-muted portal-small">Je Termin gibt es nur für ein Abo der Folgesaison – in der laufenden Saison gilt der feste Betrag in einer Rechnung. Mitglieder sehen dieses Feld nicht.</Text>
              </div>
            )}
            {belegt > 0 && (
              <CheckBox text={`${belegt} belegte Termin(e) auslassen und die übrigen buchen`} checked={ueberspringen} onChange={(e) => setUeberspringen(e.target.checked)} />
            )}
            {gewaehlt.length !== anzahl && auswahl.length > 0 && (
              <MessageStrip design="Information" hideCloseButton style={{ margin: '0.5rem 0' }}>Gewählt sind {gewaehlt.length} statt {anzahl} Platz/Plätze.</MessageStrip>
            )}
          </Section>
        </>
      )}
    </Dialog>,
    document.body,
  );
}
