import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dialog, Label, MessageStrip, Text, TextArea } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { TCO } from '../util';
import './kalender.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Vereinskalender → „nuLiga-Vereine“: interne nuLiga-Nummern (club=…) der Vereine, deren Spielpläne der Job
 * „Medenspiele aus nuLiga übernehmen“ liest – TC Oberthal (223) und z. B. die SG Altenkessel/Oberthal (42232).
 */
const K = `${TCO}/kalender/nuliga-vereine`;
interface Stand { text: string; vereine: string[] }

export function NuligaVereineDialog({ onClose, onGespeichert }: { onClose: () => void; onGespeichert: (t: string) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => { api.get<Stand>(K).then((s) => setText(s.text)).catch((e) => setError(e.message)).finally(() => setBusy(false)); }, []);
  const speichern = async () => {
    setBusy(true); setError('');
    try {
      const s = await api.put<Stand>(K, { text });
      onGespeichert(`nuLiga-Vereine gespeichert: ${s.vereine.join(', ')} – wirkt beim nächsten Lauf des Jobs „Medenspiele aus nuLiga übernehmen“.`);
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };
  return createPortal(
    <Dialog open headerText="nuLiga-Vereine" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy || !text.trim()} onClick={speichern}>Speichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <div className="portal-kal__form">
        {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
        <Text>
          Die Spieltermine dieser Vereine übernimmt der Job „Medenspiele aus nuLiga übernehmen“ in den Vereinskalender – mit Meldelisten
          und Zu-/Absage. Einzutragen ist die nuLiga-Nummer aus der Adresse der Vereinsseite auf stb.liga.nu (<b>club=…</b>), nicht die
          Vereinsnummer des Verbands; eine kopierte Adresse geht auch. Plätze sperren nur Spiele mit Spielort „Oberthal“.
        </Text>
        <Label required>nuLiga-Nummern (durch Komma getrennt)</Label>
        <TextArea rows={3} value={text} disabled={busy} onInput={(x) => setText(x.target.value)} placeholder="223, 42232" />
        <Text style={{ color: 'var(--sapContent_LabelColor)' }}>223 = TC Oberthal · 42232 = SG Altenkessel/Oberthal (VNr 835)</Text>
      </div>
    </Dialog>,
    document.body,
  );
}
