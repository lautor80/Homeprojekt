import { useEffect, useMemo, useState } from 'react';
import { Input, SuggestionItem, SuggestionItemGroup } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { VS, type PersonWahl, type Teilnehmer } from './typen';
import { suchbegriff, vorNach } from './namenSuche';

const TEXT_STATUS: Record<Teilnehmer['status'], string> = { ANWESEND: 'anwesend', OFFEN: 'Teilnahme offen', ENTSCHULDIGT: 'entschuldigt', FEHLT: 'fehlt' };
const RANG: Record<Teilnehmer['status'], number> = { ANWESEND: 0, OFFEN: 1, ENTSCHULDIGT: 2, FEHLT: 3 };

/**
 * Namensfeld der Vorstandssitzung (Issue 667) mit Livesuche: zuerst die Teilnehmer der Sitzung (Anwesende vorn, Vorstand vor
 * Gästen), ab zwei Buchstaben zusätzlich alle aktiven Mitglieder aus dem Mitgliederstamm (dieselbe Suche wie bei den Schritten).
 * Freitext bleibt erlaubt (z. B. „Präsentation“, externe Personen); mehrere Namen durch Komma – gesucht wird der letzte.
 */
export function NamenFeld({ value, onChange, teilnehmer, placeholder, accessibleName }: {
  value: string; onChange: (v: string) => void; teilnehmer: Teilnehmer[]; placeholder?: string; accessibleName?: string;
}) {
  const { vorne, begriff } = suchbegriff(value);
  const [mitglieder, setMitglieder] = useState<PersonWahl[]>([]);
  useEffect(() => {
    if (begriff.length < 2) { setMitglieder([]); return; }
    const t = setTimeout(() => api.get<{ personen: PersonWahl[] }>(`${VS}/personen/suche?q=${encodeURIComponent(begriff)}`)
      .then((r) => setMitglieder(r.personen.map((m) => ({ ...m, name: vorNach(m.name) })))).catch(() => setMitglieder([])), 250);
    return () => clearTimeout(t);
  }, [begriff]);

  const klein = begriff.toLowerCase();
  const sitzung = useMemo(() => teilnehmer
    .map((t) => ({ ...t, anzeige: vorNach(t.name) }))
    .filter((t) => !klein || t.anzeige.toLowerCase().includes(klein) || t.name.toLowerCase().includes(klein))
    .sort((a, b) => RANG[a.status] - RANG[b.status] || (a.art === b.art ? 0 : a.art === 'VORSTAND' ? -1 : 1) || a.anzeige.localeCompare(b.anzeige, 'de')),
  [teilnehmer, klein]);
  const inSitzung = new Set(sitzung.map((t) => t.adrnr).filter(Boolean));
  const namen = new Set(sitzung.map((t) => t.anzeige.toLowerCase()));
  const weitere = mitglieder.filter((m) => !inSitzung.has(m.adrnr) && !namen.has(m.name.toLowerCase()));
  const texte = new Set([...sitzung.map((t) => t.anzeige), ...weitere.map((m) => m.name)]);
  // genau der eingegebene Name: keine Vorschläge mehr aufdrängen
  const fertig = sitzung.length + weitere.length === 1 && (sitzung[0]?.anzeige ?? weitere[0]?.name)?.toLowerCase() === klein;

  return (
    <Input value={value} showSuggestions={!fertig} placeholder={placeholder ?? 'Name suchen …'} accessibleName={accessibleName} style={{ width: '100%' }}
           onInput={(e) => onChange(e.target.value)}
           onChange={(e) => {
             // Auswahl eines Vorschlags ersetzt den ganzen Feldinhalt – bei mehreren Namen die vorderen behalten
             const v = e.target.value;
             if (vorne && !v.includes(',') && texte.has(v)) onChange(vorne + v);
             else if (v !== value) onChange(v);
           }}>
      {sitzung.length > 0 && (
        <SuggestionItemGroup headerText="In der Sitzung">
          {sitzung.map((t) => <SuggestionItem key={`t${t.id}`} text={t.anzeige} additionalText={[t.art === 'GAST' ? t.rolle || 'Gast' : t.rolle, TEXT_STATUS[t.status]].filter(Boolean).join(' · ')} />)}
        </SuggestionItemGroup>
      )}
      {weitere.length > 0 && (
        <SuggestionItemGroup headerText="Mitglieder">
          {weitere.map((m) => <SuggestionItem key={`m${m.adrnr}`} text={m.name} additionalText={m.login ? 'Portalzugang' : undefined} />)}
        </SuggestionItemGroup>
      )}
    </Input>
  );
}
