import { useNavigate } from 'react-router-dom';
import { Button } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ZaehlerRundgang } from '@core/components/zaehler/StandErfassung';
import { useLoad } from '@core/components/useLoad';
import { useCan } from '@core/session';
import { Z } from './format';
import { ADRESSEN, erfassZaehler } from './StandErfassen';
import type { ZaehlerZeile } from './typen';

/**
 * Zählerstand am Zähler erfassen (QR-Code „/tco/zaehler/erfassen?zaehler=<id>“): eine schlanke Seite fürs Handy –
 * Zähler vorbelegt, Stand eintippen, Foto, Sichern. Danach „Nächster Zähler“ (Rundgang nach Standort, Nummer).
 * Die Seite selbst ist der gemeinsame Baustein ZaehlerRundgang (auch in der Vermietung).
 */
export function ZaehlerErfassen() {
  const can = useCan();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(() => api.get<{ zeilen: ZaehlerZeile[] }>(Z), []);
  return (
    <ZaehlerRundgang zaehler={data ? data.zeilen.map(erfassZaehler) : null} laden={reload} error={error} adressen={ADRESSEN}
      aktionen={can('tco.zaehler:display') ? <Button icon="measuring-point" design="Transparent" onClick={() => navigate('/tco/zaehler')}>Alle Zähler</Button> : undefined} />
  );
}
