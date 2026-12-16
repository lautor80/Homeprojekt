import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, Dialog, MessageStrip, ObjectStatus, Text, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { FussLeiste } from '@core/components/DialogFuss';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat } from '../util';
import { VS } from './typen';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Anwesenheit der Mitglieder bei Sitzung und Generalversammlung per QR-Code.
 *  - AnwesenheitAbschnitt (Sitzungsseite): Erfassung öffnen/schließen, QR-Code groß zeigen (Beamer, Ausdruck), Liste der
 *    Anwesenden, Eintrag von Hand.
 *  - AnwesenheitScan (/tco/anwesenheit?s=…&c=…): die Seite, die das Mitglied nach dem Scannen mit dem eigenen Handy sieht.
 */
interface Anwesender { adrnr: string; name: string; weg: 'QR' | 'HAND'; erfasst_am: string; erfasst_von: string | null }
interface Daten {
  offen: boolean; liste: Anwesender[]; anzahl: number; link: string | null; qr: string | null; portal_fehlt: boolean; pflege: boolean;
  mitglieder: { adrnr: string; name: string }[];
}
const uhr = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

export function AnwesenheitAbschnitt({ sitzungId, titel }: { sitzungId: number; titel: string }) {
  const [d, setD] = useState<Daten | null>(null);
  const [gross, setGross] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Daten>(`${VS}/sitzungen/${sitzungId}/anwesenheit`).then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, [sitzungId]); // eslint-disable-line react-hooks/exhaustive-deps
  // solange die Erfassung offen ist, die Liste laufend erneuern – die Leitung sieht, wer gerade gescannt hat
  useEffect(() => {
    if (!d?.offen) return undefined;
    const t = window.setInterval(laden, 10_000);
    return () => window.clearInterval(t);
  }, [d?.offen, sitzungId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function lauf(fn: () => Promise<{ text: string }>) {
    setBusy(true); setError(null);
    try { const r = await fn(); toast(r.text, 5000); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const erfassung = (offen: boolean, neu = false) => lauf(() => api.post<{ text: string }>(`${VS}/sitzungen/${sitzungId}/anwesenheit/erfassung`, { offen, neu }));
  const setze = (adrnr: string, dabei: boolean) => lauf(() => api.post<{ text: string }>(`${VS}/sitzungen/${sitzungId}/anwesenheit`, { adrnr, dabei }));
  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  if (!d.pflege && !d.anzahl) return null;
  return (
    <Section title="Anwesenheit der Mitglieder" count={d.anzahl}
             status={d.offen ? <ObjectStatus state="Positive">Erfassung offen</ObjectStatus> : undefined}
             actions={d.pflege ? <>
               {d.offen && d.qr && <Button design="Emphasized" icon="qr-code" onClick={() => setGross(true)}>QR-Code zeigen</Button>}
               {d.offen
                 ? <Button design="Transparent" disabled={busy} onClick={() => erfassung(false)}>Erfassung schließen</Button>
                 : <Button icon="qr-code" disabled={busy} onClick={() => erfassung(true)}>Erfassung per QR-Code öffnen</Button>}
             </> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {d.portal_fehlt && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>Die Adresse des Portals ist in den Einstellungen nicht hinterlegt – ohne sie gibt es keinen QR-Code.</MessageStrip>}
      {d.pflege && (
        <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.5rem' }}>
          Erfassung öffnen, QR-Code zeigen (Beamer oder Ausdruck): Jedes Mitglied scannt ihn mit dem eigenen Handy, meldet sich im Portal an und bestätigt.
          Nach Beginn die Erfassung schließen – danach trägt der Code niemanden mehr ein.
        </Text>
      )}
      {d.liste.length === 0 ? <Empty>Noch niemand eingetragen.</Empty> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(15rem, 1fr))', gap: '0.25rem 1rem' }}>
          {d.liste.map((a) => (
            <div key={a.adrnr} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ flex: 1 }}>{a.name} <span className="portal-muted portal-small">{a.weg === 'QR' ? `${uhr(a.erfasst_am)} Uhr` : 'von Hand'}</span></span>
              {d.pflege && <Button design="Transparent" icon="decline" tooltip="Eintrag entfernen" accessibleName={`${a.name} entfernen`} disabled={busy} onClick={() => setze(a.adrnr, false)} />}
            </div>
          ))}
        </div>
      )}
      {d.pflege && (
        <AuswahlBox eintraege={d.mitglieder.filter((m) => !d.liste.some((a) => a.adrnr === m.adrnr)).map((m) => ({ key: m.adrnr, text: m.name }))} wert="" max={60}
                    placeholder="Mitglied von Hand eintragen …" style={{ width: 'min(24rem, 100%)', marginTop: '0.5rem' }} onWaehle={(k) => { if (k) setze(k, true); }} />
      )}
      {gross && d.qr && (
        <Dialog open headerText={`Anwesenheit: ${titel}`} onClose={() => setGross(false)} style={{ width: DIALOG_BREITE.L }}
                footer={<FussLeiste startContent={<Button design="Transparent" disabled={busy} tooltip="Vergibt einen neuen Code – ein abfotografierter oder weitergegebener gilt dann nicht mehr" onClick={() => erfassung(true, true)}>Neuer Code</Button>}
                                    endContent={<><Button icon="print" onClick={() => window.print()}>Drucken</Button><Button design="Emphasized" onClick={() => setGross(false)}>Schließen</Button></>} />}>
          <div style={{ textAlign: 'center' }}>
            <Title level="H3">Bitte scannen und Anwesenheit bestätigen</Title>
            <img src={d.qr} alt="QR-Code zur Anwesenheit" style={{ width: 'min(28rem, 80vw)', height: 'auto', margin: '0.5rem auto', display: 'block' }} />
            <Text>Kamera des Handys auf den Code richten, im Vereinsportal anmelden, „Ich bin da“ antippen.</Text>
            <div style={{ marginTop: '0.75rem' }}><ObjectStatus state="Information">{d.anzahl} eingetragen</ObjectStatus></div>
          </div>
        </Dialog>
      )}
    </Section>
  );
}

interface Scan { sitzung: { id: number; titel: string; datum: string; ort: string | null }; mitglied: string | null; eingetragen: boolean }

/** Seite nach dem Scannen des QR-Codes: Sitzung anzeigen und die eigene Anwesenheit bestätigen */
export function AnwesenheitScan() {
  const [params] = useSearchParams();
  const s = params.get('s') ?? '', c = params.get('c') ?? '';
  const [d, setD] = useState<Scan | null>(null);
  const [fertig, setFertig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!s || !c) { setError('Dieser Link ist unvollständig – bitte den QR-Code noch einmal scannen.'); return; }
    api.get<Scan>(`${VS}/anwesenheit/scan?s=${encodeURIComponent(s)}&c=${encodeURIComponent(c)}`).then(setD).catch((e) => setError((e as Error).message));
  }, [s, c]);
  async function bestaetigen() {
    setBusy(true); setError(null);
    try { const r = await api.post<{ text: string }>(`${VS}/anwesenheit/scan`, { s: Number(s), c }); setFertig(r.text); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <AppPage title="Anwesenheit" subtitle="Anwesenheit bei Sitzung oder Generalversammlung bestätigen">
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <div style={{ maxWidth: '32rem', margin: '1rem auto', textAlign: 'center', display: 'grid', gap: '0.75rem' }}>
          <Title level="H2">{d.sitzung.titel}</Title>
          <Text>{dat(d.sitzung.datum)}{d.sitzung.ort ? ` · ${d.sitzung.ort}` : ''}</Text>
          {fertig || d.eingetragen ? (
            <MessageStrip design="Positive" hideCloseButton>{fertig ?? 'Sie stehen bereits auf der Anwesenheitsliste.'}</MessageStrip>
          ) : d.mitglied ? (
            <>
              <Text>Angemeldet als <strong>{d.mitglied}</strong></Text>
              <Button design="Emphasized" disabled={busy} style={{ height: '3.5rem', fontSize: '1.125rem' }} onClick={bestaetigen}>Ich bin da</Button>
            </>
          ) : (
            <MessageStrip design="Critical" hideCloseButton>Dein Benutzer ist keinem Mitglied zugeordnet. Bitte bei der Sitzungsleitung melden – sie trägt dich von Hand ein.</MessageStrip>
          )}
        </div>
      )}
    </AppPage>
  );
}
