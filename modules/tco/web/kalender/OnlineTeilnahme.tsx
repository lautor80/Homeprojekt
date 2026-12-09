import { Button, Icon } from '@ui5/webcomponents-react';
import './kalender.css';

/**
 * Online-Teilnahme (z. B. Teams-Meeting) an einer Veranstaltung bzw. Vorstandssitzung – gut sichtbar mit Video-Symbol.
 * Gleiche Darstellung im Vereinskalender und in der Sitzung; Name des Dienstes wie im Server (kalender/regeln.ts onlineDienst).
 */
export function onlineDienst(link: string): string {
  const h = (() => { try { return new URL(link).hostname.toLowerCase(); } catch { return ''; } })();
  if (h.endsWith('teams.microsoft.com') || h.endsWith('teams.live.com')) return 'Teams-Meeting';
  if (h.endsWith('zoom.us')) return 'Zoom-Meeting';
  if (h === 'meet.google.com') return 'Google Meet';
  if (h.includes('webex')) return 'Webex-Meeting';
  return 'Online-Meeting';
}

const oeffnen = (link: string) => window.open(link, '_blank', 'noopener,noreferrer');

/** auffälliger Knopf „Teams-Meeting beitreten“ (Kopfzeile, Detail) */
export function OnlineKnopf({ link, kurz }: { link: string; kurz?: boolean }) {
  const dienst = onlineDienst(link);
  return (
    <Button className="portal-online__knopf" design="Positive" icon="video" tooltip={`${dienst} im neuen Fenster öffnen`} onClick={() => oeffnen(link)}>
      {kurz ? 'Online teilnehmen' : `${dienst} beitreten`}
    </Button>
  );
}

/** Hinweisleiste mit Knopf – für Inhalte (Veranstaltungskarte, Kalender-Detail) */
export function OnlineLeiste({ link }: { link: string }) {
  return (
    <div className="portal-online" role="note">
      <Icon name="video" className="portal-online__ico" aria-hidden="true" />
      <span className="portal-online__text">Online-Teilnahme möglich</span>
      <OnlineKnopf link={link} />
    </div>
  );
}

/** kleines Symbol in Listen (Kalenderliste): zeigt, dass es einen Link gibt */
export function OnlineSymbol() {
  return <span className="portal-online__mini" title="mit Online-Teilnahme"><Icon name="video" className="portal-kal__ico" />online</span>;
}
