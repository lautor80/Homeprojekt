import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusyIndicator, Button, CheckBox, Icon, Link, MessageStrip, ObjectStatus, Text, TextArea } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { dat, dateiLesen } from '../util';
import { SCHRITT_STATE, VS, type Anmerkung, type Schritt } from './typen';
import { TerminAnzeige } from './ThemaAufgaben';
import { AnmerkungenKurz } from './AnmerkungenKurz';
import './vorstand.css';

/**
 * Mein Bereich → Meine Aufgaben: die Checklistenschritte aus dem Themenparkplatz, für die der angemeldete Benutzer
 * (sein Mitglied) verantwortlich ist – für Helfer und Vorstand. Je Thema nur Titel und die für Helfer freigegebene Kurzinfo,
 * dazu die mit Helfern geteilten Anmerkungen. Stand melden (in Arbeit, erledigt), Anmerkung schreiben, Dateien anhängen.
 * Absprung aus E-Mail und Arbeitsvorrat: /tco/meine-aufgaben?schritt=<id>
 */
interface Daten {
  ich: { adrnr: string; name: string } | null;
  schritte: Schritt[];
  themen: { id: number; titel: string; info: string | null; anmerkungen: Anmerkung[] }[];
}

export function MeineAufgaben() {
  const [params] = useSearchParams();
  const ziel = Number(params.get('schritt')) || null;
  const [d, setD] = useState<Daten | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [alle, setAlle] = useState(false);
  const laden = useCallback(() => api.get<Daten>(`${VS}/meine/schritte`).then(setD).catch((e) => setFehler(e.message)), []);
  useEffect(() => { laden(); }, [laden]);
  // Absprung: erledigte mit anzeigen, wenn die Ziel-Aufgabe schon erledigt ist, und hinrollen
  useEffect(() => {
    if (!d || !ziel) return;
    if (d.schritte.some((s) => s.id === ziel && (s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT'))) setAlle(true);
    setTimeout(() => document.getElementById(`aufgabe-${ziel}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200);
  }, [d, ziel]);

  const offen = (s: Schritt) => s.status === 'OFFEN' || s.status === 'IN_ARBEIT';
  const sichtbar = d?.schritte.filter((s) => alle || offen(s) || s.id === ziel) ?? [];
  const themen = d?.themen.filter((t) => sichtbar.some((s) => s.thema_id === t.id)) ?? [];
  const anzahlOffen = d?.schritte.filter(offen).length ?? 0;

  return (
    <AppPage title="Meine Aufgaben" subtitle={d?.ich ? `${d.ich.name} · ${anzahlOffen} offen` : undefined}
             actions={<CheckBox text="auch erledigte" checked={alle} onChange={(e) => setAlle(e.target.checked)} />}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!d ? <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} /> : !d.ich ? (
        <MessageStrip design="Information" hideCloseButton>Dein Benutzer ist keinem Mitglied zugeordnet – Aufgaben gibt es hier erst, wenn der Vorstand die Zuordnung einträgt.</MessageStrip>
      ) : !sichtbar.length ? (
        <Empty>{d.schritte.length ? 'Keine offenen Aufgaben – danke!' : 'Dir ist noch keine Aufgabe zugewiesen.'}</Empty>
      ) : themen.map((t) => (
        <Section key={t.id} title={t.titel}>
          {t.info && <Text className="portal-vs__umbruch" style={{ display: 'block', marginBottom: '0.5rem' }}>{t.info}</Text>}
          {sichtbar.filter((s) => s.thema_id === t.id).map((s) => (
            <AufgabeKarte key={s.id} s={s} ziel={s.id === ziel} anmerkungen={t.anmerkungen.filter((a) => a.schritt_id === s.id)} onGeaendert={laden} onFehler={setFehler} />
          ))}
          {t.anmerkungen.some((a) => a.schritt_id === null) && (
            <details className="portal-vs__klein">
              <summary>Hinweise des Vorstands zum Thema ({t.anmerkungen.filter((a) => a.schritt_id === null).length})</summary>
              <AnmerkungenKurz l={t.anmerkungen.filter((a) => a.schritt_id === null)} />
            </details>
          )}
        </Section>
      ))}
    </AppPage>
  );
}

function AufgabeKarte({ s, ziel, anmerkungen, onGeaendert, onFehler }: {
  s: Schritt; ziel: boolean; anmerkungen: Anmerkung[]; onGeaendert: () => void; onFehler: (t: string) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [fertig, setFertig] = useState(false);
  const datei = useRef<HTMLInputElement>(null);
  const zu = s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT';

  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true);
    try { const r = await fn(); toast(r.text); setText(''); onGeaendert(); } catch (e) { onFehler((e as Error).message); } finally { setBusy(false); }
  }
  async function hochladen(l: FileList | null) {
    if (!l?.length) return;
    const dateien = await Promise.all([...l].map(async (f) => ({ name: f.name, data: await dateiLesen(f) })));
    await tun(() => api.post(`${VS}/meine/schritte/${s.id}/anlagen`, { dateien }));
  }

  return (
    <article id={`aufgabe-${s.id}`} className={`portal-vs__aufgabe${ziel ? ' portal-vs__aufgabe--ziel' : ''}${zu ? ' portal-vs__schritt--zu' : ''}`}>
      <header className="portal-vs__aufgabe-kopf">
        <b>{s.titel}</b>
        <ObjectStatus state={SCHRITT_STATE[s.status]} inverted>{s.status_text}</ObjectStatus>
        <TerminAnzeige s={s} />
        {s.betreuer && <span className="portal-muted">Ansprechpartner: {s.betreuer}</span>}
      </header>
      {s.beschreibung && <div className="portal-vs__umbruch">{s.beschreibung}</div>}
      {s.anlagen.length > 0 && (
        <div className="portal-vs__thema-knoepfe" style={{ flexWrap: 'wrap' }}>
          {s.anlagen.map((a) => <Link key={a.id} href={a.url ?? `${VS}/meine/schritte/${s.id}/anlagen/${a.id}`} target="_blank"><Icon name="attachment" /> {a.dateiname}</Link>)}
        </div>
      )}
      <AnmerkungenKurz l={anmerkungen.filter((a) => a.art !== 'SYSTEM' || a.text.includes('→'))} />
      {zu ? (
        <Text className="portal-muted">{s.status_text} {s.erledigt_am ? `am ${dat(s.erledigt_am.slice(0, 10))}` : ''}{s.erledigt_von ? ` (${s.erledigt_von})` : ''}</Text>
      ) : (
        <div className="portal-vs__anm-neu">
          <TextArea rows={2} growing growingMaxRows={6} value={text} maxlength={10000} accessibleName="Anmerkung" placeholder="Anmerkung zum Stand (sieht der Vorstand) …" onInput={(e) => setText(e.target.value)} />
          <div className="portal-vs__anm-zeile">
            <Button icon="paper-plane" disabled={!text.trim() || busy} onClick={() => tun(() => api.post(`${VS}/meine/schritte/${s.id}/anmerkungen`, { text }))}>Anmerkung senden</Button>
            <Button design="Transparent" icon="attachment" disabled={busy} onClick={() => datei.current?.click()}>Datei anhängen</Button>
            <span style={{ flex: 1 }} />
            {s.status === 'OFFEN' && <Button icon="process" disabled={busy} onClick={() => tun(() => api.post(`${VS}/meine/schritte/${s.id}/status`, { status: 'IN_ARBEIT' }))}>In Arbeit</Button>}
            <Button design="Emphasized" icon="accept" disabled={busy} onClick={() => setFertig(true)}>Erledigt</Button>
          </div>
          <input ref={datei} type="file" multiple hidden onChange={(e) => { hochladen(e.target.files); e.target.value = ''; }} />
        </div>
      )}
      <ConfirmDialog open={fertig} title="Aufgabe erledigt" confirmText="Erledigt melden"
                     text={`„${s.titel}“ als erledigt melden?${text.trim() ? ' Deine Anmerkung wird mitgesendet.' : ''} ${s.betreuer ? `${s.betreuer} bekommt eine Nachricht.` : ''}`}
                     onCancel={() => setFertig(false)}
                     onConfirm={async () => {
                       setFertig(false);
                       if (text.trim()) await api.post(`${VS}/meine/schritte/${s.id}/anmerkungen`, { text }).catch((e) => onFehler((e as Error).message));
                       await tun(() => api.post(`${VS}/meine/schritte/${s.id}/status`, { status: 'ERLEDIGT' }));
                     }} />
    </article>
  );
}
