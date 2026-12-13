import { type ReactElement, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Icon, Input } from '@ui5/webcomponents-react';
import { api } from '../api';
import { useHilfe } from '../hilfeKontext';
import type { HilfeVideo } from '../hilfe';
import { handbuchPfad, kapitelPasst } from '../handbuch';
import { VideoDialog } from './HilfeVideos';
import './portalSuche.css';

/**
 * Portalsuche (#646, #671): ein Feld für Apps, Hilfe und Fachobjekte.
 *  - am Rechner und Tablet quer in der Kopfzeile links der Glocke, auf jeder Seite (ort „kopf“)
 *  - auf Handy und Tablet hochkant (bis 900 px) wie bisher auf der Startseite unter der Begrüßung (ort „start“, Wunsch Torsten 11.12.2026)
 *  - Apps (Menü des Benutzers), Erklärvideos/Anleitungen und Vereinsdokumente: hier im Browser
 *  - Fachobjekte (Mitglieder, Vorstand, Aufgaben, Rechnungen, Hallenbenutzer, Schäden, Inventar, Sponsoren …): GET /api/suche – jede App nur mit Leserecht
 * In der Kopfzeile klappen die Treffer darunter auf (eigene Ebene am <body>, weil die ShellBar ihren Inhalt abschneidet),
 * auf der Startseite stehen sie direkt unter dem Feld.
 * Enter öffnet den ersten Treffer, Esc leert das Feld, Strg+K oder „/“ springt von überall ins Feld.
 */
interface Treffer { key: string; art: string; titel: string; text?: string; icon: string; pfad?: string; video?: HilfeVideo }
const MIN = 2;
const passt = (s: string | undefined, b: string) => !!s && s.toLocaleLowerCase('de').includes(b);

/** slot: setzt die ShellBar (searchField), wenn die Suche in der Kopfzeile steht */
export function PortalSuche({ ort, slot }: { ort: 'kopf' | 'start'; slot?: string }) {
  const navigate = useNavigate();
  const hilfe = useHilfe();
  const [begriff, setBegriff] = useState('');
  const [server, setServer] = useState<{ fuer: string; treffer: Treffer[]; fehler: string[] } | null>(null);
  const [video, setVideo] = useState<HilfeVideo | null>(null);
  const [offen, setOffen] = useState(false);
  const feldRef = useRef<HTMLElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [lage, setLage] = useState<{ top: number; left: number; width: number } | null>(null);
  const location = useLocation();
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
    // Stichwörter zählen wie der Name (z. B. „Berechtigungen“ → Rollen, Rollenmatrix, Benutzer)
    const imNamen = hilfe.apps.filter((a) => passt(a.text, klein) || passt(a.stichworte, klein));
    const imBereich = hilfe.apps.filter((a) => !imNamen.includes(a) && passt(a.gruppe, klein));
    const apps = [...imNamen, ...imBereich].slice(0, 8)
      .map((a): Treffer => ({ key: `APP:${a.pfad}`, art: 'Apps', icon: a.icon ?? 'action', titel: a.text, text: a.gruppe, pfad: a.pfad }));
    const v = (l: HilfeVideo[], art: string, icon: string) => l.filter((x) => passt(x.titel, klein) || passt(x.beschreibung, klein)).slice(0, 8)
      .map((x): Treffer => ({ key: `${art}:${x.id}`, art, icon, titel: x.titel, text: x.beschreibung, video: x }));
    // Kapitel des Anwenderhandbuchs: Titel und Zwischenüberschriften (handbuch.ts)
    const buch = (hilfe.handbuch?.kapitel ?? []).filter((k) => kapitelPasst(k, klein)).slice(0, 8)
      .map((k): Treffer => ({ key: `HANDBUCH:${k.id}`, art: 'Handbuch', icon: 'course-book', titel: k.titel, text: k.abschnitte.find((a) => passt(a, klein)) ?? (k.fuer ? `Für ${k.fuer}` : undefined), pfad: handbuchPfad(k.id) }));
    return [...apps, ...buch, ...v(hilfe.videos, 'Hilfe und Videos', 'learning-assistant'), ...v(hilfe.dokumente, 'Vereinsdokumente', 'document-text')];
  }, [klein, hilfe]);

  const alle = useMemo(() => [...lokal, ...(server?.fuer === b ? server.treffer : [])], [lokal, server, b]);
  const gruppen = useMemo(() => {
    const m = new Map<string, Treffer[]>();
    for (const t of alle) m.set(t.art, [...(m.get(t.art) ?? []), t]);
    return [...m.entries()];
  }, [alle]);
  const laedt = b.length >= MIN && server?.fuer !== b;

  const kopf = ort === 'kopf';
  const zeigen = offen && b.length >= MIN;

  const oeffnen = (t: Treffer) => {
    setOffen(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (t.video) setVideo(t.video);
    else if (t.pfad) { setBegriff(''); navigate(t.pfad); }
  };

  // Seitenwechsel (auch über Zurück) schließt die Treffer
  useEffect(() => { setOffen(false); }, [location.pathname]);

  // Strg+K (Cmd+K) oder „/“ außerhalb von Eingabefeldern: ins Suchfeld springen
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      const ziel = e.composedPath()[0] as HTMLElement | undefined;
      const tippt = !!ziel && (ziel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ziel.tagName));
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !tippt && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        feldRef.current?.focus();
        setOffen(true);
      }
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, []);

  // Klick außerhalb von Feld und Trefferliste schließt die Liste (der Begriff bleibt stehen)
  useEffect(() => {
    if (!zeigen) return;
    const klick = (e: PointerEvent) => {
      const pfad = e.composedPath();
      if (!pfad.includes(feldRef.current as EventTarget) && !pfad.includes(boxRef.current as EventTarget)) setOffen(false);
    };
    document.addEventListener('pointerdown', klick);
    return () => document.removeEventListener('pointerdown', klick);
  }, [zeigen]);

  // Lage der Trefferliste: unter dem Feld, rechtsbündig mit ihm, mindestens 22rem breit; auf dem Handy die ganze Breite
  useLayoutEffect(() => {
    if (!zeigen || !kopf) return;
    const messen = () => {
      const r = feldRef.current?.getBoundingClientRect();
      if (!r) return;
      const vw = window.innerWidth;
      const rand = 8;
      if (vw <= 600) { setLage({ top: r.bottom + 6, left: rand, width: vw - 2 * rand }); return; }
      const width = Math.min(Math.max(r.width, 26 * 16), 40 * 16, vw - 2 * rand);
      const left = Math.max(rand, Math.min(r.right - width, vw - rand - width));
      setLage({ top: r.bottom + 6, left, width });
    };
    messen();
    window.addEventListener('resize', messen);
    return () => window.removeEventListener('resize', messen);
  }, [zeigen, kopf]);

  // Kopfzeile: Liste als eigene Ebene am <body>; Startseite: direkt unter dem Feld
  const liste = (el: ReactElement) => (kopf ? createPortal(el, document.body) : el);

  return (
    <div className={`portal-suche portal-suche--${ort}`} role="search" slot={slot}>
      <Input ref={(el) => { feldRef.current = el as HTMLElement | null; }} className="portal-suche__feld" type="Search" value={begriff} showClearIcon
             placeholder={kopf ? 'Im Portal suchen …' : 'Suchen: Apps, Mitglieder, Aufgaben, Rechnungen, Sitzungen …'} accessibleName="Im Portal suchen (Strg+K)"
             title="Apps, Hilfe, Mitglieder, Aufgaben, Rechnungen, Sitzungen, Schäden … suchen (Strg+K)"
             icon={<Icon name="search" />}
             onFocus={() => setOffen(true)}
             onInput={(e) => { setBegriff(e.target.value ?? ''); setOffen(true); }}
             onKeyDown={(e) => {
               if (e.key === 'Escape') { if (begriff) setBegriff(''); else { setOffen(false); (e.target as HTMLElement).blur(); } }
               if (e.key === 'Enter' && alle[0]) oeffnen(alle[0]);
             }} />
      {zeigen && (!kopf || lage) && liste(
        <div ref={boxRef} className="portal-suche__ergebnis" aria-live="polite"
             style={kopf && lage ? { top: lage.top, left: lage.left, width: lage.width } : undefined}>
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
        </div>,
      )}
      {video && <VideoDialog videos={[video]} onClose={() => setVideo(null)} />}
    </div>
  );
}
