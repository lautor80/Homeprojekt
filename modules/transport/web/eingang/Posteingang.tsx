import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, Icon, Input, Label, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Tab, TabContainer, Text,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { PdfDialog } from '@core/components/PdfDialog';
import { useKlein } from '@core/geraet';
import { BREITE } from '@core/geraet';
import { Empty, Section } from '@core/components/Section';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { dat, download } from '../util';
import { AufteilenDialog } from './AufteilenDialog';
import { AuftragWahl, kundeVon, useAuftraege } from './AuftragWahl';
import { eingangInOrdner, uebernahmeText } from './uebernahme';
import { entfernenUnterordner, ordnerMoeglich, UNTERORDNER_EINGANG } from '../ordner';
import { eingangName } from '../ordner-schluessel';
import { F_BELEG_EINGANG, KEIN_FRACHTAUFTRAG, R_BELEG_EINGANG, belegAusEingang, istBelegDatei } from '../beleg/api';
import { belegMerken, type BelegState } from '../beleg/vormerkung';
import { useLebt } from './lebt';
import { ladeZaehler, nachAktion, naechsteAuswahl, statusAus } from './listenstand';
import { OHNE_ADRESSE, absenderFiltern, absenderSuchen, filterGueltig, gleicherFilter, postfachBaum, type AbsenderFilter, type PostfachKnoten } from './absenderbaum';
import {
  EING, FIRMIERUNG_KOPF, ROLLE_TEXT, SCHWELLE_STANDARD, STATUS_TEXT, absender, antwortText, automatischAbgelegt, dateiUrl, groesse, inPaperless, istPdf, liste, treffer, zeitText,
  type EingangDokument, type EingangsPostfach, type Kandidat, type Vorgang, type VorgangStatus, type VorgangZeile,
} from './typen';

/**
 * App „Posteingang“ (Euroflex): E-Mails aus dem Outlook-Postfach, die n8n geliefert hat – jede Ablage am Auftrag wird bestätigt (nie
 * automatisch); abgelegte sind gekennzeichnet und lassen sich an einen anderen Auftrag hängen. Links die Liste mit dem Zuordnungsvorschlag,
 * rechts (auf dem Handy darunter) die E-Mail – darin links die Anhänge, daneben Begründung (mit Fundstellen der Auftrags-/Rechnungsnummer),
 * Kandidaten, Text und den Aktionen „Ignorieren“, „Neu bewerten“, „Ablage bestätigen“, „Auftrag ändern“.
 * Vertrag: docs/euroflex-mailworkflows.md, „Prüfliste und Ablage“.
 *
 * Zwei Reiter mit demselben Layout: **Posteingang** (zuerst) – jede E-Mail wird bearbeitet (Auftrag, Dateien) und nur **vorgemerkt**;
 * abgelegt wird gesammelt mit „übergeben“ (POST /eingang/uebergabe). **Prüfliste** – wie bisher jede E-Mail einzeln bestätigen.
 */
type Reiter = 'eingang' | 'pruefliste';
const FILTER: { key: VorgangStatus; text: string }[] = [
  { key: 'pruefen', text: 'Zu prüfen' },
  { key: 'fehler', text: 'Fehler' },
  { key: 'abgelegt', text: 'Abgelegt' },
  { key: 'ignoriert', text: 'Ignoriert' },
];
/** Dokumente, die noch abgelegt werden können (vorausgewählt) */
/** einem Auftrag zugeordnet (wartet, übernommen, in Paperless, Dublette) – laden darf dann auch, wer Aufträge ansehen darf */
const ZUGEORDNET_DOK = (d: EingangDokument) => ['wartet', 'abgelegt', 'uebernommen', 'dublette'].includes(d.status);
const OFFEN_DOK = (d: EingangDokument) => !['ignoriert', 'abgelegt', 'uebernommen', 'dublette', 'wartet'].includes(d.status);

interface ListeAntwort { zeilen: VorgangZeile[]; letzterAbruf: string | null; schwelle: number | null; postfaecher: EingangsPostfach[]; ablageziel: string | null; weitere: Weitere }
/** E-Mails weiterer Absender (Einstellung „Nur diese Absender anzeigen“ je Postfach), davon mit Auftragsvorschlag */
interface Weitere { anzahl: number; mit_vorschlag: number }
/** postfach leer = alle Eingangspostfächer */
async function listeLaden(status: VorgangStatus, postfach = '', alleAbsender = false): Promise<ListeAntwort> {
  const r = await api.get<unknown>(`${EING}/vorgaenge?status=${status}${postfach ? `&postfach=${encodeURIComponent(postfach)}` : ''}${alleAbsender ? '' : '&haupt=1'}`);
  const o = (r && typeof r === 'object' && !Array.isArray(r) ? r : {}) as { letzter_abruf?: string | null; schwelle?: number | null; postfaecher?: EingangsPostfach[]; ablageziel?: string | null; weitere?: Weitere };
  return {
    zeilen: liste<VorgangZeile>(r, 'vorgaenge', 'zeilen', 'liste'), letzterAbruf: o.letzter_abruf ?? null, schwelle: o.schwelle ?? null,
    postfaecher: Array.isArray(o.postfaecher) ? o.postfaecher : [], ablageziel: o.ablageziel ?? null,
    weitere: o.weitere ?? { anzahl: 0, mit_vorschlag: 0 },
  };
}

export function Posteingang() {
  const can = useCan();
  const edit = can('transport.eingang:edit');
  const klein = useKlein(BREITE.tablet);
  // Reiter „Posteingang“ (sammeln: vormerken, gesammelt übergeben) und „Prüfliste“ (einzeln bestätigen)
  const [reiter, setReiter] = useState<Reiter>('eingang');
  const sammel = reiter === 'eingang';
  const [ablageziel, setAblageziel] = useState<string | null>(null);
  const [vorgemerkt, setVorgemerkt] = useState<number | null>(null);
  const [uebergabeFrage, setUebergabeFrage] = useState(false);
  const [status, setStatus] = useState<VorgangStatus>('pruefen');
  // Eingangspostfach (info@, buchhaltung@ …), leer = alle; Auswahl nur, wenn es mehr als eines gibt
  const [postfach, setPostfach] = useState('');
  const [postfaecher, setPostfaecher] = useState<EingangsPostfach[]>([]);
  // Absender außerhalb der Einstellung „Nur diese Absender anzeigen“ sind ausgeblendet, bis man sie einblendet
  const [alleAbsender, setAlleAbsender] = useState(false);
  const [weitere, setWeitere] = useState<Weitere>({ anzahl: 0, mit_vorschlag: 0 });
  const [suche, setSuche] = useState('');
  const [zeilen, setZeilen] = useState<VorgangZeile[] | null>(null);
  const zeilenRef = useRef<VorgangZeile[] | null>(null);
  zeilenRef.current = zeilen;
  const [anzahl, setAnzahl] = useState<{ pruefen: number | null; fehler: number | null }>({ pruefen: null, fehler: null });
  const [letzterAbruf, setLetzterAbruf] = useState<string | null>(null);
  const [schwelle, setSchwelle] = useState(SCHWELLE_STANDARD);
  const [gewaehlt, setGewaehlt] = useState<number | null>(null);
  const gewaehltRef = useRef(gewaehlt);
  gewaehltRef.current = gewaehlt;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stand, setStand] = useState(0);
  // Absenderbaum: Filter nach eigenem Postfach, Domain oder Adresse (gilt nur, solange es den Knoten in der aktuellen Liste gibt)
  const [absFilter, setAbsFilter] = useState<AbsenderFilter>(null);
  const gefunden = useMemo(() => (zeilen ? absenderSuchen(zeilen, suche) : null), [zeilen, suche]);
  const baum = useMemo(() => postfachBaum(gefunden ?? [], postfaecher), [gefunden, postfaecher]);
  const filter = filterGueltig(baum, absFilter) ? absFilter : null;
  const sichtbar = useMemo(() => (gefunden ? absenderFiltern(gefunden, filter) : null), [gefunden, filter]);
  // Suche und Absenderfilter auch bei der Wahl der nächsten E-Mail beachten (sonst springt sie nach dem Ablegen zu einem anderen Absender)
  const eingrenzenRef = useRef((z: VorgangZeile[]) => z);
  eingrenzenRef.current = (z) => absenderFiltern(absenderSuchen(z, suche), filter);
  const detailRef = useRef<HTMLDivElement | null>(null);
  // Aufträge für die Auswahl und den Kundennamen – nur wer ablegen darf, braucht sie
  const auftraege = useAuftraege(edit && can('transport.auftraege:display'));

  // nur die Antwort des zuletzt gestarteten Ladens zählt (eine langsame, ältere Antwort darf verarbeitete E-Mails nicht zurückbringen)
  const ladeNr = useRef(ladeZaehler()).current;
  const laden = useCallback(async () => {
    const nr = ladeNr.start();
    try {
      // Zähler für „Zu prüfen“ und „Fehler“ immer; die gewählte Liste ist oft eine der beiden
      const [p, f] = await Promise.all([listeLaden('pruefen', postfach, alleAbsender), listeLaden('fehler', postfach)]);
      const akt = status === 'pruefen' ? p : status === 'fehler' ? f : await listeLaden(status, postfach);
      if (!ladeNr.aktuell(nr)) return;
      setPostfaecher(p.postfaecher);
      setAnzahl({ pruefen: p.zeilen.length, fehler: f.zeilen.length });
      setVorgemerkt([...p.zeilen, ...f.zeilen].filter((z) => z.vorgemerkt).length);
      setAblageziel(p.ablageziel);
      setWeitere(p.weitere);
      setZeilen(akt.zeilen);
      const abruf = akt.letzterAbruf ?? p.letzterAbruf;
      if (abruf) setLetzterAbruf(abruf);
      const s = akt.schwelle ?? p.schwelle;
      if (s) setSchwelle(s);
      setGewaehlt((g) => (g && akt.zeilen.some((z) => z.id === g) ? g : klein ? null : eingrenzenRef.current(akt.zeilen)[0]?.id ?? null));
    } catch (e) { if (ladeNr.aktuell(nr)) { setError((e as Error).message); setZeilen((z) => z ?? []); } }
  }, [status, klein, postfach, alleAbsender, ladeNr]);
  useEffect(() => { setZeilen(null); laden(); }, [laden]);
  // zurück im Fenster (z. B. nach „Auftrag daraus anlegen“ in einem anderen Tab oder aus Outlook): Liste sofort neu laden
  useEffect(() => {
    const sichtbar = () => { if (document.visibilityState === 'visible') void laden(); };
    document.addEventListener('visibilitychange', sichtbar);
    window.addEventListener('focus', sichtbar);
    return () => { document.removeEventListener('visibilitychange', sichtbar); window.removeEventListener('focus', sichtbar); };
  }, [laden]);

  /**
   * Nach einer Aktion in der E-Mail: passt der neue Status (Antwort des Servers) nicht mehr zur Ansicht, verschwindet die E-Mail
   * sofort aus der Liste und die nächste wird gewählt; direkt danach wird die Liste neu geladen.
   */
  const nachAblage = useCallback(async (id?: number, neuerStatus?: string | null) => {
    const z = zeilenRef.current;
    const neu = id != null ? nachAktion(z, id, neuerStatus, status) : z;
    if (neu !== z) {
      ladeNr.start(); // ein noch laufendes, älteres Laden darf die bereinigte Liste nicht überschreiben
      setZeilen(neu);
      setGewaehlt((g) => naechsteAuswahl(z && eingrenzenRef.current(z), neu && eingrenzenRef.current(neu), g, klein));
      if (status === 'pruefen' || status === 'fehler') setAnzahl((a) => ({ ...a, [status]: a[status] != null ? Math.max(0, (a[status] as number) - 1) : a[status] }));
    }
    await laden();
  }, [laden, status, klein, ladeNr]);
  // Ablagen laufen im Hintergrund weiter: gerechnet wird mit der Ansicht (Status, Postfach), die beim Fertigwerden offen ist
  const nachAblageRef = useRef(nachAblage);
  nachAblageRef.current = nachAblage;
  const geaendert = useCallback((id?: number, neuerStatus?: string | null) => { void nachAblageRef.current(id, neuerStatus); }, []);

  async function abrufen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<unknown>(`${EING}/abruf`);
      toast(antwortText(r, 'Offene Vorgänge neu bewertet – neue E-Mails erscheinen nach dem Abruf durch n8n'), 5000);
      setLetzterAbruf(new Date().toISOString());
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); await laden(); setStand((s) => s + 1); }
  }

  /** gesammelte Übergabe aller vorgemerkten E-Mails (Ablageziel aus den Einstellungen: Paperless oder Ablageordner) */
  async function uebergeben() {
    setUebergabeFrage(false);
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text?: string; fehler?: number }>(`${EING}/uebergabe`, {});
      if (r.fehler) setError(antwortText(r, 'Nicht alle E-Mails konnten übergeben werden.'));
      else toast(antwortText(r, 'Vorgemerkte E-Mails übergeben.'), 8000);
    } catch (e) { setError((e as Error).message); } finally {
      setBusy(false);
      // die offene E-Mail nur neu laden, wenn sie selbst übergeben wurde – sonst gingen dort begonnene Eingaben verloren
      const betroffen = zeilenRef.current?.some((z) => z.id === gewaehltRef.current && z.vorgemerkt);
      await nachAblageRef.current();
      if (betroffen) setStand((s) => s + 1);
    }
  }
  const zielText = ablageziel === 'paperless' ? 'An Paperless übergeben' : 'Gesammelt am Auftrag ablegen';

  function waehlen(id: number) {
    setGewaehlt(id);
    if (klein) setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  function absenderWaehlen(f: AbsenderFilter) {
    setAbsFilter(f);
    const neu = absenderFiltern(gefunden ?? [], f);
    setGewaehlt((g) => (g && neu.some((z) => z.id === g) ? g : klein ? null : neu[0]?.id ?? null));
  }

  const zaehler = (k: VorgangStatus) => (k === 'pruefen' || k === 'fehler') && anzahl[k] !== null ? ` (${anzahl[k]})` : '';

  return (
    <AppPage title="Posteingang" subtitle="E-Mails aus Outlook den Aufträgen zuordnen und ablegen"
             actions={<>
               <Button design="Transparent" icon="refresh" tooltip="Liste neu laden" onClick={() => { laden(); setStand((s) => s + 1); }} />
               {edit && (
                 <Button design="Emphasized" icon="download" disabled={busy} onClick={abrufen}
                         tooltip="Offene Vorgänge neu bewerten und n8n neue E-Mails aus dem Postfach holen lassen">Posteingang abrufen</Button>
               )}
             </>}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <TabContainer tabLayout="Inline" contentBackgroundDesign="Transparent" style={{ marginBottom: '0.5rem' }}
                    onTabSelect={(e) => {
                      const k = (e.detail.tab as HTMLElement).dataset.key as Reiter;
                      setReiter(k); setGewaehlt(null);
                      // der Reiter „Posteingang“ zeigt nur Offenes (zu prüfen, Fehler)
                      if (k === 'eingang' && status !== 'pruefen' && status !== 'fehler') setStatus('pruefen');
                    }}>
        <Tab data-key="eingang" text="Posteingang" icon="inbox" selected={sammel} additionalText={vorgemerkt ? `${vorgemerkt} vorgemerkt` : undefined} />
        <Tab data-key="pruefliste" text="Prüfliste" icon="task" selected={!sammel} />
      </TabContainer>
      {sammel && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center', marginBottom: '0.75rem', padding: '0.5rem 0.75rem', border: '1px solid var(--sapList_BorderColor)', borderRadius: 'var(--portal-radius, 0.75rem)' }}>
          <Text style={{ flex: 1, minWidth: '16rem' }}>
            Hier wird nichts automatisch abgelegt: je E-Mail den Vorschlag prüfen, bei Bedarf Auftrag und Dateien ändern und <b>vormerken</b> –
            danach alle vorgemerkten E-Mails gesammelt übergeben.
          </Text>
          <Text className="portal-muted" style={{ whiteSpace: 'nowrap' }}>{vorgemerkt ?? 0} vorgemerkt</Text>
          {edit && can('transport.auftraege:display') && (
            <Button design="Emphasized" icon="paper-plane" disabled={busy || !vorgemerkt} onClick={() => setUebergabeFrage(true)}
                    tooltip={vorgemerkt ? undefined : 'Noch keine E-Mail vorgemerkt'}>{zielText}{vorgemerkt ? ` (${vorgemerkt})` : ''}</Button>
          )}
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
        <SegmentedButton onSelectionChange={(e) => { setGewaehlt(null); setStatus((e.detail.selectedItems[0] as HTMLElement).dataset.key as VorgangStatus); }}>
          {FILTER.filter((f) => !sammel || f.key === 'pruefen' || f.key === 'fehler').map((f) => <SegmentedButtonItem key={f.key} data-key={f.key} selected={status === f.key}>{f.text}{zaehler(f.key)}</SegmentedButtonItem>)}
        </SegmentedButton>
        {postfaecher.length > 1 && (
          <Select accessibleName="Eingangspostfach" style={{ width: '14rem' }}
                  onChange={(e) => { setGewaehlt(null); setPostfach((e.detail.selectedOption as HTMLElement).dataset.k ?? ''); }}>
            <Option data-k="" selected={!postfach}>Alle Postfächer</Option>
            {postfaecher.map((p) => <Option key={p.adresse} data-k={p.adresse} selected={postfach === p.adresse} additionalText={p.bezeichnung !== p.adresse ? p.adresse : undefined}>{p.bezeichnung}</Option>)}
          </Select>
        )}
        <Text className="portal-muted portal-small" style={{ marginLeft: 'auto' }}>
          Letzter Abruf: {letzterAbruf ? zeitText(letzterAbruf) : '–'}
        </Text>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: klein ? 'minmax(0, 1fr)' : 'minmax(18rem, 26rem) minmax(0, 1fr)', gap: '1rem', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', minWidth: 0 }}>
          <Input style={{ width: '100%' }} placeholder="Absender suchen (Name oder E-Mail-Adresse)" accessibleName="Absender suchen" value={suche} showClearIcon
                 icon={<Icon name="search" />} onInput={(e) => setSuche(e.target.value)} />
          {status === 'pruefen' && weitere.anzahl > 0 && (
            <Text className="portal-muted portal-small">
              {weitere.anzahl} {weitere.anzahl === 1 ? 'E-Mail' : 'E-Mails'} weiterer Absender {alleAbsender ? 'eingeblendet' : 'ausgeblendet'}
              {weitere.mit_vorschlag > 0 ? `, davon ${weitere.mit_vorschlag} mit Auftragsvorschlag` : ''}{' · '}
              <Link onClick={() => setAlleAbsender(!alleAbsender)}>{alleAbsender ? 'Ausblenden' : 'Einblenden'}</Link>
            </Text>
          )}
          {gefunden && gefunden.length > 0 && (
            <AbsenderBaum baum={baum} gesamt={gefunden.length} filter={filter} onFilter={absenderWaehlen} anfangsOffen={!klein} />
          )}
          <Liste zeilen={sichtbar} status={status} leerText={suche.trim() ? 'Kein Absender passt zur Suche.' : weitere.anzahl > 0 && !alleAbsender ? 'Nichts zu prüfen von den Hauptabsendern.' : undefined} schwelle={schwelle} gewaehlt={gewaehlt} onWaehlen={waehlen}
                 postfaecher={postfaecher.length > 1 && !postfach ? postfaecher : []} />
        </div>
        <div ref={detailRef} style={{ minWidth: 0 }}>
          {gewaehlt ? (
            <Detail key={`${gewaehlt}-${stand}-${reiter}`} id={gewaehlt} edit={edit} schwelle={schwelle} auftraege={auftraege} sammel={sammel}
                    darfAblegen={edit && can('transport.auftraege:display')}
                    onGeaendert={geaendert} onFehler={setError} />
          ) : !klein && zeilen && zeilen.length > 0 ? (
            <Section><Empty>Links eine E-Mail auswählen.</Empty></Section>
          ) : null}
        </div>
      </div>
      <ConfirmDialog open={uebergabeFrage} title={zielText} confirmText="Übergeben"
                     text={`${vorgemerkt ?? 0} vorgemerkte E-Mail(s) werden jetzt am jeweils vorgemerkten Auftrag abgelegt – ${ablageziel === 'paperless' ? 'die Dateien gehen an Paperless (Feld „Auftrag“)' : 'die Dateien warten danach auf die Übernahme in den Ablageordner des Auftrags (Ablageziel „lokal“ in den Einstellungen)'}. Nicht vorgemerkte E-Mails bleiben im Posteingang.`}
                     onCancel={() => setUebergabeFrage(false)} onConfirm={uebergeben} />
    </AppPage>
  );
}

// ---------------------------------------------------------------------------- Absenderbaum

/**
 * Baum eigenes Postfach (Info, Buchhaltung …) → Domain → Absenderadresse mit Anzahl der E-Mails in der aktuellen Ansicht;
 * Klick auf einen Knoten filtert die Liste. Die Ebene Postfach erscheint nur, wenn E-Mails aus mehr als einem Postfach da sind.
 */
function AbsenderBaum({ baum, gesamt, filter, onFilter, anfangsOffen }: {
  baum: PostfachKnoten[]; gesamt: number; filter: AbsenderFilter; onFilter: (f: AbsenderFilter) => void; anfangsOffen: boolean;
}) {
  const [offen, setOffen] = useState(anfangsOffen);
  // umgeschaltete Knoten: Postfächer sind anfangs auf-, Domains zugeklappt
  const [umgeschaltet, setUmgeschaltet] = useState<Set<string>>(new Set());
  const umschalten = (k: string) => setUmgeschaltet((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const mitPostfach = baum.length > 1;
  const pKey = (p: string) => `p:${p}`;
  const dKey = (p: string, d: string) => `d:${p}|${d}`;
  const aufgeklappt = (k: string, standard: boolean, imFilter: boolean) => imFilter || (standard !== umgeschaltet.has(k));
  const domains = baum.reduce((n, p) => n + p.domains.length, 0);

  const pfeil = (auf: boolean, k: string) => (
    <span role="button" aria-label={auf ? 'Zuklappen' : 'Aufklappen'} style={{ display: 'inline-flex', cursor: 'pointer' }}
          onClick={(e) => { e.stopPropagation(); umschalten(k); }}>
      <Icon name={auf ? 'navigation-down-arrow' : 'navigation-right-arrow'} style={SYMBOL} />
    </span>
  );
  const knoten = (f: AbsenderFilter, ebene: number, inhalt: React.ReactNode, key: string, vorne: React.ReactNode, aufklappen?: string) => {
    const aktiv = gleicherFilter(filter, f);
    const klick = () => { onFilter(f); if (aufklappen) setUmgeschaltet((s) => { const n = new Set(s); n.add(aufklappen); return n; }); };
    return (
      <div key={key} role="treeitem" aria-selected={aktiv} aria-level={ebene + 1} tabIndex={0}
           onClick={klick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); klick(); } }}
           style={{
             display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.3rem 0.5rem', paddingLeft: `${0.5 + ebene * 1.25}rem`,
             cursor: 'pointer', minWidth: 0, borderTop: '1px solid var(--sapList_BorderColor)',
             background: aktiv ? 'var(--sapList_SelectionBackgroundColor)' : undefined,
             boxShadow: aktiv ? 'inset 3px 0 0 var(--sapSelectedColor)' : undefined,
           }}>
        <span style={{ width: '1rem', flex: 'none', display: 'inline-flex', justifyContent: 'center' }}>{vorne}</span>
        {inhalt}
      </div>
    );
  };
  const anzahl = (n: number) => <Text className="portal-muted portal-small" style={{ whiteSpace: 'nowrap' }}>{n}</Text>;
  const zeile = (text: string, title?: string, fett = false) => (
    <Text style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: fett ? 'bold' : undefined }} title={title}>{text}</Text>
  );

  // Domains und Adressen eines Postfachs; ohne Postfach-Ebene ohne Einrückung und ohne Postfach im Filter
  const domainZweige = (p: PostfachKnoten, ebene: number) => p.domains.flatMap((d) => {
    const pf = mitPostfach ? p.postfach : undefined;
    const k = dKey(p.postfach, d.domain);
    const auf = aufgeklappt(k, false, !!filter?.adresse && filter.domain === d.domain && (!pf || filter.postfach === pf));
    return [
      knoten({ postfach: pf, domain: d.domain }, ebene,
        <>{zeile(d.domain === OHNE_ADRESSE ? d.domain : `@${d.domain}`, d.domain)}{anzahl(d.anzahl)}</>, k, pfeil(auf, k), auf ? undefined : k),
      ...(auf ? d.adressen.map((a) => knoten({ postfach: pf, domain: d.domain, adresse: a.adresse }, ebene + 1,
        <><div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {zeile(a.name || a.adresse, a.adresse)}
          {a.name && <Text className="portal-muted portal-small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.adresse}</Text>}
        </div>{anzahl(a.anzahl)}</>, `a:${p.postfach}|${a.adresse}`, <Icon name="email" style={SYMBOL} />)) : []),
    ];
  });

  return (
    <div className="portal-ad" role="tree" aria-label="Absender">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.75rem' }}>
        <Link onClick={() => setOffen(!offen)}>
          <Icon name={offen ? 'navigation-down-arrow' : 'navigation-right-arrow'} style={{ ...SYMBOL, verticalAlign: 'middle' }} />{' '}
          {mitPostfach ? `Postfächer und Absender (${baum.length} Postfächer)` : `Absender (${domains} ${domains === 1 ? 'Domain' : 'Domains'})`}
        </Link>
        {filter && <Link style={{ marginLeft: 'auto' }} onClick={() => onFilter(null)}>Filter aufheben</Link>}
      </div>
      {offen && (
        <div style={{ maxHeight: '24rem', overflow: 'auto' }}>
          {knoten(null, 0, <>{zeile(mitPostfach ? 'Alle Postfächer' : 'Alle Absender', undefined, true)}{anzahl(gesamt)}</>, '*', <Icon name="group" style={SYMBOL} />)}
          {mitPostfach
            ? baum.flatMap((p) => {
              const k = pKey(p.postfach);
              const auf = aufgeklappt(k, true, !!filter?.domain && filter.postfach === p.postfach);
              return [
                knoten({ postfach: p.postfach }, 1,
                  <>{zeile(p.bezeichnung, p.postfach, true)}{p.bezeichnung !== p.postfach && <Text className="portal-muted portal-small" style={{ whiteSpace: 'nowrap' }}>{p.postfach}</Text>}{anzahl(p.anzahl)}</>,
                  k, pfeil(auf, k)),
                ...(auf ? domainZweige(p, 2) : []),
              ];
            })
            : baum.flatMap((p) => domainZweige(p, 1))}
        </div>
      )}
    </div>
  );
}

/** Symbolgröße im Absenderbaum */
const SYMBOL = { width: '0.85rem', height: '0.85rem' };

// ---------------------------------------------------------------------------- Liste

function Liste({ zeilen, status, leerText, schwelle, gewaehlt, onWaehlen, postfaecher }: {
  zeilen: VorgangZeile[] | null; status: VorgangStatus; /** eigener Text, wenn nichts da ist */ leerText?: string; schwelle: number; gewaehlt: number | null; onWaehlen: (id: number) => void;
  /** mehrere Eingangspostfächer und kein Filter: Bezeichnung des Postfachs je E-Mail anzeigen */
  postfaecher: EingangsPostfach[];
}) {
  if (!zeilen) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  if (!zeilen.length) {
    return (
      <Section><Empty>{leerText ? leerText : status === 'pruefen' ? 'Nichts zu prüfen – alle eingegangenen E-Mails sind zugeordnet.'
        : status === 'fehler' ? 'Keine E-Mails mit Fehler.' : 'Keine E-Mails in dieser Ansicht.'}</Empty></Section>
    );
  }
  return (
    <div className="portal-ad">
      {zeilen.map((z) => {
        const t = treffer(z, schwelle);
        const aktiv = z.id === gewaehlt;
        return (
          <div key={z.id} role="button" tabIndex={0} aria-pressed={aktiv}
               onClick={() => onWaehlen(z.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onWaehlen(z.id); } }}
               style={{
                 display: 'flex', flexDirection: 'column', gap: '0.25rem', padding: '0.6rem 0.75rem', cursor: 'pointer', minWidth: 0,
                 borderTop: '1px solid var(--sapList_BorderColor)',
                 background: aktiv ? 'var(--sapList_SelectionBackgroundColor)' : undefined,
                 boxShadow: aktiv ? 'inset 3px 0 0 var(--sapSelectedColor)' : undefined,
               }}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', minWidth: 0 }}>
              <Text style={{ fontWeight: 'bold', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{absender(z)}</Text>
              <Text className="portal-muted portal-small" style={{ whiteSpace: 'nowrap' }}>{zeitText(z.datum)}</Text>
            </div>
            <Text style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{z.betreff || '(ohne Betreff)'}</Text>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <ObjectStatus state={t.state} inverted={t.state !== 'None'}>{t.text}</ObjectStatus>
              {z.vorgemerkt && <ObjectStatus state="Information" inverted icon={<Icon name="flag" />}>Vorgemerkt · {z.auftragsnr ?? '?'}</ObjectStatus>}
              {z.firmierung === 'alt' && <ObjectStatus state="Negative" inverted title="Rechnung an eine frühere Firmierung adressiert">Alte Firmierung</ObjectStatus>}
              {z.firmierung === 'unklar' && <ObjectStatus state="Critical" title="Rechnungsempfänger nicht sicher erkannt – bitte prüfen">Empfänger prüfen</ObjectStatus>}
              {postfaecher.length > 0 && z.postfach && (
                <Text className="portal-muted portal-small" title={z.postfach}>
                  <Icon name="inbox" style={{ width: '0.8rem', height: '0.8rem', verticalAlign: 'middle' }} /> {postfaecher.find((p) => p.adresse === z.postfach)?.bezeichnung ?? z.postfach}
                </Text>
              )}
              {z.anzahl_dokumente > 0 && (
                <Text className="portal-muted portal-small"><Icon name="attachment" style={{ width: '0.8rem', height: '0.8rem', verticalAlign: 'middle' }} /> {z.anzahl_dokumente}</Text>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------- Detail

/** Detailansicht einer E-Mail – auch aus der Auftragsliste geöffnet (Posteingang-Vorschläge, VorschlagDialog.tsx) */
export { Detail as EingangDetail };

function Detail({ id, edit, darfAblegen, sammel, schwelle: schwelleListe, auftraege, onGeaendert, onFehler, aendernOffen = false }: {
  id: number; edit: boolean; darfAblegen: boolean;
  /** „Auftrag ändern“ gleich aufgeklappt (Aufruf vom Auftrag aus) */ aendernOffen?: boolean; /** Reiter „Posteingang“: vormerken statt sofort ablegen */ sammel: boolean; schwelle: number; auftraege: ReturnType<typeof useAuftraege>;
  /** nach einer Aktion: neuer Status der E-Mail laut Server (falls bekannt) – die Liste nimmt sie dann sofort heraus */
  onGeaendert: (id?: number, status?: string | null) => void; onFehler: (t: string) => void;
}) {
  const [v, setV] = useState<Vorgang | null>(null);
  const lebt = useLebt();
  const [error, setError] = useState<string | null>(null);
  const [nr, setNr] = useState('');
  const [auswahl, setAuswahl] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [frage, setFrage] = useState(false);
  // „E-Mail danach löschen“: nicht gewählte Dateien beim Bestätigen verwerfen, damit die E-Mail nicht in der Prüfliste bleibt
  const [restLoeschen, setRestLoeschen] = useState(true);
  // „Auftrag ändern“ bei abgelegten E-Mails: neuer Auftrag und Rückfrage
  const [aendern, setAendern] = useState(aendernOffen);
  const [nrNeu, setNrNeu] = useState('');
  const [aendernFrage, setAendernFrage] = useState(false);
  const [pdf, setPdf] = useState<EingangDokument | null>(null);
  // PDF mit Rechnung, Ablieferbelegen und Transportauftrag je Seite einordnen und aufteilen
  const [teilen, setTeilen] = useState<EingangDokument | null>(null);
  const [textOffen, setTextOffen] = useState(true);
  // Detail neben der Liste: unter etwa 1100 px Fensterbreite Anhänge über der E-Mail statt links daneben
  const schmal = useKlein(1100);
  // Übertragen in den Ablageordner des Auftrags (Unterordner Eingang/) direkt aus dem Posteingang
  const can = useCan();
  const darfUebertragen = edit && ordnerMoeglich && can('transport.auftraege:edit');
  const darfLaden = (d: EingangDokument) => edit || (ZUGEORDNET_DOK(d) && can('transport.auftraege:display'));
  // Auftrag aus Beleg (docs/euroflex-belegerfassung.md): aus einem PDF-/Bild-Anhang einen Frachtauftrag anlegen – Recht + Funktionsschalter
  const navigate = useNavigate();
  const funktion = useFunktion();
  const darfBeleg = edit && can(R_BELEG_EINGANG) && funktion(F_BELEG_EINGANG) && can('transport.auftraege:edit');

  const laden = useCallback(async () => {
    try {
      const x = await api.get<Vorgang>(`${EING}/vorgaenge/${id}`);
      const dok = Array.isArray(x.dokumente) ? x.dokumente : [];
      const kand = Array.isArray(x.kandidaten) ? x.kandidaten : [];
      setV({ ...x, dokumente: dok, kandidaten: kand, begruendung: Array.isArray(x.begruendung) ? x.begruendung : [] });
      setNr(x.auftragsnr ?? (kand.length === 1 ? kand[0].auftragsnr : ''));
      // vorgemerkte Dateiauswahl wiederherstellen, sonst alle offenen
      const vm = x.vorgemerkt && Array.isArray(x.vorgemerkt_dokumente) ? new Set(x.vorgemerkt_dokumente) : null;
      setAuswahl(new Set(dok.filter(OFFEN_DOK).filter((d) => !vm || vm.has(d.id)).map((d) => d.id)));
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { laden(); }, [laden]);

  if (error) return <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>;
  if (!v) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;

  const schwelle = v.schwelle ?? schwelleListe;
  const offen = v.status === 'pruefen' || v.status === 'fehler';
  const kandidaten = v.kandidaten ?? [];
  const begruendung = v.begruendung ?? [];
  const punkte = v.punkte ?? 0;
  const kunde = (n: string | null | undefined) => kandidaten.find((k) => k.auftragsnr === n)?.kunde ?? kundeVon(auftraege, n);
  const nrGueltig = !!nr && (!auftraege || !auftraege.length || auftraege.some((a) => a.auftragsnr === nr));
  const nrNeuGueltig = !!nrNeu && nrNeu !== v.auftragsnr && (!auftraege || !auftraege.length || auftraege.some((a) => a.auftragsnr === nrNeu));

  /** Fehler melden – hat man die E-Mail inzwischen verlassen, mit ihrem Betreff und zusätzlich als Kurzmeldung */
  function melden(t: string) {
    if (lebt.current) return onFehler(t);
    const text = `E-Mail „${v!.betreff || '(ohne Betreff)'}“: ${t}`;
    toast(text, 8000);
    onFehler(text);
  }
  async function aktion(f: () => Promise<unknown>, sonst: string, danach: 'neu' | 'liste'): Promise<boolean> {
    setBusy(true); setError(null);
    try {
      const r = await f();
      toast(antwortText(r, sonst), 5000);
      onGeaendert(v!.id, statusAus(r));
      if (danach === 'neu') await laden();
      return true;
    } catch (e) { melden((e as Error).message); return false; } finally { setBusy(false); }
  }
  /** wartende Dateien (Ablageziel lokal) in den Ordner des Auftrags schreiben und als übernommen melden */
  async function uebertragen(auftragsnr: string, nur?: number[], leise = false, erneut = false) {
    setBusy(true); setError(null);
    try {
      const e = await eingangInOrdner(auftragsnr, null, { anfordern: true, nur, ...(erneut ? { erneut: true, paperless: true } : {}) });
      const t = uebernahmeText(e);
      if (e.fehler.length) melden(`In den Auftragsordner ${auftragsnr} nicht vollständig übertragen – ${e.fehler.join('; ')}`);
      else if (t || !leise) toast(t ? `Auftrag ${auftragsnr}: ${t} (Ablageordner, Unterordner „Eingang“)` : 'Nichts zu übertragen.', 6000);
      onGeaendert(v!.id);
      await laden();
    } catch (x) { melden((x as Error).message); } finally { setBusy(false); }
  }
  /** am Auftrag ablegen und – mit Ablageziel „lokal“ – die Dateien sofort in den Auftragsordner übertragen */
  const ablegen = async () => {
    const ziel = nr;
    const ids = [...auswahl];
    const restVerwerfen = rest.length > 0 && restLoeschen;
    const ok = await aktion(() => api.post(`${EING}/vorgaenge/${v.id}/ablegen`, { auftragsnr: ziel, dokumente: ids, restVerwerfen }), `${ids.length} Datei(en) am Auftrag ${ziel} abgelegt`, 'neu');
    // Ablageziel Paperless: nichts wartet – dann nichts zu übertragen
    if (ok && darfUebertragen && !zielPaperless) await uebertragen(ziel, ids, true);
  };
  /** Reiter „Posteingang“: Auftrag und Dateien festhalten – abgelegt wird erst mit der gesammelten Übergabe */
  const vormerken = () => aktion(() => api.post(`${EING}/vorgaenge/${v.id}/vormerken`, { auftragsnr: nr, dokumente: [...auswahl] }), `Für Auftrag ${nr} vorgemerkt`, 'neu');
  /** Rechnung an eine frühere Firmierung: Bitte um Korrektur als Entwurf im Postfach ablegen */
  const reklamieren = () => aktion(() => api.post(`${EING}/vorgaenge/${v.id}/reklamation`, {}), 'Reklamation als Entwurf abgelegt', 'neu');
  const aufteilungZurueck = (d: EingangDokument) => aktion(() => api.del(`${EING}/dokumente/${d.id}/aufteilen`), 'Aufteilung zurückgenommen', 'neu');
  const vormerkungAufheben = () => aktion(() => api.del(`${EING}/vorgaenge/${v.id}/vormerken`), 'Vormerkung aufgehoben', 'neu');
  /** abgelegte E-Mail an einen anderen Auftrag hängen; Dateien im Ablageordner wandern mit (alter Unterordner Eingang/ → neuer) */
  const auftragAendern = async () => {
    const ziel = nrNeu;
    setBusy(true); setError(null);
    type Umhaengen = { alt: string; entfernen: { id: number; datei: string; ablage_name: string | null }[]; text?: string };
    let r: Umhaengen | null = null;
    try {
      r = await api.post<Umhaengen>(`${EING}/vorgaenge/${v.id}/auftrag`, { auftragsnr: ziel });
      toast(antwortText(r, `An Auftrag ${ziel} umgehängt`), 6000);
      setAendern(false);
      onGeaendert(v!.id);
    } catch (e) { melden((e as Error).message); } finally { setBusy(false); }
    if (!r) return;
    if (darfUebertragen) {
      const offen: string[] = [];
      for (const d of r.entfernen ?? []) {
        try {
          const ok = await entfernenUnterordner(r.alt, UNTERORDNER_EINGANG, eingangName(d), true);
          if (ok === null) offen.push(eingangName(d));
        } catch { offen.push(eingangName(d)); }
      }
      if (offen.length) melden(`Aus dem Ordner von Auftrag ${r.alt} (Unterordner „${UNTERORDNER_EINGANG}“) nicht entfernt: ${offen.join(', ')} – bitte von Hand löschen.`);
      await uebertragen(ziel, undefined, true);
    } else {
      await laden();
      if (r.entfernen?.length) melden(`Bitte ${r.entfernen.map(eingangName).join(', ')} von Hand aus dem Ordner von Auftrag ${r.alt} (Unterordner „${UNTERORDNER_EINGANG}“) entfernen.`);
    }
  };
  /**
   * „Auftrag daraus anlegen“: Anhang lesen lassen und die Neuanlage eines Frachtauftrags vorbefüllt öffnen. Die E-Mail bleibt dabei
   * unverändert in der Prüfliste – erst nach dem Speichern des Auftrags wird sie ihm zugeordnet (beleg/api.ts, belegAnhaengen).
   */
  const belegMoeglich = (d: EingangDokument) => darfBeleg && offen && !v.vorgemerkt && d.art !== 'mail' && OFFEN_DOK(d) && d.vorhanden !== false
    && istBelegDatei({ name: d.datei, type: d.mime });
  const auftragAusBeleg = async (d: EingangDokument) => {
    setBusy(true);
    try {
      const vorschlag = await belegAusEingang(d.id);
      if (!vorschlag.istFrachtauftrag) { melden(`${d.datei}: ${KEIN_FRACHTAUFTRAG}`); return; }
      // inzwischen woanders: nicht aus der aktuellen Maske springen
      if (!lebt.current) { toast(`${d.datei} ist gelesen. Zum Anlegen öffne die E-Mail und wähle „Auftrag daraus anlegen“ noch einmal.`, 8000); return; }
      const state: BelegState = { beleg: belegMerken({ vorschlag, dateiName: d.datei, datei: null, eingang: { vorgang: v.id, dokument: d.id, betreff: v.betreff } }) };
      navigate('/transport/auftraege/neu/F', { state });
    } catch (e) { melden((e as Error).message); } finally { setBusy(false); }
  };
  const neuBewerten = () => aktion(() => api.post(`${EING}/vorgaenge/${v.id}/neu-bewerten`), 'Zuordnung neu berechnet', 'neu');
  const ignorieren = () => aktion(() => api.post(`${EING}/vorgaenge/${v.id}/ignorieren`), 'E-Mail ignoriert', 'neu');

  const vorschau = (d: EingangDokument) => {
    if (istPdf(d)) setPdf(d);
    else window.open(dateiUrl(d.id), '_blank', 'noopener');
  };
  const umschalten = (d: EingangDokument, an: boolean) => {
    const s = new Set(auswahl);
    if (an) s.add(d.id); else s.delete(d.id);
    setAuswahl(s);
  };

  // offene Dateien ohne Häkchen (z. B. Signaturbilder) – sie halten die E-Mail sonst in der Prüfliste
  const rest = v.dokumente.filter((d) => OFFEN_DOK(d) && !auswahl.has(d.id));
  const zielPaperless = v.ablageziel === 'paperless';
  const ablageText = zielPaperless ? 'Ablage in Paperless' : darfUebertragen ? 'Ablage bestätigen und in Ordner übertragen' : 'Ablage bestätigen';
  const zuordnungState = v.auftragsnr ? (punkte >= schwelle ? 'Positive' : 'Critical') : kandidaten.length ? 'Critical' : 'None';
  // zugeordnet, aber noch nicht im Ablageordner (z. B. automatisch abgelegt oder Übertragung abgebrochen)
  const wartend = v.dokumente.filter((d) => d.status === 'wartet' && d.ziel === 'lokal');
  // Hinweis des Vorgangs: der Teil zur Firmierungsprüfung steht für sich (mit „Reklamation als Entwurf“)
  const [hinweisAllgemein, hinweisFirmierung] = (() => {
    const i = (v.hinweis ?? '').indexOf(FIRMIERUNG_KOPF);
    return i < 0 ? [v.hinweis ?? '', ''] : [(v.hinweis ?? '').slice(0, i).trim(), (v.hinweis ?? '').slice(i).trim()];
  })();
  const rechnungen = v.dokumente.filter((d) => d.rolle !== 'original' && d.pruefung);
  const alteFirmierung = rechnungen.some((d) => d.pruefung?.ergebnis === 'alt');
  // aufteilen, solange noch kein Teil am Auftrag liegt: offenes mehrseitiges PDF oder ein Original mit ausschließlich offenen Teilen
  const teileOffen = (d: EingangDokument) => v.dokumente.filter((t) => t.teil_von === d.id).every(OFFEN_DOK);
  const teilbar = (d: EingangDokument) => edit && offen && istPdf(d) && d.art !== 'mail' && !d.teil_von && d.vorhanden !== false && (d.seitenzahl ?? 2) > 1
    && (d.rolle === 'original' ? teileOffen(d) : OFFEN_DOK(d));

  return (
    <Section title={v.betreff || '(ohne Betreff)'}
             status={<ObjectStatus state={v.status === 'fehler' ? 'Negative' : v.status === 'abgelegt' ? 'Positive' : v.status === 'pruefen' ? 'Critical' : 'None'}>{STATUS_TEXT[v.status] ?? v.status}</ObjectStatus>}>
      {/* links die Anhänge, rechts die E-Mail (Kopf, Zuordnung, Text, Aktionen); schmal untereinander, Anhänge zuerst */}
      <div style={{ display: 'grid', gridTemplateColumns: schmal ? 'minmax(0, 1fr)' : 'minmax(13rem, 17rem) minmax(0, 1fr)', gap: '1rem', alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minWidth: 0 }}>
        <Label>Anhänge und Dokumente ({v.dokumente.length})</Label>
        {!v.dokumente.length ? <Text className="portal-muted">Keine Anhänge.</Text> : v.dokumente.map((d) => (
          <DokumentKarte key={d.id} d={d} waehlbar={offen && darfAblegen && OFFEN_DOK(d)} gewaehlt={auswahl.has(d.id)}
                         onWahl={(an) => umschalten(d, an)} vorschau={darfLaden(d) ? () => vorschau(d) : null}
                         beleg={belegMoeglich(d) ? () => { void auftragAusBeleg(d); } : null} gesperrt={busy}
                         aufteilen={teilbar(d) ? () => setTeilen(d) : null} zuruecknehmen={teilbar(d) && d.rolle === 'original' ? () => { void aufteilungZurueck(d); } : null}
                         herunterladen={darfLaden(d) ? () => download(dateiUrl(d.id), d.datei || `Dokument_${d.id}`).catch((x) => melden((x as Error).message)) : null} />
        ))}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', minWidth: 0 }}>
        <div className="portal-small" style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', gap: '0.15rem 0.75rem' }}>
          <Label>Von</Label><Text style={{ overflowWrap: 'anywhere' }}>{v.von_name ? `${v.von_name} <${v.von ?? ''}>` : v.von ?? '–'}</Text>
          {v.an && <><Label>An</Label><Text style={{ overflowWrap: 'anywhere' }}>{v.an}</Text></>}
          <Label>Datum</Label><Text>{v.datum ? `${dat(v.datum)} ${new Date(v.datum).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '–'}</Text>
        </div>
        {hinweisAllgemein && <MessageStrip hideCloseButton design={v.status === 'fehler' ? 'Negative' : 'Information'}>{hinweisAllgemein}</MessageStrip>}
        {(hinweisFirmierung || alteFirmierung) && (
          <MessageStrip hideCloseButton design={alteFirmierung ? 'Negative' : 'Critical'}>
            {hinweisFirmierung || rechnungen.filter((d) => d.pruefung?.ergebnis === 'alt').map((d) => `„${d.datei}“: ${d.pruefung?.text ?? ''}`).join(' ')}
          </MessageStrip>
        )}
        {alteFirmierung && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center' }}>
            {edit && (
              <Button design={v.reklamation_am ? 'Transparent' : 'Emphasized'} icon="email" disabled={busy} onClick={reklamieren}
                      tooltip="Bitte um Rechnungskorrektur an den Absender – als Entwurf im Postfach (Ordner „Entwürfe“), mit der Rechnung im Anhang. Gesendet wird von Hand.">
                {v.reklamation_am ? 'Reklamation erneut als Entwurf' : 'Reklamation als Entwurf'}
              </Button>
            )}
            {v.reklamation_am && <Text className="portal-small portal-muted">Reklamations-Entwurf angelegt am {dat(v.reklamation_am)}{v.reklamation_von ? ` von ${v.reklamation_von}` : ''}.</Text>}
          </div>
        )}
        {offen && v.vorgemerkt && (
          <MessageStrip hideCloseButton design="Positive">
            Vorgemerkt für Auftrag {v.auftragsnr}{kunde(v.auftragsnr) ? ` – ${kunde(v.auftragsnr)}` : ''}{v.vorgemerkt_von ? ` (${v.vorgemerkt_von})` : ''} – abgelegt wird mit der gesammelten Übergabe im Reiter „Posteingang“.
          </MessageStrip>
        )}

        {/* Zuordnung mit Trefferwert und Begründung */}
        <div style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: 'var(--portal-radius, 0.75rem)', padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center' }}>
            <Text style={{ fontWeight: 'bold' }}>
              {v.auftragsnr && v.status === 'abgelegt' ? `Abgelegt am Auftrag ${v.auftragsnr}${kunde(v.auftragsnr) ? ` – ${kunde(v.auftragsnr)}` : ''}`
                : v.auftragsnr ? `Vorschlag: Auftrag ${v.auftragsnr}${kunde(v.auftragsnr) ? ` – ${kunde(v.auftragsnr)}` : ''}`
                : kandidaten.length > 1 ? `Zuordnung nicht eindeutig: ${kandidaten.length} Kandidaten`
                  : kandidaten.length === 1 ? `Kandidat: Auftrag ${kandidaten[0].auftragsnr}${kunde(kandidaten[0].auftragsnr) ? ` – ${kunde(kandidaten[0].auftragsnr)}` : ''}`
                    : 'Kein passender Auftrag gefunden'}
            </Text>
            <ObjectStatus state={zuordnungState} inverted={zuordnungState !== 'None'}>Trefferwert {punkte} / Schwelle {schwelle}</ObjectStatus>
          </div>
          {v.status === 'abgelegt' && (
            automatischAbgelegt(v)
              ? <MessageStrip hideCloseButton design="Information">Automatisch abgelegt (vor der Umstellung auf Bestätigung) – bitte prüfen und bei Bedarf „Auftrag ändern“.</MessageStrip>
              : <Text className="portal-muted portal-small">Ablage bestätigt{v.abgelegt_von ? ` von ${v.abgelegt_von}` : ''}{v.abgeschlossen_am ? ` am ${dat(v.abgeschlossen_am)}` : ''}.</Text>
          )}
          {v.status === 'abgelegt' && v.auftragsnr && edit && darfAblegen && (
            aendern ? (
              <div className="portal-m-einspaltig" style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 22rem) max-content max-content', gap: '0.5rem 0.75rem', alignItems: 'center' }}>
                <Label required>Neuer Auftrag</Label>
                <AuftragWahl wert={nrNeu} onChange={setNrNeu} auftraege={auftraege} disabled={busy} />
                <Button design="Emphasized" icon="accept" disabled={busy || !nrNeuGueltig} onClick={() => setAendernFrage(true)}
                        tooltip={!nrNeu ? 'Bitte einen Auftrag wählen' : nrNeu === v.auftragsnr ? 'Das ist der bisherige Auftrag' : !nrNeuGueltig ? `Auftrag ${nrNeu} gibt es nicht` : undefined}>Übernehmen</Button>
                <Button design="Transparent" disabled={busy} onClick={() => setAendern(false)}>Abbrechen</Button>
              </div>
            ) : (
              <div><Button design="Transparent" icon="edit" disabled={busy} onClick={() => { setNrNeu(''); setAendern(true); }}>Auftrag ändern</Button></div>
            )
          )}
          {begruendung.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: '1.25rem' }}>
              {begruendung.map((b, i) => <li key={i}><Text className="portal-small">{b.grund} <span className="portal-muted">(+{b.punkte})</span></Text></li>)}
            </ul>
          )}
          {kandidaten.length > 0 && !(kandidaten.length === 1 && kandidaten[0].auftragsnr === v.auftragsnr) && (
            <Kandidaten kandidaten={kandidaten} gewaehlt={nr} kunde={kunde} waehlbar={offen && darfAblegen} onWaehlen={setNr} />
          )}
          {offen && darfAblegen && (
            <div style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 22rem)', gap: '0.5rem 0.75rem', alignItems: 'center' }}>
              <Label required>Auftrag</Label>
              <AuftragWahl wert={nr} onChange={setNr} auftraege={auftraege} disabled={busy} />
            </div>
          )}
          {offen && edit && !darfAblegen && <Text className="portal-muted portal-small">Zum Ablegen fehlt das Recht, Aufträge anzuzeigen.</Text>}
        </div>

        {v.text && (
          <div>
            <Link onClick={() => setTextOffen(!textOffen)}>{textOffen ? 'Text der E-Mail ausblenden' : 'Text der E-Mail anzeigen'}</Link>
            {textOffen && <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'inherit', margin: '0.5rem 0 0', maxHeight: '24rem', overflow: 'auto' }}>{v.text}</pre>}
          </div>
        )}

        {!offen && v.auftragsnr && wartend.length > 0 && (
          <MessageStrip hideCloseButton design="Critical">
            {wartend.length} {wartend.length === 1 ? 'Datei wartet' : 'Dateien warten'} auf die Übertragung in den Ablageordner von Auftrag {v.auftragsnr}
            {!darfUebertragen && (ordnerMoeglich ? ' – dazu fehlt das Recht „Aufträge ändern“.' : ' – dieser Browser kann keinen Ablageordner beschreiben (Edge oder Chrome verwenden).')}
          </MessageStrip>
        )}
        {!offen && v.auftragsnr && darfUebertragen && v.dokumente.some((d) => ['wartet', 'uebernommen', 'abgelegt'].includes(d.status)) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'flex-end' }}>
            {wartend.length > 0 && (
              <Button design="Emphasized" icon="open-folder" disabled={busy} onClick={() => uebertragen(v.auftragsnr!, wartend.map((d) => d.id))}
                      tooltip={`In <Ablageordner>/…/${v.auftragsnr}/Eingang speichern`}>
                In Auftragsordner übertragen
              </Button>
            )}
            <Button design={wartend.length ? 'Transparent' : 'Emphasized'} icon="save" disabled={busy}
                    onClick={() => uebertragen(v.auftragsnr!, v.dokumente.map((d) => d.id), false, true)}
                    tooltip={`Alle Dateien dieser E-Mail noch einmal in <Ablageordner>/…/${v.auftragsnr}/Eingang speichern – der Ordner wird bei Bedarf angelegt`}>
              Erneut ablegen
            </Button>
          </div>
        )}
        {edit && offen && darfAblegen && !sammel && rest.length > 0 && auswahl.size > 0 && (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <CheckBox checked={restLoeschen} onChange={(e) => setRestLoeschen(e.target.checked)} disabled={busy} wrappingType="Normal"
                      text={`E-Mail danach löschen – ${rest.length === 1 ? `„${rest[0].art === 'mail' ? 'E-Mail als PDF' : rest[0].datei}“ wird` : `${rest.length} nicht gewählte Dateien werden`} verworfen`}
                      title="Ohne Haken bleibt die E-Mail mit den nicht gewählten Dateien in der Prüfliste. Die E-Mail in Outlook bleibt in jedem Fall erhalten." />
          </div>
        )}
        {edit && offen && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'flex-end' }}>
            <Button design="Transparent" icon="decline" disabled={busy} onClick={() => setFrage(true)}>Ignorieren</Button>
            <Button design="Transparent" icon="synchronize" disabled={busy} tooltip="Zuordnung neu berechnen (z. B. nachdem der Auftrag angelegt wurde)" onClick={neuBewerten}>Neu bewerten</Button>
            {v.vorgemerkt && <Button design="Transparent" icon="undo" disabled={busy} onClick={vormerkungAufheben}>Vormerkung aufheben</Button>}
            {darfAblegen && sammel && (
              <Button design="Emphasized" icon="flag" disabled={busy || !nrGueltig || !auswahl.size} onClick={vormerken}
                      tooltip={!nr ? 'Bitte einen Auftrag wählen' : !nrGueltig ? `Auftrag ${nr} gibt es nicht` : !auswahl.size ? 'Bitte mindestens eine Datei auswählen' : 'Auftrag und Dateien festhalten – abgelegt wird mit der gesammelten Übergabe'}>
                {v.vorgemerkt ? 'Vormerkung ändern' : 'Vormerken'}
              </Button>
            )}
            {darfAblegen && !sammel && (
              <Button design="Emphasized" icon="accept" disabled={busy || !nrGueltig || !auswahl.size} onClick={ablegen}
                      tooltip={!nr ? 'Bitte einen Auftrag wählen' : !nrGueltig ? `Auftrag ${nr} gibt es nicht` : !auswahl.size ? 'Bitte mindestens eine Datei auswählen' : undefined}>
                {ablageText}
              </Button>
            )}
          </div>
        )}
      </div>
      </div>
      <ConfirmDialog open={frage} title="E-Mail ignorieren" confirmText="Ignorieren" danger
                     text="Die E-Mail und ihre Anhänge werden nicht abgelegt; die Inhalte werden im Portal gelöscht. Die E-Mail selbst bleibt im Outlook-Postfach."
                     onCancel={() => setFrage(false)} onConfirm={() => { setFrage(false); ignorieren(); }} />
      <ConfirmDialog open={aendernFrage} title="Auftrag ändern" confirmText="Auftrag ändern"
                     text={`Die E-Mail und ihre Dateien hängen dann am Auftrag ${nrNeu} statt ${v.auftragsnr ?? ''}. Dateien im Ablageordner werden aus „${v.auftragsnr ?? ''}/${UNTERORDNER_EINGANG}“ entfernt und in „${nrNeu}/${UNTERORDNER_EINGANG}“ abgelegt; Paperless-Dokumente werden am neuen Auftrag verknüpft.`}
                     onCancel={() => setAendernFrage(false)} onConfirm={() => { setAendernFrage(false); auftragAendern(); }} />
      {pdf && <PdfDialog url={dateiUrl(pdf.id)} title={pdf.datei} filename={pdf.datei || 'dokument.pdf'} onClose={() => setPdf(null)} />}
      {teilen && <AufteilenDialog id={teilen.id} datei={teilen.datei} onClose={() => setTeilen(null)}
                                  onFertig={(t) => { setTeilen(null); toast(t, 6000); onGeaendert(v!.id); void laden(); }} />}
    </Section>
  );
}

function Kandidaten({ kandidaten, gewaehlt, kunde, waehlbar, onWaehlen }: {
  kandidaten: Kandidat[]; gewaehlt: string; kunde: (nr: string) => string | null; waehlbar: boolean; onWaehlen: (nr: string) => void;
}) {
  return (
    <div className="portal-ad">
      {kandidaten.map((k) => (
        <div key={k.auftragsnr} className="portal-ad__zeile">
          <Icon name={k.auftragsnr === gewaehlt ? 'accept' : 'shipping-status'} />
          <div style={{ minWidth: 0 }}>
            <Text><b>{k.auftragsnr}</b>{kunde(k.auftragsnr) ? ` – ${kunde(k.auftragsnr)}` : ''}</Text>
            <div className="portal-muted portal-small">
              {[k.datum ? dat(k.datum) : '', k.punkte != null ? `${k.punkte} Punkte` : ''].filter(Boolean).join(' · ')}
            </div>
            {/* je Grund eine Zeile – mit Herkunft (Betreff, Mailtext, Dateiname, PDF mit Textausschnitt) */}
            {(k.begruendung ?? []).map((b, i) => (
              <div key={i} className="portal-small" style={{ overflowWrap: 'anywhere' }}>{b.grund} <span className="portal-muted">(+{b.punkte})</span></div>
            ))}
          </div>
          {waehlbar && (k.auftragsnr === gewaehlt
            ? <Text className="portal-small">gewählt</Text>
            : <Button design="Transparent" onClick={() => onWaehlen(k.auftragsnr)}>Wählen</Button>)}
        </div>
      ))}
    </div>
  );
}

function DokumentKarte({ d, waehlbar, gewaehlt, onWahl, vorschau, herunterladen, beleg, gesperrt, aufteilen, zuruecknehmen }: {
  d: EingangDokument; waehlbar: boolean; gewaehlt: boolean; onWahl: (an: boolean) => void; vorschau: (() => void) | null; herunterladen: (() => void) | null;
  /** „Auftrag daraus anlegen“ (Auftrag aus Beleg) – null = nicht angeboten */ beleg: (() => void) | null; gesperrt: boolean;
  /** „Aufteilen…“ (Rechnung / Ablieferbelege / Transportauftrag) bzw. die Aufteilung zurücknehmen – null = nicht angeboten */
  aufteilen: (() => void) | null; zuruecknehmen: (() => void) | null;
}) {
  const [mehr, setMehr] = useState(false);
  const ocr = (d.ocr_auszug ?? '').trim();
  const name = d.art === 'mail' ? `E-Mail als PDF (${d.datei})` : d.datei;
  // Inhalt liegt im Portal (Server: inhalt is not null) – zugeordnete standardmäßig dauerhaft; ignorierte nie
  const vorhanden = d.vorhanden ?? (!['ignoriert', 'uebernommen', 'dublette'].includes(d.status) && !(d.status === 'abgelegt' && d.ziel === 'paperless'));
  // nicht (mehr) im Portal, aber in Paperless: der Server lädt die Datei von dort
  const ausPaperless = !vorhanden && inPaperless(d);
  return (
    <div style={{
      border: `1px solid ${gewaehlt ? 'var(--sapSelectedColor)' : 'var(--sapList_BorderColor)'}`, borderRadius: 'var(--portal-radius, 0.75rem)',
      padding: '0.5rem 0.75rem', display: 'flex', flexDirection: 'column', gap: '0.25rem', minWidth: 0,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', minWidth: 0 }}>
        {waehlbar
          ? <CheckBox checked={gewaehlt} onChange={(e) => onWahl(e.target.checked)} accessibleName={`${name} ablegen`} />
          : <Icon name={istPdf(d) ? 'pdf-attachment' : 'document'} style={{ margin: '0 0.5rem' }} />}
        <Text style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={name}>{name}</Text>
      </div>
      <Text className="portal-muted portal-small">
        {groesse(d.groesse)} · {d.rolle === 'original' ? (vorhanden ? 'bleibt im Portal, wird nicht abgelegt' : 'Original im Portal gelöscht – seine Teile sind abgelegt bzw. ignoriert') : STATUS_TEXT[d.status] ?? d.status}{d.ziel ? ` · Ziel ${d.ziel === 'lokal' ? 'Ablageordner' : d.ziel === 'paperless' ? 'Paperless' : d.ziel}` : ''}
      </Text>
      {d.rolle && (
        <div><ObjectStatus state={d.rolle === 'rechnung' ? 'Information' : 'None'} inverted={d.rolle === 'rechnung'}>{ROLLE_TEXT[d.rolle] ?? d.rolle}</ObjectStatus></div>
      )}
      {d.rolle === 'original' && d.hinweis && <Text className="portal-small" style={{ overflowWrap: 'anywhere' }}>{d.hinweis}</Text>}
      {d.rolle !== 'original' && d.hinweis && /Aufteil|aufgeteilt|E-Rechnung/.test(d.hinweis) && (
        <Text className="portal-small" style={{ color: 'var(--sapCriticalTextColor)', overflowWrap: 'anywhere' }}>{d.hinweis}</Text>
      )}
      {d.rolle !== 'original' && d.pruefung && (
        <Text className="portal-small" style={{ overflowWrap: 'anywhere', color: d.pruefung.ergebnis === 'alt' ? 'var(--sapNegativeTextColor)' : d.pruefung.ergebnis === 'unklar' ? 'var(--sapCriticalTextColor)' : 'var(--sapPositiveTextColor)' }}>
          {d.pruefung.text}
        </Text>
      )}
      {(aufteilen || zuruecknehmen) && (
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          {aufteilen && <Link onClick={gesperrt ? undefined : aufteilen}>{d.rolle === 'original' ? 'Aufteilung ändern…' : 'Aufteilen…'}</Link>}
          {zuruecknehmen && <Link onClick={gesperrt ? undefined : zuruecknehmen}>Aufteilung zurücknehmen</Link>}
        </div>
      )}
      {ocr && (
        <Text className="portal-small" style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          <span className="portal-muted">OCR: </span>{mehr || ocr.length <= 160 ? ocr : `${ocr.slice(0, 160)} …`}
          {ocr.length > 160 && <> <Link onClick={() => setMehr(!mehr)}>{mehr ? 'weniger' : 'mehr'}</Link></>}
        </Text>
      )}
      {(vorhanden || ausPaperless) && (vorschau || herunterladen) && (
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
          {vorschau && <Link onClick={vorschau}>Vorschau</Link>}
          {herunterladen && <Link onClick={herunterladen}>Herunterladen</Link>}
          {ausPaperless && <Text className="portal-muted portal-small">aus Paperless (Dokument {d.paperless_id})</Text>}
        </div>
      )}
      {beleg && (
        <div>
          <Button design="Transparent" icon="add-document" disabled={gesperrt} onClick={beleg}
                  tooltip="Beleg lesen und einen neuen Frachtauftrag vorbefüllt öffnen – die E-Mail wird erst nach dem Speichern des Auftrags zugeordnet">
            Auftrag daraus anlegen
          </Button>
        </div>
      )}
      {!vorhanden && !ausPaperless && d.status !== 'ignoriert' && (
        <Text className="portal-muted portal-small">Inhalt nicht mehr im Portal – in Outlook in den Posteingang verschieben und als ungelesen markieren, dann wird er neu eingelesen.</Text>
      )}
    </div>
  );
}
