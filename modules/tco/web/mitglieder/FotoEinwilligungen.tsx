import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Link, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO } from '../util';

/** Mitglieder → Foto-Einwilligungen: wer Ja, Nein oder noch nichts gesagt hat, und die Anfrage per E-Mail an alle Offenen */
type Stand = 'OFFEN' | 'JA' | 'NEIN';
interface Zeile { adrnr: string; name: string; stand: Stand; am: string | null; email: string | null; minderjaehrig: boolean; angefragt_am: string | null; fehler: string | null; anfragbar: boolean }
const F = `${TCO}/mitglieder/foto-einwilligung`;
const TEXT: Record<Stand, string> = { OFFEN: 'Offen', JA: 'Ja', NEIN: 'Nein' };
const tag = (iso: string) => new Date(iso).toLocaleDateString('de-DE');

export function FotoEinwilligungen({ edit, onClose, onMitglied }: { edit: boolean; onClose: () => void; onMitglied: (adrnr: string) => void }) {
  const [d, setD] = useState<{ zeilen: Zeile[]; laeuft: boolean; abstand_tage: number } | null>(null);
  const [stand, setStand] = useState<Stand>('OFFEN');
  const [frage, setFrage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const laden = () => api.get<NonNullable<typeof d>>(F).then(setD).catch((e: Error) => setFehler(e.message));
  useEffect(() => { laden(); }, []);
  // während des Versands den Stand nachziehen
  useEffect(() => { if (!d?.laeuft) return; const t = window.setTimeout(laden, 3000); return () => window.clearTimeout(t); }, [d]);
  const anzahl = (s: Stand) => d?.zeilen.filter((z) => z.stand === s).length ?? 0;
  const anfragbar = d?.zeilen.filter((z) => z.anfragbar) ?? [];
  const liste = d?.zeilen.filter((z) => z.stand === stand) ?? [];
  async function senden() {
    setFrage(false); setBusy(true); setFehler(null);
    try { toast((await api.post<{ text: string }>(`${F}/anfragen`, {})).text, 6000); await laden(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Foto-Einwilligungen" style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {edit && <Button design="Emphasized" icon="email" disabled={busy || d?.laeuft || !anfragbar.length} onClick={() => setFrage(true)}>{d?.laeuft ? 'Versand läuft …' : `Offene per E-Mail fragen (${anfragbar.length})`}</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      <ConfirmDialog open={frage} title="Offene Mitglieder anschreiben" confirmText="E-Mails senden" onCancel={() => setFrage(false)} onConfirm={senden}
                     text={`${anfragbar.length} ${anfragbar.length === 1 ? 'Person bekommt' : 'Personen bekommen'} eine E-Mail mit einem persönlichen Link. Bei Kindern geht sie an die Person, die für sie zahlt. Den Text änderst du unter Administration → Einstellungen → E-Mail-Texte.`} />
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!d ? !fehler && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : (
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          <Text>Wer im Portal angemeldet ist, wird nach der Anmeldung einmal gefragt. Alle anderen erreichst du per E-Mail.</Text>
          <SegmentedButton accessibleName="Stand" onSelectionChange={(e) => setStand((e.detail.selectedItems[0] as HTMLElement).dataset.s as Stand)}>
            {(Object.keys(TEXT) as Stand[]).map((s) => <SegmentedButtonItem key={s} data-s={s} selected={s === stand}>{`${TEXT[s]} (${anzahl(s)})`}</SegmentedButtonItem>)}
          </SegmentedButton>
          {!liste.length ? <div className="portal-empty">{stand === 'OFFEN' ? 'Alle aktiven Mitglieder haben geantwortet.' : 'Keine Einträge.'}</div> : (
            <div>
              {liste.map((z) => (
                <div key={z.adrnr} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem 0.75rem', alignItems: 'baseline', padding: '0.4rem 0', borderBottom: '1px solid var(--sapList_BorderColor)' }}>
                  <Link onClick={() => onMitglied(z.adrnr)}>{z.name}</Link>
                  {z.minderjaehrig && <span className="portal-muted portal-small">minderjährig</span>}
                  <span className="portal-muted portal-small" style={{ marginLeft: 'auto' }}>
                    {z.stand !== 'OFFEN' ? (z.am ? `geantwortet am ${tag(z.am)}` : 'aus dem Mitgliedsstamm') : z.angefragt_am ? `angefragt am ${tag(z.angefragt_am)}` : z.email ? 'noch nicht angefragt' : ''}
                  </span>
                  {z.stand === 'OFFEN' && !z.email && <ObjectStatus state="Critical">keine E-Mail</ObjectStatus>}
                  {z.fehler && z.stand === 'OFFEN' && <ObjectStatus state="Negative">{z.fehler}</ObjectStatus>}
                </div>
              ))}
            </div>
          )}
          {stand === 'OFFEN' && <Text className="portal-muted portal-small">Wer angefragt wurde, bekommt frühestens nach {d.abstand_tage} Tagen eine weitere E-Mail. Ohne E-Mail-Adresse bitte persönlich fragen und die Antwort in den Stammdaten eintragen.</Text>}
        </div>
      )}
    </Dialog>
  );
}
