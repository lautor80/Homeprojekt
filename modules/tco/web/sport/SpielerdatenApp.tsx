import { MessageStrip, SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { AppPage, Eingebettet } from '@core/components/AppPage';
import { useCan } from '@core/session';
import { Spielerdaten } from './Spielerdaten';
import { NuligaAustritte } from './NuligaAustritte';

/**
 * Spielerdaten (nuLiga) – eine App für alles rund um die nuLiga-Mitgliederliste des Vereins (Dezember 2026 zusammengeführt):
 *  - „ID-Nr. und LK“: bisherige App Spielerdaten – Mitgliederdaten aus nuLiga einlesen, ID-Nr. und LK übernehmen. Die übernommene
 *    Liste wird zugleich als Stand gespeichert.
 *  - „Austritte“: bisherige App nuLiga-Austritte – einmal im Jahr (Januar) Ausgetretene in nuLiga entfernen. Nutzt den gespeicherten
 *    Stand: wer dort fehlt, ist in nuLiga schon weg; fehlende ID-Nr. werden ergänzt. Meldelisten-Prüfung, Löschzeitraum,
 *    Freigabe und Browser-Skript bleiben unverändert.
 * Die Rechte bleiben getrennt (tco.sport bzw. tco.nuligaaustritt); wer nur eines hat, sieht nur diese Sicht.
 */
const SICHTEN = [
  { key: 'spieler', text: 'ID-Nr. und LK', recht: 'tco.sport:display' },
  { key: 'austritte', text: 'Austritte (Januar)', recht: 'tco.nuligaaustritt:display' },
] as const;

export const spielerdatenLink = (sicht: (typeof SICHTEN)[number]['key']) => `/tco/spielerdaten?sicht=${sicht}`;
/** alte Adresse der App „nuLiga-Austritte“ (Lesezeichen, Arbeitsvorrat) */
export function ZuNuligaAustritten() { return <Navigate to={spielerdatenLink('austritte')} replace />; }

export function SpielerdatenApp() {
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const sichten = SICHTEN.filter((s) => can(s.recht));
  const sicht = sichten.find((s) => s.key === params.get('sicht')) ?? sichten[0];
  if (!sicht) return <AppPage title="Spielerdaten (nuLiga)"><MessageStrip design="Information" hideCloseButton>Für keine der Sichten liegt eine Berechtigung vor.</MessageStrip></AppPage>;
  return (
    <AppPage title="Spielerdaten (nuLiga)" subtitle="Mitgliederliste aus nuLiga: ID-Nr. und LK übernehmen, Ausgetretene einmal im Jahr entfernen">
      {sichten.length > 1 && (
        <SegmentedButton style={{ marginBottom: '0.75rem', maxWidth: '100%' }} accessibleName="Sicht"
                         onSelectionChange={(e) => setParams({ sicht: (e.detail.selectedItems[0] as HTMLElement).dataset.s ?? 'spieler' }, { replace: true })}>
          {sichten.map((s) => <SegmentedButtonItem key={s.key} data-s={s.key} selected={s.key === sicht.key}>{s.text}</SegmentedButtonItem>)}
        </SegmentedButton>
      )}
      <Eingebettet>
        {sicht.key === 'spieler' && <Spielerdaten />}
        {sicht.key === 'austritte' && <NuligaAustritte />}
      </Eingebettet>
    </AppPage>
  );
}
