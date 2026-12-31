import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Link, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { useCan } from '@core/session';
import { SperrHinweis, useSperre } from '@core/sperre';
import { toast } from '@core/toast';
import { whatsappOeffnen } from '@core/whatsapp';
import type { PersonKontakt } from '../../server/zahlung/kontakt';
import { AnschriftDialog, istHallenkunde } from '../HalleDialoge';
import { KopfDialog } from '../mitglieder/Dialoge';
import { MG, type Detail } from '../mitglieder/typen';
import { eur } from '../util';
import { OZ } from './JetztBezahlen';
import { nachrichtZu } from './regeln';

/** dieselbe Nummer trotz anderer Schreibweise (0171 … und 49171…)? Sonst steht die Mobilnummer, an die WhatsApp geht, extra da */
const zifferngleich = (telefon: string, mobil: string) => mobil.endsWith(telefon.replace(/\D/g, '').replace(/^(00|0)/, '') || '-');

/**
 * Kontakt der Person hinter einer Zahlung (Torsten, 31.12.2026): sehen, ändern, per WhatsApp oder E-Mail melden und zur Person
 * springen. Geändert wird in den vorhandenen Dialogen – Mitglied: Stammdaten (mit Sperre), Hallenkunde: Anschrift.
 */
export function KontaktBlock({ adrnr, titel, betrag }: { adrnr: string; titel: string; betrag: number }) {
  const can = useCan();
  const navigate = useNavigate();
  const kunde = istHallenkunde(adrnr);
  const bereich = kunde ? 'tco.halle' : 'tco.mitglieder';
  const sehen = can(`${bereich}:display`), aendern = can(`${bereich}:edit`);
  const [p, setP] = useState<PersonKontakt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bearbeiten, setBearbeiten] = useState(false);
  const [mitglied, setMitglied] = useState<Detail | null>(null);
  const sperre = useSperre('MITGLIED', adrnr, bearbeiten && !kunde, { bezeichnung: p ? `Mitglied ${p.name}` : undefined });

  const laden = () => api.get<PersonKontakt>(`${OZ}/kontakt/${adrnr}`).then(setP).catch((e) => setError((e as Error).message));
  useEffect(() => { if (sehen) laden(); }, [adrnr, sehen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stammdaten erst mit eigener Sperre laden: Der Dialog sichert alle Felder und darf nichts Veraltetes zurückschreiben
  const bereit = bearbeiten && !kunde && sperre.zustand === 'eigen';
  useEffect(() => {
    if (!bereit) return;
    let weg = false;
    api.get<Detail>(`${MG}/m/${adrnr}`).then((d) => { if (!weg) setMitglied(d); }).catch((e) => { if (!weg) { setError((e as Error).message); setBearbeiten(false); } });
    return () => { weg = true; setMitglied(null); };
  }, [bereit, adrnr]);

  if (!sehen) return null;
  const fertig = (text: string | null) => { setBearbeiten(false); if (text) { toast(text); laden(); } };
  const k = p?.kontakt;
  const nachricht = nachrichtZu(k?.vorname ?? '', titel, eur(Math.abs(betrag)));
  const anschrift = k ? [k.strasse, `${k.plz} ${k.ort}`.trim()].filter(Boolean).join(', ') : '';
  return (
    <div className="portal-oz__kontakt" role="group" aria-label="Kontakt">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
      {!k ? !error && <span className="portal-small portal-muted">Kontakt wird geladen …</span> : <>
        <div>
          {k.telefon ? <Link href={`tel:${k.telefon.replace(/[^\d+]/g, '')}`}>{k.telefon}</Link> : <span className="portal-muted">keine Telefonnummer</span>}
          {k.mobil && !zifferngleich(k.telefon, k.mobil) && <Link href={`tel:+${k.mobil}`}>{`+${k.mobil}`}</Link>}
          {k.email ? <Link href={`mailto:${k.email}`}>{k.email}</Link> : <span className="portal-muted">keine E-Mail-Adresse</span>}
          {p.unzustellbar && <ObjectStatus state="Negative">unzustellbar</ObjectStatus>}
        </div>
        <div className="portal-small portal-muted">{[kunde ? 'Hallenkunde' : 'Mitglied', p.name, anschrift || 'keine Anschrift'].join(' · ')}</div>
        <div className="portal-oz__kontaktknoepfe">
          {k.mobil && <Button icon="discussion" onClick={() => whatsappOeffnen(`https://wa.me/${k.mobil}?text=${encodeURIComponent(nachricht.text)}`)}>WhatsApp</Button>}
          {k.email && <Button icon="email" onClick={() => { window.location.href = `mailto:${k.email}?subject=${encodeURIComponent(nachricht.betreff)}&body=${encodeURIComponent(nachricht.text)}`; }}>E-Mail</Button>}
          {aendern && <Button icon={bearbeiten ? 'decline' : 'edit'} onClick={() => setBearbeiten(!bearbeiten)}>{bearbeiten ? 'Abbrechen' : 'Ändern'}</Button>}
          <Button icon={kunde ? 'customer' : 'employee'} design="Transparent"
                  onClick={() => navigate(kunde ? `/tco/halle?kunde=${encodeURIComponent(p.name.toUpperCase())}` : `/tco/mitglieder?adrnr=${encodeURIComponent(adrnr)}`)}>
            {kunde ? 'Zum Hallenkunden' : 'Zum Mitglied'}
          </Button>
        </div>
      </>}
      {bearbeiten && !kunde && <SperrHinweis s={sperre} style={{ marginTop: '0.5rem' }} />}
      {kunde && <AnschriftDialog kontakt={bearbeiten ? k ?? null : null} onClose={() => fertig(null)} onSaved={fertig} />}
      {mitglied && bereit && <KopfDialog d={mitglied} onClose={(ok) => fertig(ok ? 'Stammdaten gesichert.' : null)} />}
    </div>
  );
}
