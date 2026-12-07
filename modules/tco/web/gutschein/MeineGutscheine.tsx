import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, Input, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat } from '../util';
import { GS, menge, type Gutschein } from './typen';
import '../haushalt/haushalt.css';

/**
 * Mein Bereich → Meine Gutscheine: Guthaben aus Gutscheinen und Zehnerkarten sehen und einen Gutschein mit dem Code einlösen.
 * Der QR-Code auf dem Gutschein öffnet diese Seite mit vorbelegtem Code. Verrechnet wird automatisch mit den Hallenbuchungen.
 */
interface Daten { person: string | null; hinweis: string | null; gutscheine: Gutschein[]; text?: string }

export function MeineGutscheine() {
  const [params, setParams] = useSearchParams();
  const [d, setD] = useState<Daten | null>(null);
  const [code, setCode] = useState(params.get('code') ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Daten>(`${GS}/meine`).then(setD).catch((e) => setError((e as Error).message)); }, []);
  async function einloesen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<Daten>(`${GS}/meine/einloesen`, { code });
      setD(r); setCode(''); if (r.text) toast(r.text, 7000);
      if (params.has('code')) { params.delete('code'); setParams(params, { replace: true }); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <AppPage title="Meine Gutscheine" subtitle="Guthaben aus Gutscheinen und Zehnerkarten – wird automatisch mit den Hallenbuchungen verrechnet">
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? (error ? null : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <>
          {d.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>{d.hinweis}</MessageStrip>}
          {!d.hinweis && (
            <Section title="Gutschein einlösen">
              <div className="hh-leiste" style={{ alignItems: 'flex-end' }}>
                <label className="hh-feld" style={{ flex: '0 1 18rem' }}><span>Einlösecode vom Gutschein (drei Gruppen mit je vier Zeichen)</span>
                  <Input style={{ width: '100%' }} value={code} maxlength={40} placeholder="XXXX-XXXX-XXXX" accessibleName="Einlösecode" onInput={(x) => setCode(x.target.value)} /></label>
                <Button design="Emphasized" disabled={busy || !code.trim()} onClick={einloesen}>Einlösen</Button>
              </div>
              <Text className="portal-muted portal-small">Eingelöst wird für {d.person}. Das Guthaben erscheint danach unten und auf Ihrer nächsten Hallenrechnung als eigene Zeile.</Text>
            </Section>
          )}
          <Section title="Mein Guthaben" count={d.gutscheine.length} flush>
            {d.gutscheine.length === 0 ? <Empty>Noch kein Gutschein eingelöst.</Empty> : (
              <div className="hh-roll">
                <table className="hh-tab">
                  <thead><tr><th>Gutschein</th><th className="z">Wert</th><th className="z">Verbraucht</th><th className="z">Rest</th><th>Gültig bis</th></tr></thead>
                  <tbody>
                    {d.gutscheine.map((g) => (
                      <tr key={g.id}>
                        <td className="name"><b>{g.art_text} {g.nummer}</b>{g.von && <small>von {g.von}</small>}</td>
                        <td className="z">{menge(g.art, g.wert)}</td><td className="z">{g.verbraucht ? menge(g.art, g.verbraucht) : ''}</td>
                        <td className="z"><b>{menge(g.art, g.rest)}</b></td>
                        <td>{dat(g.gueltig_bis)}{g.abgelaufen && <> <ObjectStatus state="Negative">abgelaufen</ObjectStatus></>}{!g.abgelaufen && g.rest === 0 && <> <ObjectStatus state="None">aufgebraucht</ObjectStatus></>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        </>
      )}
    </AppPage>
  );
}
