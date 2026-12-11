import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, Input } from '@ui5/webcomponents-react';
import { api } from '../api';
import { useHilfe } from '../hilfeKontext';
import type { HilfeVideo } from '../hilfe';
import { VideoDialog } from './HilfeVideos';
import './startSuche.css';

/**
 * Suche auf der Startseite (#646): ein Feld für Apps, Hilfe und Fachobjekte.
 *  - Apps (Menü des Benutzers), Erklärvideos/Anleitungen und Vereinsdokumente: hier im Browser
 *  - Fachobjekte (Mitglieder, Vorstand, Schäden, Inventar, Sponsoren …): GET /api/suche – jede App nur mit Leserecht
 * Enter öffnet den ersten Treffer, Esc leert das Feld.
 */
interface Treffer { key: string; art: string; titel: string; text?: string; icon: string; pfad?: string; video?: HilfeVideo }
const MIN = 2;
const passt = (s: string | undefined, b: string) => !!s && s.toLocaleLowerCase('de').includes(b);

export function StartSuche() {
  const navigate = useNavigate();
  const hilfe = useHilfe();
  const [begriff, setBegriff] = useState('');
  const [server, setServer] = useState<{ fuer: string; treffer: Treffer[]; fehler: string[] } | null>(null);
  const [video, setVideo] = useState<HilfeVideo | null>(null);
  const b = begriff.trim();
  const klein = b.toLocaleLowerCase('de');

  // Fachobjekte vom Server – kurz warten, bis das Tippen pausiert; veraltete Antworten zählen nicht
  const lauf = useRef(0);
  useEffect(() => {
    if (b.length < MIN) { setServer(null); return; }
    const nr = ++lauf.current;
    const t = setTimeout(() => {
      api.get<{ treffer: Treffer[]; fehler: string[] }>(`/api/suche?q=${encodeURIComponent(b)}`)
        .then((r) => { if (nr === lauf.current) setServer({ fuer: b, ...r }); })
        .catch(() => { if (nr === lauf.current) setServer({ fuer: b, treffer: [], fehler: ['Suche'] }); });
    }, 250);
    return () => clearTimeout(t);
  }, [b]);

  const lokal = useMemo((): Treffer[] => {
    if (klein.length < MIN || !hilfe) return [];
    // Name der App zuerst, danach Apps, deren Bereich passt (z. B. „Mitglieder“ → alle Apps im Bereich Mitglieder)
    const imNamen = hilfe.apps.filter((a) => passt(a.text, klein));
    const imBereich = hilfe.apps.filter((a) => !passt(a.text, klein) && passt(a.gruppe, klein));
    const apps = [...imNamen, ...imBereich].slice(0, 8)
      .map((a): Treffer => ({ key: `APP:${a.pfad}`, art: 'Apps', icon: a.icon ?? 'action', titel: a.text, text: a.gruppe, pfad: a.pfad }));
    const v = (l: HilfeVideo[], art: string, icon: string) => l.filter((x) => passt(x.titel, klein) || passt(x.beschreibung, klein)).slice(0, 8)
      .map((x): Treffer => ({ key: `${art}:${x.id}`, art, icon, titel: x.titel, text: x.beschreibung, video: x }));
    return [...apps, ...v(hilfe.videos, 'Hilfe und Videos', 'learning-assistant'), ...v(hilfe.dokumente, 'Vereinsdokumente', 'document-text')];
  }, [klein, hilfe]);

  const alle = useMemo(() => [...lokal, ...(server?.fuer === b ? server.treffer : [])], [lokal, server, b]);
  const gruppen = useMemo(() => {
    const m = new Map<string, Treffer[]>();
    for (const t of alle) m.set(t.art, [...(m.get(t.art) ?? []), t]);
    return [...m.entries()];
  }, [alle]);
  const laedt = b.length >= MIN && server?.fuer !== b;

  const oeffnen = (t: Treffer) => {
    if (t.video) setVideo(t.video);
    else if (t.pfad) navigate(t.pfad);
  };

  return (
    <div className="portal-suche" role="search">
      <Input className="portal-suche__feld" type="Search" value={begriff} showClearIcon
             placeholder="Suchen: Apps, Hilfe, Mitglieder, Sitzungen, Schäden …" accessibleName="Im Portal suchen"
             icon={<Icon name="search" />}
             onInput={(e) => setBegriff(e.target.value ?? '')}
             onKeyDown={(e) => {
               if (e.key === 'Escape') setBegriff('');
               if (e.key === 'Enter' && alle[0]) oeffnen(alle[0]);
             }} />
      {b.length >= MIN && (
        <div className="portal-suche__ergebnis" aria-live="polite">
          {gruppen.map(([art, l]) => (
            <section key={art} className="portal-suche__gruppe">
              <h3 className="portal-suche__art">{art} <span>{l.length}</span></h3>
              {l.map((t) => (
                <button key={t.key} type="button" className="portal-suche__treffer" onClick={() => oeffnen(t)}>
                  <Icon name={t.icon} className="portal-suche__icon" />
                  <span className="portal-suche__inhalt">
                    <span className="portal-suche__titel">{t.titel}</span>
                    {t.text && <span className="portal-suche__text">{t.text}</span>}
                  </span>
                  <Icon name="navigation-right-arrow" className="portal-suche__pfeil" />
                </button>
              ))}
            </section>
          ))}
          {laedt && <div className="portal-suche__hinweis">Suche in den Apps …</div>}
          {!laedt && !alle.length && <div className="portal-suche__hinweis">Nichts gefunden zu „{b}“.</div>}
          {!laedt && !!server?.fehler.length && <div className="portal-suche__hinweis">Nicht durchsucht: {server.fehler.join(', ')}</div>}
        </div>
      )}
      {video && <VideoDialog videos={[video]} onClose={() => setVideo(null)} />}
    </div>
  );
}
