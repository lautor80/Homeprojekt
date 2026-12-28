import { useEffect, useState } from 'react';
import { BusyIndicator, Button, DatePicker, Dialog, Label, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO, eur } from '../util';
import { GiroCodeBild, KopierZeile } from '../zahlung/GiroCode';

interface Zahlung {
  titel: string; empfaenger: string; iban: string | null; iban_text: string | null; bic: string | null; betrag: number; zweck: string;
  qr: string | null; hinweis: string | null; hinweise: string[];
}

/**
 * Trainerentgelt überweisen: Zahlungsdaten und QR-Code zum Scannen mit der Banking-App. Der Code steht nur hier, nicht auf dem
 * Zeitnachweis. „Als bezahlt kennzeichnen“ ist derselbe Schritt wie der Knopf „Bezahlt“ in der Trainerübersicht.
 */
export function TrainerZahlung({ adrnr, trainer, monat, datum, onDatum, onBezahlt, onClose }: {
  adrnr: string; trainer: string; monat: string; datum: string; onDatum: (d: string) => void; onBezahlt: () => void; onClose: () => void;
}) {
  const [d, setD] = useState<Zahlung | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.get<Zahlung>(`${TCO}/jt/nachweis/zahlung?adrnr=${adrnr}&monat=${monat}`).then(setD).catch((e) => setError((e as Error).message));
  }, [adrnr, monat]);
  return (
    <Dialog open headerText={`Überweisen – ${trainer}`} style={{ width: DIALOG_BREITE.S }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {d?.qr && <Button design="Emphasized" icon="paid-leave" disabled={!datum} onClick={onBezahlt}>Als bezahlt kennzeichnen</Button>}
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      {error && <MessageStrip design="Critical" hideCloseButton>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block' }} />) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <Text>{d.titel}</Text>
          {d.hinweis && <MessageStrip design="Critical" hideCloseButton>{d.hinweis}</MessageStrip>}
          {d.hinweise.map((h) => <MessageStrip key={h} design="Information" hideCloseButton>{h}</MessageStrip>)}
          {d.qr && <GiroCodeBild qr={d.qr} betrag />}
          <div style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.25rem 0.75rem', alignItems: 'center' }}>
            <KopierZeile label="Empfänger" wert={d.empfaenger} />
            <KopierZeile label="IBAN" wert={d.iban_text} kopie={d.iban} />
            {d.bic && <KopierZeile label="BIC" wert={d.bic} />}
            <KopierZeile label="Betrag" wert={eur(d.betrag)} kopie={d.betrag.toFixed(2).replace('.', ',')} />
            <KopierZeile label="Verwendungszweck" wert={d.zweck} />
            {d.qr && <>
              <Label showColon>Bezahlt am</Label>
              <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={datum} style={{ width: '10rem' }} accessibleName="Bezahlt am" onChange={(e) => onDatum(e.detail.value)} />
            </>}
          </div>
        </div>
      )}
    </Dialog>
  );
}
