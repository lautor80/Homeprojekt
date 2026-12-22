import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, Dialog, MessageStrip, ObjectStatus, Option, Select, Text, TextArea, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { dat } from '../util';
import { FormatText } from './FormatText';
import { VS, type Status } from './typen';
import './beschluss-qr.css';

/**
 * Abstimmung über einen Beschluss per QR-Code (Server: vorstand/beschluss-qr.ts, beschluss-qr-routes.ts).
 *  - useQrAbstimmung: Abstimmung anlegen, Wortlaut als Entwurf nachführen, Stand alle 3 Sekunden abfragen (nur Neues seit der
 *    letzten Version), Stimme von Hand, verwerfen.
 *  - QrAbstimmungBereich: QR-Code und Stimmen im Dialog „Neuer Beschluss“ (unter Ja/Nein/Enthaltung/Ergebnis).
 *  - BeschlussScan (/tco/beschluss?c=…): die Seite für das eigene Handy nach dem Scannen.
 */
export type QrStimmeWert = 'JA' | 'NEIN' | 'ENTHALTUNG';
interface QrStimme { adrnr: string; name: string; stimme: QrStimmeWert; kommentar: string | null; weg: 'QR' | 'HAND'; zeit: string }
export interface QrStand {
  version: number; status: 'OFFEN' | 'GESCHLOSSEN'; text: string; stimmen: QrStimme[]; ja: number; nein: number; enthaltung: number;
  abgegeben: number; berechtigt: number; offen: { adrnr: string; name: string }[]; tendenz: 'ANGENOMMEN' | 'ABGELEHNT' | null; moeglich: boolean;
}
type Antwort = (QrStand & { unveraendert: false }) | { version: number; unveraendert: true };

export const STIMME_TEXT: Record<QrStimmeWert, string> = { JA: 'Ja', NEIN: 'Nein', ENTHALTUNG: 'Enthaltung' };
const STIMME_STATE: Record<QrStimmeWert, 'Positive' | 'Negative' | 'None'> = { JA: 'Positive', NEIN: 'Negative', ENTHALTUNG: 'None' };
/** Abfrageabstand des Dialogs – reicht für eine Sitzung, ohne den Server zu belasten */
const TAKT_MS = 3000;
const norm = (t: string) => t.replace(/\s+/g, ' ').trim();
const uhr = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Abstimmung per QR-Code ist möglich, während die Sitzung läuft oder das Protokoll im Entwurf ist */
export const qrMoeglich = (status: Status) => status === 'LAEUFT' || status === 'ENTWURF';

export interface QrAbstimmung {
  code: string | null; qr: string | null; stand: QrStand | null; fehler: string | null; portalFehlt: boolean; startet: boolean;
  /** Stimmen liegen vor – Wortlaut gesperrt, Zahlen kommen aus der Abstimmung */
  gesperrt: boolean;
  start: () => Promise<void>; verwerfen: () => Promise<void>; hand: (adrnr: string, stimme: QrStimmeWert | null) => Promise<void>;
}

/**
 * Abstimmung zum Dialog. `auto`: beim Öffnen gleich anlegen (neuer Beschluss); sonst erst mit start() (bestehender Beschluss).
 * `text`: aktueller Wortlaut im Editor – wird als Entwurf nachgeführt, solange niemand abgestimmt hat.
 */
export function useQrAbstimmung(o: { topId: number; eintragId?: number; text: string; auto: boolean }): QrAbstimmung {
  const [anfang, setAnfang] = useState<{ code: string; qr: string } | null>(null);
  const [stand, setStand] = useState<QrStand | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [portalFehlt, setPortalFehlt] = useState(false);
  const [startet, setStartet] = useState(false);
  const version = useRef(0);
  const angelegt = useRef(false);
  const textRef = useRef(o.text);
  textRef.current = o.text;

  const anlegen = useCallback(async () => {
    if (angelegt.current) return;
    angelegt.current = true;
    setStartet(true); setFehler(null);
    try {
      const r = await api.post<(QrStand & { code: string; qr: string }) | { portal_fehlt: true }>(`${VS}/tops/${o.topId}/abstimmung`, { text: textRef.current, eintrag_id: o.eintragId ?? null });
      if ('portal_fehlt' in r) { setPortalFehlt(true); return; }
      version.current = r.version;
      setAnfang({ code: r.code, qr: r.qr });
      setStand(r);
    } catch (e) { angelegt.current = false; setFehler((e as Error).message); } finally { setStartet(false); }
  }, [o.topId, o.eintragId]);

  useEffect(() => { if (o.auto) void anlegen(); }, [o.auto, anlegen]);

  const code = anfang?.code ?? null;
  const abfragen = useCallback(async () => {
    if (!code) return;
    try {
      const r = await api.get<Antwort>(`${VS}/abstimmung/${code}?seit=${version.current}`);
      if (!r.unveraendert) { version.current = r.version; setStand(r); }
    } catch (e) { setFehler((e as Error).message); }
  }, [code]);

  // Stand laufend abfragen, solange die Abstimmung offen ist (im Hintergrund-Tab ruht die Abfrage)
  const offen = stand?.status === 'OFFEN';
  useEffect(() => {
    if (!code || !offen) return undefined;
    const t = window.setInterval(() => { if (!document.hidden) void abfragen(); }, TAKT_MS);
    return () => window.clearInterval(t);
  }, [code, offen, abfragen]);

  // Wortlaut als Entwurf nachführen – die Abstimmenden sehen auf dem Handy, worüber sie abstimmen
  const gesperrt = (stand?.abgegeben ?? 0) > 0;
  useEffect(() => {
    if (!code || !stand || gesperrt || norm(o.text) === norm(stand.text)) return undefined;
    const t = window.setTimeout(() => {
      api.put(`${VS}/abstimmung/${code}/text`, { text: o.text }).then(abfragen).catch((e) => setFehler((e as Error).message));
    }, 800);
    return () => window.clearTimeout(t);
  }, [o.text, code, stand, gesperrt, abfragen]);

  return {
    code, qr: anfang?.qr ?? null, stand, fehler, portalFehlt, startet, gesperrt,
    start: anlegen,
    verwerfen: async () => { if (code) await api.del(`${VS}/abstimmung/${code}`).catch((e) => console.warn('Abstimmung verwerfen:', e)); },
    hand: async (adrnr, stimme) => {
      if (!code) return;
      try { const r = await api.post<{ text: string }>(`${VS}/abstimmung/${code}/stimme`, { adrnr, stimme }); toast(r.text, 3000); await abfragen(); }
      catch (e) { setFehler((e as Error).message); }
    },
  };
}

/** QR-Code und eingegangene Stimmen im Beschlussdialog */
export function QrAbstimmungBereich({ q, status }: { q: QrAbstimmung; status: Status }) {
  const [gross, setGross] = useState(false);
  const [wer, setWer] = useState('');
  if (!qrMoeglich(status)) {
    return <Text className="portal-muted portal-bqr__hinweis">Abstimmung per QR-Code ist möglich, sobald die Sitzung läuft – bis dahin die Stimmen oben eintragen.</Text>;
  }
  if (q.portalFehlt) return <MessageStrip design="Critical" hideCloseButton className="portal-bqr__hinweis">Die Adresse des Portals ist in den Einstellungen nicht hinterlegt – ohne sie gibt es keinen QR-Code.</MessageStrip>;
  if (!q.code) {
    return (
      <div className="portal-bqr__hinweis">
        {q.fehler && <MessageStrip design="Negative" hideCloseButton>{q.fehler}</MessageStrip>}
        {q.startet ? <BusyIndicator active size="S" /> : <Button icon="qr-code" onClick={() => void q.start()}>Per QR-Code abstimmen</Button>}
      </div>
    );
  }
  const st = q.stand;
  const wahl = st?.offen.find((p) => p.adrnr === wer) ? wer : st?.offen[0]?.adrnr ?? '';
  return (
    <div className="portal-bqr">
      {q.fehler && <MessageStrip design="Negative" hideCloseButton>{q.fehler}</MessageStrip>}
      <div className="portal-bqr__kopf">
        <div className="portal-bqr__qr">
          {q.qr && <img src={q.qr} alt="QR-Code zur Abstimmung über den Beschluss" />}
          <Button design="Transparent" icon="full-screen" onClick={() => setGross(true)}>Groß zeigen</Button>
        </div>
        <div className="portal-bqr__info">
          <Title level="H5">Abstimmung per QR-Code</Title>
          <Text>Mit dem Handy scannen, im Portal anmelden und Ja, Nein oder Enthaltung wählen – gern mit kurzem Kommentar. Die Stimme lässt sich bis zum Sichern ändern.</Text>
          {st && (
            <div className="portal-bqr__stand" aria-live="polite">
              <ObjectStatus state="Information">{st.abgegeben} von {st.berechtigt} abgestimmt</ObjectStatus>
              {st.tendenz && <ObjectStatus state={st.tendenz === 'ANGENOMMEN' ? 'Positive' : 'Negative'}>Stand jetzt: {st.tendenz === 'ANGENOMMEN' ? 'angenommen' : 'abgelehnt'}</ObjectStatus>}
            </div>
          )}
          {st && st.offen.length > 0 && <Text className="portal-muted portal-small">Noch offen: {st.offen.map((p) => p.name).join(', ')}</Text>}
          {st?.abgegeben ? <Text className="portal-muted portal-small">Sichern beendet die Abstimmung und übernimmt die Stimmen in den Beschluss.</Text> : null}
        </div>
      </div>

      {st && st.stimmen.length > 0 && (
        <div className="portal-bqr__liste" role="table" aria-label="Eingegangene Stimmen">
          {st.stimmen.map((x) => (
            <div key={x.adrnr} className="portal-bqr__zeile" role="row">
              <span className="portal-bqr__name" role="cell">{x.name}</span>
              <span role="cell"><ObjectStatus state={STIMME_STATE[x.stimme]}>{STIMME_TEXT[x.stimme]}</ObjectStatus></span>
              <span className="portal-bqr__kommentar" role="cell">{x.kommentar ?? ''}</span>
              <span className="portal-muted portal-small" role="cell">{x.weg === 'HAND' ? 'von Hand' : `${uhr(x.zeit)} Uhr`}</span>
              <span role="cell">{x.weg === 'HAND' && <Button design="Transparent" icon="decline" tooltip="Stimme entfernen" accessibleName={`Stimme von ${x.name} entfernen`} onClick={() => void q.hand(x.adrnr, null)} />}</span>
            </div>
          ))}
        </div>
      )}

      {st && st.offen.length > 0 && (
        <div className="portal-bqr__hand">
          <Text className="portal-muted">Ohne Handy von Hand eintragen:</Text>
          <Select accessibleName="Person" onChange={(e) => setWer((e.detail.selectedOption as HTMLElement).dataset.a ?? '')} style={{ minWidth: '12rem' }}>
            {st.offen.map((p) => <Option key={p.adrnr} data-a={p.adrnr} selected={p.adrnr === wahl}>{p.name}</Option>)}
          </Select>
          {(['JA', 'NEIN', 'ENTHALTUNG'] as const).map((s) => (
            <Button key={s} disabled={!wahl} onClick={() => void q.hand(wahl, s)}>{STIMME_TEXT[s]}</Button>
          ))}
        </div>
      )}

      {gross && q.qr && (
        <Dialog open headerText="Abstimmung über den Beschluss" onClose={() => setGross(false)} style={{ width: DIALOG_BREITE.L }}
                footer={<FussLeiste endContent={<Button design="Emphasized" onClick={() => setGross(false)}>Schließen</Button>} />}>
          <div style={{ textAlign: 'center' }}>
            <img src={q.qr} alt="QR-Code zur Abstimmung über den Beschluss" style={{ width: 'min(28rem, 80vw)', height: 'auto', margin: '0.5rem auto', display: 'block' }} />
            <Text>Kamera auf den Code richten, im Vereinsportal anmelden, abstimmen.</Text>
            {st && <div style={{ marginTop: '0.75rem' }}><ObjectStatus state="Information">{st.abgegeben} von {st.berechtigt} abgestimmt</ObjectStatus></div>}
          </div>
        </Dialog>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Seite für das eigene Handy

interface Scan {
  sitzung: { titel: string; datum: string }; top: string; text: string; status: 'OFFEN' | 'GESCHLOSSEN'; beschluss_nr: string | null;
  moeglich: boolean; mitglied: string | null; darf: boolean; meine: { stimme: QrStimmeWert; kommentar: string | null } | null;
}

/** /tco/beschluss?c=… – Wortlaut sehen, Ja/Nein/Enthaltung wählen, kurzer Kommentar */
export function BeschlussScan() {
  const [params] = useSearchParams();
  const c = params.get('c') ?? '';
  const [d, setD] = useState<Scan | null>(null);
  const [wahl, setWahl] = useState<QrStimmeWert | null>(null);
  const [kommentar, setKommentar] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fertig, setFertig] = useState<string | null>(null);
  const laden = useCallback(() => api.get<Scan>(`${VS}/beschluss/scan?c=${encodeURIComponent(c)}`).then((r) => {
    setD(r);
    if (r.meine) { setWahl((w) => w ?? r.meine!.stimme); setKommentar((k) => k || (r.meine!.kommentar ?? '')); }
  }).catch((e) => setError((e as Error).message)), [c]);
  useEffect(() => { if (c) void laden(); else setError('Dieser Link ist unvollständig – bitte den QR-Code noch einmal scannen.'); }, [c, laden]);
  // erkennen, wenn die Sitzungsleitung den Beschluss sichert
  useEffect(() => {
    if (!d || d.status !== 'OFFEN') return undefined;
    const t = window.setInterval(() => { if (!document.hidden) void laden(); }, 15_000);
    return () => window.clearInterval(t);
  }, [d, laden]);

  async function abgeben() {
    if (!wahl) { setError('Bitte zuerst Ja, Nein oder Enthaltung wählen.'); return; }
    setBusy(true); setError(null);
    try { const r = await api.post<{ text: string }>(`${VS}/beschluss/scan`, { c, stimme: wahl, kommentar }); setFertig(r.text); await laden(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <AppPage title="Abstimmung" subtitle="Abstimmung über einen Beschluss des Vorstands">
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <div className="portal-bqr__seite">
          <Text className="portal-muted">{d.sitzung.titel} · {dat(d.sitzung.datum)}</Text>
          <Title level="H3">{d.top}</Title>
          <div className="portal-bqr__wortlaut">
            {d.text.trim() ? <FormatText text={d.text} /> : <Text className="portal-muted">Der Wortlaut wird gerade formuliert – bitte gleich noch einmal laden.</Text>}
          </div>
          {d.status === 'GESCHLOSSEN' ? (
            <MessageStrip design="Information" hideCloseButton>
              Die Abstimmung ist beendet{d.beschluss_nr ? ` – gesichert als Beschluss ${d.beschluss_nr}` : ''}.{d.meine ? ` Deine Stimme: ${STIMME_TEXT[d.meine.stimme]}.` : ''}
            </MessageStrip>
          ) : !d.moeglich ? (
            <MessageStrip design="Information" hideCloseButton>Abgestimmt wird, während die Sitzung läuft.</MessageStrip>
          ) : !d.mitglied ? (
            <MessageStrip design="Critical" hideCloseButton>Dein Benutzer ist keinem Mitglied zugeordnet. Bitte bei der Sitzungsleitung melden – sie trägt deine Stimme von Hand ein.</MessageStrip>
          ) : !d.darf ? (
            <MessageStrip design="Critical" hideCloseButton>Abstimmen können nur Anwesende dieser Sitzung. Bitte zuerst die Anwesenheit bestätigen oder bei der Sitzungsleitung melden.</MessageStrip>
          ) : (
            <>
              <Text>Angemeldet als <strong>{d.mitglied}</strong></Text>
              <div className="portal-bqr__wahl" role="radiogroup" aria-label="Deine Stimme">
                {(['JA', 'NEIN', 'ENTHALTUNG'] as const).map((s) => (
                  <Button key={s} role="radio" aria-checked={wahl === s} icon={s === 'JA' ? 'accept' : s === 'NEIN' ? 'decline' : 'less'}
                          design={wahl === s ? (s === 'JA' ? 'Positive' : s === 'NEIN' ? 'Negative' : 'Emphasized') : 'Default'}
                          onClick={() => { setWahl(s); setError(null); setFertig(null); }}>{STIMME_TEXT[s]}</Button>
                ))}
              </div>
              <TextArea value={kommentar} maxlength={500} rows={2} placeholder="Kurzer Kommentar (optional)" accessibleName="Kommentar"
                        onInput={(e) => { setKommentar(e.target.value); setFertig(null); }} />
              <Button design="Emphasized" disabled={busy} className="portal-bqr__abgeben" onClick={() => void abgeben()}>{d.meine ? 'Stimme ändern' : 'Stimme abgeben'}</Button>
              {fertig && <MessageStrip design="Positive" hideCloseButton>{fertig}</MessageStrip>}
              <Text className="portal-muted portal-small">Änderbar, bis die Sitzungsleitung den Beschluss sichert.</Text>
            </>
          )}
        </div>
      )}
    </AppPage>
  );
}
