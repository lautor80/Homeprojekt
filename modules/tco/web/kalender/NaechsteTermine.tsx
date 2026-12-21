import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Icon, ObjectStatus } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { Section } from '@core/components/Section';
import { TCO } from '../util';
import './kalender.css';

/**
 * Startseite der Mitglieder ohne Vereinsfunktion – statt des Arbeitsvorrats: die nächsten 5 Termine des Vereinskalenders,
 * denen das Mitglied über seine Gruppen zugeordnet ist. Ein Klick öffnet den Termin im Kalender (mit An- und Abmeldung).
 */
interface Termin {
  id: number; titel: string; ort: string | null; art: string; beginn: string; ende: string | null; ganztags: boolean; abgesagt: boolean;
  gruppen: string[]; mein_status: keyof typeof STATUS | null;
}
const STATUS = {
  ZUSAGE: ['Zusage', 'Positive'], ABSAGE: ['Absage', 'Negative'], VIELLEICHT: ['Vielleicht', 'Critical'],
  WARTELISTE: ['Warteliste', 'Information'], ERSATZ: ['Als Ersatz', 'Information'],
} as const;

const teil = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString('de-DE', o).replace('.', '');
const uhr = (iso: string) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const kurz = (iso: string) => new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
function zeit(t: Termin): string {
  const mehrtaegig = !!t.ende && new Date(t.ende).toDateString() !== new Date(t.beginn).toDateString();
  if (t.ganztags) return mehrtaegig ? `ganztags bis ${kurz(t.ende!)}` : 'ganztags';
  if (!t.ende) return `${uhr(t.beginn)} Uhr`;
  return mehrtaegig ? `${uhr(t.beginn)} Uhr bis ${kurz(t.ende)} ${uhr(t.ende)} Uhr` : `${uhr(t.beginn)}–${uhr(t.ende)} Uhr`;
}

export function NaechsteTermine() {
  const navigate = useNavigate();
  const [termine, setTermine] = useState<Termin[]>([]);
  // beim Öffnen und wenn das Fenster wieder nach vorn kommt; ohne Termine bleibt der Block unsichtbar (wie der Arbeitsvorrat)
  useEffect(() => {
    const laden = () => { api.get<{ termine: Termin[] }>(`${TCO}/kalender/naechste`).then((r) => setTermine(r.termine)).catch(() => { /* offline – Stand behalten */ }); };
    laden();
    const sichtbar = () => { if (document.visibilityState === 'visible') laden(); };
    document.addEventListener('visibilitychange', sichtbar);
    return () => document.removeEventListener('visibilitychange', sichtbar);
  }, []);
  if (!termine.length) return null;
  return (
    <Section title="Meine nächsten Termine" flush
             actions={<Button design="Transparent" icon="calendar" onClick={() => navigate('/tco/kalender')}>Vereinskalender</Button>}>
      <div className="portal-kal__liste">
        {termine.map((t) => (
          <button key={t.id} type="button" className={`portal-kal__ev portal-kal__start${t.abgesagt ? ' portal-kal__ev--abgesagt' : ''}`}
                  onClick={() => navigate(`/tco/kalender?veranstaltung=${t.id}`)}>
            <span className="portal-kal__datum">
              <span className="portal-kal__wt">{teil(t.beginn, { weekday: 'short' })}</span>
              <span className="portal-kal__tag">{new Date(t.beginn).getDate()}</span>
              <span className="portal-kal__mon">{teil(t.beginn, { month: 'short' })}</span>
            </span>
            <span className="portal-kal__inhalt">
              <span className="portal-kal__titel">{t.titel}</span>
              <span className="portal-kal__info">
                <span>{zeit(t)}</span>
                {t.ort && <span><Icon name="map" className="portal-kal__ico" />{t.ort}</span>}
                <span>{t.art}</span>
                {t.gruppen.length > 0 && <span><Icon name="group" className="portal-kal__ico" />{t.gruppen.join(', ')}</span>}
              </span>
            </span>
            <span className="portal-kal__start-ende">
              {t.abgesagt ? <ObjectStatus state="Negative" inverted>abgesagt</ObjectStatus>
                : t.mein_status && <ObjectStatus state={STATUS[t.mein_status][1]} showDefaultIcon>{STATUS[t.mein_status][0]}</ObjectStatus>}
              <Icon name="navigation-right-arrow" />
            </span>
          </button>
        ))}
      </div>
    </Section>
  );
}
