import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { BusyIndicator, Label, Link, MessageStrip, ObjectStatus, Title } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { useCan } from '@core/session';
import { fmtDateTime } from '@core/components/ChangeHistory';
import type { AktivitaetDetail, Buchungsstand } from '../../server/benutzer/aktivitaet';
import { menge } from '../gutschein/typen';
import { TCO, dat, eur } from '../util';

/**
 * Abschnitt „Aktivität“ im Benutzer-Dialog (WebModule.benutzerAktivitaet): Hat der Benutzer schon gebucht oder Gutscheine gekauft?
 * Der Server lässt Teile weg, für die das Recht fehlt (server/benutzer/aktivitaet.ts) – dann fehlt hier die Zeile.
 */
const mal = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

export function Aktivitaet({ benutzerId, angelegt, letzteAnmeldung }: { benutzerId: string; angelegt: string; letzteAnmeldung: string | null }) {
  const can = useCan();
  const navigate = useNavigate();
  const [d, setD] = useState<AktivitaetDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let weg = false;
    setD(null); setError(null);
    api.get<AktivitaetDetail>(`${TCO}/benutzer/${benutzerId}/aktivitaet`).then((x) => { if (!weg) setD(x); }).catch((e) => { if (!weg) setError((e as Error).message); });
    return () => { weg = true; };
  }, [benutzerId]);

  const tag = (iso: string) => (can('tco.platz:admin')
    ? <Link tooltip="Belegung an diesem Tag" onClick={() => navigate(`/tco/platzverwaltung?tab=belegung&datum=${iso}`)}>{dat(iso)}</Link> : dat(iso));
  const buchungen = (b: Buchungsstand) => {
    const da = b.einzel + b.abos > 0;
    return <>
      {da ? <ObjectStatus state="Positive">{[b.einzel ? mal(b.einzel, 'Buchung', 'Buchungen') : '', b.abos ? mal(b.abos, 'Abo', 'Abos') : ''].filter(Boolean).join(' und ')}</ObjectStatus>
        : <ObjectStatus state="Critical">{b.storniert ? 'keine gültige Buchung' : 'noch keine Buchung'}</ObjectStatus>}
      {b.letzte && <span>zuletzt {tag(b.letzte)}</span>}
      {b.naechste && <span>nächste {tag(b.naechste)}</span>}
      {b.storniert > 0 && <span className="portal-muted">{b.storniert} storniert</span>}
    </>;
  };
  const zeile = (titel: string, inhalt: ReactNode, ziel?: { text: string; pfad: string } | false | null) => (
    <>
      <Label showColon>{titel}</Label>
      <div className="portal-row" style={{ gap: '0.25rem 0.75rem', flexWrap: 'wrap' }}>
        {inhalt}
        {ziel && <Link onClick={() => navigate(ziel.pfad)}>{ziel.text}</Link>}
      </div>
    </>
  );
  const suche = d?.kunde ? encodeURIComponent(d.kunde) : '';
  return (
    <section aria-label="Aktivität" style={{ marginTop: '1rem', display: 'grid', gap: '0.5rem' }}>
      <Title level="H5">Aktivität</Title>
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      {!d ? !error && <BusyIndicator active size="S" /> : (
        <div className="portal-bz portal-bz--breit" style={{ fontSize: 'var(--sapFontSize)' }}>
          {zeile('Anmeldung', <><span>{letzteAnmeldung ? `zuletzt ${fmtDateTime(letzteAnmeldung)}` : 'noch nie angemeldet'}</span><span className="portal-muted">angelegt am {new Date(angelegt).toLocaleDateString('de-DE', { dateStyle: 'medium' })}</span></>)}
          {d.halle && zeile('Halle', buchungen(d.halle))}
          {d.frei && zeile('Freiplätze', buchungen(d.frei))}
          {d.gekauft !== undefined && zeile('Gutscheine gekauft', d.gekauft ? <>
            <ObjectStatus state="Positive">{mal(d.gekauft.anzahl, 'Gutschein', 'Gutscheine')}</ObjectStatus>
            <span>{eur(d.gekauft.betrag)}</span><span>zuletzt {dat(d.gekauft.letzter)}</span>
            {d.gekauft.unbezahlt > 0 && <ObjectStatus state="Critical">{d.gekauft.unbezahlt} noch nicht bezahlt</ObjectStatus>}
          </> : <span className="portal-muted">noch keinen im Portal gekauft</span>, d.gekauft && { text: 'Gutscheine', pfad: `/tco/gutscheine?suche=${encodeURIComponent(d.benutzer)}` })}
          {d.guthaben !== undefined && zeile('Eigenes Guthaben', d.guthaben.length
            ? d.guthaben.map((g) => <span key={g.nummer}>{g.art_text}: noch {menge(g.art, g.rest)} von {menge(g.art, g.wert)}, gültig bis {dat(g.gueltig_bis)}</span>)
            : <span className="portal-muted">keines</span>, d.guthaben.length > 0 && { text: 'Gutscheine', pfad: `/tco/gutscheine?suche=${suche}` })}
          {d.rechnungen && zeile('Rechnungen', !d.rechnungen.anzahl ? <span className="portal-muted">keine</span>
            : d.rechnungen.offen ? <ObjectStatus state="Critical">{d.rechnungen.offen} offen, {eur(d.rechnungen.betrag)}</ObjectStatus> : <span>alle erledigt</span>,
            d.rechnungen.anzahl > 0 && !!suche && { text: 'Rechnungen', pfad: `/tco/halle?kunde=${suche}` })}
        </div>
      )}
      {d && !d.kunde && (d.halle || d.frei) && (
        <span className="portal-muted portal-small">Der Benutzer ist keinem Mitglied oder EP3-Kunden zugeordnet. Ältere Buchungen und Rechnungen fehlen deshalb.</span>
      )}
    </section>
  );
}
