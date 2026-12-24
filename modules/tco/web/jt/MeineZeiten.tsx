import { useEffect, useState } from 'react';
import { istKlein } from '@core/geraet';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Icon, Input, Label, Link, MessageStrip, ObjectStatus, Text, TextArea, ToggleButton,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { PdfDialog } from '@core/components/PdfDialog';
import { toast } from '@core/toast';
import { TCO, dat, eur } from '../util';
import './meine.css';
import { zahlLesen } from '@core/zahlen';
import { FREI_STATE, freiAbschnitte, freiGruppe, type Trainingsfrei } from '../trainingsplan/frei';
import { whatsappOeffnen } from '@core/whatsapp';

/**
 * „Meine Trainingszeiten“ – Rückmeldung der Trainingszeiten durch den Trainer selbst, fürs Handy.
 * Der Server ermittelt den Trainer aus dem angemeldeten Benutzer; fremde Zeiten sind nicht erreichbar.
 * Erfassung wie in „Abrechnung Jugendtraining“: Datum, Trainingsart (Jugendtraining, Schnuppertraining, …), Dauer.
 * Trainingsfreie Tage kommen aus dem Trainingsplan (Ferien, Feiertage, freie Wochenenden, Sondertermine „kein Training“)
 * und sind im Kalender, in der Liste und bei der Erfassung als „trainingsfrei“ gekennzeichnet.
 */
const MZ = `${TCO}/jt/meine`;
type State = 'None' | 'Information' | 'Critical' | 'Positive' | 'Negative';

interface Zeit { adrnr: string; datum: string; trainingsart: string; anzahl: number; satz: number; betrag: number }
interface Monat {
  monat: string; titel: string; von: string; bis: string; arten: string[];
  /** trainingsfreie Tage laut Trainingsplan */
  frei: Trainingsfrei[];
  trainer: { name: string; satz: number | null }; zeiten: Zeit[]; stunden: number; betrag: number;
  status: { text: string; state: State }; nachweis: { belegnr: string | null; erstellt_am: string | null; bezahlt_am: string | null } | null; gesperrt: boolean;
  /** Freigabe durch den Trainer (Monatsabschluss) */
  freigabe: { am: string; von: string | null; oeffnung_angefragt_am: string | null; oeffnung_grund: string | null } | null;
  /** laufender Monat – Einreichen vor Monatsende */
  vorzeitig: boolean;
  /** true = Monat kann freigegeben werden, sonst der Grund */
  freigebbar: true | string;
  /** Schnuppertraining (#21): null = keine Berechtigung; edit = Teilnehmer je Einheit eintragen */
  schnupper: { edit: boolean } | null;
  /** Jahreserklärung zur Übungsleiter-/Ehrenamtspauschale (null = andere Vergütungsart); text nur, solange sie fehlt */
  erklaerung: { jahr: number; am: string | null; weg: 'SELBST' | 'PAPIER' | null; text: string | null } | null;
}
/** Kind im Schnuppertraining mit Anzahl der Tage, an denen es geschnuppert hat (alle Trainer) */
interface Schnupperer {
  adrnr: string; nummer: string; name: string; alter: number | null; stufe_txt: string; gespielt: boolean; status: string; status_txt: string;
  einheiten: number; letzte: string | null; termine: string; erziehungsberechtigt: string | null; mitteilung: string | null; trainer: string | null;
  email: string; mobil: string; whatsapp: string;
}
/** tage: eigene Einheiten des Monats, Datum → Adressnummern der Kinder */
interface Schnupper { teilnehmer: Schnupperer[]; tage: Record<string, string[]>; kostenlos: number; edit: boolean }
const SCHNUPPER = 'Schnuppertraining';
const STATUS_STATE: Record<string, State> = { NEU: 'Critical', KONTAKTIERT: 'Information', TERMIN: 'Information', ABSOLVIERT: 'Positive', MITGLIED: 'Positive', ABGESAGT: 'Negative' };
interface Nachweis { monat: string; titel: string; belegnr: string | null; erstellt_am: string | null; bezahlt_am: string | null; stunden: number; betrag: number; freigegeben_am: string | null }
interface Erfassung {
  datum: string; trainingsart: string; anzahl: string; altArt: string | null;
  /** Kinder der Schnuppertraining-Einheit; undefined = wie gespeichert */
  teilnehmer?: string[];
}

const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const WT_LANG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
/** Schnellwahl der Dauer – bis zu ganztägigen Einsätzen (z. B. Camp, Turnierbetreuung) */
const DAUERN = [1, 1.5, 2, 3, 4, 5, 6, 8];
const zahl = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 });
const isoHeute = () => new Date().toLocaleDateString('sv-SE');
const wtIdx = (iso: string) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;
const aktMonat = () => isoHeute().slice(0, 7).replace('-', '');
function monatVerschieben(m: string, n: number) {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(4, 6)) - 1 + n, 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Auf dem Handy PDFs im neuen Tab öffnen (eingebettete PDFs zeigen mobile Browser oft nicht an) */
async function pdfOeffnen(url: string, onError: (t: string) => void) {
  const w = window.open('', '_blank');
  try {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(JSON.parse((await r.text()) || '{}').message ?? `Fehler ${r.status}`);
    const blobUrl = URL.createObjectURL(await r.blob());
    if (w) w.location.href = blobUrl; else window.location.href = blobUrl;
  } catch (e) {
    w?.close();
    onError((e as Error).message);
  }
}

export function MeineZeiten() {
  const [monat, setMonat] = useState(aktMonat);
  const [m, setM] = useState<Monat | null>(null);
  const [archiv, setArchiv] = useState<Nachweis[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kein, setKein] = useState<string | null>(null);
  const [form, setForm] = useState<Erfassung | null>(null);
  const [tage, setTage] = useState(false);
  const [pdf, setPdf] = useState<{ url: string; titel: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [freigabe, setFreigabe] = useState(false);
  const [oeffnung, setOeffnung] = useState<string | null>(null);
  const [weg, setWeg] = useState<Zeit | null>(null);

  const [sch, setSch] = useState<Schnupper | null>(null);
  const schnupperLaden = (mon = monat) => api.get<Schnupper>(`${MZ}/schnupper?monat=${mon}`).then(setSch).catch(() => setSch(null));
  const laden = (mon = monat) => api.get<Monat>(`${MZ}/monat?monat=${mon}`)
    .then((r) => { setM(r); setKein(null); if (r.schnupper) schnupperLaden(mon); else setSch(null); })
    .catch((e) => { if ((e as { status?: number }).status === 403) setKein(e.message); else setError(e.message); });
  useEffect(() => { setM(null); setSch(null); laden(monat); }, [monat]); // eslint-disable-line react-hooks/exhaustive-deps
  const archivLaden = () => api.get<Nachweis[]>(`${MZ}/nachweise`).then(setArchiv).catch(() => setArchiv([]));
  useEffect(() => { archivLaden(); }, []);

  const frei = new Map<string, Trainingsfrei>((m?.frei ?? []).map((f) => [f.datum, f]));
  const offen = (m?.zeiten ?? []).filter((z) => !z.anzahl).length;

  async function aktion(fn: () => Promise<unknown>, meldung?: string) {
    setBusy(true); setError(null);
    try { await fn(); if (meldung) toast(meldung); await laden(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }

  const bearbeiten = (z: Zeit) => !m?.gesperrt && setForm({ datum: z.datum, trainingsart: z.trainingsart, anzahl: z.anzahl ? String(z.anzahl).replace('.', ',') : '', altArt: z.trainingsart });

  const pdfZeigen = (url: string, titel: string) => (istKlein() ? pdfOeffnen(url, setError) : setPdf({ url, titel }));

  if (kein) {
    return (
      <AppPage title="Meine Trainingszeiten">
        <div className="portal-mz"><MessageStrip design="Critical" hideCloseButton>{kein}</MessageStrip></div>
      </AppPage>
    );
  }

  return (
    <AppPage title="Meine Trainingszeiten" subtitle={m ? `${m.trainer.name}${m.trainer.satz ? ` · ${eur(m.trainer.satz)} je Stunde` : ''}` : undefined}>
      <div className="portal-mz">
        <div className="portal-mz__monat">
          <Button icon="navigation-left-arrow" design="Transparent" tooltip="Vormonat" onClick={() => setMonat(monatVerschieben(monat, -1))} />
          <div>
            <div className="portal-mz__monat-titel">{m?.titel ?? '…'}</div>
            {monat !== aktMonat() && <Button design="Transparent" onClick={() => setMonat(aktMonat())}>Zum aktuellen Monat</Button>}
          </div>
          <Button icon="navigation-right-arrow" design="Transparent" tooltip="Folgemonat" onClick={() => setMonat(monatVerschieben(monat, 1))} />
        </div>

        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
        {!m && !error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}

        {m?.erklaerung && !m.erklaerung.am && m.erklaerung.text && (
          <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
            <b>{`Jahreserklärung ${m.erklaerung.jahr}`}</b><br />{m.erklaerung.text}
            <div style={{ marginTop: '0.5rem' }}>
              <Button design="Emphasized" icon="accept" disabled={busy}
                      onClick={() => aktion(() => api.post(`${MZ}/erklaerung`, {}), 'Jahreserklärung gespeichert')}>Bestätigen</Button>
            </div>
          </MessageStrip>
        )}

        {m && (
          <BusyIndicator active={busy} delay={300} style={{ display: 'block', width: '100%' }}>
            <div className="portal-busy-inhalt">
              {/* Kennzahlen */}
              <div className="portal-mz__kpis">
                <div className="portal-mz__kpi"><span className="portal-mz__kpi-label">Stunden</span><span className="portal-mz__kpi-wert">{zahl(m.stunden)}</span></div>
                <div className="portal-mz__kpi"><span className="portal-mz__kpi-label">Einsätze</span><span className="portal-mz__kpi-wert">{m.zeiten.length}</span></div>
                <div className="portal-mz__kpi"><span className="portal-mz__kpi-label">Betrag</span><span className="portal-mz__kpi-wert">{eur(m.betrag)}</span></div>
                <div className="portal-mz__status">
                  <ObjectStatus state={m.status.state} inverted={m.status.state !== 'None'}>{m.status.text}</ObjectStatus>
                  {offen > 0 && <ObjectStatus state="Critical">{offen} ohne Dauer</ObjectStatus>}
                </div>
              </div>

              <MonatsKalender m={m} frei={frei} onTag={(d) => {
                if (m.gesperrt) return;
                const vorhanden = m.zeiten.filter((z) => z.datum === d);
                if (vorhanden.length === 1) bearbeiten(vorhanden[0]);
                else setForm({ datum: d, trainingsart: vorhanden.length ? m.arten.find((a) => !vorhanden.some((z) => z.trainingsart === a)) ?? 'Jugendtraining' : 'Jugendtraining', anzahl: '', altArt: null });
              }} />

              {m.gesperrt && (
                <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
                  {m.freigabe && !m.nachweis?.bezahlt_am
                    ? m.freigabe.oeffnung_angefragt_am
                      ? `Freigegeben am ${dat(m.freigabe.am.slice(0, 10))} – deine Anfrage auf Öffnung vom ${dat(m.freigabe.oeffnung_angefragt_am.slice(0, 10))} liegt beim Kassenwart.`
                      : `Du hast diesen Monat am ${dat(m.freigabe.am.slice(0, 10))} freigegeben. Öffnen kann ihn nur noch der Kassenwart.`
                    : 'Dieser Monat ist abgerechnet und bezahlt. Änderungen bitte über den Kassenwart.'}
                </MessageStrip>
              )}

              {!m.gesperrt && (
                <div className="portal-mz__aktionen portal-mz__aktionen--eins">
                  <Text className="portal-muted portal-small">Zeiten erfassen: oben im Kalender auf den Tag tippen.</Text>
                  <Button icon="appointment-2" onClick={() => setTage(true)}>Trainingstage anlegen</Button>
                </div>
              )}

              <Section title="Trainingszeiten" count={m.zeiten.length} flush>
                {m.zeiten.length ? (
                  <div className="portal-mz__liste">
                    {m.zeiten.map((z) => {
                      const f = frei.get(z.datum);
                      return (
                        <div key={`${z.datum}|${z.trainingsart}`} className="portal-mz__zeile">
                        <button type="button" onClick={() => bearbeiten(z)}
                                className={`portal-mz__eintrag${z.anzahl ? '' : ' portal-mz__eintrag--offen'}${m.gesperrt ? ' portal-mz__eintrag--gesperrt' : ''}`}>
                          <div className="portal-mz__tag">
                            <span className="portal-mz__tag-nr">{Number(z.datum.slice(8, 10))}</span>
                            <span className="portal-mz__tag-wt">{WT[wtIdx(z.datum)]}</span>
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div className="portal-mz__art">{z.trainingsart}</div>
                            <div className="portal-mz__info">
                              <span>{dat(z.datum)}</span>
                              {z.trainingsart === SCHNUPPER && sch && (
                                <span>{(sch.tage[z.datum] ?? []).map((a) => sch.teilnehmer.find((x) => x.adrnr === a)?.name ?? a).join(', ') || 'keine Kinder eingetragen'}</span>
                              )}
                              {f && <ObjectStatus state={FREI_STATE[freiGruppe(f.art)]}>Trainingsfrei: {f.text}</ObjectStatus>}
                            </div>
                          </div>
                          <div className="portal-mz__dauer">
                            {z.anzahl
                              ? <><div className="portal-mz__dauer-std">{zahl(z.anzahl)} Std.</div><div className="portal-mz__dauer-eur">{eur(z.betrag)}</div></>
                              : <ObjectStatus state="Critical">Dauer fehlt</ObjectStatus>}
                          </div>
                        </button>
                        {!m.gesperrt && (
                          <Button icon="delete" design="Transparent" className="portal-mz__weg" disabled={busy}
                                  accessibleName={`${z.trainingsart} am ${dat(z.datum)} löschen`} tooltip="Löschen" onClick={() => setWeg(z)} />
                        )}
                        </div>
                      );
                    })}
                  </div>
                ) : <Empty>Für {m.titel} sind noch keine Zeiten erfasst.</Empty>}
              </Section>

              {m.schnupper && <SchnupperUebersicht sch={sch} />}

              <Section title="Zeitnachweis" actions={undefined}>
                <div className="portal-row" style={{ justifyContent: 'space-between' }}>
                  <Text>
                    {m.nachweis
                      ? <>Abgelegt{m.nachweis.erstellt_am ? ` am ${dat(m.nachweis.erstellt_am)}` : ''}{m.nachweis.bezahlt_am ? `, bezahlt am ${dat(m.nachweis.bezahlt_am)}` : ''}{m.nachweis.belegnr ? ` · ${m.nachweis.belegnr}` : ''}</>
                      : 'Noch nicht abgelegt – nach Monatsende gibst du den Nachweis hier frei.'}
                  </Text>
                  {m.freigabe && (
                    <ObjectStatus state={m.nachweis?.bezahlt_am ? 'Positive' : 'Information'} inverted icon={<Icon name="approvals" />}>
                      Freigegeben {dat(m.freigabe.am.slice(0, 10))}
                    </ObjectStatus>
                  )}
                </div>
                {!m.freigabe && !m.gesperrt && m.freigebbar !== true && m.stunden > 0 && (
                  <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>{m.freigebbar}</Text>
                )}
                <div className="portal-mz__aktionen" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                  {!m.freigabe && !m.gesperrt && (
                    <Button design="Emphasized" icon="approvals" disabled={m.freigebbar !== true || busy} onClick={() => setFreigabe(true)}>
                      {m.vorzeitig ? 'Vorzeitig einreichen' : 'Monat freigeben'}
                    </Button>
                  )}
                  {m.freigabe && !m.nachweis?.bezahlt_am && !m.freigabe.oeffnung_angefragt_am && (
                    <Button icon="unlocked" disabled={busy} onClick={() => setOeffnung('')}>Öffnung anfragen</Button>
                  )}
                  <Button icon="show" disabled={!m.stunden} onClick={() => pdfZeigen(`${MZ}/nachweis/pdf?monat=${m.monat}`, `Zeitnachweis ${m.titel} (aktueller Stand)`)}>Voransicht</Button>
                  <Button icon="pdf-attachment" disabled={!m.nachweis} onClick={() => pdfZeigen(`${MZ}/nachweis/dokument?monat=${m.monat}`, `Zeitnachweis ${m.titel}`)}>Abgelegter Nachweis</Button>
                </div>
              </Section>

              <Section title="Meine Zeitnachweise" count={archiv?.length ?? 0} flush>
                {archiv?.length ? (
                  <div className="portal-mz__liste">
                    {archiv.map((a) => (
                      <button key={a.monat} type="button" className="portal-mz__eintrag" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}
                              onClick={() => pdfZeigen(`${MZ}/nachweis/dokument?monat=${a.monat}`, `Zeitnachweis ${a.titel}`)}>
                        <div style={{ minWidth: 0 }}>
                          <div className="portal-mz__art">{a.titel}</div>
                          <div className="portal-mz__info">
                            <span>{zahl(a.stunden)} Std. · {eur(a.betrag)}</span>
                            {a.bezahlt_am ? <ObjectStatus state="Positive">bezahlt {dat(a.bezahlt_am)}</ObjectStatus>
                              : a.freigegeben_am ? <ObjectStatus state="Information">freigegeben {dat(a.freigegeben_am)}</ObjectStatus>
                                : <ObjectStatus state="Critical">offen</ObjectStatus>}
                          </div>
                        </div>
                        <Icon name="pdf-attachment" style={{ color: 'var(--sapContent_IconColor)' }} />
                      </button>
                    ))}
                  </div>
                ) : <Empty>{archiv ? 'Noch keine abgelegten Zeitnachweise.' : 'Wird geladen …'}</Empty>}
              </Section>
            </div>
          </BusyIndicator>
        )}
      </div>

      {form && m && (
        <ErfassungDialog m={m} f={form} setF={setForm} busy={busy} sch={sch} onClose={() => setForm(null)}
                         onSpeichern={async (anzahl) => {
                           // Schnuppertraining: Kinder der Einheit mitsenden (nur mit Berechtigung)
                           const teilnehmer = form.trainingsart === SCHNUPPER && sch?.edit ? form.teilnehmer ?? sch.tage[form.datum] ?? [] : undefined;
                           if (await aktion(() => api.post(`${MZ}/zeiten`, { datum: form.datum, trainingsart: form.trainingsart, anzahl, altArt: form.altArt, teilnehmer }), 'Gespeichert.')) setForm(null);
                         }}
                         onLoeschen={async () => {
                           if (form.altArt && await aktion(() => api.post(`${MZ}/zeiten/loeschen`, { datum: form.datum, trainingsart: form.altArt }), 'Gelöscht.')) setForm(null);
                         }} />
      )}
      {tage && m && <TageDialog m={m} busy={busy} onClose={() => setTage(false)}
                                onAnlegen={async (wochentage, trainingsart) => {
                                  let text = '';
                                  if (await aktion(async () => { text = (await api.post<{ text: string }>(`${MZ}/generieren`, { monat: m.monat, wochentage, trainingsart })).text; })) {
                                    toast(text); setTage(false);
                                  }
                                }} />}
      {freigabe && m && createPortal(
        <Dialog open headerText={`${m.titel} freigeben`} onClose={() => setFreigabe(false)}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" icon="approvals" disabled={busy}
                          onClick={async () => {
                            let text = '';
                            const ok = await aktion(async () => {
                              const r = await api.post<{ text: string; warnungen: string[] }>(`${MZ}/freigeben`, { monat: m.monat });
                              text = r.text;
                            });
                            setFreigabe(false);
                            if (ok) { toast(text, 6000); archivLaden(); }
                          }}>{m.vorzeitig ? 'Vorzeitig einreichen' : 'Freigeben'}</Button>
                  <Button onClick={() => setFreigabe(false)}>Abbrechen</Button>
                </>} />}>
          <div className="portal-mz__form" style={{ maxWidth: '26rem' }}>
            <Text>
              Mit der Freigabe bestätigst du {zahl(m.stunden)} Stunden ({eur(m.betrag)}) für {m.titel}. Der Zeitnachweis wird abgelegt und
              an die Jugendleitung zur Zahlung weitergegeben.
            </Text>
            <MessageStrip design="Critical" hideCloseButton>
              {m.vorzeitig ? `Du reichst vor Monatsende ein. Trainingszeiten, die im ${m.titel} noch dazukommen, kannst du danach nicht mehr selbst erfassen. ` : ''}
              Danach kann der Monat nur noch durch den Kassenwart geöffnet werden.
            </MessageStrip>
            <Text className="portal-muted portal-small">Nach der Zahlung erhältst du hier den Nachweis mit Zahlvermerk als neue Fassung.</Text>
          </div>
        </Dialog>,
        document.body,
      )}
      {weg && createPortal(
        <Dialog open headerText="Zeit löschen" onClose={() => setWeg(null)}
                footer={<FussLeiste endContent={<>
                  <Button design="Negative" icon="delete" disabled={busy} onClick={async () => {
                    const z = weg;
                    setWeg(null);
                    await aktion(() => api.post(`${MZ}/zeiten/loeschen`, { datum: z.datum, trainingsart: z.trainingsart }), 'Gelöscht.');
                  }}>Löschen</Button>
                  <Button onClick={() => setWeg(null)}>Abbrechen</Button>
                </>} />}>
          <Text>{weg.trainingsart} am {dat(weg.datum)}{weg.anzahl ? ` (${zahl(weg.anzahl)} Std.)` : ''} löschen?</Text>
        </Dialog>,
        document.body,
      )}
      {oeffnung !== null && m && createPortal(
        <Dialog open headerText={`Öffnung von ${m.titel} anfragen`} onClose={() => setOeffnung(null)}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" icon="paper-plane" disabled={busy} onClick={async () => {
                    let text = '';
                    const ok = await aktion(async () => { text = (await api.post<{ text: string }>(`${MZ}/oeffnung`, { monat: m.monat, grund: oeffnung })).text; });
                    setOeffnung(null);
                    if (ok) toast(text, 6000);
                  }}>Anfrage senden</Button>
                  <Button onClick={() => setOeffnung(null)}>Abbrechen</Button>
                </>} />}>
          <div className="portal-mz__form" style={{ maxWidth: '26rem' }}>
            <Text>Der Kassenwart bekommt deine Anfrage im Arbeitsvorrat. Öffnet er den Monat, kannst du wieder Zeiten ändern und neu einreichen.</Text>
            <div className="portal-mz__feld">
              <Label>Was möchtest du ändern? (optional)</Label>
              <TextArea rows={3} value={oeffnung} maxlength={300} onInput={(e) => setOeffnung(e.target.value)} placeholder="z. B. Turnierbetreuung am 28. nachtragen" />
            </div>
          </div>
        </Dialog>,
        document.body,
      )}
      {pdf && <PdfDialog url={pdf.url} title={pdf.titel} filename={`${pdf.titel.replace(/[^\wäöüÄÖÜß-]+/g, '_')}.pdf`} onClose={() => setPdf(null)} />}
    </AppPage>
  );
}

// ---------------------------------------------------------------- Erfassung (Datum, Trainingsart, Dauer)
function ErfassungDialog({ m, f, setF, busy, sch, onClose, onSpeichern, onLoeschen }: {
  m: Monat; f: Erfassung; setF: (f: Erfassung) => void; busy: boolean; sch: Schnupper | null; onClose: () => void;
  onSpeichern: (anzahl: number) => void; onLoeschen: () => void;
}) {
  const n = f.anzahl.trim() === '' ? 0 : (zahlLesen(f.anzahl) ?? 0);
  const setze = (x: number) => setF({ ...f, anzahl: String(Math.round(x * 4) / 4).replace('.', ',') });
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const minuten = (t: string) => { const mm = /^(\d{1,2})[:.]?(\d{2})?$/.exec(t.trim()); return mm && Number(mm[1]) < 24 ? Number(mm[1]) * 60 + Number(mm[2] ?? 0) : null; };
  const vonBis = (() => { const a = minuten(von), b = minuten(bis); return a !== null && b !== null && b > a ? Math.round(((b - a) / 60) * 4) / 4 : null; })();
  const gueltig = Number.isFinite(n) && n >= 0 && n <= 24;
  const fer = m.frei.find((x) => x.datum === f.datum);
  const imMonat = f.datum >= m.von && f.datum <= m.bis;
  return createPortal(
    <Dialog open stretch={istKlein()} headerText={f.altArt ? 'Zeit ändern' : 'Zeit erfassen'} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {f.altArt && <Button design="Negative" icon="delete" disabled={busy} onClick={onLoeschen}>Löschen</Button>}
              <Button design="Emphasized" disabled={busy || !gueltig || !imMonat} onClick={() => onSpeichern(n)}>Speichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-mz__form">
        <div className="portal-mz__feld">
          <Label required>Datum</Label>
          <DatePicker formatPattern="EEEE, dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.datum} minDate={m.von} maxDate={m.bis} style={{ width: '100%' }}
                      disabled={!!f.altArt} onChange={(e) => e.detail.value && setF({ ...f, datum: e.detail.value })} />
          {fer && (
            <MessageStrip design="Critical" hideCloseButton>
              Laut Trainingsplan trainingsfrei ({fer.text}). Bitte nur erfassen, wenn trotzdem trainiert wurde (z. B. Camp oder Turnierbetreuung).
            </MessageStrip>
          )}
          {!imMonat && <ObjectStatus state="Negative">Bitte ein Datum im {m.titel} wählen.</ObjectStatus>}
        </div>
        <div className="portal-mz__feld">
          <Label required>Trainingsart</Label>
          <div className="portal-mz__arten">
            {m.arten.map((a) => (
              <ToggleButton key={a} pressed={f.trainingsart === a} design={f.trainingsart === a ? 'Emphasized' : 'Default'}
                            onClick={() => setF({ ...f, trainingsart: a })}>{a}</ToggleButton>
            ))}
          </div>
        </div>
        <div className="portal-mz__feld">
          <Label required>Dauer in Stunden</Label>
          <div className="portal-mz__stepper">
            <Button icon="less" disabled={n <= 0} accessibleName="eine halbe Stunde weniger" onClick={() => setze(Math.max(0, (Number.isFinite(n) ? n : 0) - 0.5))} />
            <div className="portal-mz__stepper-wert">
              <Input type="Text" inputMode="decimal" value={f.anzahl} placeholder="0" style={{ width: '100%', textAlign: 'center' }}
                     valueState={gueltig ? 'None' : 'Negative'} onInput={(e) => setF({ ...f, anzahl: e.target.value })} accessibleName="Dauer in Stunden" />
              <span>Std.</span>
            </div>
            <Button icon="add" accessibleName="eine halbe Stunde mehr" onClick={() => setze(Math.min(24, (Number.isFinite(n) ? n : 0) + 0.5))} />
          </div>
          <div className="portal-mz__chips">
            {DAUERN.map((d) => (
              <ToggleButton key={d} pressed={n === d} onClick={() => setze(d)}>{zahl(d)}</ToggleButton>
            ))}
          </div>
          <details className="portal-mz__vonbis">
            <summary>Aus Uhrzeit berechnen</summary>
            <div className="portal-mz__vonbis-felder">
              <Input type="Text" placeholder="von 09:00" value={von} onInput={(e) => setVon(e.target.value)} style={{ width: '100%' }} accessibleName="Beginn" />
              <Input type="Text" placeholder="bis 15:00" value={bis} onInput={(e) => setBis(e.target.value)} style={{ width: '100%' }} accessibleName="Ende" />
              <Button disabled={vonBis === null} onClick={() => vonBis !== null && setze(vonBis)}>Übernehmen{vonBis !== null ? ` (${zahl(vonBis)} Std.)` : ''}</Button>
            </div>
            <Text className="portal-muted portal-small">Pausen bitte abziehen – mehrere Einheiten am Tag einfach zusammenzählen oder je Trainingsart erfassen.</Text>
          </details>
          {gueltig && n > 0 && m.trainer.satz ? <Text className="portal-muted portal-small">≈ {eur(Math.round(n * m.trainer.satz * 100) / 100)} bei {eur(m.trainer.satz)} je Stunde</Text> : null}
          {!gueltig && <Text style={{ color: 'var(--sapNegativeTextColor)' }} className="portal-small">Bitte eine Dauer zwischen 0 und 24 Stunden angeben.</Text>}
        </div>
        {f.trainingsart === SCHNUPPER && m.schnupper && <TeilnehmerAuswahl f={f} setF={setF} sch={sch} />}
      </div>
    </Dialog>,
    document.body,
  );
}

// ---------------------------------------------------------------- Trainingstage anlegen (Wochentage des Monats)
function TageDialog({ m, busy, onClose, onAnlegen }: { m: Monat; busy: boolean; onClose: () => void; onAnlegen: (wochentage: number[], art: string) => void }) {
  const [wt, setWt] = useState<number[]>([]);
  const [art, setArt] = useState('Jugendtraining');
  return createPortal(
    <Dialog open stretch={istKlein()} headerText={`Trainingstage im ${m.titel} anlegen`} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || !wt.length} onClick={() => onAnlegen(wt, art)}>Anlegen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-mz__form">
        <Text>
          Legt für jeden gewählten Wochentag im Monat einen Eintrag an (ohne Dauer). Tage, die laut Trainingsplan trainingsfrei sind, und
          bereits erfasste Tage werden ausgelassen – die Dauer danach je Tag eintragen.
        </Text>
        {m.frei.length > 0 && (
          <Text className="portal-muted portal-small">
            Trainingsfrei im {m.titel}: {freiAbschnitte(m.frei).map((a) => `${a.von === a.bis ? dat(a.von).slice(0, 6) : `${dat(a.von).slice(0, 6)}–${dat(a.bis).slice(0, 6)}`} ${a.text}`).join(' · ')}
          </Text>
        )}
        <div className="portal-mz__feld">
          <Label required>Wochentage</Label>
          <div className="portal-mz__wtage">
            {WT.map((t, i) => (
              <ToggleButton key={t} tooltip={WT_LANG[i]} pressed={wt.includes(i + 1)} design={wt.includes(i + 1) ? 'Emphasized' : 'Default'}
                            onClick={() => setWt(wt.includes(i + 1) ? wt.filter((x) => x !== i + 1) : [...wt, i + 1])}>{t}</ToggleButton>
            ))}
          </div>
        </div>
        <div className="portal-mz__feld">
          <Label required>Trainingsart</Label>
          <div className="portal-mz__arten">
            {m.arten.map((a) => (
              <ToggleButton key={a} pressed={art === a} design={art === a ? 'Emphasized' : 'Default'} onClick={() => setArt(a)}>{a}</ToggleButton>
            ))}
          </div>
        </div>
      </div>
    </Dialog>,
    document.body,
  );
}

// ---------------------------------------------------------------- Monatsübersicht mit den trainingsfreien Tagen laut Trainingsplan
function MonatsKalender({ m, frei, onTag }: { m: Monat; frei: Map<string, Trainingsfrei>; onTag: (d: string) => void }) {
  const tage: (string | null)[] = [];
  for (let i = 0; i < wtIdx(m.von); i++) tage.push(null);
  for (let d = m.von; d <= m.bis; d = new Date(Date.parse(`${d}T12:00:00Z`) + 864e5).toISOString().slice(0, 10)) tage.push(d);
  const heute = isoHeute();
  const std = new Map<string, number>();
  const offen = new Set<string>();
  for (const z of m.zeiten) { std.set(z.datum, (std.get(z.datum) ?? 0) + z.anzahl); if (!z.anzahl) offen.add(z.datum); }
  // trainingsfreie Abschnitte des Monats als Liste (Ferien, Feiertage, freie Wochenenden, Sondertermine)
  const abschnitte = freiAbschnitte(m.frei);
  return (
    <Section title="Monatsübersicht" flush>
      <div className="portal-mz__kal">
        {WT.map((t) => <div key={t} className="portal-mz__kal-kopf">{t}</div>)}
        {tage.map((d, i) => {
          if (!d) return <div key={`l${i}`} />;
          const f = frei.get(d);
          const h = std.get(d);
          const kl = ['portal-mz__kal-tag', f ? `portal-mz__kal-tag--${freiGruppe(f.art)}` : '',
            wtIdx(d) >= 5 ? 'portal-mz__kal-tag--we' : '', d === heute ? 'portal-mz__kal-tag--heute' : '',
            offen.has(d) ? 'portal-mz__kal-tag--offen' : h ? 'portal-mz__kal-tag--erfasst' : ''].filter(Boolean).join(' ');
          return (
            <button key={d} type="button" className={kl} onClick={() => onTag(d)}
                    title={[WT_LANG[wtIdx(d)], f ? `trainingsfrei: ${f.text}` : '', h ? `${zahl(h)} Std.` : offen.has(d) ? 'Dauer fehlt' : ''].filter(Boolean).join(' · ')}>
              <span className="portal-mz__kal-nr">{Number(d.slice(8, 10))}</span>
              <span className="portal-mz__kal-std">{h ? `${zahl(h)}h` : offen.has(d) ? '?' : ''}</span>
            </button>
          );
        })}
      </div>
      <div className="portal-mz__kal-legende">
        <span><i className="portal-mz__kal-punkt portal-mz__kal-punkt--erfasst" />Stunden erfasst</span>
        <span><i className="portal-mz__kal-punkt portal-mz__kal-punkt--offen" />Dauer fehlt</span>
        <span className="portal-mz__kal-legende-titel">Trainingsfrei:</span>
        <span><i className="portal-mz__kal-punkt portal-mz__kal-punkt--ferien" />Ferien</span>
        <span><i className="portal-mz__kal-punkt portal-mz__kal-punkt--feiertag" />Feiertag</span>
        <span><i className="portal-mz__kal-punkt portal-mz__kal-punkt--sonder" />Sondertermin</span>
      </div>
      {abschnitte.length > 0 && (
        <div className="portal-mz__kal-liste">
          {abschnitte.map((a) => (
            <ObjectStatus key={`${a.gruppe}${a.von}`} state={FREI_STATE[a.gruppe]}>
              {a.von === a.bis ? dat(a.von) : `${dat(a.von).slice(0, 6)}–${dat(a.bis)}`} {a.text}
            </ObjectStatus>
          ))}
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- Schnuppertraining (#21): Teilnehmer je Einheit
function TeilnehmerAuswahl({ f, setF, sch }: { f: Erfassung; setF: (f: Erfassung) => void; sch: Schnupper | null }) {
  const [suche, setSuche] = useState('');
  if (!sch) return <BusyIndicator active style={{ display: 'block', padding: '0.5rem 0' }} />;
  const gespeichert = sch.tage[f.datum] ?? [];
  const wahl = f.teilnehmer ?? gespeichert;
  const q = suche.trim().toLowerCase();
  const liste = sch.teilnehmer.filter((t) => !q || t.name.toLowerCase().includes(q) || t.nummer.toLowerCase().includes(q) || wahl.includes(t.adrnr));
  const umschalten = (a: string) => setF({ ...f, teilnehmer: wahl.includes(a) ? wahl.filter((x) => x !== a) : [...wahl, a] });
  return (
    <div className="portal-mz__feld">
      <Label>Teilnehmer Schnuppertraining{wahl.length ? ` (${wahl.length})` : ''}</Label>
      {!sch.edit ? (
        <Text className="portal-muted portal-small">
          {gespeichert.length ? gespeichert.map((a) => sch.teilnehmer.find((t) => t.adrnr === a)?.name ?? a).join(', ') : 'Keine Kinder eingetragen.'}
          {' '}Teilnehmer eintragen darf nur, wer das Schnuppertraining betreuen darf.
        </Text>
      ) : !sch.teilnehmer.length ? (
        <Text className="portal-muted portal-small">Zurzeit ist niemand zum Schnuppertraining angemeldet.</Text>
      ) : (
        <>
          {sch.teilnehmer.length > 6 && <Input value={suche} placeholder="Kind suchen" showClearIcon style={{ width: '100%' }} onInput={(e) => setSuche(e.target.value)} />}
          <div className="portal-mz__tn">
            {liste.map((t) => {
              // bisherige Tage ohne diese Einheit, damit die Zahl beim An-/Abwählen stimmt
              const bisher = t.einheiten - (gespeichert.includes(t.adrnr) ? 1 : 0);
              const mit = bisher + (wahl.includes(t.adrnr) ? 1 : 0);
              return (
                <div key={t.adrnr} className="portal-mz__tn-zeile">
                  <CheckBox checked={wahl.includes(t.adrnr)} text={`${t.name}${t.alter != null ? ` (${t.alter})` : ''}`} onChange={() => umschalten(t.adrnr)} />
                  <ObjectStatus state={mit > sch.kostenlos ? 'Critical' : mit === sch.kostenlos ? 'Positive' : 'Information'}>
                    {mit}. Mal{mit > sch.kostenlos ? ` · über ${sch.kostenlos} kostenlose` : ''}
                  </ObjectStatus>
                </div>
              );
            })}
          </div>
          <Text className="portal-muted portal-small">
            Die Zahl zählt die Tage, an denen das Kind geschnuppert hat – einschließlich dieser Einheit. {sch.kostenlos} Einheiten sind kostenlos.
          </Text>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Schnuppertraining (#21): Übersicht der Kinder
function SchnupperUebersicht({ sch }: { sch: Schnupper | null }) {
  const [alle, setAlle] = useState(false);
  if (!sch) return <Section title="Schnuppertraining"><BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} /></Section>;
  const offen = sch.teilnehmer.filter((t) => ['NEU', 'KONTAKTIERT', 'TERMIN', 'ABSOLVIERT'].includes(t.status));
  const liste = alle ? sch.teilnehmer : offen;
  return (
    <Section title="Schnuppertraining" count={offen.length} flush
             actions={sch.teilnehmer.length > offen.length ? <Button design="Transparent" onClick={() => setAlle(!alle)}>{alle ? 'Nur aktuelle' : 'Auch aus diesem Monat'}</Button> : undefined}>
      {!liste.length ? <Empty>Zurzeit ist kein Kind zum Schnuppertraining angemeldet.</Empty> : (
        <div className="portal-mz__liste">
          {liste.map((t) => (
            <div key={t.adrnr} className="portal-mz__sch">
              <div style={{ minWidth: 0 }}>
                <div className="portal-mz__art">{t.name}{t.alter != null ? ` (${t.alter})` : ''}</div>
                <div className="portal-mz__info">
                  <ObjectStatus state={STATUS_STATE[t.status] ?? 'None'}>{t.status_txt}</ObjectStatus>
                  <span>{t.gespielt ? 'hat schon gespielt' : 'noch nie gespielt'} · {t.stufe_txt}</span>
                </div>
                <div className="portal-mz__info">
                  {t.termine && <span><Icon name="appointment-2" className="portal-mz__ico" />{t.termine}</span>}
                  {t.letzte && <span>zuletzt {dat(t.letzte)}</span>}
                  {t.trainer && <span>Trainer: {t.trainer}</span>}
                </div>
                {(t.erziehungsberechtigt || t.mobil || t.email) && (
                  <div className="portal-mz__info">
                    {t.erziehungsberechtigt && <span>{t.erziehungsberechtigt}</span>}
                    {t.mobil && <Link href={`tel:${t.mobil}`}>{t.mobil}</Link>}
                    {t.whatsapp && <Link href={`https://wa.me/${t.whatsapp}`} onClick={(e) => { e.preventDefault(); whatsappOeffnen(`https://wa.me/${t.whatsapp}`); }}>WhatsApp</Link>}
                    {t.email && <Link href={`mailto:${t.email}`}>E-Mail</Link>}
                  </div>
                )}
                {t.mitteilung && <div className="portal-mz__info"><span>„{t.mitteilung}“</span></div>}
              </div>
              <div className="portal-mz__sch-zahl" title={`${t.einheiten}× geschnuppert, ${sch.kostenlos} Einheiten sind kostenlos`}>
                <span className={`portal-mz__sch-wert${t.einheiten > sch.kostenlos ? ' portal-mz__sch-wert--ueber' : t.einheiten === sch.kostenlos ? ' portal-mz__sch-wert--voll' : ''}`}>{t.einheiten}×</span>
                <span className="portal-mz__sch-label">von {sch.kostenlos} kostenlos</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <Text className="portal-muted portal-small" style={{ display: 'block', padding: '0.5rem 1rem' }}>
        Teilnehmer trägst du beim Erfassen einer Zeit mit der Trainingsart „Schnuppertraining“ ein. Daraus ergeben sich die Anzahl, die 1./2. Einheit
        und der Status in der App Schnuppertraining.
      </Text>
    </Section>
  );
}
