import { useState } from 'react';
import { Button, Link, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { VS } from './typen';

/**
 * Ältere Versionen des in Paperless abgelegten Protokolls (Issue 666): Die Verknüpfung „Protokoll“ in den Anlagen öffnet die
 * jüngste Version; hier lassen sich alle Versionen aufklappen (jüngste zuerst) und einzeln öffnen.
 */
interface Version { id: number; label: string | null; added: string | null; nr: number }

const wann = (ts: string | null) => (ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');

export function ProtokollVersionen({ sitzungId, anlageId }: { sitzungId: number; anlageId: number }) {
  const [offen, setOffen] = useState(false);
  const [liste, setListe] = useState<Version[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const basis = `${VS}/sitzungen/${sitzungId}/anlagen/${anlageId}`;

  async function umschalten() {
    const neu = !offen;
    setOffen(neu);
    if (!neu) return;
    try {
      const r = await api.get<{ versionen: Version[]; fehler?: string }>(`${basis}/versionen`);
      setListe(r.versionen);
      setFehler(r.fehler ?? null);
    } catch (e) { setFehler((e as Error).message); }
  }

  return (
    <div style={{ flexBasis: '100%', paddingLeft: '1.5rem' }}>
      <Button design="Transparent" icon={offen ? 'navigation-down-arrow' : 'navigation-right-arrow'} onClick={umschalten}>Versionen</Button>
      {offen && (
        <div style={{ paddingLeft: '1rem' }}>
          {fehler && <Text className="portal-muted portal-small" style={{ display: 'block' }}>{fehler}</Text>}
          {!fehler && liste === null && <Text className="portal-muted portal-small">Lädt …</Text>}
          {liste?.length === 0 && !fehler && <Text className="portal-muted portal-small">Keine Versionen gefunden.</Text>}
          {liste?.map((v, i) => (
            <div key={v.id} className="portal-small">
              <Link href={`${basis}/versionen/${v.id}`} target="_blank">Version {v.nr}{i === 0 ? ' (aktuell)' : ''}</Link>
              <span className="portal-muted"> · {[v.label, wann(v.added)].filter(Boolean).join(' · ')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
