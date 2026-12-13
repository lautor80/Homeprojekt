import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  BusyIndicator, Button, CheckBox, Dialog, Icon, Input, Link, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem, Text, TextArea,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { useAblageZiel } from '@core/ablage';
import { AblageSymbol, type AblageStand } from './AnlageAblage';
import { fehlerMelden } from '@core/fehler';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { DIALOG_BREITE, istKlein } from '@core/geraet';
import { toast } from '@core/toast';
import { dat, dateiLesen, groesse } from '../util';
import { FormatText } from './FormatText';
import { SchrittDialog, TerminAnzeige, VerantwortlichAnzeige } from './ThemaAufgaben';
import { SCHRITT_STATE, VS, zeitpunkt, type Anmerkung, type Schritt, type SchrittStatus, type ThemaAnlage } from './typen';
import './vorstand.css';

/**
 * Aufgaben-Ansicht (Issue 643): ein Checklistenschritt mit allem, was dazu gehört – Beschreibung, Thema, Verlauf mit Antworten,
 * Dateien, die übrigen Schritte des Themas und die Knöpfe zum Stand. Eine Komponente für alle Aufgabenlisten:
 *  - quelle „meine“ (Mein Bereich → Meine Aufgaben): nur eigene Aufgaben; Helfer sehen alles zum Thema außer internen Anmerkungen
 *  - quelle „vorstand“ (Vorstandssitzungen → Aufgaben, Thema, Sitzung): alle Aufgaben, mit Pflege (ändern, Link, WhatsApp, E-Mail)
 * Am Rechner steht sie neben der Liste (AufgabePanel in MasterDetail), auf dem Handy und aus Dialogen heraus als AufgabeDialog.
 */
export type AufgabeQuelle = 'meine' | 'vorstand';

interface Detail {
  schritt_id: number;
  /** darf der Leser die Schritte des Themas verwalten (Einreicher oder Pflege, Thema nicht abgeschlossen) */
  pflege: boolean;
  thema: {
    id: number; titel: string; beschreibung: string | null; helfer_info: string | null; von: string; bis: string;
    stand: string; stand_text: string; einreicher: string; anlagen: ThemaAnlage[];
  };
  schritte: Schritt[];
  anmerkungen: Anmerkung[];
  /** bisher gelesen bis – neuere Anmerkungen anderer sind „neu“ */
  neu_seit: string;
}

interface Props {
  schrittId: number;
  quelle: AufgabeQuelle;
  /** anderen Schritt zeigen (übrige Schritte des Themas, Blättern) */
  onWechsel: (id: number) => void;
  /** nach jeder Änderung: Liste neu laden */
  onGeaendert: () => void;
  /** Vorstand: ganzes Thema öffnen (Thema-Dialog) */
  onThema?: (id: number) => void;
  /** Knöpfe oben rechts (Blättern, Schließen) */
  kopfRechts?: ReactNode;
}

const zu = (s: { status: SchrittStatus }) => s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT';

export function AufgabeDetail({ schrittId, quelle, onWechsel, onGeaendert, onThema, kopfRechts }: Props) {
  const [d, setD] = useState<Detail | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [geteilt, setGeteilt] = useState(true);
  const [system, setSystem] = useState(false);
  const [busy, setBusy] = useState(false);
  const [frage, setFrage] = useState<{ titel: string; text: string; danger?: boolean; tun: () => Promise<unknown> } | null>(null);
  const [aendern, setAendern] = useState(false);
  const [link, setLink] = useState<{ url: string; bezeichnung: string } | null>(null);
  const datei = useRef<HTMLInputElement>(null);
  const onGeaendertRef = useRef(onGeaendert);
  onGeaendertRef.current = onGeaendert;
  const basis = quelle === 'meine' ? `${VS}/meine/schritte/${schrittId}` : `${VS}/schritte/${schrittId}`;

  /** „neu seit“ vom ersten Laden je Aufgabe merken – späteres Laden (nach Antworten, im Entwicklungsmodus doppelt) setzt „gelesen“ schon neu */
  const neuSeit = useRef(new Map<number, string>());
  const laden = useCallback(async () => {
    try {
      const x = await api.get<Detail>(`${basis}/detail`);
      const erstes = !neuSeit.current.has(x.schritt_id);
      if (erstes) neuSeit.current.set(x.schritt_id, x.neu_seit);
      setD({ ...x, neu_seit: neuSeit.current.get(x.schritt_id)! });
      // angesehen: ab jetzt nichts mehr „neu“ – war etwas neu, zeigt die Liste es danach als gelesen
      if (erstes) {
        const warNeu = (x.schritte.find((y) => y.id === x.schritt_id)?.neu ?? 0) > 0;
        api.post(`${basis}/gelesen`).then(() => { if (warNeu) onGeaendertRef.current(); }).catch(fehlerMelden('Gelesen-Markierungen'));
      }
    } catch (e) { setFehler((e as Error).message); }
  }, [basis]);
  useEffect(() => { setD(null); setFehler(null); setText(''); setLink(null); laden(); }, [laden]);

  const s = d?.schritte.find((x) => x.id === schrittId) ?? null;
  const offen = !!s && !zu(s);

  async function tun(fn: () => Promise<unknown>) {
    setBusy(true); setFehler(null);
    try {
      const r = await fn();
      const t = (r as { text?: string } | null)?.text;
      if (t) toast(t);
      await laden();
      onGeaendert();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const status = (st: SchrittStatus) => tun(() => api.post(quelle === 'meine' ? `${basis}/status` : `${VS}/schritte/${schrittId}/status`, { status: st }));
  const antworten = () => tun(async () => {
    const r = quelle === 'meine'
      ? await api.post(`${basis}/anmerkungen`, { text })
      : await api.post(`${VS}/themen/${d!.thema.id}/anmerkungen`, { text, sichtbarkeit: geteilt ? 'GETEILT' : 'INTERN', schritt_id: schrittId });
    setText('');
    return r;
  });
  async function hochladen(files: File[]) {
    if (!files.length || !d) return '';
    const dateien = await Promise.all(files.map(async (f) => ({ name: f.name, data: await dateiLesen(f) })));
    const r = quelle === 'meine'
      ? await api.post<{ text: string }>(`${basis}/anlagen`, { dateien })
      : await api.post<{ text: string }>(`${VS}/themen/${d.thema.id}/anlagen`, { dateien, schritt_id: schrittId });
    await laden(); onGeaendert();
    return r.text;
  }
  /** Link (Web-Adresse) zur Aufgabe – steht wie eine Datei bei der Aufgabe und im Thema */
  const linkDazu = () => tun(async () => {
    const body = { url: link!.url, bezeichnung: link!.bezeichnung.trim() || null };
    const r = quelle === 'meine'
      ? await api.post(`${basis}/links`, body)
      : await api.post(`${VS}/themen/${d!.thema.id}/links`, { ...body, schritt_id: schrittId });
    setLink(null);
    return r;
  });
  // Dateien hineinziehen oder mit Strg+V einfügen – solange die Aufgabe offen ist (Helfer) bzw. gepflegt werden darf
  const hochladenErlaubt = !!d && !!s && offen && (quelle === 'meine' || d.thema.stand !== 'ABGESCHLOSSEN');
  useAblageZiel(hochladenErlaubt ? { titel: `Aufgabe „${s!.titel}“`, annehmen: hochladen } : null);

  const anlageUrl = (a: { id: number; url: string | null }) => a.url ?? (quelle === 'meine' ? `${basis}/anlagen/${a.id}` : `${VS}/themen/${d!.thema.id}/anlagen/${a.id}`);
  const kopieren = async (l: string) => { try { await navigator.clipboard.writeText(l); toast('Link kopiert.'); } catch { window.prompt('Link kopieren:', l); } };

  if (fehler && !d) return <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>;
  if (!d || !s) return <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;

  const verlauf = d.anmerkungen.filter((a) => a.schritt_id === schrittId && (system || a.art !== 'SYSTEM'));
  const systemAnzahl = d.anmerkungen.filter((a) => a.schritt_id === schrittId && a.art === 'SYSTEM').length;
  const allgemein = d.anmerkungen.filter((a) => a.schritt_id === null && a.art !== 'SYSTEM');
  const istNeu = (a: Anmerkung) => a.erstellt_am > d.neu_seit && !a.eigene && a.art !== 'SYSTEM';
  const eigeneDateien = d.thema.anlagen.filter((a) => a.schritt_id === schrittId);
  const themaDateien = d.thema.anlagen.filter((a) => a.schritt_id !== schrittId);
  const pflege = quelle === 'vorstand' && d.pflege;
  const erledigt = d.schritte.filter((x) => x.status === 'ERLEDIGT').length;
  const gesamt = d.schritte.filter((x) => x.status !== 'ENTFAELLT').length;
  // Helfer öffnen nur eigene Aufgaben – dieselbe Person wie die gezeigte
  const oeffenbar = (x: Schritt) => x.id !== schrittId && (quelle === 'vorstand' || (!!s.adrnr && x.adrnr === s.adrnr));

  return (
    <div className="portal-vs__aufg">
      <header className="portal-vs__aufg-kopf">
        <div className="portal-vs__aufg-titel">
          <span className="portal-muted portal-vs__klein">
            Aufgabe aus Thema{' '}
            {onThema ? <Link onClick={() => onThema(d.thema.id)}>{d.thema.titel}</Link> : <b>{d.thema.titel}</b>}
          </span>
          <h2>{s.titel}</h2>
          <span className="portal-vs__aufg-chips">
            <ObjectStatus state={SCHRITT_STATE[s.status]} inverted>{s.status_text}</ObjectStatus>
            <TerminAnzeige s={s} />
            <VerantwortlichAnzeige s={s} />
            {s.beschluss && <span className="portal-muted">Beschluss {s.beschluss}</span>}
          </span>
        </div>
        {kopfRechts && <span className="portal-vs__aufg-nav">{kopfRechts}</span>}
      </header>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}

      <div className="portal-vs__aufg-knoepfe">
        {offen && s.status === 'OFFEN' && <Button icon="process" disabled={busy} onClick={() => status('IN_ARBEIT')}>In Arbeit</Button>}
        {offen && <Button design="Emphasized" icon="accept" disabled={busy}
                          onClick={() => setFrage({ titel: 'Aufgabe erledigt', text: `„${s.titel}“ als erledigt melden?${quelle === 'meine' && s.betreuer ? ` ${s.betreuer} bekommt eine Nachricht.` : ''}`, tun: () => status('ERLEDIGT') })}>Erledigt</Button>}
        {!offen && <Text className="portal-muted">{s.status_text}{s.erledigt_am ? ` am ${dat(s.erledigt_am.slice(0, 10))}` : ''}{s.erledigt_von ? ` (${s.erledigt_von})` : ''}</Text>}
        {pflege && !offen && <Button design="Transparent" icon="undo" disabled={busy} onClick={() => status('OFFEN')}>Wieder öffnen</Button>}
        <span style={{ flex: 1 }} />
        {pflege && offen && <Button design="Transparent" icon="edit" tooltip="Titel, Verantwortlichen, Termin oder Beschreibung ändern" onClick={() => setAendern(true)}>Ändern</Button>}
        {pflege && s.link && <Button design="Transparent" icon="copy" tooltip="persönlichen Link kopieren" onClick={() => kopieren(s.link!)} />}
        {pflege && s.whatsapp && offen && <Button design="Transparent" icon="discussion" tooltip="per WhatsApp senden (öffnet WhatsApp mit Text und Link)" onClick={() => window.open(s.whatsapp!, '_blank', 'noopener')} />}
        {pflege && s.adrnr && offen && (
          <Button design="Transparent" icon="email" disabled={busy || !s.email}
                  tooltip={s.email ? `per E-Mail benachrichtigen${s.benachrichtigt_am ? ' (erneut)' : ''}` : 'keine E-Mail-Adresse hinterlegt'}
                  onClick={() => tun(() => api.post(`${VS}/schritte/${schrittId}/benachrichtigen`))} />
        )}
        {pflege && offen && <Button design="Transparent" icon="cancel" tooltip="entfällt" disabled={busy}
                                    onClick={() => setFrage({ titel: 'Schritt entfällt', text: `„${s.titel}“ auf „entfällt“ setzen? Der Link des Verantwortlichen erlaubt danach nur noch das Ansehen.`, tun: () => status('ENTFAELLT') })} />}
      </div>

      <div className="portal-vs__aufg-raster">
        <div className="portal-vs__aufg-haupt">
          <section>
            <h3 className="portal-vs__aufg-h">Was ist zu tun</h3>
            {s.beschreibung ? <div className="portal-vs__umbruch">{s.beschreibung}</div> : <Text className="portal-muted">Keine Beschreibung.</Text>}
          </section>

          <details className="portal-vs__aufg-thema" open={!istKlein()}>
            <summary>Zum Thema „{d.thema.titel}“ · {d.thema.stand_text} · {dat(d.thema.von)} bis {dat(d.thema.bis)}</summary>
            {d.thema.helfer_info && <div className="portal-vs__umbruch"><b>Kurzinfo:</b> {d.thema.helfer_info}</div>}
            {d.thema.beschreibung ? <FormatText text={d.thema.beschreibung} className="portal-vs__umbruch" /> : !d.thema.helfer_info && <Text className="portal-muted">Keine Beschreibung.</Text>}
            <span className="portal-muted portal-vs__klein">Eingereicht von {d.thema.einreicher}</span>
            {allgemein.length > 0 && (
              <details className="portal-vs__klein">
                <summary>Anmerkungen zum Thema allgemein ({allgemein.length})</summary>
                <Verlauf l={allgemein} istNeu={istNeu} />
              </details>
            )}
            {onThema && <Link onClick={() => onThema(d.thema.id)}>Ganzes Thema öffnen</Link>}
          </details>

          <section>
            <div className="portal-vs__anm-kopf">
              <h3 className="portal-vs__aufg-h">Verlauf</h3>
              {verlauf.some(istNeu) && <ObjectStatus state="Critical">{verlauf.filter(istNeu).length} neu</ObjectStatus>}
              <span style={{ flex: 1 }} />
              {systemAnzahl > 0 && <CheckBox text={`Systemeinträge (${systemAnzahl})`} checked={system} onChange={(e) => setSystem(e.target.checked)} />}
            </div>
            {verlauf.length ? <Verlauf l={verlauf} istNeu={istNeu} /> : <Text className="portal-muted">Noch keine Antworten.</Text>}
          </section>

          {(offen || quelle === 'vorstand') && (
            <div className="portal-vs__anm-neu">
              <TextArea rows={2} growing growingMaxRows={8} value={text} maxlength={10000} accessibleName="Antwort" placeholder="Antworten …" onInput={(e) => setText(e.target.value)} />
              <div className="portal-vs__anm-zeile">
                {quelle === 'vorstand' && (
                  <SegmentedButton accessibleName="Sichtbarkeit" onSelectionChange={(e) => setGeteilt((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.s === 'G')}>
                    <SegmentedButtonItem data-s="G" icon="group" selected={geteilt}>für Helfer sichtbar</SegmentedButtonItem>
                    <SegmentedButtonItem data-s="I" icon="locked" selected={!geteilt}>intern</SegmentedButtonItem>
                  </SegmentedButton>
                )}
                <span style={{ flex: 1 }} />
                <Button design="Emphasized" icon="paper-plane" disabled={!text.trim() || busy} onClick={antworten}>Antworten</Button>
              </div>
              <Text className="portal-muted portal-vs__klein">
                {quelle === 'meine' ? 'Sieht der Vorstand und wer sonst an diesem Thema mitarbeitet. ' : geteilt ? 'Sehen Vorstand und Helfer des Themas. ' : 'Sieht nur der Vorstand. '}
                Antworten lassen sich nicht ändern oder löschen.
              </Text>
            </div>
          )}
        </div>

        {/* Dateien und Links: eigene Spalte – am breiten Bildschirm die dritte, sonst oben in der Seitenspalte (wie im Thema) */}
        <aside className="portal-vs__aufg-seite portal-vs__aufg-anlagen">
          <section>
            <h3 className="portal-vs__aufg-h">Dateien und Links zur Aufgabe ({eigeneDateien.length})</h3>
            <Dateien l={eigeneDateien} url={anlageUrl} />
            {hochladenErlaubt && (<>
              <div className="portal-vs__aufg-ablage">
                Dateien hierher ziehen, mit Strg+V einfügen oder <Link onClick={() => datei.current?.click()}>auswählen</Link>
                {' · '}<Link onClick={() => setLink({ url: '', bezeichnung: '' })}>Link hinzufügen</Link>
              </div>
              {link && (
                <div className="portal-vs__aufg-link">
                  <Input placeholder="https://…" value={link.url} accessibleName="Adresse (URL)" onInput={(e) => setLink({ ...link, url: e.target.value })}
                         onKeyDown={(e) => { if (e.key === 'Enter' && link.url.trim() && !busy) linkDazu(); }} />
                  <Input placeholder="Bezeichnung (optional)" value={link.bezeichnung} accessibleName="Bezeichnung" onInput={(e) => setLink({ ...link, bezeichnung: e.target.value })}
                         onKeyDown={(e) => { if (e.key === 'Enter' && link.url.trim() && !busy) linkDazu(); }} />
                  <span className="portal-vs__aufg-link-knoepfe">
                    <Button design="Emphasized" icon="add" disabled={!link.url.trim() || busy} onClick={linkDazu}>Hinzufügen</Button>
                    <Button design="Transparent" icon="decline" tooltip="abbrechen" onClick={() => setLink(null)} />
                  </span>
                </div>
              )}
              <input ref={datei} type="file" multiple hidden onChange={(e) => {
                const l = [...(e.target.files ?? [])]; e.target.value = '';
                hochladen(l).then((t) => t && toast(t)).catch((x) => setFehler((x as Error).message));
              }} />
            </>)}
          </section>
          {themaDateien.length > 0 && (
            <section>
              <h3 className="portal-vs__aufg-h">Dateien und Links zum Thema ({themaDateien.length})</h3>
              <Dateien l={themaDateien} url={anlageUrl} />
            </section>
          )}
        </aside>

        <aside className="portal-vs__aufg-seite">
          <section>
            <h3 className="portal-vs__aufg-h">Details</h3>
            <dl className="portal-vs__aufg-kv">
              <dt>Termin</dt><dd>{s.faellig ? dat(s.faellig) : 'ohne Termin'}</dd>
              {s.betreuer && <><dt>Ansprechpartner</dt><dd>{s.betreuer}</dd></>}
              {s.sitzung && <><dt>Aus Sitzung</dt><dd>{s.sitzung.nr}{s.beschluss ? `, Beschluss ${s.beschluss}` : ''}</dd></>}
              {pflege && s.benachrichtigt_am && <><dt>Benachrichtigt</dt><dd>{zeitpunkt(s.benachrichtigt_am)}</dd></>}
              {pflege && s.link_bis && <><dt>Persönlicher Link</dt><dd>{s.link ? `gültig bis ${dat(s.link_bis)}` : 'abgelaufen'}</dd></>}
            </dl>
          </section>
          {d.schritte.length > 1 && (
            <section>
              <h3 className="portal-vs__aufg-h">Schritte im Thema · {erledigt}/{gesamt} erledigt</h3>
              <ul className="portal-vs__aufg-schritte">
                {d.schritte.map((x) => (
                  <li key={x.id} className={`${x.id === schrittId ? 'portal-vs__aufg-schritt--ich' : ''}${zu(x) ? ' portal-vs__schritt--zu' : ''}`}>
                    <ObjectStatus state={SCHRITT_STATE[x.status]}>{x.status_text}</ObjectStatus>
                    <span className="portal-vs__zelle2">
                      {oeffenbar(x) ? <Link onClick={() => onWechsel(x.id)}>{x.titel}</Link> : <span>{x.titel}</span>}
                      <span className="portal-muted portal-vs__klein">{x.verantwortlich}{x.faellig ? ` · bis ${dat(x.faellig)}` : ''}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>

      <ConfirmDialog open={!!frage} title={frage?.titel ?? ''} text={frage?.text ?? ''} danger={frage?.danger} confirmText="OK"
                     onCancel={() => setFrage(null)} onConfirm={async () => { const x = frage; setFrage(null); await x?.tun(); }} />
      {aendern && <SchrittDialog ziel={{ thema: d.thema.id }} schritt={s} onClose={() => setAendern(false)} onFertig={() => { setAendern(false); laden(); onGeaendert(); }} />}
    </div>
  );
}

function Verlauf({ l, istNeu }: { l: Anmerkung[]; istNeu: (a: Anmerkung) => boolean }) {
  return (
    <div className="portal-vs__anm">
      {l.map((a) => (
        <article key={a.id} className={`portal-vs__anm-eintrag portal-vs__anm-eintrag--${a.art.toLowerCase()}${a.zurueckgenommen ? ' portal-vs__anm-eintrag--zurueck' : ''}${istNeu(a) ? ' portal-vs__anm-eintrag--neu' : ''}`}>
          <header>
            <b>{a.erstellt_von}</b>
            <span className="portal-muted">{zeitpunkt(a.erstellt_am)}</span>
            {a.sichtbarkeit === 'INTERN' && <Icon name="locked" className="portal-vs__anm-icon" accessibleName="intern" title="intern – nur Vorstand" />}
            {a.weg === 'LINK' && <ObjectStatus state="Information">per Link</ObjectStatus>}
            {a.zurueckgenommen && <ObjectStatus state="Critical">zurückgenommen</ObjectStatus>}
            {istNeu(a) && <ObjectStatus state="Critical">neu</ObjectStatus>}
          </header>
          <div className="portal-vs__anm-text">{a.text}</div>
        </article>
      ))}
    </div>
  );
}

function Dateien({ l, url }: { l: ({ id: number; dateiname: string; groesse: number; erstellt_von: string | null } & AblageStand)[]; url: (a: { id: number; url: string | null }) => string }) {
  if (!l.length) return <Text className="portal-muted">keine</Text>;
  return (
    <div className="portal-vs__aufg-dateien">
      {l.map((a) => (
        <Link key={a.id} href={url(a)} target="_blank" className="portal-vs__thema-anlage">
          <Icon name={a.url ? 'chain-link' : 'attachment'} /> {a.dateiname}
          <span className="portal-muted" style={{ marginLeft: '0.4rem' }}>{[a.url ? '' : groesse(a.groesse), a.erstellt_von ?? ''].filter(Boolean).join(' · ')}</span>
          <AblageSymbol a={a} />
        </Link>
      ))}
    </div>
  );
}

/** Blättern durch die Liste, aus der die Aufgabe geöffnet wurde, und Schließen */
function Navigation({ ids, id, onWechsel, onClose }: { ids?: number[]; id: number; onWechsel: (id: number) => void; onClose: () => void }) {
  const i = ids ? ids.indexOf(id) : -1;
  return (<>
    {ids && i >= 0 && ids.length > 1 && (<>
      <Button design="Transparent" icon="navigation-up-arrow" tooltip="vorherige Aufgabe" disabled={i === 0} onClick={() => onWechsel(ids[i - 1])} />
      <span className="portal-muted portal-vs__klein">{i + 1} von {ids.length}</span>
      <Button design="Transparent" icon="navigation-down-arrow" tooltip="nächste Aufgabe" disabled={i === ids.length - 1} onClick={() => onWechsel(ids[i + 1])} />
    </>)}
    <Button design="Transparent" icon="decline" tooltip="schließen" onClick={onClose} />
  </>);
}

interface AnsichtProps {
  schrittId: number; quelle: AufgabeQuelle;
  /** Reihenfolge der Liste – zum Blättern */
  ids?: number[];
  onWechsel: (id: number) => void; onClose: () => void; onGeaendert: () => void; onThema?: (id: number) => void;
}

/** Am Rechner: rechts neben der Liste (in MasterDetail) */
export function AufgabePanel({ schrittId, quelle, ids, onWechsel, onClose, onGeaendert, onThema }: AnsichtProps) {
  return (
    <div className="portal-section portal-vs__aufg-panel">
      <AufgabeDetail schrittId={schrittId} quelle={quelle} onWechsel={onWechsel} onGeaendert={onGeaendert} onThema={onThema}
                     kopfRechts={<Navigation ids={ids} id={schrittId} onWechsel={onWechsel} onClose={onClose} />} />
    </div>
  );
}

/** Auf dem Handy und aus Dialogen (Thema, Sitzung) heraus: als Dialog */
export function AufgabeDialog({ schrittId, quelle, ids, onWechsel, onClose, onGeaendert, onThema }: AnsichtProps) {
  return (
    <Dialog open className="portal-vs__aufg-dialog" style={{ width: DIALOG_BREITE.XXL }} stretch={istKlein()} onClose={onClose} accessibleName="Aufgabe">
      <AufgabeDetail schrittId={schrittId} quelle={quelle} onWechsel={onWechsel} onGeaendert={onGeaendert} onThema={onThema}
                     kopfRechts={<Navigation ids={ids} id={schrittId} onWechsel={onWechsel} onClose={onClose} />} />
    </Dialog>
  );
}

/** Zähler für Listen: Antworten (davon neu) und Dateien */
export function AufgabeZaehler({ s }: { s: Pick<Schritt, 'antworten' | 'neu' | 'anlagen'> }) {
  return (
    <span className="portal-vs__aufg-zaehler">
      <span title="Antworten" className={s.neu ? 'portal-vs__aufg-neu' : undefined}><Icon name="comment" accessibleName="Antworten" /> {s.antworten ?? 0}{s.neu ? ` (${s.neu} neu)` : ''}</span>
      <span title="Dateien"><Icon name="attachment" accessibleName="Dateien" /> {s.anlagen.length}</span>
    </span>
  );
}
