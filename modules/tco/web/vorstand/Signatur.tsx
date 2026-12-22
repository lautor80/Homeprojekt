import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, Dialog, Icon, Input, Label, MessageStrip, ObjectStatus, Text, TextArea, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { dat } from '../util';
import { FormatText } from './FormatText';
import { abstimmung, VS, type Eintrag, type SitzungDetail, type Status } from './typen';
import './vorstand.css';
import './signatur.css';

/**
 * Digitale Signatur des Protokolls und digitale Stimmen je Beschluss (Server: vorstand/signatur.ts, signatur-routes.ts).
 *  - useSignaturen: Stand für die Sitzungsseite (einmal geladen, von Abschnitt und Beschlusszeilen geteilt).
 *  - SignaturAbschnitt (Sitzungsseite): je Vorstandsmitglied Meinung, Zeitpunkt, Kommentar; eigene Signatur; QR-Code; Paperless.
 *  - BeschlussStimmen (Zeile eines Beschlusses): digitale Stimmen, eigene Stimme, Übernehmen durch die Sitzungsleitung.
 *  - ProtokollSignieren (/tco/protokoll-signieren?s=…): die Seite für das eigene Handy nach dem Scannen des QR-Codes.
 * Signiert und abgestimmt wird immer für das Mitglied der eigenen Anmeldung – es gibt keinen Weg, das für andere zu tun.
 */
export type Votum = 'ZUSTIMMUNG' | 'ENTHALTUNG' | 'ABLEHNUNG';
export type Stimme = 'JA' | 'NEIN' | 'ENTHALTUNG';
export const VOTUM: { v: Votum; text: string; icon: string; design: 'Positive' | 'Default' | 'Negative'; state: 'Positive' | 'None' | 'Negative' }[] = [
  { v: 'ZUSTIMMUNG', text: 'Zustimmung', icon: 'accept', design: 'Positive', state: 'Positive' },
  { v: 'ENTHALTUNG', text: 'Enthaltung', icon: 'less', design: 'Default', state: 'None' },
  { v: 'ABLEHNUNG', text: 'Ablehnung', icon: 'decline', design: 'Negative', state: 'Negative' },
];
const STIMMEN: { s: Stimme; text: string; design: 'Positive' | 'Default' | 'Negative' }[] = [
  { s: 'JA', text: 'Ja', design: 'Positive' }, { s: 'NEIN', text: 'Nein', design: 'Negative' }, { s: 'ENTHALTUNG', text: 'Enthaltung', design: 'Default' },
];
const votumVon = (v: Votum) => VOTUM.find((x) => x.v === v)!;

interface Signatur { id: number; votum: Votum; kommentar: string | null; weg: 'PORTAL' | 'QR'; erstellt_am: string; aktuell: boolean; frueher: number }
interface StimmenEintrag { eintrag_id: number; ja: number; nein: number; enthaltung: number; abgegeben: number; veraltet: number; namen: { name: string; stimme: Stimme }[]; meine: Stimme | null;
  /** Kommentare aus der Abstimmung per QR-Code (BeschlussQr.tsx) */
  kommentare: { name: string; stimme: Stimme; kommentar: string; zeit: string }[] }
export interface SignaturDaten {
  hash: string; offen: boolean; stand_text: string;
  stand: { berechtigt: number; signiert: number; veraltet: number; zustimmung: number; enthaltung: number; ablehnung: number };
  mitglieder: { adrnr: string; name: string; rolle: string | null; teilnahme: string; signatur: Signatur | null }[];
  verlauf: (Signatur & { name: string })[];
  pruefung: { ok: boolean; anzahl: number };
  ich: { adrnr: string; name: string; signatur: Signatur | null } | null;
  stimmen: StimmenEintrag[]; abstimmen: boolean;
  link: string | null; qr: string | null; portal_fehlt: boolean;
  paperless: { id: number | null; am: string | null; fehler: string | null };
}

const zeit = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Signaturen und Stimmen der Sitzung – lädt neu, wenn sich die Sitzung ändert, und während Sitzung/Entwurf alle 15 Sekunden */
export function useSignaturen(sitzungId: number | null, stand: string | null, status: Status | null) {
  const [d, setD] = useState<SignaturDaten | null>(null);
  const laden = useCallback(async () => {
    if (!sitzungId) return;
    try { setD(await api.get<SignaturDaten>(`${VS}/sitzungen/${sitzungId}/signaturen`)); } catch { /* Abschnitt bleibt leer; Fehler zeigt die Sitzung */ }
  }, [sitzungId]);
  useEffect(() => { void laden(); }, [laden, stand]);
  useEffect(() => {
    if (status !== 'LAEUFT' && status !== 'ENTWURF') return undefined;
    const t = window.setInterval(() => { void laden(); }, 15_000);
    return () => window.clearInterval(t);
  }, [status, laden]);
  return { d, laden };
}
export type SignaturHook = ReturnType<typeof useSignaturen>;

/** Dialog: eigene Meinung zum Protokoll mit Kommentar */
function SignierenDialog({ votum, onClose, senden }: { votum: Votum; onClose: () => void; senden: (v: Votum, k: string) => Promise<void> }) {
  const [v, setV] = useState<Votum>(votum);
  const [k, setK] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open headerText="Protokoll signieren" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy} onClick={async () => { setBusy(true); try { await senden(v, k); } finally { setBusy(false); } }}>Signieren</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-sig__dialog">
        <div className="portal-sig__wahl" role="radiogroup" aria-label="Meinung zum Protokoll">
          {VOTUM.map((x) => (
            <Button key={x.v} icon={x.icon} design={v === x.v ? x.design === 'Default' ? 'Emphasized' : x.design : 'Transparent'} role="radio" aria-checked={v === x.v}
                    onClick={() => setV(x.v)}>{x.text}</Button>
          ))}
        </div>
        <Label for="sig-kommentar">Kommentar (freiwillig, steht im Protokoll)</Label>
        <TextArea id="sig-kommentar" rows={3} growing growingMaxRows={8} maxlength={2000} value={k} onInput={(e) => setK(e.target.value)} />
        <Text className="portal-muted portal-small">Signiert wird mit deiner Anmeldung. Die Signatur ist danach unveränderlich; eine neue Meinung ergänzt sie, die letzte gilt.</Text>
      </div>
    </Dialog>
  );
}

/** Abschnitt „Signaturen“ der Sitzungsseite */
export function SignaturAbschnitt({ s, sig, onGeaendert }: { s: SitzungDetail; sig: SignaturHook; onGeaendert: () => void }) {
  const d = sig.d;
  const [dlg, setDlg] = useState<Votum | null>(null);
  const [qr, setQr] = useState(false);
  const [verlauf, setVerlauf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!d || s.status === 'GEPLANT' || (!d.mitglieder.length && !d.ich)) return null;
  async function senden(v: Votum, k: string) {
    setError(null);
    try { const r = await api.post<{ text: string }>(`${VS}/sitzungen/${s.id}/signatur`, { votum: v, kommentar: k || null }); toast(r.text, 5000); setDlg(null); await sig.laden(); }
    catch (e) { setError((e as Error).message); setDlg(null); }
  }
  async function ablegen() {
    setBusy(true); setError(null);
    try { const r = await api.post<{ text: string; warnungen: string[] }>(`${VS}/sitzungen/${s.id}/paperless`); toast([r.text, ...r.warnungen].join(' '), 7000); await sig.laden(); onGeaendert(); }
    catch (e) { setError((e as Error).message); await sig.laden(); } finally { setBusy(false); }
  }
  const eigene = d.ich?.signatur;
  return (
    <Section title="Signaturen des Protokolls" count={d.stand.signiert}
             status={<ObjectStatus state={d.stand.ablehnung ? 'Negative' : d.stand.signiert && d.stand.signiert === d.stand.berechtigt ? 'Positive' : 'Information'} style={{ marginLeft: '0.5rem' }}>{d.stand_text}</ObjectStatus>}
             actions={<>
               {d.ich && d.offen && <Button design="Emphasized" icon="signature" onClick={() => setDlg(eigene?.votum ?? 'ZUSTIMMUNG')}>{eigene ? 'Neu signieren' : 'Signieren'}</Button>}
               {s.pflege && d.offen && d.qr && <Button icon="qr-code" onClick={() => setQr(true)}>QR-Code</Button>}
               {d.verlauf.length > 0 && <Button design="Transparent" icon="history" onClick={() => setVerlauf(true)}>Verlauf</Button>}
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d.pruefung.ok && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>Die Hash-Kette der Signaturen passt nicht – eine Signatur wurde an der Anwendung vorbei geändert.</MessageStrip>}
      {s.status === 'LAEUFT' && <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.5rem' }}>Signiert wird das fertige Protokoll – ab „Sitzung beenden“ (Protokoll im Entwurf).</Text>}
      {d.ich && d.offen && eigene && !eigene.aktuell && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>Das Protokoll wurde nach deiner Signatur geändert – bitte prüfen und neu signieren.</MessageStrip>
      )}
      {d.mitglieder.length === 0 ? <Empty>Keine Vorstandsmitglieder in der Teilnehmerliste.</Empty> : (
        <div className="portal-sig__liste">
          {d.mitglieder.map((m) => {
            const g = m.signatur;
            const v = g ? votumVon(g.votum) : null;
            return (
              <div key={m.adrnr} className={`portal-sig__zeile${g && !g.aktuell ? ' portal-sig__zeile--alt' : ''}`}>
                <span className="portal-sig__name">{m.name}{m.rolle && <span className="portal-muted"> ({m.rolle})</span>}</span>
                {g && v ? <ObjectStatus state={v.state} icon={<Icon name={v.icon} />} inverted={g.aktuell}>{v.text}</ObjectStatus> : <span className="portal-muted">nicht signiert</span>}
                {g && <span className="portal-muted portal-small">{zeit(g.erstellt_am)}{g.weg === 'QR' ? ' · QR' : ''}{g.aktuell ? '' : ' · zu einer früheren Fassung'}</span>}
                {g?.kommentar && <q className="portal-sig__kommentar">{g.kommentar}</q>}
              </div>
            );
          })}
        </div>
      )}
      {s.status === 'FREIGEGEBEN' && (
        <div className="portal-sig__paperless">
          {d.paperless.id ? <ObjectStatus state="Positive" icon={<Icon name="accept" />}>In Paperless abgelegt (DOKID {String(d.paperless.id).padStart(6, '0')}{d.paperless.am ? `, ${zeit(d.paperless.am)}` : ''})</ObjectStatus>
            : d.paperless.fehler ? <ObjectStatus state="Negative" icon={<Icon name="error" />}>Ablage in Paperless fehlgeschlagen: {d.paperless.fehler}</ObjectStatus>
              : <span className="portal-muted">Noch nicht in Paperless abgelegt.</span>}
          {s.freigabe && <Button design="Transparent" icon="upload-to-cloud" disabled={busy} onClick={ablegen}>{d.paperless.id ? 'Erneut ablegen' : 'In Paperless ablegen'}</Button>}
        </div>
      )}
      {dlg && <SignierenDialog votum={dlg} onClose={() => setDlg(null)} senden={senden} />}
      {qr && d.qr && (
        <Dialog open headerText={`Protokoll signieren: ${s.nr}`} onClose={() => setQr(false)} style={{ width: DIALOG_BREITE.L }}
                footer={<FussLeiste endContent={<><Button icon="print" onClick={() => window.print()}>Drucken</Button><Button design="Emphasized" onClick={() => setQr(false)}>Schließen</Button></>} />}>
          <div style={{ textAlign: 'center' }}>
            <Title level="H3">Mit dem eigenen Handy scannen</Title>
            <img src={d.qr} alt="QR-Code zum Signieren des Protokolls" style={{ width: 'min(28rem, 80vw)', height: 'auto', margin: '0.5rem auto', display: 'block' }} />
            <Text>Im Vereinsportal anmelden, Protokoll prüfen, Zustimmung, Enthaltung oder Ablehnung wählen. Anwesende können dort auch über die Beschlüsse abstimmen.</Text>
            <div style={{ marginTop: '0.75rem' }}><ObjectStatus state="Information">{d.stand_text}</ObjectStatus></div>
          </div>
        </Dialog>
      )}
      {verlauf && (
        <Dialog open headerText="Verlauf der Signaturen" onClose={() => setVerlauf(false)} style={{ width: DIALOG_BREITE.L }}
                footer={<FussLeiste endContent={<Button design="Emphasized" onClick={() => setVerlauf(false)}>Schließen</Button>} />}>
          <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.5rem' }}>
            Alle abgegebenen Signaturen in zeitlicher Folge, unveränderlich (Hash-Kette {d.pruefung.ok ? 'geprüft und unverändert' : 'beschädigt'}). Fingerabdruck der aktuellen Fassung: {d.hash.slice(0, 16)}…
          </Text>
          <div className="portal-sig__liste">
            {d.verlauf.map((g) => { const v = votumVon(g.votum); return (
              <div key={g.id} className={`portal-sig__zeile${g.aktuell ? '' : ' portal-sig__zeile--alt'}`}>
                <span className="portal-sig__name">{g.name}</span>
                <ObjectStatus state={v.state} icon={<Icon name={v.icon} />}>{v.text}</ObjectStatus>
                <span className="portal-muted portal-small">{zeit(g.erstellt_am)}{g.weg === 'QR' ? ' · QR' : ''}{g.aktuell ? ' · aktuelle Fassung' : ' · frühere Fassung'}</span>
                {g.kommentar && <q className="portal-sig__kommentar">{g.kommentar}</q>}
              </div>
            ); })}
          </div>
        </Dialog>
      )}
    </Section>
  );
}

/** digitale Stimmen eines Beschlusses: Zählung, eigene Stimme, Übernehmen (Sitzungsleitung) */
export function BeschlussStimmen({ e, s, sig, onGeaendert }: { e: Eintrag; s: SitzungDetail; sig: SignaturHook; onGeaendert: () => void }) {
  const st = sig.d?.stimmen.find((x) => x.eintrag_id === e.id);
  const [dazu, setDazu] = useState<{ ja: string; nein: string; enthaltung: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const offen = s.status === 'LAEUFT' || s.status === 'ENTWURF';
  if (!sig.d || (!st?.abgegeben && !(offen && sig.d.abstimmen))) return null;
  async function lauf(fn: () => Promise<{ text: string }>, neu = false) {
    setBusy(true);
    try { const r = await fn(); toast(r.text, 5000); await sig.laden(); if (neu) onGeaendert(); } catch (x) { toast((x as Error).message, 7000); } finally { setBusy(false); }
  }
  const zahl = (t: string) => Math.max(0, Number(t) || 0);
  return (
    <span className="portal-sig__stimmen">
      {st && st.abgegeben > 0 && (
        <span className="portal-muted" title={st.namen.map((n) => `${n.name}: ${STIMMEN.find((x) => x.s === n.stimme)!.text}`).join('\n')}>
          <span className="portal-sig__digital">digital</span> Ja {st.ja} · Nein {st.nein} · Enthaltung {st.enthaltung}{st.veraltet ? ` (${st.veraltet} zu früherem Wortlaut)` : ''}
        </span>
      )}
      {st && st.kommentare?.length > 0 && (
        <span className="portal-sig__kommentare">
          {st.kommentare.map((k) => (
            <span key={`${k.name}-${k.zeit}`} className="portal-sig__kommentar-zeile">
              <span className="portal-muted">{k.name} ({STIMMEN.find((x) => x.s === k.stimme)!.text}):</span> <i>„{k.kommentar}“</i>
            </span>
          ))}
        </span>
      )}
      {offen && sig.d.abstimmen && (
        <span className="portal-sig__meine" role="group" aria-label={`Meine Stimme zu Beschluss ${e.nr}`}>
          <span className="portal-muted">Meine Stimme:</span>
          {STIMMEN.map((x) => (
            <Button key={x.s} design={st?.meine === x.s ? x.design === 'Default' ? 'Emphasized' : x.design : 'Transparent'} disabled={busy} aria-pressed={st?.meine === x.s}
                    onClick={() => lauf(() => api.post(`${VS}/eintraege/${e.id}/stimme`, { stimme: x.s }))}>{x.text}</Button>
          ))}
        </span>
      )}
      {s.pflege && offen && st && st.abgegeben > 0 && (
        <Button design="Transparent" icon="journey-change" tooltip="Digitale Stimmen in die Abstimmung übernehmen" disabled={busy} onClick={() => setDazu({ ja: '0', nein: '0', enthaltung: '0' })}>Übernehmen</Button>
      )}
      {dazu && st && (
        <Dialog open headerText={`Stimmen übernehmen: Beschluss ${e.nr}`} onClose={() => setDazu(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy} onClick={() => { const b = { ja: zahl(dazu.ja), nein: zahl(dazu.nein), enthaltung: zahl(dazu.enthaltung) }; setDazu(null);
                    void lauf(() => api.post(`${VS}/eintraege/${e.id}/stimmen/uebernehmen`, b), true); }}>Übernehmen</Button>
                  <Button design="Transparent" onClick={() => setDazu(null)}>Abbrechen</Button>
                </>} />}>
          <div className="portal-sig__dialog">
            <Text>Digital abgegeben: Ja {st.ja} · Nein {st.nein} · Enthaltung {st.enthaltung}. Stimmen von Anwesenden ohne Handy hier dazuzählen:</Text>
            {(['ja', 'nein', 'enthaltung'] as const).map((k) => (
              <div key={k} className="portal-sig__dazu"><Label for={`dazu-${k}`}>{k === 'ja' ? 'Ja' : k === 'nein' ? 'Nein' : 'Enthaltung'} von Hand</Label>
                <Input id={`dazu-${k}`} type="Number" value={dazu[k]} onInput={(x) => setDazu({ ...dazu, [k]: x.target.value })} style={{ width: '6rem' }} /></div>
            ))}
            <Text className="portal-muted portal-small">Das Ergebnis folgt der einfachen Mehrheit (mehr Ja als Nein); ändern lässt es sich danach am Beschluss.</Text>
          </div>
        </Dialog>
      )}
    </span>
  );
}

// ---------------------------------------------------------------- Seite für das eigene Handy

interface SeiteDaten {
  sitzung: { id: number; nr: string; titel: string; datum: string; ort: string | null; status: Status; status_text: string };
  mitglied: string | null; vorstand: boolean; abstimmen: boolean;
  tops: { nr: number; titel: string; text: string | null; status: string; eintraege: Eintrag[] }[];
  beschluesse: { id: number; nr: string | null; text: string; top: string; stimmen: StimmenEintrag | null }[];
  signaturen: { offen: boolean; stand_text: string; ich: { signatur: Signatur | null } | null } | null;
}

/** /tco/protokoll-signieren?s=… – Protokoll prüfen und signieren, über Beschlüsse abstimmen */
export function ProtokollSignieren() {
  const [params] = useSearchParams();
  const sid = Number(params.get('s')) || 0;
  const [d, setD] = useState<SeiteDaten | null>(null);
  const [v, setV] = useState<Votum | null>(null);
  const [k, setK] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = useCallback(() => api.get<SeiteDaten>(`${VS}/signieren?s=${sid}`).then(setD).catch((e) => setError((e as Error).message)), [sid]);
  useEffect(() => { if (sid) void laden(); else setError('Dieser Link ist unvollständig – bitte den QR-Code noch einmal scannen.'); }, [sid, laden]);
  async function lauf(fn: () => Promise<{ text: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); toast(r.text, 5000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const eigene = d?.signaturen?.ich?.signatur ?? null;
  return (
    <AppPage title="Protokoll signieren" subtitle="Protokoll prüfen, signieren und über Beschlüsse abstimmen">
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <div className="portal-sig__seite">
          <Title level="H2">{d.sitzung.nr} · {d.sitzung.titel}</Title>
          <Text>{dat(d.sitzung.datum)}{d.sitzung.ort ? ` · ${d.sitzung.ort}` : ''} · {d.sitzung.status_text}</Text>
          {d.mitglied ? <Text>Angemeldet als <strong>{d.mitglied}</strong></Text>
            : <MessageStrip design="Critical" hideCloseButton>Dein Benutzer ist keinem Mitglied zugeordnet – signieren und abstimmen können nur Mitglieder.</MessageStrip>}

          {d.beschluesse.length > 0 && (d.abstimmen || d.beschluesse.some((b) => b.stimmen?.abgegeben)) && (
            <section className="portal-sig__block">
              <Title level="H4">Abstimmung über die Beschlüsse</Title>
              {!d.abstimmen && <Text className="portal-muted">Abstimmen können Anwesende, solange die Sitzung läuft oder das Protokoll im Entwurf ist.</Text>}
              {d.beschluesse.map((b) => (
                <div key={b.id} className="portal-sig__beschluss">
                  <span className="portal-muted portal-small">{b.top}</span>
                  <strong>Beschluss {b.nr}</strong>
                  <FormatText text={b.text} kompakt />
                  {d.abstimmen && (
                    <div className="portal-sig__gross">
                      {STIMMEN.map((x) => (
                        <Button key={x.s} design={b.stimmen?.meine === x.s ? x.design === 'Default' ? 'Emphasized' : x.design : 'Default'} disabled={busy} aria-pressed={b.stimmen?.meine === x.s}
                                onClick={() => lauf(() => api.post(`${VS}/eintraege/${b.id}/stimme`, { stimme: x.s, weg: 'QR' }))}>{x.text}</Button>
                      ))}
                    </div>
                  )}
                  {b.stimmen && b.stimmen.abgegeben > 0 && <Text className="portal-muted portal-small">Bisher digital: Ja {b.stimmen.ja} · Nein {b.stimmen.nein} · Enthaltung {b.stimmen.enthaltung}</Text>}
                </div>
              ))}
            </section>
          )}

          {d.vorstand && d.signaturen && (
            <section className="portal-sig__block">
              <Title level="H4">Deine Signatur zum Protokoll</Title>
              <Text className="portal-muted">{d.signaturen.stand_text}</Text>
              {eigene && (
                <MessageStrip design={eigene.aktuell ? 'Positive' : 'Critical'} hideCloseButton>
                  Deine Signatur: {votumVon(eigene.votum).text} am {zeit(eigene.erstellt_am)}{eigene.kommentar ? ` – „${eigene.kommentar}“` : ''}
                  {eigene.aktuell ? '' : ' (das Protokoll wurde danach geändert – bitte neu signieren)'}
                </MessageStrip>
              )}
              {d.signaturen.offen ? (
                <>
                  <div className="portal-sig__gross portal-sig__gross--votum" role="radiogroup" aria-label="Meinung zum Protokoll">
                    {VOTUM.map((x) => (
                      <Button key={x.v} icon={x.icon} design={v === x.v ? x.design === 'Default' ? 'Emphasized' : x.design : 'Default'} role="radio" aria-checked={v === x.v} onClick={() => setV(x.v)}>{x.text}</Button>
                    ))}
                  </div>
                  <Label for="sig-k">Kommentar (freiwillig)</Label>
                  <TextArea id="sig-k" rows={3} growing growingMaxRows={8} maxlength={2000} value={k} onInput={(e) => setK(e.target.value)} />
                  <Button design="Emphasized" icon="signature" disabled={!v || busy} style={{ height: '3rem' }}
                          onClick={() => v && lauf(async () => { const r = await api.post<{ text: string }>(`${VS}/sitzungen/${sid}/signatur`, { votum: v, kommentar: k || null, weg: 'QR' }); setV(null); setK(''); return r; })}>
                    {eigene ? 'Neu signieren' : 'Signieren'}
                  </Button>
                </>
              ) : <Text className="portal-muted">{d.sitzung.status === 'FREIGEGEBEN' ? 'Das Protokoll ist freigegeben – signiert wird vorher.' : 'Signiert wird das fertige Protokoll (im Entwurf).'}</Text>}
            </section>
          )}

          {d.tops.length > 0 && (
            <section className="portal-sig__block">
              <Title level="H4">Protokoll</Title>
              {d.tops.map((t) => (
                <div key={t.nr} className="portal-sig__top">
                  <strong>TOP {t.nr} {t.titel}{t.status === 'VERTAGT' ? ' (vertagt)' : ''}</strong>
                  {t.text && <FormatText text={t.text} />}
                  {t.eintraege.map((e) => (
                    <div key={e.id} className={`portal-vs__eintrag portal-vs__eintrag--${e.art.toLowerCase()}`}>
                      <span className="portal-vs__art">{e.art === 'BESCHLUSS' ? `Beschluss ${e.nr}` : e.art === 'AUFGABE' ? 'Aufgabe' : 'Info'}</span>
                      <span className="portal-vs__etext">
                        <FormatText text={e.text} kompakt />
                        {e.art === 'BESCHLUSS' && abstimmung(e) && <span className="portal-muted">{abstimmung(e)}</span>}
                        {e.art === 'AUFGABE' && <span className="portal-muted">{[e.verantwortlich, e.faellig && `bis ${dat(e.faellig)}`].filter(Boolean).join(' · ')}</span>}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </AppPage>
  );
}
