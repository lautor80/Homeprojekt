import { BusyIndicator, Button, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { STATUS_TEXT, TO } from './api';
import { TurnierMein } from './TurnierMein';
import type { Turnier } from '../../server/turnier/typen';

/**
 * Mein Bereich → Meine Turniere (/tco/meine-turniere): eigene Turniermeldungen des angemeldeten Mitglieds (Zuordnung
 * Benutzer → Mitglied → Teilnehmer über die Adressnummer), je Turnier offene Spiele und zu bestätigende Ergebnisse.
 * Ein Klick zeigt dieselbe Ansicht wie der persönliche Link (Spiele, Ergebnis eintragen, bestätigen, widersprechen) –
 * ohne Link, mit dem Schlüssel m-<Teilnehmer-Nr.>. Darunter Turniere mit offener Anmeldung.
 */
interface Meldung {
  id: number; status: string; turnier: string; kennung: string; modus_text: string;
  turnier_status: Turnier['status']; offen: number; zu_bestaetigen: number;
}
interface Antwort {
  zugeordnet: boolean;
  praefix?: string;
  meine: Meldung[];
  offen: { kennung: string; name: string; modus_text: string; meldeschluss: string | null }[];
}

const datum = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('de-DE') : '');

export function MeineTurniere() {
  const [params, setParams] = useSearchParams();
  const gewaehlt = Number(params.get('t')) || null;
  const { data: d, error, reload } = useLoad(() => api.get<Antwort>(`${TO}/meine`), []);
  const meldung = d?.meine.find((m) => m.id === gewaehlt) ?? null;
  const waehlen = (id: number | null) => { setParams(id ? { t: String(id) } : {}); if (!id) reload(); };

  if (meldung) {
    return (
      <AppPage title={meldung.turnier} subtitle={`${meldung.modus_text} · ${STATUS_TEXT[meldung.turnier_status]}`}
               actions={<Button icon="nav-back" design="Transparent" onClick={() => waehlen(null)}>Meine Turniere</Button>}>
        <Section>
          <TurnierMein key={meldung.id} schluessel={`${d!.praefix ?? 'm-'}${meldung.id}`} eingebettet />
        </Section>
      </AppPage>
    );
  }

  return (
    <AppPage title="Meine Turniere" subtitle="Eigene Spiele, Ergebnisse eintragen und bestätigen">
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '1rem' }} /> : !d.zugeordnet ? (
        <MessageStrip hideCloseButton>Dein Benutzer ist keinem Mitglied zugeordnet. Bitte beim Vorstand melden – bis dahin nutzt du den persönlichen Link aus der Anmeldebestätigung.</MessageStrip>
      ) : (
        <>
          <Section title="Meine Meldungen" count={d.meine.length}>
            {!d.meine.length ? <Empty>Du bist derzeit in keinem Turnier gemeldet.</Empty> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {d.meine.map((m) => (
                  <div key={m.id} style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.5rem 0.75rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '12rem' }}>
                      <Text style={{ display: 'block' }}><b>{m.turnier}</b></Text>
                      <Text className="portal-muted portal-small" style={{ display: 'block' }}>
                        {m.modus_text} · Turnier: {STATUS_TEXT[m.turnier_status]}{m.status === 'warteliste' ? ' · Warteliste' : ''}
                      </Text>
                      <Text className="portal-small" style={{ display: 'block' }}>
                        {m.zu_bestaetigen > 0 && <><ObjectStatus state="Critical">{m.zu_bestaetigen === 1 ? '1 Ergebnis bestätigen' : `${m.zu_bestaetigen} Ergebnisse bestätigen`}</ObjectStatus>{' · '}</>}
                        {m.offen > 0 ? `${m.offen} offene${m.offen === 1 ? 's Spiel' : ' Spiele'}` : 'keine offenen Spiele'}
                      </Text>
                    </div>
                    <Button design={m.zu_bestaetigen || m.offen ? 'Emphasized' : 'Default'} icon="open-command-field" onClick={() => waehlen(m.id)}>Öffnen</Button>
                  </div>
                ))}
              </div>
            )}
          </Section>
          {d.offen.length > 0 && (
            <Section title="Anmeldung offen" count={d.offen.length}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {d.offen.map((t) => (
                  <div key={t.kennung} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <Text style={{ flex: 1, minWidth: '12rem' }}>
                      <b>{t.name}</b> <span className="portal-muted">· {t.modus_text}{t.meldeschluss ? ` · Meldeschluss ${datum(t.meldeschluss)}` : ''}</span>
                    </Text>
                    <Button icon="add-employee" onClick={() => { window.location.href = `/turnier?t=${encodeURIComponent(t.kennung)}`; }}>Anmelden</Button>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </>
      )}
    </AppPage>
  );
}
