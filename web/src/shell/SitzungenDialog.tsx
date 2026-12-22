import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, MessageStrip, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '../components/DialogFuss';
import { api } from '../api';
import { fmtDateTime } from '../components/ChangeHistory';
import { toast } from '../toast';
import { DIALOG_BREITE } from '../geraet';

interface Sitzung {
  id: string; angemeldet: string; zuletztAktiv: string; ablauf: string; ip: string | null; geraet: string;
  zweifaktor: boolean; gewechselt: boolean; diese: boolean;
}
interface Anmeldung { zeit: string; ip: string | null; geraet: string; ergebnis: string; text: string; info: string | null }
interface Stand { sitzungen: Sitzung[]; anmeldungen: Anmeldung[]; inaktivMinuten: number }

const FEHLER = new Set(['FALSCH', 'UNBEKANNT', 'CODE_FALSCH', 'GESPERRT']);

/**
 * Benutzermenü → „Meine Sitzungen“ (Sicherheitsprüfung 21.12.2026): Wo bin ich angemeldet? Einzelne fremde Sitzungen oder alle
 * anderen beenden („überall abmelden“), dazu die letzten Anmeldungen und Fehlversuche am eigenen Konto. Server: routes/sicherheit.ts.
 */
export function SitzungenDialog({ onClose }: { onClose: () => void }) {
  const [stand, setStand] = useState<Stand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Stand>('/api/auth/sitzungen').then(setStand).catch((e) => setError((e as Error).message));
  useEffect(() => { laden(); }, []);

  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setError(null);
    try { toast((await fn()).text); await laden(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const andere = stand?.sitzungen.filter((s) => !s.diese).length ?? 0;
  const fehlversuche = stand?.anmeldungen.filter((a) => FEHLER.has(a.ergebnis)).length ?? 0;
  return (
    <Dialog open headerText="Meine Sitzungen" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Negative" icon="log" disabled={!andere} loading={busy}
                      onClick={() => tun(() => api.post('/api/auth/sitzungen/abmelden'))}>Überall sonst abmelden</Button>
              <Button design="Emphasized" onClick={onClose}>Schließen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      {!stand ? <BusyIndicator active /> : (
        <>
          <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
            Hier siehst du jedes Gerät, auf dem du gerade angemeldet bist. Kennst du eines nicht, beende es und ändere dein Kennwort.
            {stand.inaktivMinuten ? ` Ohne Bedienung endet eine Sitzung nach ${stand.inaktivMinuten} Minuten.` : ''}
          </Text>
          {fehlversuche > 0 && (
            <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>
              {fehlversuche} fehlgeschlagene Anmeldeversuche an deinem Konto (unten aufgeführt). Warst du das nicht, ändere dein Kennwort
              und richte die Zwei-Faktor-Anmeldung ein.
            </MessageStrip>
          )}
          <div className="portal-sitzungen">
            {stand.sitzungen.map((s) => (
              <div key={s.id} className="portal-sitzung" data-diese={s.diese || undefined}>
                <div>
                  <strong>{s.geraet}</strong>{s.diese ? ' · dieses Gerät' : ''}{s.zweifaktor ? ' · mit zweitem Faktor' : ''}{s.gewechselt ? ' · Benutzer gewechselt' : ''}
                  <div className="portal-muted portal-small">
                    Angemeldet {fmtDateTime(s.angemeldet)} · zuletzt aktiv {fmtDateTime(s.zuletztAktiv)}{s.ip ? ` · Adresse ${s.ip}` : ''}
                  </div>
                </div>
                {!s.diese && <Button design="Transparent" icon="decline" disabled={busy} style={{ flex: 'none' }}
                                     onClick={() => tun(() => api.del(`/api/auth/sitzungen/${s.id}`))}>Beenden</Button>}
              </div>
            ))}
          </div>
          <Title level="H6" style={{ margin: '1rem 0 0.25rem' }}>Letzte Anmeldungen</Title>
          {stand.anmeldungen.length === 0
            ? <Text className="portal-muted">Noch keine Einträge.</Text>
            : (
              <ul className="portal-anmeldeliste">
                {stand.anmeldungen.map((a, i) => (
                  <li key={i} data-fehler={FEHLER.has(a.ergebnis) || undefined}>
                    <span>{fmtDateTime(a.zeit)}</span> <strong>{a.text}</strong>
                    <span className="portal-muted"> · {a.geraet}{a.ip ? ` · ${a.ip}` : ''}{a.info ? ` · ${a.info}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
        </>
      )}
    </Dialog>
  );
}
