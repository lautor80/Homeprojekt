import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, Label, Link, MessageStrip, ObjectStatus, Text, TextArea, Title, ToggleButton } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { CenterCard } from '@core/pages/AuthPages';
import type { OeffentlichProps } from '@core/platform';
import { NichtVerfuegbar, istAbgeschaltet } from '@core/components/NichtVerfuegbar';
import { T, dat } from './util';
import './bereit.css';

/**
 * Öffentliche Seite /rueckmeldung?t=… : Der Frachtführer meldet über den persönlichen Link aus der Erinnerung, ob geladen bzw. entladen
 * ist – ohne Anmeldung, nur die Termine dieser E-Mail. Sie-Form, weil hier Geschäftspartner lesen; Englisch für Frachtführer im Ausland.
 */
type Status = 'ok' | 'spaeter' | 'problem';
interface Termin {
  nr: number; kennung: string; art: 'L' | 'E'; datum: string; zeit: string | null; ort: string | null; kennzeichen: string | null;
  zustand: 'offen' | 'verschoben' | 'geschlossen'; status: 'ok' | 'problem' | null; notiz: string | null; am: string | null;
}
interface Seite { sprache: 'D' | 'E'; firma: string; telefon: string; termine: Termin[] }

const TEXTE = {
  D: {
    titel: 'Rückmeldung zu Ihren Terminen', L: 'Laden', E: 'Entladen', geplant: 'geplant', okL: 'Ist geladen', okE: 'Ist entladen', spaeter: 'Kommt später', problem: 'Problem',
    wann: 'Voraussichtlich um', was: 'Was ist los?', notiz: 'Bemerkung (freiwillig)', senden: 'Senden', aendern: 'Ändern', abbrechen: 'Abbrechen', danke: 'Danke, wir haben Ihre Rückmeldung.',
    verschoben: 'Dieser Termin wurde verschoben. Sie müssen nichts melden.', geschlossen: 'Dieser Termin ist nicht mehr offen.', fragen: 'Fragen? Rufen Sie uns an:', gemeldet: 'gemeldet', andere: 'English',
  },
  E: {
    titel: 'Update on your appointments', L: 'Loading', E: 'Unloading', geplant: 'planned', okL: 'Loaded', okE: 'Unloaded', spaeter: 'Delayed', problem: 'Problem',
    wann: 'Expected at', was: 'What is the problem?', notiz: 'Comment (optional)', senden: 'Send', aendern: 'Change', abbrechen: 'Cancel', danke: 'Thank you, we have received your update.',
    verschoben: 'This appointment has been moved. No update needed.', geschlossen: 'This appointment is no longer open.', fragen: 'Questions? Call us:', gemeldet: 'reported', andere: 'Deutsch',
  },
} as const;

function TerminKarte({ x, t, onSenden }: { x: Termin; t: typeof TEXTE[keyof typeof TEXTE]; onSenden: (b: { nr: number; status: Status; uhrzeit?: string; notiz: string }) => Promise<void> }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [uhrzeit, setUhrzeit] = useState('');
  const [notiz, setNotiz] = useState('');
  const [neu, setNeu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const formular = x.zustand === 'offen' && (!x.status || neu);
  const bereit = (status === 'spaeter' && !!uhrzeit) || (status === 'problem' && !!notiz.trim());
  async function senden(s: Status) {
    setBusy(true); setFehler(null);
    try {
      await onSenden({ nr: x.nr, status: s, ...(s === 'spaeter' ? { uhrzeit } : {}), notiz: s === 'ok' ? '' : notiz.trim() });
      setNeu(false); setStatus(null); setUhrzeit(''); setNotiz('');
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <section className="ef-rueckkarte" aria-label={`${x.kennung} ${t[x.art]}`}>
      <Title level="H5" wrappingType="Normal">{t[x.art]}{x.ort ? ` · ${x.ort}` : ''}</Title>
      <Text>{dat(x.datum)}{x.zeit ? `, ${t.geplant} ${x.zeit}` : ''}</Text>
      <Text className="portal-muted">{[x.kennung, x.kennzeichen].filter(Boolean).join(' · ')}</Text>
      {x.zustand !== 'offen' && <MessageStrip design="Information" hideCloseButton>{t[x.zustand]}</MessageStrip>}
      {x.zustand === 'offen' && x.status && !neu && (
        <div className="ef-rueckseite__stand">
          <ObjectStatus state={x.status === 'ok' ? 'Positive' : 'Critical'} inverted>{x.status === 'ok' ? `✓ ${x.art === 'L' ? t.okL : t.okE}` : x.notiz ?? t.problem}</ObjectStatus>
          {x.status === 'ok' && x.notiz && <Text>{x.notiz}</Text>}
          {x.am && <Text className="portal-muted">{t.gemeldet} {new Date(x.am).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })}</Text>}
          <Button design="Transparent" icon="edit" onClick={() => setNeu(true)}>{t.aendern}</Button>
        </div>
      )}
      {formular && (
        <div className="ef-rueckseite__formular">
          {/* ein Tipp genügt, wenn alles in Ordnung ist; später und Problem fragen nach */}
          <Button design={status ? 'Default' : 'Emphasized'} icon="accept" loading={busy && !status} disabled={busy} onClick={() => { setStatus(null); void senden('ok'); }}>{x.art === 'L' ? t.okL : t.okE}</Button>
          <div className="ef-rueckseite__wahl">
            {(['spaeter', 'problem'] as const).map((k) => <ToggleButton key={k} icon={k === 'spaeter' ? 'history' : 'alert'} pressed={status === k} disabled={busy} onClick={() => setStatus(status === k ? null : k)}>{t[k]}</ToggleButton>)}
          </div>
          {status === 'spaeter' && <div><Label required showColon>{t.wann}</Label><input className="ef-rueckseite__zeit" type="time" value={uhrzeit} aria-label={t.wann} onChange={(e) => setUhrzeit(e.target.value)} /></div>}
          {status && <div><Label required={status === 'problem'} showColon={status !== 'problem'}>{status === 'problem' ? t.was : t.notiz}</Label>
            <TextArea rows={2} maxlength={250} value={notiz} accessibleName={status === 'problem' ? t.was : t.notiz} style={{ width: '100%' }} onInput={(e) => setNotiz(e.target.value)} /></div>}
          {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
          {status && <Button design="Emphasized" icon="paper-plane" loading={busy} disabled={!bereit || busy} onClick={() => { void senden(status); }}>{t.senden}</Button>}
          {neu && <Button design="Transparent" onClick={() => { setNeu(false); setStatus(null); }}>{t.abbrechen}</Button>}
        </div>
      )}
    </section>
  );
}

export function RueckmeldungSeite({ orgName, logo, onFertig }: OeffentlichProps) {
  const [token] = useState(() => new URLSearchParams(window.location.search).get('t') ?? '');
  const [s, setS] = useState<Seite | null>(null);
  const [sprache, setSprache] = useState<'D' | 'E'>('D');
  const [fehler, setFehler] = useState<string | null>(null);
  const [danke, setDanke] = useState(false);
  const [aus, setAus] = useState(false);
  const laden = useCallback(async () => {
    try {
      const r = await api.get<Seite>(`${T}/rueckmeldung?t=${encodeURIComponent(token)}`);
      setS(r); setSprache(r.sprache);
    } catch (e) { if (istAbgeschaltet(e)) setAus(true); else setFehler((e as Error).message); }
  }, [token]);
  useEffect(() => { void laden(); }, [laden]);
  if (aus) return <NichtVerfuegbar orgName={orgName} logo={logo} titel="Rückmeldung" onFertig={onFertig} />;
  const t = TEXTE[sprache];
  return (
    <CenterCard title={s?.firma || orgName} subtitle={t.titel} logo={logo} breit>
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {!s && !fehler && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />}
      {s && (
        <div className="ef-rueckkarten" lang={sprache === 'D' ? 'de' : 'en'}>
          {danke && <MessageStrip design="Positive" hideCloseButton role="status">{t.danke}</MessageStrip>}
          {s.termine.map((x) => (
            <TerminKarte key={x.nr} x={x} t={t} onSenden={async (b) => { setDanke(false); setS(await api.post<Seite>(`${T}/rueckmeldung`, { t: token, ...b })); setDanke(true); }} />
          ))}
          <div className="ef-rueckseite__fuss">
            {s.telefon ? <Text>{t.fragen} <Link href={`tel:${s.telefon.replace(/[^\d+]/g, '')}`}>{s.telefon}</Link></Text> : <span />}
            <Button design="Transparent" icon="translate" onClick={() => setSprache(sprache === 'D' ? 'E' : 'D')}>{t.andere}</Button>
          </div>
        </div>
      )}
    </CenterCard>
  );
}
