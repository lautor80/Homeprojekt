import { useState } from 'react';
import { Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FormGrid } from '@core/components/FormFields';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { DatumFeld, eur, heute, M, monatText, zahl, ZahlFeld } from './util';

/** „Zahlung fehlt“ an einer automatisch gebuchten Miete: gar nicht oder nur zum Teil eingegangen (Übersicht und Mieteinnahmen) */
export function ZahlungFehltDialog({ z, onClose }: { z: { id: number; name: string; monat: string; betrag: number }; onClose: (neu: boolean) => void }) {
  const [betrag, setBetrag] = useState('');
  const [datum, setDatum] = useState(heute());
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const teil = zahl(betrag);
  async function sichern() {
    setBusy(true); setFehler(null);
    try {
      await api.post(`${M}/zahlungen/${z.id}/fehlt`, { eingegangen: teil, datum });
      toast(teil ? 'Teilzahlung gebucht, der Rest ist offen' : 'Als offen vermerkt');
      onClose(true);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Zahlung fehlt" style={{ width: DIALOG_BREITE.S }} onClose={() => onClose(false)}
      footer={<FussLeiste endContent={<>
        <Button design="Emphasized" loading={busy} disabled={teil < 0 || teil >= z.betrag} onClick={sichern}>Als offen vermerken</Button>
        <Button onClick={() => onClose(false)}>Abbrechen</Button>
      </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <p style={{ marginTop: 0 }}>{z.name}, {monatText(z.monat)}: angenommen waren {eur(z.betrag)}. Kam ein Teil der Miete an, trage ihn ein, sonst lass das Feld leer.</p>
      <FormGrid>
        <ZahlFeld label="Eingegangen" value={betrag} onChange={setBetrag} />
        {teil > 0 && <DatumFeld label="Eingangsdatum" value={datum} onChange={setDatum} />}
      </FormGrid>
      {teil > 0 && teil < z.betrag && <p className="portal-muted">Offen bleiben {eur(z.betrag - teil)}.</p>}
      {teil >= z.betrag && <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.75rem' }}>Der Betrag deckt die Miete. Bestätige den Eingang stattdessen.</MessageStrip>}
    </Dialog>
  );
}
