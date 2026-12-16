import { useState } from 'react';
import { MultiComboBox, MultiComboBoxItem, Option, Select } from '@ui5/webcomponents-react';
import { FieldBox, FormGrid } from '@core/components/FormFields';

/**
 * Empfänger wählen wie im Rundschreiben: alle aktiven Mitglieder, Mitglieder ausgewählter Gruppen oder nur Benutzer
 * ausgewählter Rollen, eingegrenzt nach Altersgruppe und Beitragsart, einzelne Personen dazu oder ausgeschlossen.
 * Gemeinsam genutzt von Rundschreiben und Umfragen; die Ermittlung steht im Server (rundschreiben/empfaenger.ts).
 */
export interface Auswahl { alle: boolean; gruppen: number[]; alter: '' | 'ERWACHSENE' | 'JUGEND'; arten: string[]; dazu: string[]; ohne: string[]; rollen: string[] }
export interface AuswahlWerte {
  gruppen: { id: number; name: string; pfad: string; ebene: number; gesamt: number }[]; arten: { art: string; text: string; anzahl: number }[];
  personen: { adrnr: string; name: string; mitglied: boolean }[]; benutzer: { key: string; name: string; rollen: string[] }[];
  rollen: { id: string; name: string; anzahl: number }[];
}
type Modus = 'ALLE' | 'GRUPPEN' | 'ROLLEN';
const gewaehlt = (e: { detail: { items: unknown } }) => (e.detail.items as HTMLElement[]).map((i) => i.dataset.k ?? '').filter(Boolean);

export function EmpfaengerAuswahl({ auswahl, werte: w, edit, onChange }: {
  auswahl: Auswahl; werte: AuswahlWerte | null; edit: boolean; onChange: (x: Partial<Auswahl>) => void;
}) {
  const [modusGewaehlt, setModus] = useState<Modus | null>(null);
  const rollen = auswahl.rollen ?? [];
  const modus: Modus = modusGewaehlt ?? (auswahl.alle ? 'ALLE' : auswahl.gruppen.length || !rollen.length ? 'GRUPPEN' : 'ROLLEN');
  const nachGruppen = modus === 'GRUPPEN';
  const nurRollen = modus === 'ROLLEN';
  const modusSetzen = (m: Modus) => { setModus(m); onChange(m === 'ALLE' ? { alle: true } : m === 'GRUPPEN' ? { alle: false } : { alle: false, gruppen: [] }); };
  const rollenName = (id: string) => w?.rollen.find((r) => r.id === id)?.name ?? id;
  return (
    <FormGrid>
      <FieldBox label="An">
        <Select disabled={!edit} onChange={(e) => modusSetzen(((e.detail.selectedOption as HTMLElement).dataset.k ?? 'ALLE') as Modus)}>
          <Option data-k="ALLE" selected={modus === 'ALLE'}>Alle aktiven Mitglieder</Option>
          <Option data-k="GRUPPEN" selected={modus === 'GRUPPEN'}>Mitglieder ausgewählter Gruppen</Option>
          <Option data-k="ROLLEN" selected={modus === 'ROLLEN'}>Nur Benutzer ausgewählter Rollen (z. B. Hallennutzer)</Option>
        </Select>
      </FieldBox>
      <FieldBox label={nurRollen ? 'Rollen (Berechtigungsgruppen)' : 'Zusätzlich Benutzer dieser Rollen'} required={nurRollen}>
        <MultiComboBox disabled={!edit} noTypeahead placeholder={nurRollen ? 'Rollen wählen' : 'keine'} onSelectionChange={(e) => onChange({ rollen: gewaehlt(e) })}>
          {w?.rollen.map((r) => <MultiComboBoxItem key={r.id} data-k={r.id} text={r.name} additionalText={`${r.anzahl}`} selected={rollen.includes(r.id)} />)}
        </MultiComboBox>
      </FieldBox>
      {nachGruppen && (
        <FieldBox label="Mitgliedergruppen (Untergruppen eingeschlossen)" required>
          <MultiComboBox disabled={!edit} noTypeahead placeholder="Gruppen wählen" onSelectionChange={(e) => onChange({ gruppen: gewaehlt(e).map(Number) })}>
            {w?.gruppen.map((g) => <MultiComboBoxItem key={g.id} data-k={g.id} text={g.pfad} additionalText={`${g.gesamt}`} selected={auswahl.gruppen.includes(g.id)} />)}
          </MultiComboBox>
        </FieldBox>
      )}
      <FieldBox label="Altersgruppe (nur Mitglieder)">
        <Select disabled={!edit || nurRollen} onChange={(e) => onChange({ alter: ((e.detail.selectedOption as HTMLElement).dataset.k ?? '') as Auswahl['alter'] })}>
          <Option data-k="" selected={auswahl.alter === ''}>Alle</Option>
          <Option data-k="ERWACHSENE" selected={auswahl.alter === 'ERWACHSENE'}>Erwachsene (ab 18 Jahren)</Option>
          <Option data-k="JUGEND" selected={auswahl.alter === 'JUGEND'}>Kinder und Jugendliche (unter 18)</Option>
        </Select>
      </FieldBox>
      <FieldBox label="Beitragsart (nur Mitglieder, leer = alle)">
        <MultiComboBox disabled={!edit || nurRollen} noTypeahead placeholder="Alle Beitragsarten" onSelectionChange={(e) => onChange({ arten: gewaehlt(e) })}>
          {w?.arten.map((a) => <MultiComboBoxItem key={a.art} data-k={a.art} text={a.text} additionalText={`${a.anzahl}`} selected={auswahl.arten.includes(a.art)} />)}
        </MultiComboBox>
      </FieldBox>
      <FieldBox label="Zusätzlich einzelne Personen">
        <MultiComboBox disabled={!edit} placeholder="Name suchen" onSelectionChange={(e) => onChange({ dazu: gewaehlt(e) })}>
          {w?.personen.map((x) => <MultiComboBoxItem key={x.adrnr} data-k={x.adrnr} text={x.name} additionalText={x.mitglied ? '' : 'Zahler/Elternteil'} selected={auswahl.dazu.includes(x.adrnr)} />)}
          {w?.benutzer.map((x) => <MultiComboBoxItem key={x.key} data-k={x.key} text={x.name} additionalText={x.rollen.map(rollenName).join(', ') || 'Benutzer'} selected={auswahl.dazu.includes(x.key)} />)}
        </MultiComboBox>
      </FieldBox>
      <FieldBox label="Diese Personen ausschließen">
        <MultiComboBox disabled={!edit} placeholder="Name suchen" onSelectionChange={(e) => onChange({ ohne: gewaehlt(e) })}>
          {w?.personen.map((x) => <MultiComboBoxItem key={x.adrnr} data-k={x.adrnr} text={x.name} selected={auswahl.ohne.includes(x.adrnr)} />)}
          {w?.benutzer.map((x) => <MultiComboBoxItem key={x.key} data-k={x.key} text={x.name} additionalText={x.rollen.map(rollenName).join(', ') || 'Benutzer'} selected={auswahl.ohne.includes(x.key)} />)}
        </MultiComboBox>
      </FieldBox>
    </FormGrid>
  );
}
