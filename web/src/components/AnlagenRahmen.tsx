import { Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { Button, Icon, Input, Link, MessageStrip } from '@ui5/webcomponents-react';
import { AblageFlaeche, useAblageZiel, type AblageZiel } from '@core/ablage';
import { Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { useLocation } from 'react-router-dom';
import { enabledModules, modulVonPfad } from '@core/modules';
import { checkPermission, SessionContext } from '@core/session';
import './anlagen.css';

/**
 * Anlagen-Rahmen – die eine Darstellung von Anlagen im ganzen Portal (Vorbild: Umlaufbeschluss, Rückmeldung Torsten 14.12.2026).
 * Ein Rahmen „Anlagen (n)“ mit der Liste (Symbol Datei/Link, Name als Link, Ablage-Symbol, Größe, Herkunft, Entfernen),
 * darunter die Ablagefläche „Dateien hierher ziehen, klicken oder Strg+V“ (@core/ablage), „Link verknüpfen“ und ein kurzer
 * Hinweis, wohin die Dateien gehen. Die ganze Seite bzw. der Dialog nimmt Dateien per Drag & Drop und Strg+V an (seitenZiel).
 *
 * Der Rahmen kennt keine Routen: Laden, Ablegen, Verknüpfen und Entfernen gibt die Anwendung als Funktionen mit. Ohne
 * `hochladen` ist der Rahmen nur Anzeige (z. B. abgeschlossen, keine Rechte, nur referenzierte Anlagen).
 * Regeln für neue Anwendungen: docs/portal/anlagen.md.
 *
 * Neben der Ablagefläche steht „Scannen“: Seiten mit der Kamera fotografieren und als ein mehrseitiges PDF ablegen
 * (ScanDialog, 20.12.2026) – derselbe Weg wie beim Hineinziehen, also nach Paperless.
 *
 * Neben „Link verknüpfen“ kann ein Modul eine eingebettete Suche anbieten (WebModule.anlagenLinkSuche, z. B. „Paperless-Dokument
 * verknüpfen“). Was dort gewählt wird, verknüpft der Rahmen über `verknuepfen` wie einen Link. Es gilt immer die Suche des
 * Moduls, zu dem die Seite gehört (bzw. `modul`) – nie die eines anderen: in der Vermietung das Paperless der Vermietung,
 * im TCO das des Vereins. Hat das Modul keine Suche, gibt es den Knopf nicht.
 */
export interface RahmenAnlage {
  key: string | number;
  name: string;
  /** Datei öffnen bzw. Link-Ziel; ohne href nur Text (z. B. vorgemerkt, noch nicht hochgeladen) */
  href?: string | null;
  /** Adresse der Miniatur: der Eintrag erscheint als Kachel mit Bild (z. B. Bilder einer Veranstaltung) */
  bild?: string | null;
  /** Verknüpfung (Link) statt Datei */
  link?: boolean;
  groesse?: number | null;
  /** Stand der Ablage (z. B. Paperless-Symbol) */
  symbol?: ReactNode;
  /** Herkunft/Zusatz, grau hinter dem Namen – z. B. „aus Thema „…““, „zur Aufgabe „…““ */
  info?: ReactNode;
  /** Entfernen erlaubt – Rückgabe = Meldung */
  entfernen?: (() => Promise<string | void> | string | void) | null;
}

/** Dateigröße deutsch: „800 B“, „12,5 KB“, „1,5 MB“ */
export const anlageGroesse = (b: number) => (b < 1024 ? `${b} B` : b < 1048576
  ? `${(b / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB`
  : `${(b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`);

export const ANLAGEN_HINWEIS = 'Dateien gehen nach Paperless, das Portal speichert nur die Verknüpfung.';

/** Miniatur einer Bild-Anlage; kurz nach dem Hochladen gibt es sie noch nicht, dann einige Male neu versuchen */
function Miniatur({ src, name }: { src: string; name: string }) {
  const [versuch, setVersuch] = useState(0);
  const [warten, setWarten] = useState(false);
  useEffect(() => {
    if (!warten || versuch >= 6) return;
    const t = window.setTimeout(() => { setWarten(false); setVersuch((v) => v + 1); }, 2000 * (versuch + 1));
    return () => window.clearTimeout(t);
  }, [warten, versuch]);
  if (warten) return <span className="portal-anl__bild portal-anl__bild--leer"><Icon name="picture" accessibleName={name} /></span>;
  return <img className="portal-anl__bild" src={versuch ? `${src}?v=${versuch}` : src} alt={name} loading="lazy" onError={() => setWarten(true)} />;
}

export function AnlagenRahmen({
  titel = 'Anlagen', ablageTitel, anlagen, hochladen, verknuepfen, hinweis = ANLAGEN_HINWEIS, leer = 'keine', seitenZiel = true,
  vorne, hinten, className, actions, modul, scannen = true, accept, ablageText = 'Dateien hierher ziehen, klicken oder Strg+V', ablageOben = false,
}: {
  /** Überschrift des Rahmens */
  titel?: string;
  /** wohin abgelegt wird – erscheint in der Meldung der Ablage, z. B. „Thema „Flutlicht““ */
  ablageTitel: string;
  anlagen: RahmenAnlage[];
  /** Dateien ablegen – Rückgabe = Meldung; fehlt = keine Ablage */
  hochladen?: ((files: File[]) => Promise<string | void>) | null;
  /** Link verknüpfen – fehlt = kein Knopf */
  verknuepfen?: ((url: string, bezeichnung: string | null) => Promise<string | void>) | null;
  hinweis?: ReactNode;
  /** Text bei leerer Liste ohne Ablage */
  leer?: string;
  /** die ganze Seite / der ganze Dialog nimmt Dateien an (Drag & Drop, Strg+V) – aus, wenn die Seite selbst schon ein Ziel hat */
  seitenZiel?: boolean;
  /** zusätzliche Einträge vor bzw. hinter der Liste (z. B. Projektantrag) */
  vorne?: ReactNode; hinten?: ReactNode;
  className?: string;
  actions?: ReactNode;
  /** Modul, dessen Suche „Paperless-Dokument verknüpfen“ gilt – Standard: das Modul der Seite (erster Pfadteil) */
  modul?: string;
  /** Knopf „Scannen“: Seiten mit der Kamera fotografieren, als ein PDF ablegen (Standard an) */
  scannen?: boolean;
  /** nur diese Dateien annehmen (wie beim Datei-Input, z. B. „image/*“) */
  accept?: string;
  /** Ablagefläche über der Liste (lange Bilderlisten am Handy) */
  ablageOben?: boolean;
  /** Text der Ablagefläche */
  ablageText?: string;
}) {
  const [link, setLink] = useState<{ url: string; bezeichnung: string } | null>(null);
  const [suche, setSuche] = useState(false);
  const sitzung = useContext(SessionContext);
  const { pathname } = useLocation();
  // eingebettete Suche des Moduls dieser Seite (nur angemeldet, mit dem Recht des Moduls) – nie die eines anderen Moduls
  // Auf allgemeinen Seiten (z. B. Aufgabe aus dem Arbeitsvorrat der Startseite) gibt es kein Modul der Seite – dann wie bisher
  // die erste Suche, die der Benutzer nutzen darf
  const kontext = modul ?? modulVonPfad(pathname);
  const darf = (x?: { permission?: string }) => !!x && !!sitzung && checkPermission(sitzung.me.permissions, x.permission, sitzung.me.aus?.rechte);
  const module = sitzung ? enabledModules(sitzung.me.modules) : [];
  const linkSuche = (kontext ? [module.find((m) => m.id === kontext)?.anlagenLinkSuche] : module.map((m) => m.anlagenLinkSuche)).find(darf) ?? null;
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  const ziel: AblageZiel | null = hochladen ? { titel: ablageTitel, annehmen: (files) => hochladen(files) } : null;
  useAblageZiel(seitenZiel ? ziel : null);

  async function tun(fn: () => Promise<string | void> | string | void) {
    setBusy(true); setFehler(null);
    try { const t = await fn(); if (t) toast(t); return true; } catch (e) { setFehler((e as Error).message); return false; } finally { setBusy(false); }
  }
  async function linkDazu() {
    if (!link?.url.trim() || !verknuepfen) return;
    if (await tun(() => verknuepfen(link.url.trim(), link.bezeichnung.trim() || null))) setLink(null);
  }

  const ablage = ziel && <AblageFlaeche ziel={ziel} kompakt text={ablageText} scannen={scannen} accept={accept} />;
  return (
    <Section title={titel} count={anlagen.length} actions={actions} className={`portal-anl${className ? ` ${className}` : ''}`}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {ablageOben && ablage}
      <div className="portal-anl__liste">
        {vorne}
        {anlagen.some((a) => a.bild) && (
          <div className="portal-anl__bilder">
            {anlagen.map((a) => a.bild && (
              <figure key={a.key} className="portal-anl__kachel">
                {a.href ? <a href={a.href} target="_blank" rel="noreferrer" title={a.name}><Miniatur src={a.bild} name={a.name} /></a> : <Miniatur src={a.bild} name={a.name} />}
                <figcaption>
                  <span className="portal-muted portal-small">{a.info}</span>
                  {a.entfernen && <Button design="Transparent" icon="decline" tooltip={`„${a.name}“ entfernen`} disabled={busy} onClick={() => tun(a.entfernen!)} />}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
        {anlagen.filter((a) => !a.bild).map((a) => (
          <span key={a.key} className="portal-anl__eintrag">
            <Icon name={a.link ? 'chain-link' : 'attachment'} />
            {a.href ? <Link href={a.href} target="_blank" tooltip={a.link ? a.href : undefined}>{a.name}</Link> : <span>{a.name}</span>}
            {a.symbol}
            {!a.link && !!a.groesse && <span className="portal-muted portal-small">{anlageGroesse(a.groesse)}</span>}
            {a.info && <span className="portal-muted portal-small">{a.info}</span>}
            {a.entfernen && <Button design="Transparent" icon="decline" tooltip="Anlage entfernen" disabled={busy} onClick={() => tun(a.entfernen!)} />}
          </span>
        ))}
        {hinten}
        {!anlagen.length && !vorne && !hinten && !ziel && <span className="portal-muted">{leer}</span>}
      </div>
      {!ablageOben && ablage}
      {verknuepfen && linkSuche && (suche ? (
        <div className="portal-anl__suche">
          <span className="portal-anl__suchkopf">
            <strong>{linkSuche.knopf}</strong>
            <Button design="Transparent" icon="decline" tooltip="Suche schließen" onClick={() => setSuche(false)} />
          </span>
          <Suspense fallback={<span className="portal-muted">lädt …</span>}>
            <linkSuche.component waehlen={async (url, bezeichnung) => { if (await tun(() => verknuepfen(url, bezeichnung))) setSuche(false); }} />
          </Suspense>
        </div>
      ) : null)}
      {verknuepfen && (link ? (
        <span className="portal-anl__link">
          <Input placeholder="https://…" value={link.url} accessibleName="Adresse der Verknüpfung" onInput={(e) => setLink({ ...link, url: e.target.value })} style={{ flex: '1 1 100%' }} />
          <Input placeholder="Bezeichnung (optional)" value={link.bezeichnung} accessibleName="Bezeichnung der Verknüpfung" onInput={(e) => setLink({ ...link, bezeichnung: e.target.value })} style={{ flex: '1 1 100%' }} />
          <Button icon="add" disabled={!link.url.trim() || busy} onClick={linkDazu}>Hinzufügen</Button>
          <Button design="Transparent" icon="decline" tooltip="abbrechen" onClick={() => setLink(null)} />
        </span>
      ) : (
        <span className="portal-anl__knoepfe">
          <Button design="Transparent" icon="chain-link" disabled={busy} className="portal-anl__linkknopf" onClick={() => setLink({ url: '', bezeichnung: '' })}>Link verknüpfen</Button>
          {linkSuche && !suche && <Button design="Transparent" icon={linkSuche.icon ?? 'search'} disabled={busy} className="portal-anl__linkknopf" onClick={() => setSuche(true)}>{linkSuche.knopf}</Button>}
        </span>
      ))}
      {(ziel || verknuepfen) && hinweis && <span className="portal-muted portal-small">{hinweis}</span>}
    </Section>
  );
}
