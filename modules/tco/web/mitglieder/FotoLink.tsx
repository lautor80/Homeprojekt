import { useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { CenterCard } from '@core/pages/AuthPages';
import type { OeffentlichProps } from '@core/platform';
import { TCO } from '../util';
import { FotoAntwort, FotoText } from './FotoFrage';

/** Öffentliche Seite /foto-einwilligung?k=… : Foto-Einwilligung über den persönlichen Link aus der E-Mail beantworten, ohne Anmeldung */
export function FotoLink({ orgName, logo }: OeffentlichProps) {
  const [k] = useState(() => new URLSearchParams(window.location.search).get('k') ?? '');
  const [d, setD] = useState<{ verein: string; vorname: string; minderjaehrig: boolean; antwort: boolean | null } | null>(null);
  const [wahl, setWahl] = useState<boolean | undefined>(undefined);
  const [fertig, setFertig] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const url = `${TCO}/mitglieder/foto-einwilligung/link`;
  useEffect(() => {
    if (!k) { setFehler('Der Link ist unvollständig – es fehlt der persönliche Schlüssel.'); return; }
    api.get<NonNullable<typeof d>>(`${url}?k=${encodeURIComponent(k)}`).then((r) => { setD(r); setWahl(r.antwort ?? undefined); }).catch((e: Error) => setFehler(e.message));
  }, [k, url]);
  async function sichern() {
    setBusy(true); setFehler(null);
    try { setFertig((await api.post<{ text: string }>(url, { k, antwort: wahl })).text); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <CenterCard title={orgName} subtitle="Dürfen wir Fotos zeigen?" logo={logo} breit>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {fertig ? <MessageStrip design="Positive" hideCloseButton>{fertig} Über denselben Link kannst du sie wieder ändern.</MessageStrip> : !d ? !fehler && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} /> : (
        <>
          <FotoText verein={d.verein} />
          {d.minderjaehrig && <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>{d.vorname} ist minderjährig. Bitte antworte als erziehungsberechtigte Person.</MessageStrip>}
          <FotoAntwort gruppe="foto" name={`Fotos von ${d.vorname}`} wert={wahl} onChange={setWahl} />
          <Button design="Emphasized" style={{ width: '100%', marginTop: '0.5rem' }} disabled={busy || wahl === undefined} onClick={sichern}>Antwort speichern</Button>
        </>
      )}
    </CenterCard>
  );
}
