import { BusyIndicator, Button, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { Ausfuellen } from './Ausfuellen';
import { UF, dat, type Status } from './api';

/**
 * Mein Bereich → Meine Umfragen (/tco/meine-umfragen): Umfragen, zu denen das Mitglied des angemeldeten Benutzers (oder ein
 * Kind, für das es zahlt) eingeladen ist. Ein Klick zeigt dieselbe Ansicht wie der persönliche Link – mit dem Schlüssel
 * m-<Teilnahme-Nr.>. Direktlink ?t=<Teilnahme-Nr.> (Glocke, Push).
 */
interface Zeile { teilnahme_id: number; fuer: string | null; beantwortet: boolean; titel: string; anonym: boolean; frist: string | null; status: Status; fragen: number; offen: boolean }
interface Antwort { zugeordnet: boolean; praefix: string; liste: Zeile[] }

export function MeineUmfragen() {
  const [params, setParams] = useSearchParams();
  const gewaehlt = Number(params.get('t')) || null;
  const { data: d, error, reload } = useLoad(() => api.get<Antwort>(`${UF}/meine`), []);
  const z = d?.liste.find((x) => x.teilnahme_id === gewaehlt) ?? null;
  const waehlen = (id: number | null) => { setParams(id ? { t: String(id) } : {}); if (!id) reload(); };

  if (z && d) {
    return (
      <AppPage title={z.titel} subtitle={z.fuer ? `für ${z.fuer}` : 'Meine Umfragen'}
               actions={<Button icon="nav-back" design="Transparent" onClick={() => waehlen(null)}>Meine Umfragen</Button>}>
        <Section><Ausfuellen key={z.teilnahme_id} schluessel={`${d.praefix}${z.teilnahme_id}`} mitName={!!z.fuer} /></Section>
      </AppPage>
    );
  }
  const offen = d?.liste.filter((x) => x.offen) ?? [];
  const rest = d?.liste.filter((x) => !x.offen) ?? [];
  const karte = (x: Zeile) => (
    <div key={x.teilnahme_id} style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.5rem 0.75rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: '12rem' }}>
        <Text style={{ display: 'block' }}><b>{x.titel}</b>{x.fuer ? <span className="portal-muted"> · für {x.fuer}</span> : null}</Text>
        <Text className="portal-muted portal-small" style={{ display: 'block' }}>
          {x.anonym ? 'anonym' : 'namentlich'} · {x.fragen} {x.fragen === 1 ? 'Frage' : 'Fragen'} · {x.status === 'LAEUFT' ? `bis ${dat(x.frist)}` : 'beendet'}
        </Text>
        {x.beantwortet && <ObjectStatus state="Positive">beantwortet</ObjectStatus>}
      </div>
      <Button design={x.offen && !x.beantwortet ? 'Emphasized' : 'Default'} icon={x.offen ? 'edit' : 'display'} onClick={() => waehlen(x.teilnahme_id)}>
        {x.offen ? (x.beantwortet ? 'Antwort ändern' : 'Jetzt teilnehmen') : 'Ansehen'}
      </Button>
    </div>
  );
  return (
    <AppPage title="Meine Umfragen" subtitle="Umfragen des Vereins beantworten – auch für deine Kinder">
      {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '1rem' }} /> : (<>
        {!d.zugeordnet && !d.liste.length && (
          <MessageStrip hideCloseButton>Dein Benutzer ist keinem Mitglied zugeordnet. Umfragen erreichen dich dann über den persönlichen Link in der E-Mail.</MessageStrip>
        )}
        <Section title="Offen" count={offen.length}>
          {!offen.length ? <Empty>Gerade gibt es keine offene Umfrage für dich.</Empty>
            : <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>{offen.map(karte)}</div>}
        </Section>
        {rest.length > 0 && (
          <Section title="Erledigt und beendet" count={rest.length}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>{rest.map(karte)}</div>
          </Section>
        )}
      </>)}
    </AppPage>
  );
}
