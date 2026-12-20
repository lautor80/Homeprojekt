import { Label, Option, Select, Text } from '@ui5/webcomponents-react';

/**
 * Feld „Abrechnung“ eines Hallen-Abos (20.12.2026): als Serie (Abo-Preis, eine Rechnung) oder je Termin (Einzelabrechnung).
 * Nur für die Folgesaison und nur, solange nichts abgerechnet ist – sonst gesperrt mit Grund. Mitglieder sehen das Feld nie
 * (nur Saisonplan, Abo-Liste → Termine, Serie buchen und „Für Mitglied reservieren“ zeigen es; alle brauchen tco.platz:admin).
 * Einmal gebaut, überall genutzt: Saisonplan, Termine-Dialog, Reservieren und Serie buchen.
 */
export const ABRECHNUNG_HINWEIS = 'Je Termin: Jeder Termin wird einzeln berechnet, das Mitglied kann einzelne Termine selbst stornieren. '
  + 'Die Wahl wird bei der Verlängerung übernommen. Mitglieder sehen dieses Feld nicht.';

export function AbrechnungFeld({ einzel, sperre, titel = 'Abrechnung', disabled, onWahl, hinweis = true }: {
  einzel: boolean;
  /** Grund, warum das Feld nicht mehr eingabebereit ist (laufende Saison, schon abgerechnet …) – null = änderbar */
  sperre?: string | null;
  titel?: string;
  disabled?: boolean;
  onWahl: (einzel: boolean) => void;
  hinweis?: boolean;
}) {
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
      <Label>{titel}</Label>
      <Select style={{ width: '20rem', maxWidth: '100%' }} disabled={!!sperre || disabled} accessibleName={titel}
              onChange={(e) => onWahl((e.detail.selectedOption as HTMLElement).dataset.k === 'einzel')}>
        <Option data-k="serie" selected={!einzel}>als Serie (Abo-Preis, eine Rechnung)</Option>
        <Option data-k="einzel" selected={einzel}>je Termin (Einzelabrechnung)</Option>
      </Select>
      {sperre ? <Text className="portal-muted portal-small">Nicht änderbar: {sperre}</Text>
        : hinweis && <Text className="portal-muted portal-small">{ABRECHNUNG_HINWEIS}</Text>}
    </span>
  );
}
