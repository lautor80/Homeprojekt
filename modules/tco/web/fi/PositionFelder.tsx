import type { ReactNode } from 'react';
import { Button, Input, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { KontoBox } from './FiDialoge';
import type { Konto } from './typen';

/**
 * Eine Position der Kontierung: Gegenkonto, Betrag, Entfernen, Text. Gemeinsamer Baustein für Bankimport, manuelle Buchung,
 * „Bankumsätze buchen“ und „Kontierung ändern“ – damit das Aufteilen überall gleich aussieht und bedient wird.
 */
export function PositionFelder({ nr, konten, ohne, wert, mehrere, betragFest, onChange, onEntfernen, children }: {
  /** laufende Nummer ab 1 */ nr: number; konten: Konto[]; /** Buchungskonto, als Gegenkonto nicht wählbar */ ohne?: string;
  wert: { gkonto: string; eingabe: string; text?: string | null };
  /** mehr als eine Position: Betrag, Text und Entfernen zeigen */ mehrere: boolean;
  /** Betrag nur anzeigen (Position 1 trägt den Rest) */ betragFest?: string;
  onChange: (p: { gkonto?: string; abzug?: boolean; eingabe?: string; text?: string }) => void; onEntfernen?: () => void; children?: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem', minWidth: 0 }}>
      <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
        <KontoBox konten={konten} value={wert.gkonto} ohne={ohne} style={{ flex: 1, minWidth: 0 }} placeholder="Gegenkonto wählen …"
                  onChange={(k) => { if (k !== wert.gkonto) onChange({ gkonto: k, abzug: false }); }} />
        {mehrere && (betragFest !== undefined ? <Text style={{ width: '6.5rem', flex: 'none', textAlign: 'right' }}>{betragFest}</Text>
          : <Input accessibleName={`Betrag Position ${nr}`} value={wert.eingabe} placeholder="Betrag" style={{ width: '6.5rem', flex: 'none' }} onInput={(e) => onChange({ eingabe: e.target.value })} />)}
        {mehrere && onEntfernen && <Button design="Transparent" icon="decline" tooltip="Position entfernen" accessibleName={`Position ${nr} entfernen`} onClick={onEntfernen} />}
      </div>
      {wert.gkonto && !konten.some((x) => x.konto === wert.gkonto && x.aktiv) && (
        <ObjectStatus state="Negative" showDefaultIcon>{konten.some((x) => x.konto === wert.gkonto) ? 'nicht in Verwendung' : 'nicht im Kontenstamm'}</ObjectStatus>
      )}
      {mehrere && <Input accessibleName={`Text Position ${nr}`} value={wert.text ?? ''} placeholder="Text der Position" maxlength={60} style={{ width: '100%' }} onInput={(e) => onChange({ text: e.target.value })} />}
      {children}
    </div>
  );
}
