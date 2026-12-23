import { FlexBox, Label, RadioButton, Text } from '@ui5/webcomponents-react';

/** Wortlaut der Foto-Einwilligung – gleich im Portal und auf der Seite zum persönlichen Link, sinngleich mit dem Mitgliedsantrag */
export function FotoText({ verein }: { verein: string }) {
  return (
    <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
      Bei Turnieren, Festen und im Training entstehen Fotos. Der {verein} möchte sie in Vereinsmedien zeigen, zum Beispiel auf der Homepage und in den
      sozialen Medien des Vereins. Das ist <b>freiwillig</b>: Ein Nein hat keine Nachteile, und du kannst deine Antwort jederzeit unter „Meine Daten“
      oder beim Vorstand ändern. Ein Widerruf gilt ab dann für die Zukunft.
    </Text>
  );
}

/** Ja/Nein für eine Person – ohne Vorauswahl */
export function FotoAntwort({ name, gruppe, wert, onChange }: { name: string; gruppe: string; wert: boolean | undefined; onChange: (w: boolean) => void }) {
  return (
    <div role="radiogroup" aria-label={name} style={{ marginBottom: '0.5rem' }}>
      <Label>{name}</Label>
      <FlexBox direction="Column">
        <RadioButton name={gruppe} wrappingType="Normal" text="Ja, Fotos dürfen veröffentlicht werden" checked={wert === true} onChange={() => onChange(true)} />
        <RadioButton name={gruppe} wrappingType="Normal" text="Nein, bitte nicht veröffentlichen" checked={wert === false} onChange={() => onChange(false)} />
      </FlexBox>
    </div>
  );
}
