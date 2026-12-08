import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, MessageStrip, ObjectStatus, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { CenterCard } from '@core/pages/AuthPages';
import type { OeffentlichProps } from '@core/platform';
import { NichtVerfuegbar, istAbgeschaltet } from '@core/components/NichtVerfuegbar';
import { TCO, dat } from '../util';
import type { Anmerkung, SchrittStatus } from './typen';
import { SCHRITT_STATE } from './typen';
import { AnmerkungenKurz } from './AnmerkungenKurz';

/**
 * Öffentliche Seite /aufgabe?t=… : Der Verantwortliche eines Checklistenschritts aus dem Themenparkplatz sieht seine Aufgabe
 * über den persönlichen Link (E-Mail, WhatsApp) – auch ohne Portalzugang. Er meldet den Stand und schreibt eine Anmerkung;
 * beides steht unveränderlich mit seinem Namen und dem Zeitpunkt im Verlauf des Themas. Wer angemeldet ist, wird auf
 * „Meine Aufgaben“ hingewiesen (der offizielle Weg) – der Link funktioniert trotzdem.
 */
interface Info {
  verein: string; zustand: 'AKTIV' | 'NUR_LESEN' | 'ABGELAUFEN'; im_portal: boolean;
  schritt: { id: number; titel: string; beschreibung: string | null; faellig: string | null; status: SchrittStatus; status_text: string; verantwortlich: string; betreuer: string | null };
  thema: { titel: string; info: string | null };
  anmerkungen: Anmerkung[];
}

export function AufgabeLink({ orgName, logo, onFertig }: OeffentlichProps) {
  const token = new URLSearchParams(window.location.search).get('t') ?? '';
  const [info, setInfo] = useState<Info | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [danke, setDanke] = useState<string | null>(null);
  const [aus, setAus] = useState(false);
  const laden = useCallback(() => api.get<Info>(`${TCO}/vorstand/aufgabe?t=${encodeURIComponent(token)}`).then(setInfo)
    .catch((e) => (istAbgeschaltet(e) ? setAus(true) : setFehler((e as Error).message))), [token]);
  useEffect(() => { laden(); }, [laden]);

  async function senden(status: 'IN_ARBEIT' | 'ERLEDIGT' | null) {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${TCO}/vorstand/aufgabe`, { t: token, status, text: text.trim() || null });
      setDanke(r.text); setText('');
      await laden();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  if (aus) return <NichtVerfuegbar orgName={orgName} logo={logo} titel="Aufgaben des Vorstands" onFertig={onFertig} />;
  const s = info?.schritt;
  return (
    <CenterCard title={orgName} subtitle="Deine Aufgabe für den Vorstand" logo={logo} breit>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '1rem' }}>{fehler}</MessageStrip>}
      {!info && !fehler && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />}
      {info && s && (
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          {info.im_portal && (
            <MessageStrip design="Information" hideCloseButton>
              Du bist im Portal angemeldet – die Aufgabe steht auch unter „Mein Bereich → Meine Aufgaben“.{' '}
              <Button design="Transparent" onClick={() => { window.location.href = `/tco/meine-aufgaben?schritt=${s.id}`; }}>Dort öffnen</Button>
            </MessageStrip>
          )}
          <Text>Hallo {s.verantwortlich.split(',').pop()?.trim()}, für das Thema <b>„{info.thema.titel}“</b> übernimmst du diese Aufgabe:</Text>
          <div className="portal-vs__aufgabe">
            <header className="portal-vs__aufgabe-kopf">
              <b>{s.titel}</b>
              <ObjectStatus state={SCHRITT_STATE[s.status]} inverted>{s.status_text}</ObjectStatus>
              <span>{s.faellig ? `bis ${dat(s.faellig)}` : 'ohne Termin'}</span>
            </header>
            {s.beschreibung && <div className="portal-vs__umbruch">{s.beschreibung}</div>}
            {info.thema.info && <div className="portal-vs__umbruch portal-muted">{info.thema.info}</div>}
            {s.betreuer && <span className="portal-muted">Ansprechpartner: {s.betreuer}</span>}
          </div>
          <AnmerkungenKurz l={info.anmerkungen.filter((a) => a.art !== 'SYSTEM' || a.text.includes('→'))} />
          {danke && <MessageStrip design="Positive" hideCloseButton>{danke}</MessageStrip>}
          {info.zustand === 'AKTIV' ? (<>
            <TextArea rows={3} growing growingMaxRows={8} value={text} maxlength={10000} accessibleName="Anmerkung"
                      placeholder="Kurze Rückmeldung zum Stand (optional) …" onInput={(e) => setText(e.target.value)} />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              <Button design="Emphasized" icon="accept" loading={busy} onClick={() => senden('ERLEDIGT')}>Erledigt melden</Button>
              {s.status === 'OFFEN' && <Button icon="process" disabled={busy} onClick={() => senden('IN_ARBEIT')}>Ich bin dran</Button>}
              <Button design="Transparent" icon="paper-plane" disabled={busy || !text.trim()} onClick={() => senden(null)}>Nur Anmerkung senden</Button>
            </div>
            <Text className="portal-muted" style={{ fontSize: '0.8rem' }}>
              Deine Rückmeldung wird mit deinem Namen und der Uhrzeit beim Vorstand gespeichert und lässt sich danach nicht mehr ändern.
            </Text>
          </>) : info.zustand === 'NUR_LESEN' ? (
            <MessageStrip design="Positive" hideCloseButton>Die Aufgabe ist abgeschlossen ({s.status_text}) – vielen Dank!</MessageStrip>
          ) : (
            <MessageStrip design="Critical" hideCloseButton>Der Link ist abgelaufen. Bitte beim Vorstand{s.betreuer ? ` (${s.betreuer})` : ''} einen neuen anfordern.</MessageStrip>
          )}
        </div>
      )}
      <Button design="Transparent" style={{ width: '100%', marginTop: '1rem' }} onClick={onFertig}>Zum Vereinsportal</Button>
    </CenterCard>
  );
}
