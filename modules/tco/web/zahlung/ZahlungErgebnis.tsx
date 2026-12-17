import { useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { CenterCard } from '@core/pages/AuthPages';
import type { OeffentlichProps } from '@core/platform';
import { eur } from '../util';
import { OZ } from './JetztBezahlen';

/**
 * Ergebnisseite nach der Bezahlseite von SumUp bzw. PayPal (/zahlung-ergebnis?t=…): zeigt den Stand, den der Server beim
 * Anbieter abgefragt hat. Ohne Anmeldung erreichbar (die Sitzung kann während der Zahlung abgelaufen sein); sie nennt keine
 * Namen und keine Gutscheincodes. Wartet die Zahlung noch, fragt die Seite einige Male nach.
 */
interface Ergebnis { status: string; status_text: string; betrag: number; anbieter: string; ziel: string; ziel_text: string; text: string; ergebnis: string | null; zurueck: string }

export function ZahlungErgebnis({ orgName, logo, onFertig }: OeffentlichProps) {
  const token = new URLSearchParams(window.location.search).get('t') ?? '';
  const [e, setE] = useState<Ergebnis | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let n = 0, aus = false;
    const holen = () => api.get<Ergebnis>(`${OZ}/ergebnis/${encodeURIComponent(token)}`).then((r) => {
      if (aus) return;
      setE(r);
      // der Anbieter meldet „bezahlt“ manchmal erst Sekunden nach dem Rücksprung (der Webhook bzw. der Job erledigen den Rest)
      if ((r.status === 'OFFEN' || r.status === 'NEU') && ++n < 6) setTimeout(holen, 4000);
    }).catch((x) => setError((x as Error).message));
    holen();
    return () => { aus = true; };
  }, [token]);
  const weiter = () => { if (e) window.location.assign(e.zurueck); else onFertig(); };
  return (
    <CenterCard title={orgName} subtitle="Online-Zahlung" logo={logo} breit>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '1rem' }}>{error}</MessageStrip>}
      {!e && !error && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />}
      {e && (
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          <Text>{e.text} · <b>{eur(e.betrag)}</b> über {e.anbieter}</Text>
          {e.status === 'BEZAHLT'
            ? <MessageStrip design="Positive" hideCloseButton>Vielen Dank – die Zahlung ist eingegangen.{e.ergebnis ? ` ${e.ergebnis}.` : ''}{e.ziel === 'GUTSCHEIN' ? ' Code und Gutschein (PDF) stehen unter „Meine Gutscheine“.' : ''}</MessageStrip>
            : e.status === 'OFFEN' || e.status === 'NEU'
              ? <MessageStrip design="Information" hideCloseButton>Die Zahlung ist noch nicht bestätigt. Das kann einen Moment dauern – der Stand wird automatisch nachgeprüft. Bitte nicht noch einmal bezahlen.</MessageStrip>
              : <MessageStrip design="Critical" hideCloseButton>Die Zahlung ist {e.status_text} – es wurde nichts abgebucht. Sie können es noch einmal versuchen.</MessageStrip>}
        </div>
      )}
      <Button design="Emphasized" style={{ width: '100%', marginTop: '1rem' }} onClick={weiter}>{e ? `Zurück zu ${e.ziel === 'RECHNUNG' ? 'meinen Rechnungen' : e.ziel === 'BUCHUNG' ? 'meinen Buchungen' : e.ziel === 'VERANSTALTUNG' ? 'den Veranstaltungen' : 'meinen Gutscheinen'}` : 'Zum Vereinsportal'}</Button>
    </CenterCard>
  );
}
