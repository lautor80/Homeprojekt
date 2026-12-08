import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, MessageStrip, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { toast } from '@core/toast';
import { GR } from './typen';
import { fehlerMelden } from '@core/fehler';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Rolle in der Gruppe als Auswahl (statt Freitext): Werte aus der Liste „Rollen in Gruppen“ (Mitgliedergruppen →
 * „Rollen pflegen“). Ein Wert, den es in der Liste nicht mehr gibt, bleibt sichtbar, bis eine neue Rolle gewählt wird.
 */
let cache: Promise<string[]> | null = null;
const laden = (neu = false) => { if (neu || !cache) cache = api.get<string[]>(`${GR}/rollenwerte`).catch((e) => { cache = null; throw e; }); return cache; };

export function useRollenwerte(): [string[], () => void] {
  const [werte, setWerte] = useState<string[]>([]);
  const neu = () => { laden(true).then(setWerte).catch(fehlerMelden('Rollen')); };
  useEffect(() => { laden().then(setWerte).catch(fehlerMelden('Rollen')); }, []);
  return [werte, neu];
}

export function RolleAuswahl({ wert, werte, disabled, onWahl, label }: {
  wert: string | null; werte: string[]; disabled?: boolean; onWahl: (rolle: string) => void; label: string;
}) {
  const fremd = !!wert && !werte.includes(wert);
  return (
    <select className="portal-gr__rolle" value={wert ?? ''} disabled={disabled} aria-label={label}
            onChange={(e) => { if (e.target.value !== (wert ?? '')) onWahl(e.target.value); }}>
      <option value="">– keine Rolle –</option>
      {fremd && <option value={wert!}>{wert} (nicht mehr in der Liste)</option>}
      {werte.map((w) => <option key={w} value={w}>{w}</option>)}
    </select>
  );
}

/** Werteliste pflegen: ein Wert je Zeile, Reihenfolge = Reihenfolge im Dropdown */
export function RollenPflegen({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { laden(true).then((w) => setText(w.join('\n'))).catch((e) => setError(e.message)); }, []);
  async function speichern() {
    setBusy(true); setError(null);
    try {
      const r = await api.put<{ text: string; werte: string[] }>(`${GR}/rollenwerte`, { werte: (text ?? '').split('\n') });
      cache = Promise.resolve(r.werte); toast(r.text); onDone(); onClose();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText="Rollen in Gruppen" onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || text == null} onClick={speichern}>Speichern</Button>
              <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Ein Wert je Zeile – so erscheinen sie in der Auswahl. Werte, die noch Mitgliedern zugeordnet sind, lassen sich nicht entfernen.
        Eine geänderte Groß-/Kleinschreibung wird bei allen Mitgliedern übernommen. Wichtig: „Mannschaftsführer…“ berechtigt zu den Spielberichten der Mannschaft.
      </Text>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <TextArea rows={14} value={text ?? ''} disabled={text == null} onInput={(e) => setText(e.target.value)} style={{ width: '100%' }} />
    </Dialog>,
    document.body,
  );
}
