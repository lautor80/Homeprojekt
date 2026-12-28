import { Button, Label, Text } from '@ui5/webcomponents-react';
import { toast } from '@core/toast';

/** Überweisungsangabe mit Kopier-Knopf – zwei Zellen für ein Raster aus Beschriftung und Wert */
export function KopierZeile({ label, wert, kopie }: { label: string; wert: string | null; kopie?: string | null }) {
  const kopieren = () => navigator.clipboard?.writeText(kopie ?? wert ?? '').then(() => toast(`${label} kopiert.`)).catch(() => undefined);
  return (
    <>
      <Label showColon>{label}</Label>
      <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', minWidth: 0 }}>
        <Text style={{ wordBreak: 'break-word' }}>{wert || '–'}</Text>
        {wert && <Button design="Transparent" icon="copy" tooltip={`${label} kopieren`} onClick={kopieren} />}
      </span>
    </>
  );
}

/** QR-Code (GiroCode) einer Überweisung mit Anleitung für die Banking-App */
export function GiroCodeBild({ qr, betrag }: { qr: string; betrag: boolean }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <img src={qr} alt="QR-Code für die Überweisung (GiroCode)" style={{ width: 'min(16rem, 70vw)', height: 'auto', background: '#fff', padding: '0.5rem', borderRadius: '0.5rem' }} />
      <div className="portal-muted portal-small">In der Banking-App „Fotoüberweisung“ bzw. „QR-Code scannen“ wählen – Empfänger, IBAN{betrag ? ', Betrag' : ''} und Verwendungszweck werden übernommen.</div>
    </div>
  );
}
