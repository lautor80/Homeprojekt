import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BusyIndicator, Button, CheckBox, Dialog, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import './spielerdaten.css';

/**
 * nuLiga-Austritte (Sportwart, einmal im Jahr im Januar): Mitglieder mit überschrittenem Austrittsdatum gesammelt in nuLiga
 * entfernen. „Prüfen“ liest die namentlichen Mannschaftsmeldungen (TC Oberthal und SG Altenkessel/Oberthal) aus nuLiga und
 * bewertet jede Person; freigegebene werden kopiert und mit dem Browser-Skript in nuLiga abgearbeitet (Spiellizenz löschen,
 * Mitgliedschaft beenden). Gemeldete werden nicht angefasst. Das Ergebnis meldet das Skript zurück.
 */
const A = `${TCO}/sport/nuliga-austritte`;

type Ergebnis = 'geloescht' | 'vorgemerkt' | 'gemeldet' | 'nicht_gefunden' | 'uebersprungen' | 'fehler' | 'erledigt';
type Status = 'bereit' | 'ohne_id' | 'gemeldet' | 'zeitraum';
interface Letztes { ergebnis: Ergebnis; lizenz: string | null; text: string | null; am: string; von: string }
interface Kandidat { adrnr: string; nachname: string; vorname: string; geburtsdatum: string | null; austritt: string; id_nr: string | null; mitglnrn: string; letztes: Letztes | null }
interface Bewertet extends Kandidat { status: Status; meldung: string | null; auswaehlbar: boolean }
interface Stand { heute: string; zeitraum: boolean; kandidaten: Kandidat[]; protokoll: { adrnr: string; name: string; austritt: string | null; ergebnis: Ergebnis; ergebnisText: string; lizenz: string | null; text: string | null; von: string; am: string }[] }
interface Vorschau { heute: string; zeitraum: boolean; personen: Bewertet[]; listen: string[]; fehler: string | null; anzahl: { gesamt: number; bereit: number; ohne_id: number; gemeldet: number; zeitraum: number } }

const STATUS: Record<Status, { text: string; state: 'Positive' | 'Critical' | 'Negative' | 'None' | 'Information' }> = {
  bereit: { text: 'bereit', state: 'Positive' },
  ohne_id: { text: 'ohne ID-Nr.', state: 'Critical' },
  gemeldet: { text: 'gemeldet – bleibt', state: 'Negative' },
  zeitraum: { text: 'außerhalb 1.12.–15.3.', state: 'None' },
};
const ERGEBNIS: Record<Ergebnis, { text: string; state: 'Positive' | 'Critical' | 'Negative' | 'None' | 'Information' }> = {
  geloescht: { text: 'in nuLiga gelöscht', state: 'Positive' },
  vorgemerkt: { text: 'nur vorgemerkt', state: 'Critical' },
  gemeldet: { text: 'gemeldet', state: 'Negative' },
  nicht_gefunden: { text: 'nicht gefunden', state: 'None' },
  uebersprungen: { text: 'übersprungen', state: 'None' },
  fehler: { text: 'Fehler', state: 'Negative' },
  erledigt: { text: 'von Hand erledigt', state: 'Information' },
};
const LIZENZ: Record<string, string> = { geloescht: 'Lizenz gelöscht', keine: 'keine Lizenz in der Lizenzlöschung', offen: 'Lizenz nicht gelöscht' };

function Tabelle({ kopf, children, leer }: { kopf: ReactNode[]; children: ReactNode; leer?: string }) {
  return (
    <div className="portal-sd__rahmen portal-tabrahmen">
      <table className="portal-sd__tabelle">
        <thead><tr>{kopf.map((k, i) => <th key={i}>{k}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
      {leer && <Text className="portal-muted" style={{ display: 'block', padding: '0.75rem 1rem' }}>{leer}</Text>}
    </div>
  );
}
const letztesText = (l: Letztes | null) => (l ? `${ERGEBNIS[l.ergebnis]?.text ?? l.ergebnis}${l.lizenz ? ` · ${LIZENZ[l.lizenz] ?? l.lizenz}` : ''}${l.text ? ` – ${l.text}` : ''} (${dat(l.am)})` : '');

export function NuligaAustritte() {
  const edit = useCan()('tco.nuligaaustritt:execute');
  const [stand, setStand] = useState<Stand | null>(null);
  const [v, setV] = useState<Vorschau | null>(null);
  const [wahl, setWahl] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hilfe, setHilfe] = useState(false);

  const laden = () => api.get<Stand>(A).then(setStand).catch((e) => setError(e.message));
  useEffect(() => { laden(); }, []);

  async function pruefen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<Vorschau>(`${A}/pruefen`, {});
      setV(r);
      setWahl(new Set(r.personen.filter((p) => p.status === 'bereit').map((p) => p.adrnr)));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function kopieren() {
    setBusy(true); setError(null);
    try {
      const d = await api.post<{ personen: unknown[]; gueltig_bis: string }>(`${A}/lauf`, { adrnrs: [...wahl] });
      await navigator.clipboard.writeText(JSON.stringify(d));
      toast(`${d.personen.length} Personen kopiert – jetzt in nuLiga den Austrittslauf starten (zwei Tage gültig).`, 9000);
    } catch (e) { setError((e as Error).message || 'Die Zwischenablage ist nicht erreichbar.'); } finally { setBusy(false); }
  }
  async function markieren(adrnrs: string[], erledigt: boolean) {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string }>(`${A}/markieren`, { adrnrs, erledigt });
      toast(r.text);
      setWahl(new Set()); setV(null);
      await laden();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  // ohne Prüfung: Kandidaten aus dem Portal (ohne Status), mit Prüfung: bewertete Personen
  const zeilen: (Kandidat & Partial<Bewertet>)[] = useMemo(() => v?.personen ?? stand?.kandidaten ?? [], [v, stand]);
  const waehlbar = zeilen.filter((z) => z.auswaehlbar);
  const alleAn = waehlbar.length > 0 && waehlbar.every((z) => wahl.has(z.adrnr));
  const zeitraum = v?.zeitraum ?? stand?.zeitraum ?? true;

  return (
    <AppPage title="nuLiga-Austritte" subtitle="Ausgetretene Mitglieder einmal im Jahr (Januar) gesammelt in nuLiga entfernen"
             actions={<Button design="Transparent" icon="sys-help" onClick={() => setHilfe(true)}>So geht&apos;s</Button>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {!zeitraum && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          nuLiga nimmt Lizenzlöschungen nur vom 1. Dezember bis 15. März an. Die Liste lässt sich ansehen, freigeben geht erst wieder ab 1. Dezember.
        </MessageStrip>
      )}
      {!stand ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <>
          <Section title={`Kandidaten (${zeilen.length})`} actions={edit ? <>
            <Button icon="inspection" disabled={busy || !stand.kandidaten.length} onClick={pruefen}>Meldelisten prüfen</Button>
            <Button design="Emphasized" icon="copy" disabled={busy || !v || !wahl.size || !zeitraum} onClick={kopieren}>Freigegebene für nuLiga kopieren ({wahl.size})</Button>
            <Button icon="accept" disabled={busy || !wahl.size} onClick={() => markieren([...wahl], true)} tooltip="z. B. schon von Hand in nuLiga entfernt">Als erledigt markieren</Button>
          </> : undefined}>
            {busy && <BusyIndicator active size="S" style={{ marginBottom: '0.5rem' }} />}
            {v && (
              <div className="portal-sd__zahlen">
                <ObjectStatus state="Positive" inverted>{v.anzahl.bereit} bereit</ObjectStatus>
                {v.anzahl.ohne_id > 0 && <ObjectStatus state="Critical" inverted>{v.anzahl.ohne_id} ohne ID-Nr.</ObjectStatus>}
                {v.anzahl.gemeldet > 0 && <ObjectStatus state="Negative" inverted>{v.anzahl.gemeldet} gemeldet – bleiben</ObjectStatus>}
                {v.anzahl.zeitraum > 0 && <ObjectStatus state="None" inverted>{v.anzahl.zeitraum} außerhalb des Löschzeitraums</ObjectStatus>}
                <Text className="portal-muted portal-small">geprüfte Meldelisten: {v.listen.length ? v.listen.join(' · ') : 'keine laufenden'}</Text>
              </div>
            )}
            {v?.fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{v.fehler} – zur Sicherheit ist nichts freigebbar.</MessageStrip>}
            {!v && stand.kandidaten.length > 0 && (
              <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.5rem' }}>
                „Meldelisten prüfen“ liest die namentlichen Mannschaftsmeldungen aus nuLiga. Erst danach lässt sich auswählen und freigeben.
              </Text>
            )}
            <Tabelle leer={zeilen.length ? undefined : 'Keine offenen Austritte – alle ausgetretenen Mitglieder der letzten fünf Jahre sind in nuLiga erledigt.'} kopf={[
              ...(edit && v ? [<CheckBox key="a" checked={alleAn} disabled={busy || !waehlbar.length} accessibleName="alle freigebbaren auswählen"
                                         onChange={(e) => setWahl(e.target.checked ? new Set(waehlbar.map((z) => z.adrnr)) : new Set())} />] : []),
              'Name', 'Geburtsdatum', 'Austritt', 'ID-Nr.', ...(v ? ['Prüfung'] : []), 'Letzter Lauf',
            ]}>
              {zeilen.map((z) => (
                <tr key={z.adrnr}>
                  {edit && v && (
                    <td style={{ width: '2.5rem' }}>
                      {z.auswaehlbar && (
                        <CheckBox checked={wahl.has(z.adrnr)} disabled={busy} accessibleName={`${z.nachname}, ${z.vorname} freigeben`}
                                  onChange={(e) => { const n = new Set(wahl); if (e.target.checked) n.add(z.adrnr); else n.delete(z.adrnr); setWahl(n); }} />
                      )}
                    </td>
                  )}
                  <td><b>{z.nachname}</b>, {z.vorname}{z.mitglnrn && <div className="portal-muted portal-small">Nr. {z.mitglnrn}</div>}</td>
                  <td>{dat(z.geburtsdatum)}</td>
                  <td>{dat(z.austritt)}</td>
                  <td>{z.id_nr ?? '–'}</td>
                  {v && <td>{z.status && <ObjectStatus state={STATUS[z.status].state}>{STATUS[z.status].text}</ObjectStatus>}
                    {z.meldung && <div className="portal-muted portal-small">{z.meldung}</div>}</td>}
                  <td className="portal-small">{letztesText(z.letztes)}</td>
                </tr>
              ))}
            </Tabelle>
          </Section>

          <Section title="Protokoll (letzte 13 Monate)">
            <Tabelle leer={stand.protokoll.length ? undefined : 'Noch kein Austrittslauf.'} kopf={['Name', 'Austritt', 'Ergebnis', 'Hinweis', 'Wann / wer', ...(edit ? [''] : [])]}>
              {stand.protokoll.map((p) => (
                <tr key={p.adrnr}>
                  <td><b>{p.name}</b></td>
                  <td>{dat(p.austritt)}</td>
                  <td><ObjectStatus state={ERGEBNIS[p.ergebnis]?.state ?? 'None'}>{p.ergebnisText}</ObjectStatus>{p.lizenz && <div className="portal-muted portal-small">{LIZENZ[p.lizenz] ?? p.lizenz}</div>}</td>
                  <td className="portal-small">{p.text}</td>
                  <td className="portal-small portal-muted">{p.am}<br />{p.von}</td>
                  {edit && <td><Button design="Transparent" icon="undo" disabled={busy} tooltip="Ergebnis zurücksetzen – wieder Kandidat" onClick={() => markieren([p.adrnr], false)} /></td>}
                </tr>
              ))}
            </Tabelle>
          </Section>
        </>
      )}
      {hilfe && <Hilfe onClose={() => setHilfe(false)} />}
    </AppPage>
  );
}

function Hilfe({ onClose }: { onClose: () => void }) {
  return createPortal(
    <Dialog open headerText="nuLiga-Austritte – so geht's" onClose={onClose} style={{ width: 'min(46rem, 96vw)' }}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      <ol style={{ lineHeight: 1.55, paddingLeft: '1.2rem' }}>
        <li><b>Einmal im Jahr im Januar</b> (nuLiga nimmt Lizenzlöschungen nur vom 1. Dezember bis 15. März an). Kandidaten sind alle Mitglieder,
          deren Austrittsdatum überschritten ist und die noch nicht in nuLiga entfernt sind.</li>
        <li><b>Meldelisten prüfen:</b> Das Portal liest die namentlichen Mannschaftsmeldungen der laufenden und kommenden Saisons des TC Oberthal und der
          SG Altenkessel/Oberthal. Wer dort steht, bleibt – auch seine Lizenz.</li>
        <li>Auswahl prüfen (Personen <b>ohne ID-Nr.</b> werden nur über Name und Geburtsdatum gefunden) und <b>Freigegebene für nuLiga kopieren</b>.</li>
        <li><b>Einmalig:</b> In Chrome die Erweiterung <b>Tampermonkey</b> installieren, dann
          {' '}<Button design="Transparent" icon="download" onClick={() => window.open(`${A}/austrittslauf.user.js`, '_blank')}>Browser-Skript installieren</Button>
          – beim ersten Melden ans Portal „Immer erlauben“.</li>
        <li>In nuLiga (stb.liga.nu) im Vereinsbereich anmelden. Unten rechts erscheint „TC-Vereinsportal → nuLiga-Austritte“: <b>Austrittslauf starten</b>.
          Je Person: Spiellizenz löschen, dann Mitgliedschaft beenden. Rückfragen von nuLiga beantwortet das Skript selbst – die Freigabe hast du im Portal erteilt.</li>
        <li>Das Ergebnis steht danach im Protokoll. <b>Nur vorgemerkt</b> heißt: nuLiga sieht noch eine Spielberechtigung, die der Verein nicht löschen kann
          (Lizenz beim Verband oder einem anderen Verein) – das klärt der STB. Sie bleiben Kandidaten und lassen sich im nächsten Jahr erneut versuchen.</li>
      </ol>
      <Text className="portal-muted portal-small">
        Das Skript läuft nur in deinem Browser auf stb.liga.nu; das Portal kennt kein nuLiga-Kennwort. Wer schon von Hand in nuLiga entfernt wurde:
        auswählen und „Als erledigt markieren“.
      </Text>
    </Dialog>,
    document.body,
  );
}
