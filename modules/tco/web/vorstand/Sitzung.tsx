import { useCallback, useEffect, useRef, useState } from 'react';
import { projektText } from './ProjektFeld';
import { ProjektEntscheidHinweis } from './ProjektEntscheid';
import { useNavigate, useParams } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, Dialog, Icon, Label, Link, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem,
  Text,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { PdfDialog } from '@core/components/PdfDialog';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { useCan } from '@core/session';
import { useAblageZiel } from '@core/ablage';
import { AblageSymbol, AnlageZiel, ANLAGEN_URL, type AblageStand } from './AnlageAblage';
import { dat, dateiLesen, groesse, herunterladen } from '../util';
import { istPraesentation } from '../../server/praesentation/folie';
import {
  abstimmung, erfasstText, istGv, tagIso, uhrzeit, VS,
  type Eintrag, type EventWahl, type SitzungDetail, type Status, type Teilnahme, type Top, type Uebersicht,
} from './typen';
import { FormatText } from './FormatText';
import { ThemaDialog, ThemenAuswahlDialog, ThemenInSitzung, TopParkenDialog } from './Themen';
import { SchrittDialog, ThemaSchritteImTop } from './ThemaAufgaben';
import { AufgabeDialog } from './AufgabeDetail';
import { OffeneSchritteAbschnitt } from './SchritteTabelle';
import { TopVerlauf, VerkettenDialog } from './Verlauf';
import { SitzungZusatz } from './Generalversammlung';
import { AnwesenheitAbschnitt } from './Anwesenheit';
import { BeschlussStimmen, SignaturAbschnitt, useSignaturen } from './Signatur';
import { FolieDialog } from './FolieDialog';
import { ProtokollVersionen } from './ProtokollVersionen';
import { EintragDialog, GastDialog, KopfDialog, LinkDialog, TopDialog, VeranstaltungDialog, type EintragForm, type GastForm, type KopfForm, type LinkForm, type TopForm } from './SitzungDialoge';
import { OnlineKnopf, OnlineLeiste } from '../kalender/OnlineTeilnahme';
import { dauerText, zeitplan, type Zeitplan } from '../../server/vorstand/zeitplan';
import { FolieVoransichtDialog, LayoutMini } from '../folien/FolieVoransicht';
import { downloadText, folienUrl, layoutVon, type FolienDownload } from '../folien/folien';
import { UmlaufAnsicht, UmlaufUebertrag } from './Umlauf';
import './vorstand.css';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Eine Vorstandssitzung: Kopf und Status, verknüpfte Veranstaltung, Teilnehmer (Vorstand und Gäste) mit Beschlussfähigkeit,
 * Anlagen, Tagesordnung mit Protokolltext, Beschlüssen (fortlaufende Nummer), Aufgaben und Infos. Freigegebene Protokolle
 * sind schreibgeschützt – nur Aufgaben lassen sich weiter abhaken.
 */
const SCHRITTE: { s: Status; text: string }[] = [
  { s: 'GEPLANT', text: 'Geplant' }, { s: 'LAEUFT', text: 'Sitzung läuft' }, { s: 'ENTWURF', text: 'Protokoll im Entwurf' }, { s: 'FREIGEGEBEN', text: 'Freigegeben' },
];
const TEILNAHME: { s: Teilnahme; text: string }[] = [{ s: 'ANWESEND', text: 'da' }, { s: 'ENTSCHULDIGT', text: 'entsch.' }, { s: 'FEHLT', text: 'fehlt' }];
const RUECK: Record<string, string> = { ZUSAGE: 'Zusage', ABSAGE: 'Absage', VIELLEICHT: 'vielleicht' };
/** Rechnername einer Verknüpfung (für die Zeile der Anlage) */
const linkZiel = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
/** linke Seite (Veranstaltung, Teilnehmer, Anlagen …) ausgeblendet – je Gerät gemerkt: am kleinen Monitor zu, am großen offen */
const LINKS_ZU = 'tco.vorstand.sitzung.links-zu';
const linksZuGemerkt = () => { try { return localStorage.getItem(LINKS_ZU) === '1'; } catch { return false; } };
const initialen = (n: string) => n.split(/[,\s]+/).filter(Boolean).slice(0, 2).reverse().map((x) => x[0]?.toUpperCase()).join('');


export function Sitzung() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [s, setS] = useState<SitzungDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [kopf, setKopf] = useState<KopfForm | null>(null);
  const [top, setTop] = useState<TopForm | null>(null);
  const [eintrag, setEintrag] = useState<EintragForm | null>(null);
  const [gast, setGast] = useState<GastForm | null>(null);
  /** Verknüpfung (URL) als Anlage hinzufügen: zur Sitzung (top_id null) oder zum Tagesordnungspunkt */
  const [link, setLink] = useState<LinkForm | null>(null);
  const [ev, setEv] = useState<EventWahl[] | null>(null);
  const [frage, setFrage] = useState<{ titel: string; text: string; grund?: boolean; danger?: boolean; tun: (grund: string) => Promise<unknown> } | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  /** Themenparkplatz: Themen aufnehmen (Auswahl) bzw. Tagesordnungspunkt parken */
  const [ausPark, setAusPark] = useState(false);
  const [parkTop, setParkTop] = useState<Top | null>(null);
  /** Verlauf: Tagesordnungspunkt mit einem Punkt einer anderen Sitzung verketten */
  const [verketten, setVerketten] = useState<number | null>(null);
  /** Checklistenschritt (Aufgabe) aus einem Tagesordnungspunkt bzw. Beschluss anlegen; Thema öffnen */
  const [schritt, setSchritt] = useState<{ top: number; eintrag: number | null; titel: string; verantwortlich: string | null } | null>(null);
  /** zählt hoch, wenn ein Schritt angelegt wurde – die Schritte im Punkt laden dann neu */
  const [schrittStand, setSchrittStand] = useState(0);
  /** vollwertige Aufgabe zu einer Protokollzeile, geöffnet als Dialog */
  const [aufgabe, setAufgabe] = useState<number | null>(null);
  const [thema, setThema] = useState<number | null>(null);
  // Umlaufbeschluss eines übertragenen Eintrags (Stimmen, Wortlaut, Anlagen) – aus dem TOP „Umlaufbeschlüsse seit der letzten Sitzung“
  const [umlaufSicht, setUmlaufSicht] = useState<number | null>(null);
  /** Folien (Eintragsart FOLIE): Pflegemaske (neu bzw. bearbeiten) und Voransicht einer gesicherten Folie */
  const [folieDlg, setFolieDlg] = useState<{ top: Top; eintrag?: Eintrag } | null>(null);
  const [folieSicht, setFolieSicht] = useState<{ e: Eintrag; nr: number } | null>(null);
  /** „Alle Folien“: Auswahl „mit Deckblatt“ (vorausgewählt) vor dem Download */
  const [alleFolien, setAlleFolien] = useState<{ deckblatt: boolean } | null>(null);
  const [linksZu, setLinksZu] = useState(linksZuGemerkt);
  const linksUmschalten = () => {
    setLinksZu(!linksZu);
    try { localStorage.setItem(LINKS_ZU, linksZu ? '0' : '1'); } catch { /* ohne Speicher: gilt bis zum Verlassen der Seite */ }
  };
  const datei = useRef<HTMLInputElement>(null);
  const can = useCan();
  /** „Folie generieren“ (eigenes Recht, abschaltbar unter Administration → Einstellungen → Funktionen) */
  const darfFolie = can('tco.vorstand:folie');
  const anlageZiel = useRef<number | null>(null);

  const laden = useCallback(() => api.get<SitzungDetail>(`${VS}/sitzungen/${id}`).then(setS).catch((e) => setError(e.message)), [id]);
  useEffect(() => { laden(); }, [laden]);
  // Tagesordnung: Kopfzeile steht unter dem Seitentitel fest, nur die Punkte rollen – dazu die Höhe des (festen) Seitentitels
  const geladen = !!s;
  useEffect(() => {
    if (!geladen) return;
    const titel = document.querySelector('ui5-dynamic-page-title') as HTMLElement | null;
    const wurzel = document.documentElement.style;
    const setzen = () => {
      const r = titel?.getBoundingClientRect();
      wurzel.setProperty('--vs-titel', `${Math.round(r?.height ?? 0)}px`);
      wurzel.setProperty('--vs-oben', `${Math.round((r?.top ?? 0) + (r?.height ?? 0))}px`);
      // Was über den beiden Spalten steht (Hinweise, Statuszeile), bleibt beim Rollen stehen: Höhe für die Spalten merken und
      // jedes dieser Elemente an seinem Platz unter dem Seitentitel festhalten – die Seite rollt dann nur die linke Spalte
      const sp = document.querySelector('.portal-vs__spalten') as HTMLElement | null;
      const davor = sp?.parentElement ? ([...sp.parentElement.children] as HTMLElement[]).filter((e) => e !== sp && !e.classList.contains('portal-vs__deckel')) : [];
      // nur Sichtbares festhalten – nicht die versteckte Dateiauswahl und keine Dialoge
      const sichtbar = (e: HTMLElement) => e.offsetHeight > 0 && !e.tagName.startsWith('UI5-DIALOG');
      const fest = window.matchMedia('not ((max-width: 900px) or (max-height: 34rem))').matches;
      for (const e of davor) { e.style.position = ''; e.style.top = ''; e.style.zIndex = ''; }
      const oben = davor.filter(sichtbar);
      const erstes = oben[0]?.getBoundingClientRect().top ?? 0;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const tops = oben.map((e) => e.getBoundingClientRect().top - erstes);
      wurzel.setProperty('--vs-vor', `${sp && oben.length ? Math.max(0, Math.round(sp.getBoundingClientRect().top - erstes)) : 0}px`);
      if (fest) oben.forEach((e, i) => { e.style.position = 'sticky'; e.style.top = `${Math.round((r?.height ?? 0) + rem + tops[i])}px`; e.style.zIndex = '3'; });
    };
    setzen();
    const ro = titel ? new ResizeObserver(setzen) : null;
    if (titel) ro!.observe(titel);
    // Hinweise über den Spalten kommen und gehen (Fehlermeldung, Erklärvideo): Inhalt der Seite beobachten
    const inhalt = document.querySelector('.portal-vs__spalten')?.parentElement;
    const mo = inhalt ? new MutationObserver(setzen) : null;
    if (inhalt) mo!.observe(inhalt, { childList: true });
    window.addEventListener('resize', setzen);
    return () => { ro?.disconnect(); mo?.disconnect(); window.removeEventListener('resize', setzen); wurzel.removeProperty('--vs-titel'); wurzel.removeProperty('--vs-oben'); wurzel.removeProperty('--vs-vor'); };
    // linksZu: der Stand „beschlussfähig“ in der Statuszeile kann sie umbrechen lassen – Höhe neu messen
  }, [geladen, linksZu]);

  /** Aufruf mit Fehleranzeige, danach neu laden */
  async function tun<T>(fn: () => Promise<T>, danach?: (r: T) => void) {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      const t = (r as { text?: string } | null)?.text;
      if (t) toast(t);
      danach?.(r);
      await laden();
      // Aufgaben des Themas neben dem Punkt mitziehen (eine Protokollzeile „Aufgabe“ ändert auch die Aufgabe am Thema)
      setSchrittStand((x) => x + 1);
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }

  /** Folien aus dem Tagesordnungspunkt erzeugen und herunterladen (Beschreibung: Aufgaben mit Verantwortlich „Präsentation“, sonst Protokolltext) */
  async function folie(t: Top) {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ name: string; datei: string; folien: number; thema: string | null; hinweise: string[] }>(`${VS}/tops/${t.id}/folie`);
      herunterladen(r.name, r.datei);
      toast(`${r.folien} ${r.folien === 1 ? 'Folie' : 'Folien'} erzeugt${r.thema ? ` (Vorlage „${r.thema}“)` : ''}.${r.hinweise.length ? ` ${r.hinweise.join(' ')}` : ''}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  /** Folien als PowerPoint herunterladen (eine Folie, alle des TOP oder der Sitzung; bei der Sitzung mit/ohne Deckblatt) */
  async function folienLaden(url: string, body?: { deckblatt: boolean }) {
    setBusy(true); setError(null);
    try {
      const r = await api.post<FolienDownload>(url, body);
      herunterladen(r.name, r.datei);
      toast(downloadText(r));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  /** Dateien als Anlage senden – zur Sitzung (top_id null) oder zum Tagesordnungspunkt */
  const anlagenSenden = async (files: File[], top_id: number | null) => {
    const dateien = await Promise.all(files.map(async (f) => ({ name: f.name, data: await dateiLesen(f) })));
    return api.post<{ text: string }>(`${VS}/sitzungen/${id}/anlagen`, { top_id, dateien });
  };
  // Signaturen des Protokolls und digitale Stimmen (Signatur.tsx) – einmal geladen, Abschnitt und Beschlüsse teilen sie
  const sig = useSignaturen(s?.id ?? null, s?.geaendert_am ?? null, s?.status ?? null);
  // Dateien hineinziehen oder mit Strg+V einfügen (@core/ablage, wie in den übrigen Apps): Anlage zur Sitzung
  useAblageZiel(s && s.pflege && s.status !== 'FREIGEGEBEN' ? {
    titel: `Sitzung ${s.nr}`,
    annehmen: async (files) => { const r = await anlagenSenden(files, null); await laden(); return r.text; },
  } : null);

  if (!s) {
    return (
      <AppPage title="Vorstandssitzung" actions={<Button icon="nav-back" design="Transparent" onClick={() => navigate('/tco/vorstand')}>Zur Übersicht</Button>}>
        {error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />}
      </AppPage>
    );
  }

  const rw = s.pflege && s.status !== 'FREIGEGEBEN';
  const status = (neu: Status, grund = '') => tun(() => api.post(`${VS}/sitzungen/${s.id}/status`, { status: neu, grund: grund || null }));
  const vsListe = s.teilnehmer.filter((t) => t.art === 'VORSTAND');
  const gaeste = s.teilnehmer.filter((t) => t.art === 'GAST');
  const offen = vsListe.filter((t) => t.status === 'OFFEN').length;
  const bf = s.beschlussfaehig;
  const bfStand = bf.ok == null || istGv(s.art) ? undefined
    : <ObjectStatus state={bf.ok ? 'Positive' : 'Negative'} inverted className="portal-vs__bf">{bf.ok ? 'beschlussfähig' : 'nicht beschlussfähig'} {bf.anwesend}/{bf.gesamt}</ObjectStatus>;

  async function hochladen(l: FileList | null) {
    if (!l?.length || !s) return;
    const top_id = anlageZiel.current;
    await tun(() => anlagenSenden([...l], top_id));
  }
  const anlageWaehlen = (topId: number | null) => { anlageZiel.current = topId; datei.current?.click(); };
  const anlageLink = (a: { id: number; dateiname: string } & AblageStand) => (
    <span key={a.id} className="portal-vs__anlage-name">
      <Link href={a.url ?? `${VS}/sitzungen/${s.id}/anlagen/${a.id}`} target="_blank" tooltip={a.url ?? undefined}>{a.dateiname}</Link>
      <AblageSymbol a={a} />
    </span>
  );
  /** Zeile einer Anlage – links im Abschnitt „Anlagen“ (mit TOP-Angabe) und im Tagesordnungspunkt gleich aufgebaut */
  const anlageZeile = (a: SitzungDetail['anlagen'][number], mitTop: boolean) => (
    <div key={a.id} className="portal-vs__anlage">
      <Icon name={a.url ? 'chain-link' : a.mime === 'application/pdf' ? 'pdf-attachment' : a.mime.startsWith('image/') ? 'picture' : 'document'} />
      {anlageLink(a)}
      <span className="portal-muted">{a.art === 'PROTOKOLL' ? 'Protokoll · Paperless, jüngste Version' : <>{mitTop && <>{a.top_id ? `TOP ${s.tops.find((t) => t.id === a.top_id)?.nr ?? ''}` : 'Sitzung'} · </>}{a.url ? linkZiel(a.url) : groesse(a.groesse)}</>}</span>
      {a.art === 'PROTOKOLL' && <ProtokollVersionen sitzungId={s.id} anlageId={a.id} />}
      {rw && a.art !== 'PROTOKOLL' && <Button design="Transparent" icon="delete" tooltip="Anlage löschen" onClick={() => setFrage({ titel: 'Anlage löschen', danger: true, text: `„${a.dateiname}“ löschen?`, tun: () => tun(() => api.del(`${VS}/sitzungen/${s.id}/anlagen/${a.id}`)) })} />}
    </div>
  );
  const schieben = (i: number, um: number) => {
    const ids = s.tops.map((t) => t.id);
    const j = i + um;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    tun(() => api.post(`${VS}/sitzungen/${s.id}/reihenfolge`, { tops: ids }));
  };
  const plan = zeitplan(s.beginn, s.ende, s.tops.map((t) => t.dauer_min));
  const topForm = (t: Top): TopForm => ({ id: t.id, titel: t.titel, verantwortlich: t.verantwortlich ?? '', text: t.text ?? '', status: t.status, dauer_min: t.dauer_min ? String(t.dauer_min) : '',
    projekt_id: t.projekt?.id ?? null, projekt_alt: t.projekt?.id ?? null, projekt: t.projekt });
  const kopfOeffnen = () => setKopf({
    titel: s.titel, art: s.art, datum: s.datum, beginn: s.beginn ?? '', ende: s.ende ?? '', ort: s.ort ?? '', leitung: s.leitung ?? '',
    protokoll_von: s.protokoll_von ?? '', bemerkung: s.bemerkung ?? '', online_link: s.online_link ?? '',
  });
  const eintragNeu = (t: Top, art: Eintrag['art']) => setEintrag({ top_id: t.id, art, text: '', ja: '', nein: '', enthaltung: '', ergebnis: '', verantwortlich: art === 'AUFGABE' ? t.verantwortlich ?? '' : '', faellig: '' });
  const eintragAendern = (e: Eintrag) => (e.art === 'FOLIE' ? folieAendern(e) : setEintrag({
    id: e.id, top_id: e.top_id, art: e.art, text: e.text, ja: e.ja == null ? '' : String(e.ja), nein: e.nein == null ? '' : String(e.nein),
    enthaltung: e.enthaltung == null ? '' : String(e.enthaltung), ergebnis: e.ergebnis ?? '', verantwortlich: e.verantwortlich ?? '', faellig: e.faellig ?? '',
  }));
  /** Folie bearbeiten: eigene Pflegemaske statt des Eintragsdialogs */
  function folieAendern(e: Eintrag) {
    const t = s?.tops.find((x) => x.id === e.top_id);
    if (t) setFolieDlg({ top: t, eintrag: e });
  }
  const anzahlFolien = s.tops.reduce((n, t) => n + t.eintraege.filter((e) => e.art === 'FOLIE').length, 0);
  /** beginnt die Sitzung schon mit einer Titelfolie (L11) oder einem Deckblatt (L25), kommt kein weiteres dazu */
  const ersteFolie = s.tops.flatMap((t) => t.eintraege.filter((e) => e.art === 'FOLIE'))[0];
  const mitTitelfolie = !!ersteFolie?.folie && ['L11', 'L25'].includes(layoutVon(ersteFolie.folie.layout, ersteFolie.folie.eigen).code);

  const aktionen = (
    <>
      <Button icon="nav-back" design="Transparent" onClick={() => navigate('/tco/vorstand')}>Zur Übersicht</Button>
      {s.online_link && s.status !== 'FREIGEGEBEN' && <OnlineKnopf link={s.online_link} />}
      <Button icon="pdf-attachment" onClick={() => setPdf(`${VS}/sitzungen/${s.id}/pdf`)}>Protokoll (PDF)</Button>
      {darfFolie && (
        <Button icon="ppt-attachment" disabled={busy} tooltip="Alle Folien der Sitzung als PowerPoint herunterladen (Reihenfolge der Tagesordnung, wahlweise mit Deckblatt)"
                onClick={() => setAlleFolien({ deckblatt: true })}>Alle Folien ({anzahlFolien})</Button>
      )}
      {rw && <Button icon="edit" onClick={kopfOeffnen}>Kopfdaten</Button>}
      {s.pflege && s.status === 'GEPLANT' && <Button design="Emphasized" icon="media-play" disabled={busy} onClick={() => status('LAEUFT')}>Sitzung beginnen</Button>}
      {s.pflege && s.status === 'LAEUFT' && <Button design="Emphasized" icon="stop" disabled={busy} onClick={() => status('ENTWURF')}>Sitzung beenden</Button>}
      {s.pflege && s.status === 'ENTWURF' && <Button icon="undo" disabled={busy} onClick={() => status('LAEUFT')}>Wieder öffnen</Button>}
      {s.freigabe && s.status === 'ENTWURF' && (
        <Button design="Emphasized" icon="approvals" disabled={busy} onClick={() => setFrage({ titel: 'Protokoll freigeben', text: `Nach der Freigabe ist das Protokoll schreibgeschützt; Aufgaben lassen sich weiter abhaken. Das Protokoll wird in Paperless abgelegt.${sig.d ? ` Signaturen: ${sig.d.stand_text}.` : ''}`, tun: () => status('FREIGEGEBEN') })}>Freigeben</Button>
      )}
      {s.freigabe && s.status === 'FREIGEGEBEN' && (
        <Button icon="unlocked" disabled={busy} onClick={() => setFrage({ titel: 'Freigabe zurücknehmen', text: 'Das Protokoll wird wieder zum Entwurf und lässt sich ändern. Bitte den Grund angeben (Änderungsbeleg).', grund: true, tun: (g) => status('ENTWURF', g) })}>Freigabe zurücknehmen</Button>
      )}
      {s.pflege && (s.status === 'GEPLANT' || s.status === 'ENTWURF') && (
        <Button icon="delete" design="Transparent" tooltip="Sitzung löschen" onClick={() => setFrage({ titel: 'Sitzung löschen', danger: true, text: `${s.nr} „${s.titel}“ mit Tagesordnung, Beschlüssen und Anlagen löschen? Die Veranstaltung im Kalender bleibt.`, tun: async () => { await api.del(`${VS}/sitzungen/${s.id}`); toast('Sitzung gelöscht.'); navigate('/tco/vorstand'); } })} />
      )}
      <ChangeHistoryButton objectType="VS_SITZUNG" objectKey={String(s.id)} />
    </>
  );

  return (
    <AppPage title={s.titel} subtitle={`${s.nr} · ${s.art_text} · ${dat(s.datum)}${s.beginn ? ` · ${s.beginn}${s.ende ? `–${s.ende}` : ''} Uhr` : ''}${s.ort ? ` · ${s.ort}` : ''}`} actions={aktionen}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {s.art !== 'AO_GV' && <UmlaufUebertrag sitzungId={s.id} rw={rw} onUebernehmen={(fn) => { tun(fn); }} />}
      <div className="portal-vs__statuszeile">
      <Button design="Transparent" icon={linksZu ? 'navigation-right-arrow' : 'navigation-left-arrow'} onClick={linksUmschalten}
              accessibilityAttributes={{ expanded: !linksZu }}
              tooltip={`Veranstaltung, Teilnehmer, Anlagen und Themenparkplatz ${linksZu ? 'einblenden' : 'ausblenden – mehr Platz für die Tagesordnung'}`}>
        {linksZu ? 'Details einblenden' : 'Details ausblenden'}
      </Button>
      <ol className="portal-vs__status" aria-label="Status">
        {SCHRITTE.map((x, i) => {
          const akt = SCHRITTE.findIndex((y) => y.s === s.status);
          return <li key={x.s} className={i < akt ? 'portal-vs__status--fertig' : i === akt ? 'portal-vs__status--aktiv' : ''} aria-current={i === akt ? 'step' : undefined}>{i < akt ? '✓ ' : ''}{x.text}</li>;
        })}
        {s.importiert && <li className="portal-vs__status--import">aus Markdown übernommen</li>}
        {s.freigegeben_am && <li className="portal-vs__status--info">freigegeben am {dat(tagIso(s.freigegeben_am))} von {s.freigegeben_von}</li>}
      </ol>
      {/* Beschlussfähigkeit steht sonst nur bei den Teilnehmern links */}
      {linksZu && bfStand}
      </div>

      <input ref={datei} type="file" multiple hidden onChange={(e) => { hochladen(e.target.files); e.target.value = ''; }} />
      {/* deckt beim Rollen der linken Spalte den Bereich über den Spalten ab (vorstand.css) */}
      <div className="portal-vs__deckel" aria-hidden="true" />
      <div className="portal-vs__spalten">
        <div className="portal-vs__links" hidden={linksZu}>
          {/* ---- Veranstaltung */}
          <Section title="Veranstaltung" actions={rw ? <Button design="Transparent" icon="edit" onClick={() => api.get<Uebersicht>(VS).then((u) => setEv(u.events)).catch((e) => setError(e.message))}>{s.event ? 'Ändern' : 'Verknüpfen'}</Button> : undefined}>
            {s.event ? (
              <div className="portal-vs__event">
                <div className="portal-vs__kal" aria-hidden="true">
                  <span>{new Date(s.event.beginn).toLocaleDateString('de-DE', { month: 'short', timeZone: 'Europe/Berlin' }).replace('.', '').toUpperCase()}</span>
                  <b>{new Date(s.event.beginn).toLocaleDateString('de-DE', { day: 'numeric', timeZone: 'Europe/Berlin' }).replace('.', '')}</b>
                </div>
                <div>
                  <Link onClick={() => navigate(`/tco/kalender?veranstaltung=${s.event!.id}`)}>{s.event.titel}</Link>
                  <div className="portal-muted">Vereinskalender · {uhrzeit(s.event.beginn)} Uhr{s.event.ort ? ` · ${s.event.ort}` : ''}</div>
                  <div>{s.event.abgesagt ? <ObjectStatus state="Negative">abgesagt</ObjectStatus> : <Text>{s.event.zusagen} zugesagt · {s.event.absagen} abgesagt</Text>}</div>
                </div>
              </div>
            ) : <Empty>Keine Veranstaltung verknüpft – Datum, Zeit und Ort stehen in den Kopfdaten.</Empty>}
            {s.online_link && s.status !== 'FREIGEGEBEN' && <OnlineLeiste link={s.online_link} />}
            {!s.online_link && rw && s.status !== 'FREIGEGEBEN' && (
              <Button design="Transparent" icon="video" style={{ maxWidth: '100%' }} onClick={kopfOeffnen}>Link zur Online-Teilnahme (Teams) hinterlegen</Button>
            )}
          </Section>

          {/* ---- Teilnehmer */}
          <Section title="Teilnehmer" count={s.teilnehmer.length}
                   status={bfStand}
                   actions={rw ? <>
                     {offen > 0 && <Button design="Transparent" onClick={() => tun(() => api.post(`${VS}/sitzungen/${s.id}/teilnahme`, { status: 'ANWESEND' }))}>Offene: alle da</Button>}
                     <Button design="Transparent" icon="synchronize" tooltip="Vorstand neu einlesen, Absagen aus dem Kalender übernehmen" onClick={() => tun(() => api.post(`${VS}/sitzungen/${s.id}/vorstand`))} />
                   </> : undefined}>
            {!vsListe.length && <Empty>Keine Vorstandsmitglieder – Vorstandsgruppe unter Administration → Einstellungen → Vorstandssitzungen prüfen.</Empty>}
            {[...vsListe, ...gaeste].map((t) => (
              <div key={t.id} className="portal-vs__person">
                <span className={`portal-vs__ini${t.art === 'GAST' ? ' portal-vs__ini--gast' : ''}`} aria-hidden="true">{initialen(t.name)}</span>
                <span className="portal-vs__pname">
                  <span>{t.name}</span>
                  <span className="portal-muted">{[t.art === 'GAST' ? 'Gast' : null, t.rolle, t.rueckmeldung ? `Kalender: ${RUECK[t.rueckmeldung] ?? t.rueckmeldung}` : null].filter(Boolean).join(' · ') || ' '}</span>
                </span>
                {rw ? (
                  <SegmentedButton accessibleName={`Teilnahme ${t.name}`} onSelectionChange={(e) => {
                    const neu = (e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.s as Teilnahme | undefined;
                    if (neu && neu !== t.status) tun(() => api.put(`${VS}/teilnehmer/${t.id}`, { status: neu }));
                  }}>
                    {TEILNAHME.map((x) => <SegmentedButtonItem key={x.s} data-s={x.s} selected={t.status === x.s}>{x.text}</SegmentedButtonItem>)}
                  </SegmentedButton>
                ) : <ObjectStatus state={t.status === 'ANWESEND' ? 'Positive' : t.status === 'OFFEN' ? 'None' : 'Critical'}>{{ OFFEN: 'offen', ANWESEND: 'anwesend', ENTSCHULDIGT: 'entschuldigt', FEHLT: 'fehlt' }[t.status]}</ObjectStatus>}
                {rw && t.art === 'GAST' && <Button design="Transparent" icon="decline" tooltip="Gast entfernen" onClick={() => tun(() => api.del(`${VS}/teilnehmer/${t.id}`))} />}
              </div>
            ))}
            {rw && <Button design="Transparent" icon="add" onClick={() => setGast({ name: '', rolle: '' })}>Gast</Button>}
            <div className="portal-muted portal-vs__klein">Protokoll: {s.protokoll_von ?? '–'} · Leitung: {s.leitung ?? '–'}</div>
          </Section>

          {/* ---- Einladung per E-Mail; Generalversammlung: Checkliste und Ehrungsvorschläge */}
          <SitzungZusatz s={s} onGeaendert={laden} />

          {/* ---- Anwesenheit der Mitglieder per QR-Code (vor allem Generalversammlung) */}
          <AnwesenheitAbschnitt sitzungId={s.id} titel={s.titel} />

          {/* ---- Signaturen der Vorstandsmitglieder zum Protokoll (Zustimmung, Enthaltung, Ablehnung), Paperless-Ablage */}
          <SignaturAbschnitt s={s} sig={sig} onGeaendert={laden} />

          {/* ---- Anlagen zur Sitzung */}
          <Section title="Anlagen" count={s.anlagen.length} actions={s.pflege && s.status !== 'FREIGEGEBEN' ? <>
            <Button design="Transparent" icon="attachment" onClick={() => anlageWaehlen(null)}>Datei</Button>
            <Button design="Transparent" icon="chain-link" onClick={() => setLink({ top_id: null, url: '', bezeichnung: '' })}>Link</Button>
          </> : undefined}>
            {!s.anlagen.length && <Empty>Keine Anlagen.</Empty>}
            {s.anlagen.map((a) => anlageZeile(a, true))}
          </Section>

          {/* ---- Themenparkplatz: Vorschläge (Sitzung im Zeitraum) und weitere geparkte Themen */}
          {s.status !== 'FREIGEGEBEN' && !istGv(s.art) && <ThemenInSitzung s={s} rw={rw} stand={s.geaendert_am} onGeaendert={laden} />}
          {/* ---- offene Aufgaben aller Themen: stehen in jeder (nicht freigegebenen) Sitzung auf dem Tisch */}
          {s.status !== 'FREIGEGEBEN' && !istGv(s.art) && <OffeneSchritteAbschnitt stand={s.geaendert_am} onThema={setThema} />}
        </div>

        {/* ---- Tagesordnung und Protokoll */}
        <div className="portal-vs__rechts">
          {s.bemerkung && <Section title="Vorbemerkung"><FormatText text={s.bemerkung} className="portal-vs__text" /></Section>}
          <Section title="Tagesordnung und Protokoll" count={s.tops.length} className="portal-vs__agenda"
                   status={<ZeitplanStand plan={plan} />}
                   actions={rw ? <>
                     <Button design="Transparent" icon="bookmark" tooltip="Themen aus dem Themenparkplatz in die Tagesordnung aufnehmen" onClick={() => setAusPark(true)}>Aus dem Parkplatz</Button>
                     <Button design="Transparent" icon="add" onClick={() => setTop({ titel: '', verantwortlich: '', text: '', status: 'OFFEN', dauer_min: '', projekt_id: null, projekt_alt: null, projekt: null })}>Tagesordnungspunkt</Button>
                   </> : undefined}>
            {!s.tops.length && <Empty>Noch keine Tagesordnungspunkte.</Empty>}
            {s.tops.map((t, i) => {
              const folien = t.eintraege.filter((e) => e.art === 'FOLIE');
              const hatFolien = folien.length > 0;
              // Dateien auf den Tagesordnungspunkt ziehen: Anlage zu diesem TOP (Issue 639)
              return (
              <AnlageZiel key={t.id} titel={`TOP ${t.nr} „${t.titel}“`} url={ANLAGEN_URL.sitzung(s.id)} extra={{ top_id: t.id }} aus={!rw} onFertig={laden}>
              <article className={`portal-vs__top portal-vs__top--${t.status.toLowerCase()}`}>
                <header className="portal-vs__tkopf">
                  <span className="portal-vs__tnr">TOP {t.nr}</span>
                  <span className="portal-vs__ttitel">{t.titel}</span>
                  {t.thema_id && <ObjectStatus state="Indication05" icon={<Icon name="bookmark" />} title="aus dem Themenparkplatz">Parkplatz</ObjectStatus>}
                  {t.projekt && <ObjectStatus state="Indication06" icon={<Icon name="gantt-bars" />} title="Projekt aus der App Projekte">{projektText(t.projekt)}</ObjectStatus>}
                  {t.ressort && (
                    <ObjectStatus state="Indication08" icon={<Icon name="org-chart" />}
                                  title={t.ressort.handelt ? `Ressort – zuständig: ${t.ressort.handelt}${t.ressort.vertretung_aktiv ? ' (Vertretung)' : ''}` : 'Ressort'}>{t.ressort.name}</ObjectStatus>
                  )}
                  {t.verlauf_vorher.length > 0 && <ObjectStatus state="Information" icon={<Icon name="history" />} title="wurde schon in früheren Sitzungen behandelt">fortgesetzt</ObjectStatus>}
                  {t.verantwortlich && <span className="portal-muted">{t.verantwortlich}</span>}
                  {(t.dauer_min || plan.start[i]) && (
                    <span className="portal-vs__tzeit" title="voraussichtlicher Beginn und geplante Dauer">
                      <Icon name="time-entry-request" />{plan.start[i] ? `ca. ${plan.start[i]}` : ''}{plan.start[i] && t.dauer_min ? ' · ' : ''}{t.dauer_min ? dauerText(t.dauer_min) : ''}
                    </span>
                  )}
                  {t.status !== 'OFFEN' && <ObjectStatus state={t.status === 'ERLEDIGT' ? 'Positive' : 'Critical'} inverted>{t.status === 'ERLEDIGT' ? 'erledigt' : 'vertagt'}</ObjectStatus>}
                  {darfFolie && !rw && (
                    <span className="portal-vs__tknoepfe">
                      <Button design="Transparent" icon="ppt-attachment" tooltip="Folie generieren (PowerPoint)" disabled={busy} onClick={() => folie(t)} />
                      {hatFolien && <Button design="Transparent" icon="download" tooltip="Folien des TOP herunterladen" disabled={busy} onClick={() => folienLaden(folienUrl.top(t.id))} />}
                    </span>
                  )}
                  {rw && (
                    <span className="portal-vs__tknoepfe">
                      {darfFolie && <Button design="Transparent" icon="ppt-attachment" tooltip="Folie generieren (PowerPoint)" disabled={busy} onClick={() => folie(t)} />}
                      {darfFolie && hatFolien && <Button design="Transparent" icon="download" tooltip="Folien des TOP herunterladen" disabled={busy} onClick={() => folienLaden(folienUrl.top(t.id))} />}
                      {darfFolie && istGv(s.art) && (
                        <Button design="Transparent" icon="copy" tooltip="Folien aus Vorjahr: Folien des gleichnamigen bzw. verketteten Punkts der letzten Generalversammlung übernehmen" disabled={busy}
                                onClick={() => tun(() => api.post<{ anzahl: number; text: string }>(folienUrl.vorjahr(t.id)))} />
                      )}
                      <Button design="Transparent" icon="navigation-up-arrow" tooltip="nach oben" disabled={i === 0 || busy} onClick={() => schieben(i, -1)} />
                      <Button design="Transparent" icon="navigation-down-arrow" tooltip="nach unten" disabled={i === s.tops.length - 1 || busy} onClick={() => schieben(i, 1)} />
                      <Button design="Transparent" icon="edit" tooltip="Ändern / Protokolltext" onClick={() => setTop(topForm(t))} />
                      <Button design="Transparent" icon="connected" tooltip="Mit einem Punkt einer früheren Sitzung verketten (Verlauf)" disabled={busy} onClick={() => setVerketten(t.id)} />
                      {t.status !== 'ERLEDIGT' && (
                        <Button design="Transparent" icon="bookmark" tooltip="In den Themenparkplatz verschieben" disabled={busy}
                                onClick={() => (t.thema_id ? tun(() => api.post(`${VS}/themen/${t.thema_id}/parken`)) : setParkTop(t))} />
                      )}
                      <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => setFrage({ titel: 'Tagesordnungspunkt löschen', danger: true, text: `TOP ${t.nr} „${t.titel}“ mit Beschlüssen und Aufgaben löschen?`, tun: () => tun(() => api.del(`${VS}/tops/${t.id}`)) })} />
                    </span>
                  )}
                </header>
                {t.projekt && <ProjektEntscheidHinweis e={t.projekt_entscheidung} projekt={projektText(t.projekt)} onFertig={laden} style={{ margin: '0.25rem 0 0.5rem' }} />}
                {/* Drei Bereiche wie im Thema: Protokoll (Verlauf, Text, Einträge) · Aufgaben des Themas · Anlagen – nebeneinander, wenn der Platz reicht.
                    Der Verlauf verknüpfter Punkte steht in der Protokollspalte, damit Aufgaben und Anlagen daneben oben beginnen. */}
                <div className="portal-vs__top-raster">
                <div className="portal-vs__top-haupt">
                <TopVerlauf titel={t.titel} vorher={t.verlauf_vorher} nachher={t.verlauf_nachher} rw={rw}
                            onLoesen={() => setFrage({ titel: 'Verkettung lösen', text: `TOP ${t.nr} „${t.titel}“ aus dem Verlauf lösen? Die übrigen Punkte bleiben untereinander verkettet.`, tun: () => tun(() => api.del(`${VS}/tops/${t.id}/verketten`)) })} />
                {t.text ? <FormatText text={t.text} className="portal-vs__text" /> : rw ? <Link className="portal-vs__klein" onClick={() => setTop(topForm(t))}>Protokolltext erfassen …</Link> : null}
                {t.eintraege.map((e) => (e.art === 'FOLIE' ? (
                  <div key={e.id} className="portal-vs__eintrag portal-vs__eintrag--folie">
                    <span className="portal-vs__art">Folie {folien.indexOf(e) + 1}</span>
                    <LayoutMini layout={layoutVon(e.folie?.layout, e.folie?.eigen)} typen={Object.fromEntries((e.folie?.bereiche ?? []).map((b) => [b.z, b.typ]))} breite={112} />
                    <span className="portal-vs__etext">
                      <span>{e.text}</span>
                      {e.folie_kurz && <span className="portal-muted">{e.folie_kurz}</span>}
                    </span>
                    {darfFolie && (
                      <span className="portal-vs__folie-eknoepfe">
                        {rw && folien.length > 1 && <>
                          <Button design="Transparent" icon="navigation-up-arrow" tooltip="Folie nach oben" disabled={busy || folien.indexOf(e) === 0}
                                  onClick={() => tun(() => api.post(`${VS}/eintraege/${e.id}/verschieben`, { richtung: -1 }))} />
                          <Button design="Transparent" icon="navigation-down-arrow" tooltip="Folie nach unten" disabled={busy || folien.indexOf(e) === folien.length - 1}
                                  onClick={() => tun(() => api.post(`${VS}/eintraege/${e.id}/verschieben`, { richtung: 1 }))} />
                        </>}
                        <Button design="Transparent" icon="show" tooltip="Voransicht" onClick={() => setFolieSicht({ e, nr: folien.indexOf(e) + 1 })} />
                        <Button design="Transparent" icon="download" tooltip="Folie herunterladen (PowerPoint)" disabled={busy} onClick={() => folienLaden(folienUrl.eintrag(e.id))} />
                        {rw && <Button design="Transparent" icon="edit" tooltip="Folie bearbeiten" onClick={() => folieAendern(e)} />}
                      </span>
                    )}
                    {rw && <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => setFrage({ titel: 'Folie löschen', danger: true, text: `Folie „${e.text}“ löschen?`, tun: () => tun(() => api.del(`${VS}/eintraege/${e.id}`)) })} />}
                  </div>
                ) : (
                  <div key={e.id} className={`portal-vs__eintrag portal-vs__eintrag--${e.art.toLowerCase()}`}>
                    <span className="portal-vs__art">{e.art === 'BESCHLUSS' ? `Beschluss ${e.nr}` : e.art === 'AUFGABE' ? 'Aufgabe' : 'Info'}</span>
                    <span className="portal-vs__etext">
                      <FormatText text={e.text} kompakt className={e.erledigt_am ? 'portal-vs__erledigt' : undefined} />
                      {e.art === 'BESCHLUSS' && (abstimmung(e) || e.ergebnis) && (
                        <span className="portal-muted">{abstimmung(e)}{e.ergebnis && <ObjectStatus state={e.ergebnis === 'ANGENOMMEN' ? 'Positive' : 'Negative'} style={{ marginLeft: '0.4rem' }}>{e.ergebnis === 'ANGENOMMEN' ? 'angenommen' : 'abgelehnt'}</ObjectStatus>}</span>
                      )}
                      {e.art === 'BESCHLUSS' && <BeschlussStimmen e={e} s={s} sig={sig} onGeaendert={laden} />}
                      {e.art === 'AUFGABE' && (
                        <span className="portal-muted">{[e.verantwortlich, e.faellig && `bis ${dat(e.faellig)}`, e.erledigt_am && `erledigt ${dat(tagIso(e.erledigt_am))}${e.erledigt_von ? ` (${e.erledigt_von})` : ''}`].filter(Boolean).join(' · ') || ' '}</span>
                      )}
                      {erfasstText(e) && <span className="portal-vs__erfasst" title="erfasst von · am · letzte Änderung">{erfasstText(e)}</span>}
                    </span>
                    {e.umlauf && (
                      <Button design="Transparent" icon="survey" tooltip={`Umlaufbeschluss „${e.umlauf.titel}“ öffnen – Wortlaut, Stimmen, Anlagen`}
                              onClick={() => setUmlaufSicht(e.umlauf!.id)}>Umlauf</Button>
                    )}
                    {e.umlauf && (
                      <Button design="Transparent" icon="bookmark" tooltip="Thema des Umlaufbeschlusses mit Aufgaben, Anmerkungen und Anlagen öffnen"
                              onClick={() => setThema(e.umlauf!.thema_id)}>Thema</Button>
                    )}
                    {e.art === 'AUFGABE' && darfFolie && istPraesentation(e.verantwortlich) && (
                      <Button design="Transparent" icon="ppt-attachment" tooltip="Folie generieren" disabled={busy} onClick={() => folie(t)} />
                    )}
                    {e.art === 'BESCHLUSS' && s.pflege && (
                      <Button design="Transparent" icon="task" tooltip="Aufgabe zu diesem Beschluss anlegen – mit Verantwortlichem, Termin und Erinnerung"
                              onClick={() => setSchritt({ top: t.id, eintrag: e.id, titel: '', verantwortlich: t.verantwortlich })} />
                    )}
                    {e.art === 'AUFGABE' && e.schritt_id && (
                      <Button design="Transparent" icon="task" tooltip="Aufgabe öffnen – Verlauf, Dateien, Stand" onClick={() => setAufgabe(e.schritt_id!)} />
                    )}
                    {e.art === 'AUFGABE' && s.pflege && (
                      <Button design="Transparent" icon={e.erledigt_am ? 'undo' : 'accept'} tooltip={e.erledigt_am ? 'wieder öffnen' : 'erledigt'}
                              onClick={() => tun(() => api.post(`${VS}/aufgaben/${e.id}/erledigt`, { erledigt: !e.erledigt_am }))} />
                    )}
                    {rw && <Button design="Transparent" icon="edit" tooltip="Ändern" onClick={() => eintragAendern(e)} />}
                    {rw && <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => setFrage({ titel: 'Eintrag löschen', danger: true, text: `${e.art === 'BESCHLUSS' ? `Beschluss ${e.nr} löschen? Die Nummer wird nicht neu vergeben.` : 'Eintrag löschen?'}`, tun: () => tun(() => api.del(`${VS}/eintraege/${e.id}`)) })} />}
                  </div>
                )))}
                </div>
                <div className="portal-vs__top-spalte">{t.thema_id && <ThemaSchritteImTop themaId={t.thema_id} stand={schrittStand} onGeaendert={() => undefined} />}</div>
                <div className="portal-vs__top-spalte">{s.anlagen.some((a) => a.top_id === t.id) && (
                  <Section title="Anlagen" count={s.anlagen.filter((a) => a.top_id === t.id).length}>
                    {s.anlagen.filter((a) => a.top_id === t.id).map((a) => anlageZeile(a, false))}
                  </Section>
                )}</div>
                </div>
                {rw && (
                  <div className="portal-vs__tfuss">
                    <Button design="Transparent" icon="add" onClick={() => eintragNeu(t, 'BESCHLUSS')}>Beschluss</Button>
                    <Button design="Transparent" icon="add" tooltip="Aufgabe im Protokoll und zugleich am Thema des Punkts – mit Verlauf, Dateien, Termin und Erinnerung"
                            onClick={() => eintragNeu(t, 'AUFGABE')}>Aufgabe</Button>
                    {t.thema_id && <Button design="Transparent" icon="bookmark" tooltip="Thema mit Aufgaben und Anmerkungen öffnen" onClick={() => setThema(t.thema_id)}>Thema</Button>}
                    <Button design="Transparent" icon="add" onClick={() => eintragNeu(t, 'INFO')}>Info</Button>
                    {darfFolie && <Button design="Transparent" icon="add" tooltip="Folie für die Präsentation in der Sitzung (PowerPoint)" onClick={() => setFolieDlg({ top: t })}>Folie</Button>}
                    <Button design="Transparent" icon="attachment" onClick={() => anlageWaehlen(t.id)}>Anlage</Button>
                    <Button design="Transparent" icon="chain-link" onClick={() => setLink({ top_id: t.id, url: '', bezeichnung: '' })}>Link</Button>
                    <span style={{ flex: 1 }} />
                    {t.status === 'OFFEN' && (t.thema_id
                      ? <Button design="Transparent" icon="bookmark" tooltip="nicht dazu gekommen: zurück in den Themenparkplatz" onClick={() => tun(() => api.post(`${VS}/themen/${t.thema_id}/parken`))}>Wieder parken</Button>
                      : <Button design="Transparent" onClick={() => tun(() => api.put(`${VS}/tops/${t.id}`, { ...t, status: 'VERTAGT' }))}>Vertagen</Button>)}
                    {t.status !== 'ERLEDIGT'
                      ? <Button onClick={() => tun(() => api.put(`${VS}/tops/${t.id}`, { ...t, status: 'ERLEDIGT' }))}>Abschließen</Button>
                      : <Button design="Transparent" onClick={() => tun(() => api.put(`${VS}/tops/${t.id}`, { ...t, status: 'OFFEN' }))}>Wieder öffnen</Button>}
                  </div>
                )}
              </article>
              </AnlageZiel>
              );
            })}
          </Section>
        </div>
      </div>

      {/* ---- Dialoge */}
      {umlaufSicht != null && (
        <Dialog open headerText="Umlaufbeschluss" style={{ width: DIALOG_BREITE.XL }} onClose={() => setUmlaufSicht(null)}
                footer={<FussLeiste endContent={<Button onClick={() => setUmlaufSicht(null)}>Schließen</Button>} />}>
          <UmlaufAnsicht id={umlaufSicht} onGeaendert={laden} onThema={(id) => { setUmlaufSicht(null); setThema(id); }} />
        </Dialog>
      )}
      {kopf && <KopfDialog f={kopf} setzen={setKopf} s={s} busy={busy} sichern={tun} onClose={() => setKopf(null)} />}

      {top && <TopDialog f={top} setzen={setTop} s={s} busy={busy} sichern={tun} onClose={() => setTop(null)} />}

      {eintrag && <EintragDialog f={eintrag} setzen={setEintrag} s={s} busy={busy} sichern={tun} onClose={() => setEintrag(null)} />}

      {gast && <GastDialog f={gast} setzen={setGast} s={s} busy={busy} sichern={tun} onClose={() => setGast(null)} />}

      {link && <LinkDialog f={link} setzen={setLink} s={s} busy={busy} sichern={tun} onClose={() => setLink(null)} />}

      {ev && <VeranstaltungDialog s={s} events={ev} onClose={() => setEv(null)} onSetzen={async (b) => { if (await tun(() => api.post(`${VS}/sitzungen/${s.id}/veranstaltung`, b))) setEv(null); }} />}

      {ausPark && <ThemenAuswahlDialog sitzungId={s.id} onClose={() => setAusPark(false)} onFertig={() => { setAusPark(false); laden(); }} />}
      {parkTop && <TopParkenDialog top={parkTop} onClose={() => setParkTop(null)} onFertig={() => { setParkTop(null); laden(); }} />}
      {folieDlg && (
        <FolieDialog s={s} top={folieDlg.top} eintrag={folieDlg.eintrag} onClose={() => setFolieDlg(null)}
                     onGesichert={() => { setFolieDlg(null); laden(); }} onAnlagen={laden} />
      )}
      {folieSicht && (
        <FolieVoransichtDialog eintrag={folieSicht.e} nr={folieSicht.nr} onClose={() => setFolieSicht(null)}
                               onHerunterladen={() => folienLaden(folienUrl.eintrag(folieSicht.e.id))} />
      )}
      {alleFolien && (
        <Dialog open headerText="Alle Folien der Sitzung" onClose={() => setAlleFolien(null)} style={{ width: DIALOG_BREITE.S }}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" icon="download" disabled={busy || (!anzahlFolien && !alleFolien.deckblatt)}
                          onClick={() => { const b = alleFolien; setAlleFolien(null); folienLaden(folienUrl.sitzung(s.id), b); }}>Herunterladen (.pptx)</Button>
                  <Button onClick={() => setAlleFolien(null)}>Abbrechen</Button>
                </>} />}>
          <CheckBox text="mit Deckblatt" checked={alleFolien.deckblatt} onChange={(e) => setAlleFolien({ deckblatt: e.target.checked })} />
          <Label style={{ display: 'block', marginTop: '0.5rem' }} wrappingType="Normal">
            {anzahlFolien ? `${anzahlFolien} ${anzahlFolien === 1 ? 'Folie' : 'Folien'} in der Reihenfolge der Tagesordnung. ` : 'Die Sitzung hat noch keine Folien – es entsteht nur das Deckblatt. '}
            Das Deckblatt (Layout L25, Vereinsorange) zeigt Art, Titel, Datum, Uhrzeit und Ort der Sitzung
            {s.art === 'GV' ? ', Berichtszeitraum' : ''}{s.leitung ? ' und die Leitung' : ''}.
            {mitTitelfolie ? ' Die erste Folie ist schon eine Titelfolie – es kommt kein weiteres Deckblatt dazu.' : ''}
          </Label>
        </Dialog>
      )}
      {aufgabe !== null && (
        <AufgabeDialog schrittId={aufgabe} quelle="vorstand" onWechsel={setAufgabe} onClose={() => setAufgabe(null)}
                       onGeaendert={() => { setSchrittStand((x) => x + 1); laden(); }} onThema={(id) => { setAufgabe(null); setThema(id); }} />
      )}
      {verketten && <VerkettenDialog ziel={{ top: verketten }} onClose={() => setVerketten(null)} onFertig={() => { setVerketten(null); laden(); }} />}
      {schritt && (
        <SchrittDialog ziel={{ top: schritt.top, eintrag: schritt.eintrag }} schritt={null}
                       vorschlag={((r) => (r?.handelt_adrnr ? { adrnr: r.handelt_adrnr, hinweis: `Ressort ${r.name}${r.vertretung_aktiv ? ' (als Vertretung)' : ''}` } : undefined))(s?.tops.find((x) => x.id === schritt.top)?.ressort)}
                       onClose={() => setSchritt(null)} onFertig={() => { setSchritt(null); setSchrittStand((x) => x + 1); laden(); }} />
      )}
      {thema !== null && s && (
        <ThemaDialog id={thema} daten={{ vorstand: s.teilnehmer.filter((x) => x.art === 'VORSTAND').map((x) => x.name), ich: '', pflege: s.pflege }}
                     onClose={() => setThema(null)} onGeaendert={laden} />
      )}
      <ConfirmDialog open={!!frage} title={frage?.titel ?? ''} text={frage?.text ?? ''} askReason={frage?.grund} danger={frage?.danger}
                     confirmText={frage?.danger ? 'Löschen' : 'OK'} onCancel={() => setFrage(null)}
                     onConfirm={async (g) => { const f = frage; setFrage(null); try { await f?.tun(g); } catch (e) { setError((e as Error).message); } }} />
      {pdf && <PdfDialog url={pdf} title={`Protokoll ${s.nr}`} filename={`Protokoll ${s.nr.replace('/', '-')} ${s.titel}.pdf`} onClose={() => setPdf(null)} />}
    </AppPage>
  );
}

/** Kopf der Tagesordnung: verplante Zeit gegen die Dauer der Sitzung (Beginn bis Ende) – orange ab 90 %, rot darüber */
function ZeitplanStand({ plan }: { plan: Zeitplan }) {
  if (!plan.geplant) return null;
  const text = plan.verfuegbar != null ? `verplant ${plan.geplant} von ${plan.verfuegbar} Min.` : `verplant ${dauerText(plan.geplant)}${plan.ende ? ` · Ende ca. ${plan.ende} Uhr` : ''}`;
  const state = plan.stand === 'ZU_VIEL' ? 'Negative' : plan.stand === 'KNAPP' ? 'Critical' : plan.stand === 'OK' ? 'Positive' : 'Information';
  const hinweis = [plan.stand === 'ZU_VIEL' ? `${plan.geplant - plan.verfuegbar!} Min. mehr als die Sitzung dauert` : null,
    plan.ohne ? `${plan.ohne} Punkt${plan.ohne === 1 ? '' : 'e'} ohne geplante Dauer` : null].filter(Boolean).join(' · ');
  return <ObjectStatus state={state} inverted icon={<Icon name="time-entry-request" />} style={{ marginLeft: '0.5rem' }} title={hinweis || undefined}>{text}</ObjectStatus>;
}
