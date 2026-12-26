import { useEffect, useState } from 'react';
import { BusyIndicator, Button, CheckBox, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, Select, Text } from '@ui5/webcomponents-react';
import './platz.css';
import { api } from '@core/api';
import { Empty, Section } from '@core/components/Section';
import { FussLeiste } from '@core/components/DialogFuss';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { heute } from '@core/datum';
import { TCO, dat, eur } from '../util';
import { AboRaster, SaisonUmschalter, WT_LANG, hm, type SaisonInfo, type ZellAnsicht } from './AboRaster';
import { REIHENFOLGE, STATUS } from './AboBewerbung';
import type { FesteZeitVorgabe } from './FesteZeitDialog';
import { AboTermineDialog } from './AboTermine';
import { AbrechnungFeld } from './AboAbrechnung';

/**
 * Saisonplan (Platzverwaltung → Abos, 20.12.2026): das Wochenraster der Abo-Bewerbung für Kassenwart und Hallenwart – mit Namen,
 * Stand und Warteliste je Stunde. Klick auf eine Stunde: Inhaber, Warteliste (Reihenfolge Mitglied → Hallenumsatz → Eingang) und alle
 * Aktionen an einer Stelle: freigeben, ablehnen, anbieten (auch an einen Späteren, mit Grund), für ein Mitglied reservieren,
 * vereinsintern vormerken, Abo sofort anlegen (Feste Zeit anlegen).
 */
const PB = `${TCO}/platz`;

interface Warte { id: number; name: string; mitglied: boolean; umsatz: number; angelegt: string; text: string; position: number; sperre: boolean }
interface PlanWunsch { id: number; art: string; status: string; text: string; von: number; bis: number; mitglied: boolean; adrnr: string | null; grund: string | null; verein_von: string | null; angeboten_am: string | null; annehmen_bis: string | null; einzel: boolean }
export interface PlanFeld {
  platz_id: number; wochentag: number; von: number; bis: number; status: string; name: string | null; wunsch: PlanWunsch | null; abo_bid: string | null;
  hinweis: string | null; warteliste: Warte[]; preis: number | null; einheiten: number; gesamt: number;
  /** gebuchtes Abo dieser Stunde (Abo-Nr., erster und letzter Termin) */
  abo: { bid: string; seit: string; bis: string } | null;
  /** Notiz der Abo-Buchung (Kommentar) */
  notiz: string | null;
  /** Inhaber hat angemahnte offene Rechnungen (Buchungssperre) */
  sperre: boolean;
  /** Feld „Abrechnung“ (nur Verein): null bei vereinsinterner Vormerkung */
  abrechnung: { einzel: boolean; sperre: string | null; ziel: { art: 'wunsch'; id: number } | { art: 'abo' | 'folge'; bid: string } } | null;
}
interface Verlauf { wann: string; wer: string; was: string }
const zeit = (iso: string) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
interface Plan { saison: (SaisonInfo & { start_am: string | null; gestartet_am: string | null }) | null; saisonen: SaisonInfo[]; unterjaehrig: boolean; plaetze: { id: number; name: string }[]; felder: PlanFeld[]; umsatzJahre: number }

const FARBE: Record<string, { klasse: string; text: string }> = {
  frei: { klasse: 'frei', text: 'frei' }, warte: { klasse: 'bewerbung', text: 'frei' }, offen: { klasse: 'offen', text: 'Bestätigung offen' },
  bestaetigt: { klasse: 'mein', text: 'bestätigt – freigeben' }, angenommen: { klasse: 'mein', text: 'angenommen – freigeben' }, angebot: { klasse: 'offen', text: 'Angebot offen' },
  abo: { klasse: 'mein', text: 'Abo' }, verein: { klasse: 'verein', text: 'vom Verein vorgemerkt' }, bisher: { klasse: 'bisher', text: 'Abo – Verlängerung offen' },
  reserviert: { klasse: 'reserviert', text: 'reserviert – bestätigen' },
  gesperrt: { klasse: 'gesperrt', text: '' },
};

export function AboSaisonplan({ onSerie }: { onSerie?: (v: FesteZeitVorgabe) => void }) {
  const [p, setP] = useState<Plan | null>(null);
  const [saisonId, setSaisonId] = useState<number | null>(null);
  const [platz, setPlatz] = useState<number | null>(null);
  const [wahl, setWahl] = useState<PlanFeld | null>(null);
  const [reservieren, setReservieren] = useState<{ feld: PlanFeld | null } | null>(null);
  const [anbieten, setAnbieten] = useState<{ w: Warte; grund: string; mail: boolean } | null>(null);
  const [entscheiden, setEntscheiden] = useState<{ ja: boolean; mail: boolean } | null>(null);
  /** Freigabe zurücknehmen: Abo stornieren und wieder reservieren bzw. löschen */
  const [zurueck, setZurueck] = useState<{ ziel: 'RESERVIERT' | 'LOESCHEN'; mail: boolean; grund: string } | null>(null);
  const [verlauf, setVerlauf] = useState<Verlauf[] | null>(null);
  const [termine, setTermine] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  // Verlauf der gewählten Stunde (Einträge der Abo-Saison und Abrechnung des Abos) – erst beim Öffnen laden
  const wahlSchluessel = wahl ? `${wahl.platz_id}-${wahl.wochentag}-${wahl.von}-${wahl.wunsch?.id ?? ''}-${wahl.status}` : '';
  useEffect(() => {
    setVerlauf(null); setEntscheiden(null); setZurueck(null);
    if (!wahl) return;
    const ids = [wahl.wunsch?.id, ...wahl.warteliste.map((x) => x.id)].filter((x): x is number => !!x);
    const bids = [wahl.abo?.bid, wahl.abrechnung && wahl.abrechnung.ziel.art !== 'wunsch' ? wahl.abrechnung.ziel.bid : undefined].filter((x): x is string => !!x);
    if (!ids.length && !bids.length) { setVerlauf([]); return; }
    api.get<{ verlauf: Verlauf[] }>(`${PB}/admin/aboplan/verlauf?ids=${ids.join(',')}&bids=${encodeURIComponent([...new Set(bids)].join(','))}`)
      .then((r) => setVerlauf(r.verlauf)).catch(() => setVerlauf([]));
  }, [wahlSchluessel]); // eslint-disable-line react-hooks/exhaustive-deps

  const laden = async (id = saisonId) => {
    try {
      const x = await api.get<Plan>(`${PB}/admin/aboplan${id ? `?saison=${id}` : ''}`);
      setP(x); setSaisonId(x.saison?.id ?? null); setPlatz((v) => v ?? x.plaetze[0]?.id ?? null);
      setWahl((w) => (w ? x.felder.find((f) => f.platz_id === w.platz_id && f.wochentag === w.wochentag && f.von === w.von) ?? null : null));
    } catch (e) { setFehler((e as Error).message); }
  };
  useEffect(() => { laden(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tun = async (fn: () => Promise<{ text?: string }>, danach?: () => void) => {
    setBusy(true); setFehler(null);
    try { const x = await fn(); toast(x.text ?? 'Gespeichert.', 8000); danach?.(); await laden(); }
    catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  };

  if (!p) return fehler ? <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const s = p.saison;
  if (!s) return <Section title="Saisonplan Halle" flush><Empty>Es ist keine Abo-Saison eröffnet – bitte unter „Saison &amp; Fristen“ die erste Saison eröffnen.</Empty></Section>;
  const felder = p.felder.filter((f) => f.platz_id === platz);
  const zaehl = (st: string[]) => p.felder.filter((f) => st.includes(f.status)).length;
  const bewerbungen = new Set(p.felder.flatMap((f) => f.warteliste.map((w) => w.id))).size;
  const ansicht = (f: PlanFeld): ZellAnsicht => {
    const a = FARBE[f.status] ?? FARBE.frei;
    if (f.status === 'gesperrt') return { klasse: a.klasse, titel: f.hinweis ?? 'Belegt', gesperrt: false };
    const zeilen = [f.name ? a.text : f.warteliste.length ? `${f.warteliste.length} Bewerber` : ''];
    return { klasse: a.klasse, titel: f.name ?? 'frei', zeilen: zeilen.filter(Boolean), anzahl: f.name ? f.warteliste.length : 0 };
  };
  const platzName = (id: number) => p.plaetze.find((x) => x.id === id)?.name ?? '';
  const w = wahl?.wunsch ?? null;
  const istFrei = !!wahl && ['frei', 'warte'].includes(wahl.status);

  return (
    <>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <Section title="Saisonplan Halle" flush actions={<>
        {p.plaetze.length > 1 && (
          <Select style={{ width: '10rem' }} onChange={(e) => { setPlatz(Number((e.detail.selectedOption as HTMLElement).dataset.id)); setWahl(null); }}>
            {p.plaetze.map((x) => <Option key={x.id} data-id={x.id} selected={x.id === platz}>{x.name}</Option>)}
          </Select>
        )}
        <Button icon="add-employee" onClick={() => setReservieren({ feld: null })}>Für Mitglied reservieren</Button>
      </>}>
        <div className="portal-abo__kopfzeile">
          <SaisonUmschalter saisonen={p.saisonen} id={s.id} onWahl={(id) => { setWahl(null); laden(id); }} />
          <Text className="portal-muted">
            Saison {s.name}: {dat(s.von)} bis {dat(s.bis)}
            {s.art === 'FOLGE' && !s.gestartet ? ` · Bestätigungsphase startet ${s.start_am ? `am ${dat(s.start_am)}` : 'von Hand'}` : ` · bestätigen bis ${dat(s.bestaetigen_bis)}, nachrücken ab ${dat(s.nachruecken_ab)}`}
          </Text>
        </div>
        <div className="portal-abo__kpis">
          <div className="portal-abo__kpi"><b>{zaehl(['abo', 'bestaetigt', 'angenommen'])}</b>{zaehl(['abo', 'bestaetigt', 'angenommen']) === 1 ? 'Stunde' : 'Stunden'} vergeben</div>
          <div className="portal-abo__kpi"><b>{zaehl(['offen', 'bisher'])}</b>{s.art === 'FOLGE' && !s.gestartet ? 'Verlängerung offen' : 'Bestätigung offen'}</div>
          <div className="portal-abo__kpi"><b>{zaehl(['bestaetigt', 'angenommen'])}</b>bereit zur Freigabe</div>
          <div className="portal-abo__kpi"><b>{zaehl(['angebot'])}</b>Angebote offen</div>
          <div className="portal-abo__kpi"><b>{zaehl(['verein'])}</b>vom Verein vorgemerkt</div>
          {zaehl(['reserviert']) > 0 && <div className="portal-abo__kpi"><b>{zaehl(['reserviert'])}</b>reserviert (ohne Frist)</div>}
          <div className="portal-abo__kpi"><b>{zaehl(['frei', 'warte'])}</b>Stunden frei · {bewerbungen} Bewerbung{bewerbungen === 1 ? '' : 'en'}</div>
        </div>
        <div className="portal-abo__legende">
          <span><i className="portal-abo__f--mein" />Abo / bestätigt</span><span><i className="portal-abo__f--bisher" />Abo – Verlängerung offen</span>
          <span><i className="portal-abo__f--offen" />Bestätigung/Angebot offen</span><span><i className="portal-abo__f--verein" />vom Verein vorgemerkt</span><span><i className="portal-abo__f--reserviert" />reserviert (ohne Frist)</span>
          <span><i className="portal-abo__f--bewerbung" />frei mit Bewerbern</span><span><i className="portal-abo__f--frei" />frei</span><span><i className="portal-abo__f--gesperrt" />Training/Sperre</span>
        </div>
        <AboRaster felder={felder} ansicht={ansicht} onWaehle={(f) => setWahl(f)}
                   gewaehlt={(f) => !!wahl && (wahl.wunsch && f.wunsch ? wahl.wunsch.id === f.wunsch.id : wahl.wochentag === f.wochentag && wahl.von === f.von)} />
        <Text className="portal-muted portal-small" style={{ display: 'block', padding: '0 0.75rem 0.75rem' }}>
          Klick auf eine Stunde zeigt Inhaber, Warteliste und alle Aktionen. Reihenfolge der Warteliste: {REIHENFOLGE}. Der Verein darf eingreifen – wer die Reihenfolge überspringt, gibt einen Grund an; er steht im Verlauf.
        </Text>
      </Section>

      {wahl && (
        <Dialog open headerText={`${WT_LANG[wahl.wochentag]} ${w ? `${hm(w.von)}–${hm(w.bis)}` : `${hm(wahl.von)}–${hm(wahl.bis)}`} Uhr · ${platzName(wahl.platz_id)} · Saison ${s.name}`}
                style={{ width: DIALOG_BREITE.L }} onClose={() => setWahl(null)}
                footer={<FussLeiste endContent={<Button onClick={() => setWahl(null)}>Schließen</Button>} />}>
          <div className="portal-abo__wahl">
            <div className="portal-abo__box portal-abo__box--stand">
              <span className="portal-abo__boxtitel">Stand</span>
              {wahl.status === 'gesperrt' ? <Text>Fest belegt ({wahl.hinweis}) – steht nicht für Abos zur Verfügung. Ändern: Reiter „Training &amp; Sperrzeiten“.</Text>
                : w ? (
                  <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <b>{wahl.name}</b>
                    <ObjectStatus state={['BESTAETIGT', 'ANGENOMMEN', 'RESERVIERT'].includes(w.status) ? 'Critical' : w.status === 'FREIGEGEBEN' ? 'Positive' : 'None'}>{STATUS[w.status] ?? w.status}</ObjectStatus>
                    {w.art === 'BESTAETIGUNG' && <span className="portal-muted">Abo des Vorjahres</span>}
                    {w.annehmen_bis && <span className="portal-muted">annehmen bis {dat(w.annehmen_bis)}</span>}
                    {w.verein_von && <span className="portal-muted">vom Verein ({w.verein_von})</span>}
                    {w.status === 'RESERVIERT' && <Text className="portal-muted portal-small" style={{ flexBasis: '100%' }}>Das Mitglied hat noch keine Nachricht bekommen. Mit „Bestätigen“ wird das Abo angelegt, mit „Ablehnen“ wird die Stunde wieder frei – beides auf Wunsch mit E-Mail.</Text>}
                  </span>
                ) : wahl.status === 'abo' ? <Text><b>{wahl.name}</b> – gebuchtes Abo dieser Saison.</Text>
                  : wahl.status === 'bisher' ? <Text><b>{wahl.name}</b> hat die Stunde im Abo der laufenden Saison und kann ab Beginn der Bestätigungsphase{s.start_am ? ` (${dat(s.start_am)})` : ''} verlängern.</Text>
                    : <Text>frei{wahl.preis ? (p.unterjaehrig ? ` – ${wahl.einheiten} Einheiten × ${eur(wahl.preis)} = ${eur(wahl.gesamt)} (Einzelpreis, Festbetrag in einer Rechnung)` : ` – Abo-Preis ${eur(wahl.gesamt)} für die ganze Saison (${wahl.einheiten} Termine)`) : ''}</Text>}
            </div>
            {w && (
              <span style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {['BESTAETIGT', 'ANGENOMMEN'].includes(w.status) && <Button design="Emphasized" disabled={busy} onClick={() => tun(() => api.post(`${PB}/admin/abowunsch/freigeben`, { id: w.id }))}>Freigeben – Abo anlegen</Button>}
                {w.status === 'RESERVIERT' && !entscheiden && <>
                  <Button design="Emphasized" icon="accept" disabled={busy} onClick={() => setEntscheiden({ ja: true, mail: true })}>Reservierung bestätigen …</Button>
                  <Button icon="decline" disabled={busy} onClick={() => setEntscheiden({ ja: false, mail: true })}>Reservierung ablehnen …</Button>
                </>}
                {w.status === 'FREIGEGEBEN' && !zurueck && <>
                  <Button icon="lateness" disabled={busy} tooltip="Abo stornieren und die Stunde wieder still reservieren – bestätigen oder ablehnen danach wie gewohnt"
                          onClick={() => setZurueck({ ziel: 'RESERVIERT', mail: false, grund: '' })}>Auf Reservierung umstellen …</Button>
                  <Button icon="delete" design="Transparent" disabled={busy} tooltip="Abo stornieren und den Eintrag löschen – die Stunde wird wieder frei"
                          onClick={() => setZurueck({ ziel: 'LOESCHEN', mail: false, grund: '' })}>Löschen …</Button>
                </>}
                {!['FREIGEGEBEN', 'UEBERNOMMEN', 'RESERVIERT'].includes(w.status) && (
                  <Button disabled={busy} tooltip="Aus dem Verfahren nehmen: Die Stunde wird frei bzw. die Warteliste rückt auf. Gebucht oder storniert wird nichts."
                          onClick={() => tun(() => api.post(`${PB}/admin/abowunsch/abweisen`, { id: w.id }))}>{w.status === 'VORGEMERKT' ? 'Vormerkung aufheben' : 'Ablehnen'}</Button>
                )}
              </span>
            )}
            {w && entscheiden && (
              <div className="portal-abo__box portal-abo__box--stand">
                <Text>{entscheiden.ja
                  ? `${wahl.name} bekommt die Stunde fest: Das Abo wird sofort angelegt (wie bei der Freigabe).`
                  : `Die Reservierung für ${wahl.name} wird aufgehoben, die Stunde ist wieder frei.`}</Text>
                <CheckBox text={`${wahl.name} per E-Mail informieren`} checked={entscheiden.mail} onChange={(e) => setEntscheiden({ ...entscheiden, mail: e.target.checked })} />
                <span style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <Button design={entscheiden.ja ? 'Emphasized' : 'Negative'} disabled={busy}
                          onClick={() => tun(() => api.post(`${PB}/admin/abowunsch/${w.id}/reservierung`, entscheiden), () => setEntscheiden(null))}>
                    {entscheiden.ja ? 'Bestätigen – Abo anlegen' : 'Ablehnen – Stunde freigeben'}
                  </Button>
                  <Button design="Transparent" disabled={busy} onClick={() => setEntscheiden(null)}>Abbrechen</Button>
                </span>
              </div>
            )}

            {w && zurueck && (
              <div className="portal-abo__box portal-abo__box--stand">
                <Text>{zurueck.ziel === 'RESERVIERT'
                  ? `Das Abo${wahl.abo ? ` ${wahl.abo.bid}` : ''} wird storniert, ${wahl.name} steht wieder als „reserviert (ohne Frist)“ in der Stunde. ${wahl.name} bekommt keine Nachricht.`
                  : `Das Abo${wahl.abo ? ` ${wahl.abo.bid}` : ''} wird storniert und der Eintrag gelöscht – die Stunde ist wieder frei, die Warteliste rückt auf.`}
                  {' '}Geht nur, solange kein Termin vergangen oder abgerechnet ist.</Text>
                <Label>Grund (freiwillig, steht an den stornierten Terminen)</Label>
                <Input value={zurueck.grund} maxlength={300} onInput={(e) => setZurueck({ ...zurueck, grund: e.target.value })} />
                {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
                {zurueck.ziel === 'LOESCHEN' && <CheckBox text={`${wahl.name} per E-Mail informieren`} checked={zurueck.mail} onChange={(e) => setZurueck({ ...zurueck, mail: e.target.checked })} />}
                <span style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <Button design={zurueck.ziel === 'RESERVIERT' ? 'Emphasized' : 'Negative'} disabled={busy}
                          onClick={() => tun(() => api.post(`${PB}/admin/abowunsch/${w.id}/zuruecknehmen`, { ziel: zurueck.ziel, mail: zurueck.mail, grund: zurueck.grund.trim() || null }), () => setZurueck(null))}>
                    {zurueck.ziel === 'RESERVIERT' ? 'Abo stornieren – wieder reservieren' : 'Abo stornieren – löschen'}
                  </Button>
                  <Button design="Transparent" disabled={busy} onClick={() => setZurueck(null)}>Abbrechen</Button>
                </span>
              </div>
            )}

            {(wahl.notiz || w?.grund) && (
              <div className="portal-abo__box portal-abo__box--kommentar">
                <span className="portal-abo__boxtitel">Kommentare</span>
                {wahl.notiz && <div><b>Notiz zum Abo</b><br /><q>{wahl.notiz}</q></div>}
                {w?.grund && <div><b>{w.status === 'VORGEMERKT' ? 'Grund der Vormerkung' : w.status === 'RESERVIERT' ? 'Grund der Reservierung' : 'Grund'}{w.verein_von ? ` (${w.verein_von})` : ''}</b><br /><q>{w.grund}</q></div>}
              </div>
            )}

            {(wahl.sperre || wahl.warteliste.some((x) => x.sperre)) && (
              <div className="portal-abo__box portal-abo__box--warnung">
                <Text>
                  ⚠ {[wahl.sperre ? wahl.name : null, ...wahl.warteliste.filter((x) => x.sperre).map((x) => `${x.name} (Warteliste)`)].filter(Boolean).join(', ')}
                  {' '}hat angemahnte offene Rechnungen (Buchungssperre). Bitte vor Freigabe oder Angebot klären.
                </Text>
              </div>
            )}

            {(wahl.abrechnung || wahl.abo) && (
              <span style={{ display: 'flex', gap: '1rem 2rem', flexWrap: 'wrap', alignItems: 'flex-start', marginTop: '0.25rem' }}>
                {wahl.abrechnung && (
                  <AbrechnungFeld einzel={wahl.abrechnung.einzel} sperre={wahl.abrechnung.sperre} disabled={busy}
                                  titel={wahl.abrechnung.ziel.art === 'folge' ? `Abrechnung der Verlängerung (Saison ${s.name})` : `Abrechnung in der Saison ${s.name}`}
                                  onWahl={(einzel) => { if (einzel !== wahl.abrechnung!.einzel) tun(() => api.put(`${PB}/admin/aboplan/abrechnung`, { ziel: wahl.abrechnung!.ziel, einzel })); }} />
                )}
                {wahl.abo && (
                  <span style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                    <Label>Abo</Label>
                    <Text>Nr. {wahl.abo.bid} · {dat(wahl.abo.seit)} bis {dat(wahl.abo.bis)}</Text>
                    <Button design="Transparent" icon="appointment-2" style={{ alignSelf: 'flex-start' }} onClick={() => setTermine(wahl.abo!.bid)}>Termine des Abos öffnen</Button>
                  </span>
                )}
              </span>
            )}

            <Label style={{ marginTop: '0.5rem' }}>Warteliste ({wahl.warteliste.length})</Label>
            {wahl.warteliste.length ? (
              <div className="portal-tabrahmen"><table className="portal-abo__liste">
                <thead><tr><th>Pos.</th><th>Bewerber</th><th>Mitglied</th><th>Hallenumsatz {p.umsatzJahre} J.</th><th>Beworben am</th><th>Wunschzeit</th><th /></tr></thead>
                <tbody>
                  {wahl.warteliste.map((x) => (
                    <tr key={x.id}>
                      <td>{x.position}</td><td>{x.name}{x.sperre && <span className="portal-abo__sperrmarke" title="Buchungssperre: angemahnte offene Rechnungen"> ⚠</span>}</td><td>{x.mitglied ? 'ja' : 'nein'}</td><td>{eur(x.umsatz)}</td><td>{dat(x.angelegt)}</td><td>{x.text}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {istFrei && <Button design="Transparent" disabled={busy} onClick={() => setAnbieten({ w: x, grund: '', mail: true })}>Anbieten</Button>}
                        <Button design="Transparent" disabled={busy} onClick={() => tun(() => api.post(`${PB}/admin/abowunsch/abweisen`, { id: x.id }))}>Ablehnen</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            ) : <Text className="portal-muted">Niemand wartet auf diese Stunde.</Text>}

            {istFrei && (
              <>
                <Label style={{ marginTop: '0.5rem' }}>Aktionen</Label>
                <span style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {wahl.warteliste[0] && <Button design="Emphasized" disabled={busy} onClick={() => setAnbieten({ w: wahl.warteliste[0], grund: '', mail: true })}>Ersten der Warteliste anbieten ({wahl.warteliste[0].name})</Button>}
                  <Button icon="add-employee" disabled={busy} onClick={() => setReservieren({ feld: wahl })}>Für Mitglied reservieren …</Button>
                  {onSerie && (
                    <Button icon="repost" design="Transparent" tooltip="Abo sofort buchen („Feste Zeit anlegen“, vorbelegt) – ohne Abo-Saison, ohne Warteliste"
                            onClick={() => { onSerie({ was: 'MITGLIED', plaetze: [wahl.platz_id], ab: s.von > heute() ? s.von : undefined, von: hm(wahl.von), bis: hm(wahl.bis), rhythmus: 'WOECHENTLICH' }); setWahl(null); }}>
                      Abo sofort anlegen
                    </Button>
                  )}
                </span>
              </>
            )}

            <Label style={{ marginTop: '0.5rem' }}>Verlauf</Label>
            {verlauf === null ? <BusyIndicator active size="S" />
              : verlauf.length ? (
                <div className="portal-tabrahmen"><table className="portal-abo__liste">
                  <thead><tr><th>Wann</th><th>Wer</th><th>Was</th></tr></thead>
                  <tbody>{verlauf.map((v, i) => <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{zeit(v.wann)}</td><td>{v.wer}</td><td>{v.was}</td></tr>)}</tbody>
                </table></div>
              ) : <Text className="portal-muted">Noch keine Änderungen zu dieser Stunde.</Text>}
          </div>
        </Dialog>
      )}

      {termine && <AboTermineDialog bid={termine} onClose={() => setTermine(null)} onGeaendert={() => laden()} />}

      {anbieten && (
        <Dialog open headerText={`Anbieten: ${anbieten.w.name}`} style={{ width: DIALOG_BREITE.S }} onClose={() => setAnbieten(null)}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy || (anbieten.w.position > 1 && !anbieten.grund.trim())}
                          onClick={() => tun(() => api.post(`${PB}/admin/abowunsch/anbieten`, { id: anbieten.w.id, grund: anbieten.grund.trim() || null, mail: anbieten.mail }), () => setAnbieten(null))}>Anbieten</Button>
                  <Button design="Transparent" onClick={() => setAnbieten(null)}>Abbrechen</Button>
                </>} />}>
          <div className="portal-abo__wahl">
            <Text>{anbieten.w.text} wird {anbieten.w.name} als Abo der Saison {s.name} angeboten – annehmen innerhalb von {s.annahme_tage} Tagen, danach Freigabe.</Text>
            {anbieten.w.position > 1 && <MessageStrip design="Critical" hideCloseButton>Vor {anbieten.w.name} stehen {anbieten.w.position - 1} auf der Warteliste – du überspringst die Reihenfolge. Bitte einen Grund angeben; er steht im Verlauf.</MessageStrip>}
            <Label>Grund{anbieten.w.position > 1 ? ' (Pflicht)' : ' (freiwillig)'}</Label>
            <Input value={anbieten.grund} maxlength={300} onInput={(e) => setAnbieten({ ...anbieten, grund: e.target.value })} />
            <CheckBox text="Per E-Mail informieren" checked={anbieten.mail} onChange={(e) => setAnbieten({ ...anbieten, mail: e.target.checked })} />
          </div>
        </Dialog>
      )}

      {reservieren && <ReservierenDialog saison={s} plaetze={p.plaetze} feld={reservieren.feld ?? undefined} onClose={() => setReservieren(null)}
                                         onFertig={() => { setReservieren(null); setWahl(null); laden(); }} />}
    </>
  );
}

interface Mitglied { adrnr: string; name: string }
/** Für ein Mitglied reservieren / vereinsintern vormerken – bleibt im Ablauf der Abo-Saison (Angebot → Freigabe → Abo) */
export function ReservierenDialog({ saison, plaetze, feld, onClose, onFertig }: {
  saison: SaisonInfo; plaetze: { id: number; name: string }[]; feld?: PlanFeld; onClose: () => void; onFertig: () => void;
}) {
  const [mitglieder, setMitglieder] = useState<Mitglied[]>([]);
  const [f, setF] = useState({
    platz_id: feld?.platz_id ?? plaetze[0]?.id ?? 0, wochentag: feld?.wochentag ?? 1, von: feld ? hm(feld.von) : '18:00', bis: feld ? hm(feld.bis) : '19:00',
    art: 'ANGEBOT' as 'ANGEBOT' | 'ZUSAGE' | 'RESERVIEREN' | 'VORMERKEN', adrnr: '', bezeichnung: '', grund: '', mail: true, einzel: false,
  });
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => { api.get<{ mitglieder: Mitglied[] }>(`${PB}/admin/benutzer`).then((r) => setMitglieder(r.mitglieder)).catch((e) => setFehler(e.message)); }, []);
  const wartende = feld?.warteliste.length ?? 0;
  const stunden = Array.from({ length: 17 }, (_, i) => hm((7 + i) * 60));
  const ok = (f.art === 'VORMERKEN' ? !!f.bezeichnung.trim() : !!f.adrnr) && f.bis > f.von;
  async function speichern() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${PB}/admin/abowunsch/reservieren`, { ...f, einzel: saison.art === 'FOLGE' && f.art !== 'VORMERKEN' && f.einzel, saison_id: saison.id, adrnr: f.adrnr || null, bezeichnung: f.bezeichnung || null, grund: f.grund.trim() || null });
      toast(r.text, 8000); onFertig();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const art = (k: typeof f.art, titel: string, text: string) => (
    <label className={f.art === k ? 'an' : ''}><input type="radio" name="res-art" checked={f.art === k} onChange={() => setF({ ...f, art: k })} />
      <span><b>{titel}</b><br /><span className="portal-muted">{text}</span></span></label>
  );
  return (
    <Dialog open headerText={`Für Mitglied reservieren · Saison ${saison.name}`} style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || !ok} onClick={speichern}>{f.art === 'VORMERKEN' ? 'Vormerken' : f.art === 'ANGEBOT' ? 'Reservieren und anbieten' : f.art === 'RESERVIEREN' ? 'Reservieren' : 'Fest zusagen'}</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-abo__wahl">
        {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
        <span style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          {plaetze.length > 1 && (
            <span style={{ display: 'inline-flex', flexDirection: 'column' }}><Label>Platz</Label>
              <Select style={{ width: '9rem' }} onChange={(e) => setF({ ...f, platz_id: Number((e.detail.selectedOption as HTMLElement).dataset.id) })}>
                {plaetze.map((x) => <Option key={x.id} data-id={x.id} selected={x.id === f.platz_id}>{x.name}</Option>)}
              </Select></span>
          )}
          <span style={{ display: 'inline-flex', flexDirection: 'column' }}><Label>Wochentag</Label>
            <Select style={{ width: '9rem' }} onChange={(e) => setF({ ...f, wochentag: Number((e.detail.selectedOption as HTMLElement).dataset.t) })}>
              {[1, 2, 3, 4, 5, 6, 7].map((t) => <Option key={t} data-t={t} selected={t === f.wochentag}>{WT_LANG[t]}</Option>)}
            </Select></span>
          <span style={{ display: 'inline-flex', flexDirection: 'column' }}><Label>von</Label>
            <Select style={{ width: '6.5rem' }} onChange={(e) => setF({ ...f, von: String((e.detail.selectedOption as HTMLElement).dataset.z) })}>
              {stunden.slice(0, -1).map((z) => <Option key={z} data-z={z} selected={z === f.von}>{z}</Option>)}
            </Select></span>
          <span style={{ display: 'inline-flex', flexDirection: 'column' }}><Label>bis</Label>
            <Select style={{ width: '6.5rem' }} onChange={(e) => setF({ ...f, bis: String((e.detail.selectedOption as HTMLElement).dataset.z) })}>
              {stunden.filter((z) => z > f.von).map((z) => <Option key={z} data-z={z} selected={z === f.bis}>{z}</Option>)}
            </Select></span>
        </span>
        <Label>Art der Reservierung</Label>
        {art('ANGEBOT', 'Angebot – das Mitglied nimmt selbst an', `E-Mail mit Link; annehmen innerhalb von ${saison.annahme_tage} Tagen, sonst wird die Stunde wieder frei. Danach Freigabe.`)}
        {art('ZUSAGE', 'Fest zusagen', 'Gilt als angenommen (z. B. Telefonzusage, Mitglied ohne Portal); das Abo entsteht mit der Freigabe.')}
        {art('RESERVIEREN', 'Reservieren (ohne Frist, ohne Nachricht)', 'Wie ein Angebot, aber ohne Ablauf und ohne E-Mail. Später im Saisonplan bestätigen (Abo wird angelegt) oder ablehnen – dann geht eine E-Mail raus.')}
        {art('VORMERKEN', 'Nur vormerken (vereinsintern)', 'Ohne Person und ohne Rechnung, z. B. Medenspiele – die Stunde ist für Bewerbungen gesperrt.')}
        {f.art === 'VORMERKEN'
          ? <><Label>Bezeichnung</Label><Input value={f.bezeichnung} maxlength={60} placeholder="z. B. Medenspiele Herren 40" onInput={(e) => setF({ ...f, bezeichnung: e.target.value })} /></>
          : <><Label>Mitglied</Label>
              <AuswahlBox wert={f.adrnr} placeholder="Mitglied suchen" max={50} style={{ width: '100%' }}
                          eintraege={mitglieder.map((m) => ({ key: m.adrnr, text: m.name, zusatz: m.adrnr }))} onWaehle={(k) => setF({ ...f, adrnr: k ?? '' })} /></>}
        {wartende > 0 && <MessageStrip design="Critical" hideCloseButton>Auf diese Stunde warten {wartende} Bewerber ({feld!.warteliste.map((x) => x.name).join(', ')}). Du überspringst die Warteliste – bitte einen Grund angeben; er steht im Verlauf.</MessageStrip>}
        <Label>Grund{wartende > 0 ? ' (Pflicht, weil die Warteliste übersprungen wird)' : ' (freiwillig)'}</Label>
        <Input value={f.grund} maxlength={300} style={{ width: '100%' }} placeholder="z. B. Vorstandsbeschluss vom …" onInput={(e) => setF({ ...f, grund: e.target.value })} />
        {saison.art === 'FOLGE' && f.art !== 'VORMERKEN' && <AbrechnungFeld einzel={f.einzel} onWahl={(einzel) => setF({ ...f, einzel })} />}
        {!['VORMERKEN', 'RESERVIEREN'].includes(f.art) && <CheckBox text="Mitglied per E-Mail informieren" checked={f.mail} onChange={(e) => setF({ ...f, mail: e.target.checked })} />}
        <Text className="portal-muted portal-small">
          {saison.art === 'LAUFEND' ? 'Laufende Saison: berechnet werden die verbleibenden Termine bis zum Saisonende zum Einzelpreis – fester Betrag, eine Rechnung, keine Einzelabrechnung.' : 'Folgesaison: ganze Saison zum Abo-Preis.'}
        </Text>
      </div>
    </Dialog>
  );
}
