import { useState } from 'react';
import { CheckBox, ObjectStatus } from '@ui5/webcomponents-react';

/** Haken „Rechnung da“ einer Fahrt (Auftragsliste, Auftrag); ohne onChange nur Anzeige */
export function FahrtHaken({ da, name, kurz, onChange }: { da: boolean; name: string; kurz?: boolean; onChange?: (da: boolean) => Promise<void> }) {
  const [laeuft, setLaeuft] = useState(false);
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <CheckBox checked={da} readonly={!onChange} disabled={laeuft} text={kurz ? (da ? 'da' : 'fehlt') : da ? 'Rechnung da' : 'Rechnung fehlt'} valueState={da ? 'None' : 'Critical'}
                accessibleName={`Rechnung des Unternehmers zu ${name} ist da`}
                onChange={(e) => { if (!onChange) return; setLaeuft(true); void onChange(e.target.checked).finally(() => setLaeuft(false)); }} />
    </span>
  );
}

/** „2 von 4 Rechnungen da“ */
export function FahrtStand({ da, alle, komplett, kurz }: { da: number; alle: number; komplett: boolean; kurz?: boolean }) {
  return (
    <ObjectStatus state={komplett ? 'Positive' : 'Critical'} title="Rechnungen der Unternehmer zu den Fahrten dieses Auftrags">{da} von {alle} {kurz ? 'da' : 'Rechnungen da'}</ObjectStatus>
  );
}
