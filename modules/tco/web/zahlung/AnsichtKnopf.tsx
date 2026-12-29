import { Button } from '@ui5/webcomponents-react';
import { einstellungSetzen } from '@core/benutzerEinstellungen';
import { toast } from '@core/toast';

/** Umschalter zwischen neuer und bisheriger Ansicht von „Onlinezahlungen“ – je Benutzer gemerkt, gilt auf allen Geräten */
export function AnsichtKnopf({ nach }: { nach: 'neu' | 'bisher' }) {
  return (
    <Button icon="switch-views" tooltip={nach === 'neu' ? 'Zur neuen Ansicht wechseln: eine Liste mit nächstem Schritt, Auswertung als Reiter' : 'Zur bisherigen Ansicht wechseln'}
            onClick={() => { einstellungSetzen('zahlung.ansicht', nach).catch((e) => toast(`Ansicht nicht gespeichert: ${(e as Error).message}`, 7000)); }}>
      {nach === 'neu' ? 'Neue Ansicht' : 'Bisherige Ansicht'}
    </Button>
  );
}
