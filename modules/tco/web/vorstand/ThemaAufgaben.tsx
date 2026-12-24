import { useEffect, useMemo, useState } from 'react';
import { ProjektFeld } from './ProjektFeld';
import { useNavigate } from 'react-router-dom';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Icon, Input, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text,
  TextArea,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import {
  SCHRITT_STATE, VS, zeitpunkt,
  type Anmerkung, type PersonWahl, type Pruefung, type Schritt, type SchrittStatus, type ThemaDetail,
} from './typen';
import { DIALOG_BREITE } from '@core/geraet';
import { AufgabeDialog, AufgabeZaehler } from './AufgabeDetail';
import { whatsappOeffnen } from '@core/whatsapp';

/**
 * Themenparkplatz – Bausteine für Anmerkungen (unveränderlicher Verlauf) und Checklistenschritte (Aufgaben) eines Themas.
 * Genutzt im Thema-Dialog (Themen.tsx), in der Sitzung (Schritt aus einem Beschluss) und im Reiter „Aufgaben“.
 */

// ---------------------------------------------------------------- Verlauf der Anmerkungen

const WEG_TEXT = { PORTAL: '', LINK: 'per Link', SYSTEM: 'automatisch' } as const;

/** Prüfung der Hash-Kette als Kennzeichen */
export function PruefungAnzeige({ p }: { p: Pruefung }) {
  if (!p.anzahl) return null;
  return p.ok
    ? <ObjectStatus state="Positive" icon={<Icon name="locked" />} title="Jeder Eintrag trägt den Hash seines Vorgängers – die Kette ist vollständig und unverändert.">Verlauf unverändert</ObjectStatus>
    : <ObjectStatus state="Negative" icon={<Icon name="alert" />} title={`Ab Eintrag ${p.fehler_ab} passt die Hash-Kette nicht – dort wurde an der Anwendung vorbei geändert.`}>Verlauf verändert!</ObjectStatus>;
}

/**
 * Anmerkungen eines Themas: neueste oben, jede mit Name und Zeitpunkt; intern (Schloss) oder mit Helfern geteilt.
 * Ändern und Löschen gibt es nicht – Korrektur bzw. Rücknahme sind neue Einträge mit Bezug.
 */
export function AnmerkungenVerlauf({ themaId, anmerkungen, pruefung, schritte, schreiben, onGeaendert }: {
  themaId: number; anmerkungen: Anmerkung[]; pruefung: Pruefung; schritte: Schritt[]; schreiben: boolean; onGeaendert: () => void;
}) {
  const [text, setText] = useState('');
  const [geteilt, setGeteilt] = useState(false);
  const [schritt, setSchritt] = useState<number | null>(null);
  const [bezug, setBezug] = useState<Anmerkung | null>(null);
  /** Systemeinträge (Statuswechsel, Zuweisungen …) per Vorgabe ausgeblendet */
  const [system, setSystem] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [zurueck, setZurueck] = useState<Anmerkung | null>(null);
  const nachId = useMemo(() => new Map(anmerkungen.map((a) => [a.id, a])), [anmerkungen]);
  // wie Antworten unter der Beschreibung: älteste zuerst, neue unten – der Verlauf liest sich von oben nach unten
  const liste = anmerkungen.filter((a) => system || a.art !== 'SYSTEM');
  const systemAnzahl = anmerkungen.filter((a) => a.art === 'SYSTEM').length;

  async function senden(body: Record<string, unknown>) {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${VS}/themen/${themaId}/anmerkungen`, body);
      toast(r.text);
      setText(''); setBezug(null);
      onGeaendert();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const absenden = () => senden(bezug
    ? { art: 'KORREKTUR', bezug_id: bezug.id, text, sichtbarkeit: geteilt ? 'GETEILT' : 'INTERN' }
    : { text, sichtbarkeit: geteilt ? 'GETEILT' : 'INTERN', schritt_id: schritt });

  return (
    <div className="portal-vs__anm">
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      <div className="portal-vs__anm-kopf">
        <PruefungAnzeige p={pruefung} />
        <span style={{ flex: 1 }} />
        {systemAnzahl > 0 && <CheckBox text={`Systemeinträge (${systemAnzahl})`} checked={system} onChange={(e) => setSystem(e.target.checked)} />}
      </div>
      {!liste.length && <Text className="portal-muted">Noch keine Antworten.</Text>}
      {liste.map((a) => {
        const zu = a.bezug_id ? nachId.get(a.bezug_id) : null;
        return (
          <article key={a.id} className={`portal-vs__anm-eintrag portal-vs__anm-eintrag--${a.art.toLowerCase()}${a.zurueckgenommen ? ' portal-vs__anm-eintrag--zurueck' : ''}`}>
            <header>
              <b>{a.erstellt_von}</b>
              <span className="portal-muted">{zeitpunkt(a.erstellt_am)}</span>
              {a.sichtbarkeit === 'INTERN'
                ? <Icon name="locked" className="portal-vs__anm-icon" accessibleName="intern" title="intern – nur Vorstand" />
                : <Icon name="group" className="portal-vs__anm-icon" accessibleName="geteilt" title="mit Helfern geteilt" />}
              {WEG_TEXT[a.weg] && <ObjectStatus state="Information">{WEG_TEXT[a.weg]}</ObjectStatus>}
              {/* Schrittbezug nur, wenn der Text den Schritt nicht ohnehin nennt (ältere Systemeinträge, Statuswechsel …) */}
              {a.schritt_titel && !a.text.includes(`„${a.schritt_titel}“`) && <span className="portal-muted">· Aufgabe „{a.schritt_titel}“</span>}
              {a.art === 'KORREKTUR' && zu && <span className="portal-muted">· Korrektur zu {zu.erstellt_von}, {zeitpunkt(zu.erstellt_am)}</span>}
              {a.art === 'RUECKNAHME' && zu && <span className="portal-muted">· nimmt zurück: Eintrag vom {zeitpunkt(zu.erstellt_am)}</span>}
              {a.zurueckgenommen && <ObjectStatus state="Critical">zurückgenommen</ObjectStatus>}
              {a.korrekturen.length > 0 && <ObjectStatus state="Information">korrigiert</ObjectStatus>}
              <span style={{ flex: 1 }} />
              {schreiben && (a.art === 'NOTIZ' || a.art === 'KORREKTUR') && !a.zurueckgenommen && (
                <Button design="Transparent" icon="edit" tooltip="Korrektur als neue Anmerkung erfassen" onClick={() => { setBezug(a); setGeteilt(a.sichtbarkeit === 'GETEILT'); }} />
              )}
              {schreiben && a.eigene && <Button design="Transparent" icon="undo" tooltip="eigene Anmerkung zurücknehmen (bleibt durchgestrichen sichtbar)" onClick={() => setZurueck(a)} />}
            </header>
            <div className="portal-vs__anm-text">{a.text}</div>
          </article>
        );
      })}
      {schreiben && (
        <div className="portal-vs__anm-neu">
          {bezug && (
            <div className="portal-vs__anm-bezug">
              <Icon name="edit" /> Korrektur zu {bezug.erstellt_von}, {zeitpunkt(bezug.erstellt_am)}: „{bezug.text.slice(0, 80)}{bezug.text.length > 80 ? '…' : ''}“
              <Button design="Transparent" icon="decline" tooltip="Korrektur abbrechen" onClick={() => setBezug(null)} />
            </div>
          )}
          <TextArea rows={2} growing growingMaxRows={8} value={text} maxlength={10000} placeholder={bezug ? 'Was ist richtig? Das Original bleibt sichtbar.' : 'Antworten …'}
                    accessibleName="Anmerkung" onInput={(e) => setText(e.target.value)} />
          <div className="portal-vs__anm-zeile">
            <SegmentedButton accessibleName="Sichtbarkeit" onSelectionChange={(e) => setGeteilt((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.s === 'G')}>
              <SegmentedButtonItem data-s="I" icon="locked" selected={!geteilt}>intern</SegmentedButtonItem>
              <SegmentedButtonItem data-s="G" icon="group" selected={geteilt}>mit Helfern teilen</SegmentedButtonItem>
            </SegmentedButton>
            {!bezug && schritte.length > 0 && (
              <Select accessibleName="Bezug" style={{ width: '14rem' }} onChange={(e) => setSchritt(Number((e.detail.selectedOption as HTMLElement).dataset.id) || null)}>
                <Option data-id="" selected={schritt === null}>zum Thema allgemein</Option>
                {schritte.map((s) => <Option key={s.id} data-id={s.id} selected={schritt === s.id}>Schritt: {s.titel}</Option>)}
              </Select>
            )}
            <span style={{ flex: 1 }} />
            <Button design="Emphasized" icon="paper-plane" disabled={!text.trim() || busy} onClick={absenden}>{bezug ? 'Korrektur sichern' : 'Antworten'}</Button>
          </div>
          <Text className="portal-muted portal-vs__klein">
            {geteilt ? 'Sichtbar für den Vorstand und die Helfer mit Aufgaben in diesem Thema (über den persönlichen Link nur zur eigenen Aufgabe). ' : 'Nur der Vorstand sieht diese Anmerkung. '}
            Anmerkungen lassen sich nicht ändern oder löschen; Zeitpunkt und Name setzt das Portal.
          </Text>
        </div>
      )}
      <ConfirmDialog open={!!zurueck} title="Anmerkung zurücknehmen" askReason confirmText="Zurücknehmen"
                     text="Die Anmerkung bleibt durchgestrichen im Verlauf stehen. Bitte kurz begründen."
                     onCancel={() => setZurueck(null)}
                     onConfirm={async (g) => { const a = zurueck!; setZurueck(null); await senden({ art: 'RUECKNAHME', bezug_id: a.id, text: g }); }} />
    </div>
  );
}

// ---------------------------------------------------------------- Checklistenschritte

/** Fortschritt „2/5 erledigt“ mit Hinweis auf überfällige */
export function Fortschritt({ f }: { f: { gesamt: number; erledigt: number; ueberfaellig: number } }) {
  if (!f.gesamt) return <span className="portal-muted">–</span>;
  return (
    <span className="portal-vs__fortschritt">
      <span className="portal-vs__fbalken"><span style={{ width: `${Math.round((f.erledigt / f.gesamt) * 100)}%` }} /></span>
      <span>{f.erledigt}/{f.gesamt}</span>
      {f.ueberfaellig > 0 && <ObjectStatus state="Negative">{f.ueberfaellig} überfällig</ObjectStatus>}
    </span>
  );
}

const stdText = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
export function TerminAnzeige({ s }: { s: Pick<Schritt, 'faellig' | 'frist'> & Partial<Pick<Schritt, 'fertig' | 'status' | 'stunden'>> }) {
  const anteil = (s.fertig && s.fertig < 100 && s.status !== 'ERLEDIGT' ? ` · ${s.fertig} % erledigt` : '')
    + (s.stunden && (s.stunden.plan || s.stunden.ist) ? ` · Plan ${stdText(s.stunden.plan)} / Ist ${stdText(s.stunden.ist)} Std.` : '');
  if (!s.faellig) return <span className="portal-muted">ohne Termin{anteil}</span>;
  return s.frist ? <><ObjectStatus state={s.frist === 'UEBERFAELLIG' ? 'Negative' : 'Critical'}>bis {dat(s.faellig)}</ObjectStatus>{anteil}</> : <span>bis {dat(s.faellig)}{anteil}</span>;
}

/** Verantwortlicher mit Art und Zugang */
export function VerantwortlichAnzeige({ s }: { s: Pick<Schritt, 'verantwortlich' | 'art' | 'art_text' | 'login'> }) {
  return (
    <span className="portal-vs__wer">
      <Icon name={s.art === 'EXTERN' ? 'customer-and-contacts' : s.art === 'HELFER' ? 'employee' : 'leads'} accessibleName={s.art_text} title={s.art_text} />
      {s.verantwortlich}
      {s.art !== 'EXTERN' && !s.login && <span className="portal-muted" title="kein Portalzugang – nur über den persönlichen Link">(Link)</span>}
    </span>
  );
}

/**
 * Schritte eines Themas mit Status, Verantwortlichem und Termin; der Titel öffnet die Aufgaben-Ansicht. pflege: anlegen, ändern, Status, Link kopieren, WhatsApp,
 * per E-Mail benachrichtigen, löschen, aus einer Checkliste übernehmen.
 */
export function SchritteListe({ themaId, schritte, pflege, bis, vorschlag, onGeaendert }: {
  themaId: number; schritte: Schritt[]; pflege: boolean; bis: string; onGeaendert: () => void;
  /** Vorschlag für den Verantwortlichen neuer Schritte: zuständige Person des Ressorts am Thema (Issue 687) */
  vorschlag?: { adrnr: string | null; hinweis: string } | null;
}) {
  const [dialog, setDialog] = useState<Schritt | 'neu' | null>(null);
  const [vorlage, setVorlage] = useState(false);
  const [alsCl, setAlsCl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState<{ titel: string; text: string; danger?: boolean; tun: () => Promise<unknown> } | null>(null);
  /** Aufgaben-Ansicht (Issue 643) über dem Thema */
  const [aufgabe, setAufgabe] = useState<number | null>(null);

  async function tun(fn: () => Promise<{ text?: string } | unknown>) {
    setBusy(true); setFehler(null);
    try { const r = await fn(); const t = (r as { text?: string } | null)?.text; if (t) toast(t); onGeaendert(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const status = (s: Schritt, st: SchrittStatus) => tun(() => api.post(`${VS}/schritte/${s.id}/status`, { status: st }));
  const kopieren = async (l: string) => { try { await navigator.clipboard.writeText(l); toast('Link kopiert.'); } catch { window.prompt('Link kopieren:', l); } };

  return (
    <div className="portal-vs__schritte">
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      {!schritte.length && <Empty>Noch keine Aufgaben. Jede Aufgabe hat einen Verantwortlichen und – wenn gewünscht – einen Termin.</Empty>}
      {schritte.map((s) => {
        const zu = s.status === 'ERLEDIGT' || s.status === 'ENTFAELLT';
        return (
          <div key={s.id} className={`portal-vs__schritt${zu ? ' portal-vs__schritt--zu' : ''}`}>
            <span className="portal-vs__schritt-status">
              <ObjectStatus state={SCHRITT_STATE[s.status]} inverted>{s.status_text}</ObjectStatus>
            </span>
            <span className="portal-vs__zelle2" style={{ flex: 1, minWidth: '12rem' }}>
              <Link design={zu ? 'Subtle' : 'Default'} onClick={() => setAufgabe(s.id)}>{s.titel}</Link>
              <span className="portal-muted portal-vs__schritt-info">
                <VerantwortlichAnzeige s={s} /> · <TerminAnzeige s={s} />
                {s.beschluss && <> · Beschluss {s.beschluss}</>}
                {((s.antworten ?? 0) > 0 || s.anlagen.length > 0) && <> · <AufgabeZaehler s={s} /></>}
                {s.erledigt_am && <> · {s.status_text} {dat(s.erledigt_am.slice(0, 10))}{s.erledigt_von ? ` (${s.erledigt_von})` : ''}</>}
              </span>
            </span>
            {pflege && (
              <span className="portal-vs__schritt-knoepfe">
                {!zu && s.status === 'OFFEN' && <Button design="Transparent" icon="process" tooltip="in Arbeit" disabled={busy} onClick={() => status(s, 'IN_ARBEIT')} />}
                {!zu && <Button design="Transparent" icon="accept" tooltip="erledigt" disabled={busy} onClick={() => status(s, 'ERLEDIGT')} />}
                {!zu && <Button design="Transparent" icon="cancel" tooltip="entfällt" disabled={busy} onClick={() => setFrage({ titel: 'Aufgabe entfällt', text: `„${s.titel}“ auf „entfällt“ setzen? Der Link des Verantwortlichen erlaubt danach nur noch das Ansehen.`, tun: () => status(s, 'ENTFAELLT') })} />}
                {zu && <Button design="Transparent" icon="undo" tooltip="wieder öffnen" disabled={busy} onClick={() => status(s, 'OFFEN')} />}
                {s.link && <Button design="Transparent" icon="copy" tooltip="persönlichen Link kopieren" onClick={() => kopieren(s.link!)} />}
                {s.whatsapp && !zu && <Button design="Transparent" icon="discussion" tooltip="per WhatsApp senden (öffnet WhatsApp mit Text und Link)" onClick={() => whatsappOeffnen(s.whatsapp!)} />}
                {s.adrnr && !zu && <Button design="Transparent" icon="email" tooltip={s.email ? `per E-Mail benachrichtigen${s.benachrichtigt_am ? ' (erneut)' : ''}` : 'keine E-Mail-Adresse hinterlegt'} disabled={busy || !s.email}
                                            onClick={() => tun(() => api.post(`${VS}/schritte/${s.id}/benachrichtigen`))} />}
                {s.adrnr && <Button design="Transparent" icon="refresh" tooltip="neuen Link erzeugen (der bisherige gilt dann nicht mehr)" disabled={busy}
                                    onClick={() => setFrage({ titel: 'Neuer Link', text: `Für „${s.titel}“ einen neuen persönlichen Link erzeugen? Der bisherige gilt dann nicht mehr.`, tun: () => tun(() => api.post(`${VS}/schritte/${s.id}/link`)) })} />}
                {!zu && <Button design="Transparent" icon="edit" tooltip="ändern" onClick={() => setDialog(s)} />}
                {s.status === 'OFFEN' && !s.benachrichtigt_am && !s.anlagen.length && <Button design="Transparent" icon="delete" tooltip="löschen (nur solange noch nichts an der Aufgabe hängt)" disabled={busy}
                        onClick={() => setFrage({ titel: 'Aufgabe löschen', danger: true, text: `„${s.titel}“ löschen? Das geht nur, solange es dazu weder Verlauf noch Benachrichtigung gibt – sonst „entfällt“.`, tun: () => tun(() => api.del(`${VS}/schritte/${s.id}`)) })} />}
              </span>
            )}
          </div>
        );
      })}
      {pflege && (
        <div className="portal-vs__thema-knoepfe">
          <Button design="Transparent" icon="add" onClick={() => setDialog('neu')}>Aufgabe</Button>
          <Button design="Transparent" icon="activities" onClick={() => setVorlage(true)}>Aus Checkliste übernehmen</Button>
          {schritte.some((s) => s.status !== 'ENTFAELLT') && (
            <Button design="Transparent" icon="save" tooltip="Die Aufgaben als neue Checkliste speichern – zum Wiederverwenden, z. B. im nächsten Jahr" onClick={() => setAlsCl(true)}>Als Checkliste speichern</Button>
          )}
        </div>
      )}
      {aufgabe && <AufgabeDialog schrittId={aufgabe} quelle="vorstand" ids={schritte.map((s) => s.id)} onWechsel={setAufgabe} onClose={() => setAufgabe(null)} onGeaendert={onGeaendert} />}
      {alsCl && <AlsChecklisteDialog themaId={themaId} bis={bis} anzahl={schritte.filter((s) => s.status !== 'ENTFAELLT').length} onClose={() => setAlsCl(false)} />}
      {dialog && <SchrittDialog ziel={{ thema: themaId }} schritt={dialog === 'neu' ? null : dialog} vorschlag={vorschlag?.adrnr ? { adrnr: vorschlag.adrnr, hinweis: vorschlag.hinweis } : undefined} onClose={() => setDialog(null)} onFertig={() => { setDialog(null); onGeaendert(); }} />}
      {vorlage && <VorlageDialog themaId={themaId} bis={bis} onClose={() => setVorlage(false)} onFertig={() => { setVorlage(false); onGeaendert(); }} />}
      <ConfirmDialog open={!!frage} title={frage?.titel ?? ''} text={frage?.text ?? ''} danger={frage?.danger} confirmText={frage?.danger ? 'Löschen' : 'OK'}
                     onCancel={() => setFrage(null)} onConfirm={async () => { const x = frage; setFrage(null); await x?.tun(); }} />
    </div>
  );
}

// ---------------------------------------------------------------- Dialog: Schritt anlegen bzw. ändern

type Wahl = 'VORSTAND' | 'HELFER' | 'MITGLIED' | 'EXTERN';
const WAHL: { w: Wahl; text: string }[] = [{ w: 'VORSTAND', text: 'Vorstand' }, { w: 'HELFER', text: 'Helfer' }, { w: 'MITGLIED', text: 'Mitglied (Link)' }, { w: 'EXTERN', text: 'Extern' }];

/**
 * Schritt anlegen (zum Thema bzw. aus einem Tagesordnungspunkt/Beschluss) oder ändern. Verantwortlich: Vorstand, Helfer
 * (Mitglieder mit Zugang und Rolle „Helfer“), weiteres Mitglied (nur über den persönlichen Link) oder extern (nur Name).
 */
export function SchrittDialog({ ziel, schritt, vorschlag, onClose, onFertig }: {
  ziel: { thema: number } | { top: number; eintrag?: number | null } | { frei: true }; schritt: Schritt | null; vorschlag?: { titel?: string; adrnr?: string | null; /** woher der Vorschlag kommt, z. B. „Ressort Sport“ */ hinweis?: string };
  onClose: () => void; onFertig: () => void;
}) {
  const [personen, setPersonen] = useState<{ vorstand: PersonWahl[]; helfer: PersonWahl[] } | null>(null);
  const [f, setF] = useState({
    titel: schritt?.titel ?? vorschlag?.titel ?? '', beschreibung: schritt?.beschreibung ?? '', faellig: schritt?.faellig ?? '',
    adrnr: schritt?.adrnr ?? vorschlag?.adrnr ?? null as string | null, extern: schritt?.art === 'EXTERN' ? schritt.verantwortlich : '', benachrichtigen: true,
    /** geschätzter Aufwand in Stunden für die Kapazitätsplanung (leer = Pauschale) */
    aufwand: schritt?.aufwand == null ? '' : String(schritt.aufwand).replace('.', ','),
    /** Projekt (Issue 692): neue Aufgabe ohne Wahl = wie das Thema (undefined), sonst die Wahl */
    projekt_id: (schritt ? schritt.projekt?.id ?? null : undefined) as number | null | undefined,
  });
  /** nur „Neue Aufgabe“ ohne Thema: Checkliste bzw. Punkt, deren Punkte die Schritte der Aufgabe werden */
  const frei = !schritt && 'frei' in ziel;
  const [cl, setCl] = useState<{ id: number; titel: string } | null>(null);
  const [clPunkt, setClPunkt] = useState<{ id: number; titel: string } | null>(null);
  /** Name der Aufgabe folgt der Auswahl, solange er nicht von Hand geändert wurde */
  const titelVor = (neu: string, alt: string) => setF((x) => (!x.titel.trim() || x.titel === alt ? { ...x, titel: neu } : x));
  const [wahl, setWahl] = useState<Wahl>(schritt?.art === 'EXTERN' ? 'EXTERN' : schritt?.art === 'HELFER' ? 'HELFER' : 'VORSTAND');
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState<PersonWahl[]>([]);
  const [gewaehlt, setGewaehlt] = useState<PersonWahl | null>(schritt?.adrnr ? { adrnr: schritt.adrnr, name: schritt.verantwortlich, login: schritt.login } : null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ vorstand: PersonWahl[]; helfer: PersonWahl[] }>(`${VS}/personen`).then((p) => {
      setPersonen(p);
      // ein Helfer ohne die Rolle (z. B. per Link angelegt) steht in keiner Liste: dann „Mitglied“
      if (schritt?.art === 'HELFER' && !p.helfer.some((h) => h.adrnr === schritt.adrnr)) setWahl('MITGLIED');
    }).catch((e) => setFehler(e.message));
  }, [schritt]);
  useEffect(() => {
    if (wahl !== 'MITGLIED' || suche.trim().length < 2) { setTreffer([]); return; }
    const t = setTimeout(() => api.get<{ personen: PersonWahl[] }>(`${VS}/personen/suche?q=${encodeURIComponent(suche)}`).then((r) => setTreffer(r.personen)).catch(() => setTreffer([])), 250);
    return () => clearTimeout(t);
  }, [suche, wahl]);

  const liste = wahl === 'VORSTAND' ? personen?.vorstand ?? [] : wahl === 'HELFER' ? personen?.helfer ?? [] : [];
  const adrnr = wahl === 'EXTERN' ? null : wahl === 'MITGLIED' ? gewaehlt?.adrnr ?? null : f.adrnr && liste.some((p) => p.adrnr === f.adrnr) ? f.adrnr : null;
  const person = wahl === 'MITGLIED' ? gewaehlt : liste.find((p) => p.adrnr === adrnr) ?? null;
  const ok = !!f.titel.trim() && (cl ? true : wahl === 'EXTERN' ? !!f.extern.trim() : !!adrnr);
  const neuerWer = !schritt || (adrnr ?? null) !== (schritt.adrnr ?? null);

  async function sichern() {
    setBusy(true); setFehler(null);
    const body = { titel: f.titel, beschreibung: f.beschreibung || null, faellig: f.faellig || null, adrnr, extern: wahl === 'EXTERN' ? f.extern : null, benachrichtigen: f.benachrichtigen && (!!adrnr || !!cl), ...(cl ? { checkliste_id: cl.id, punkt_id: clPunkt?.id ?? null } : {}),
      ...(f.projekt_id === undefined ? {} : { projekt_id: f.projekt_id }), aufwand_std: f.aufwand.trim() || null };
    try {
      const r = schritt ? await api.put<{ text: string }>(`${VS}/schritte/${schritt.id}`, body)
        : 'frei' in ziel ? await api.post<{ text: string }>(`${VS}/aufgaben`, body)
        : 'thema' in ziel ? await api.post<{ text: string }>(`${VS}/themen/${ziel.thema}/schritte`, body)
        : await api.post<{ text: string }>(`${VS}/tops/${ziel.top}/schritte`, { ...body, eintrag_id: ziel.eintrag ?? null });
      toast(r.text);
      onFertig();
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return (
    <Dialog open headerText={schritt ? 'Aufgabe ändern' : 'frei' in ziel ? 'Neue Aufgabe' : 'Neue Aufgabe'} onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!ok || busy} onClick={sichern}>{schritt ? 'Sichern' : 'Anlegen'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!personen ? <BusyIndicator active /> : (
        <FormGrid>
          {frei && (<>
            <ChecklistenWahl wahl={cl?.id ?? null} punkt={clPunkt?.id ?? null} leerText="– ohne Checkliste –" onFehler={setFehler}
                             onWahl={(id, titel) => { titelVor(id ? titel : '', clPunkt?.titel ?? cl?.titel ?? ''); setCl(id ? { id, titel } : null); setClPunkt(null); }}
                             onPunkt={(id, titel) => { titelVor(id ? titel : cl?.titel ?? '', clPunkt?.titel ?? cl?.titel ?? ''); setClPunkt(id ? { id, titel } : null); }} />
            {cl && (
              <MessageStrip design="Information" hideCloseButton style={{ gridColumn: '1 / -1' }}>
                Die Punkte {clPunkt ? 'unter dem gewählten Punkt' : 'der Checkliste'} werden die Schritte dieser Aufgabe – mit ihren Hinweisen, Dokumenten und Links.
                Verantwortlich ist, wer in der Checkliste steht; die Person unten gilt für Punkte ohne Namen. Der Termin ist das Zieldatum, von dem „x Tage vorher“ gerechnet wird.
              </MessageStrip>
            )}
          </>)}
          <FieldBox label="Aufgabe" required wide><Input style={{ width: '100%' }} value={f.titel} maxlength={200} onInput={(e) => setF({ ...f, titel: e.target.value })} /></FieldBox>
          <FieldBox label={cl ? 'Verantwortlich (für Punkte ohne Namen)' : 'Verantwortlich'} required={!cl} wide>
            <SegmentedButton accessibleName="Art des Verantwortlichen" onSelectionChange={(e) => setWahl(((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.w as Wahl) ?? 'VORSTAND')}>
              {WAHL.map((x) => <SegmentedButtonItem key={x.w} data-w={x.w} selected={wahl === x.w}>{x.text}</SegmentedButtonItem>)}
            </SegmentedButton>
            {(wahl === 'VORSTAND' || wahl === 'HELFER') && (liste.length ? (
              <Select accessibleName="Person" onChange={(e) => setF({ ...f, adrnr: (e.detail.selectedOption as HTMLElement).dataset.a || null })}>
                <Option data-a="" selected={!adrnr}>– bitte wählen –</Option>
                {liste.map((p) => <Option key={p.adrnr} data-a={p.adrnr} selected={adrnr === p.adrnr}>{p.name}{p.rolle ? ` (${p.rolle})` : ''}{p.login ? '' : ' – ohne Portalzugang'}</Option>)}
              </Select>
            ) : (
              <Text className="portal-muted">{wahl === 'HELFER' ? 'Noch keine Helfer: Mitgliedern mit Portalzugang die Rolle „Helfer (Vorstandsaufgaben)“ geben – oder „Mitglied (Link)“ wählen.' : 'Keine Vorstandsgruppe gefunden.'}</Text>
            ))}
            {!schritt && wahl === 'VORSTAND' && vorschlag?.hinweis && vorschlag.adrnr && adrnr === vorschlag.adrnr && (
              <Text className="portal-muted portal-small">Vorschlag: zuständig für das {vorschlag.hinweis}.</Text>
            )}
            {wahl === 'MITGLIED' && (<>
              {gewaehlt ? (
                <span className="portal-vs__thema-anlage"><Icon name="employee" /> {gewaehlt.name}{gewaehlt.login ? ' (hat Portalzugang)' : ''}
                  <Button design="Transparent" icon="decline" tooltip="andere Person" onClick={() => setGewaehlt(null)} /></span>
              ) : (<>
                <Input placeholder="Name suchen …" value={suche} onInput={(e) => setSuche(e.target.value)} />
                <span className="portal-vs__treffer">
                  {treffer.map((p) => <Link key={p.adrnr} onClick={() => { setGewaehlt(p); setSuche(''); }}>{p.name}{p.login ? ' · Portalzugang' : ''}</Link>)}
                  {suche.trim().length >= 2 && !treffer.length && <span className="portal-muted">kein aktives Mitglied gefunden</span>}
                </span>
              </>)}
            </>)}
            {wahl === 'EXTERN' && <Input placeholder="Name (z. B. Gemeinde Oberthal, Firma Meier)" value={f.extern} maxlength={120} onInput={(e) => setF({ ...f, extern: e.target.value })} />}
            <Text className="portal-muted portal-vs__klein">
              {wahl === 'EXTERN' ? 'Externe bekommen keinen Zugang; den Stand pflegt der Vorstand. Du bleibst als Betreuer eingetragen.'
                : person && !person.login ? 'Ohne Portalzugang: die Aufgabe läuft über den persönlichen Link (E-Mail oder WhatsApp).'
                : 'Mit Portalzugang: die Aufgabe steht unter „Meine Aufgaben“. Ein persönlicher Link wird trotzdem erzeugt – als Rückfallweg.'}
            </Text>
          </FieldBox>
          <FieldBox label={cl ? 'Zieldatum' : 'Termin'}>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.faellig} onChange={(e) => setF({ ...f, faellig: e.detail.value })} />
          </FieldBox>
          <FieldBox label="Projekt">
            <ProjektFeld value={f.projekt_id ?? null} projekt={schritt?.projekt} leerText={schritt || 'frei' in ziel ? '– kein Projekt –' : '– wie das Thema –'}
                         onChange={(id) => setF({ ...f, projekt_id: id ?? (schritt ? null : undefined) })} />
          </FieldBox>
          {!cl && (
            <FieldBox label="Aufwand (Stunden, geschätzt)">
              <Input style={{ width: '100%' }} value={f.aufwand} maxlength={7} placeholder="leer = Pauschale" onInput={(e) => setF({ ...f, aufwand: e.target.value })} />
              <Text className="portal-muted portal-vs__klein">
                {schritt?.stunden && schritt.stunden.plan > 0 ? `Für die Kapazitätsplanung. Im Projekt sind ${schritt.stunden.plan.toLocaleString('de-DE')} Stunden geplant – dann zählt der Ressourcenplan.`
                  : 'Für die Kapazitätsplanung des Vorstands. Ohne Angabe zählt die Aufgabe mit der Pauschale.'}
              </Text>
            </FieldBox>
          )}
          <FieldBox label="Beschreibung" wide>
            <TextArea rows={3} growing growingMaxRows={10} value={f.beschreibung} maxlength={10000} placeholder="Was ist genau zu tun? (sieht auch der Verantwortliche)"
                      onInput={(e) => setF({ ...f, beschreibung: e.target.value })} />
          </FieldBox>
          {wahl !== 'EXTERN' && neuerWer && (
            <FieldBox label="Benachrichtigung" wide>
              <CheckBox text="Verantwortlichen per E-Mail benachrichtigen (mit Weg über „Meine Aufgaben“ und persönlichem Link)" wrappingType="Normal" checked={f.benachrichtigen}
                        onChange={(e) => setF({ ...f, benachrichtigen: e.target.checked })} />
            </FieldBox>
          )}
        </FormGrid>
      )}
    </Dialog>
  );
}

/**
 * Auswahl einer Checkliste und – wahlweise – eines Punkts oder Knotens daraus. Gemeinsam für „Schritte aus einer Checkliste
 * übernehmen“ (Thema) und „Neue Aufgabe“ (ohne Thema).
 */
export function ChecklistenWahl({ wahl, punkt, pflicht, leerText = '– bitte wählen –', basis = `${VS}/vorlagen`, onWahl, onPunkt, onFehler }: {
  wahl: number | null; punkt: number | null; pflicht?: boolean; leerText?: string;
  /** Quelle der Auswahl – im Projekt `/projekte/vorlagen` (ohne Recht auf die Vorstandssitzungen) */
  basis?: string;
  onWahl: (id: number | null, titel: string) => void; onPunkt: (id: number | null, titel: string) => void; onFehler: (m: string) => void;
}) {
  const [l, setL] = useState<{ id: number; titel: string; kategorie: string | null; schritte: number }[] | null>(null);
  const [punkte, setPunkte] = useState<{ id: number; titel: string; nr: string; ebene: number; blatt: boolean; termin_text: string; anlagen: number }[] | null>(null);
  useEffect(() => { api.get<{ vorlagen: NonNullable<typeof l> }>(basis).then((r) => setL(r.vorlagen)).catch((e) => onFehler(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setPunkte(null);
    if (wahl) api.get<{ punkte: NonNullable<typeof punkte> }>(`${basis}/${wahl}/punkte`).then((r) => setPunkte(r.punkte)).catch((e) => onFehler(e.message));
  }, [wahl]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!l) return <BusyIndicator active />;
  if (!l.length) return <Text className="portal-muted">Es gibt noch keine Checklisten (Vorstand → Checklisten).</Text>;
  return (<>
    <FieldBox label="Checkliste" required={pflicht}>
      <Select accessibleName="Checkliste" onChange={(e) => { const id = Number((e.detail.selectedOption as HTMLElement).dataset.id) || null; onWahl(id, l.find((c) => c.id === id)?.titel ?? ''); }}>
        <Option data-id="" selected={!wahl}>{leerText}</Option>
        {l.map((c) => <Option key={c.id} data-id={c.id} selected={wahl === c.id}>{c.titel}{c.kategorie ? ` (${c.kategorie})` : ''} · {c.schritte} Schritte</Option>)}
      </Select>
    </FieldBox>
    {wahl && punkte && punkte.length > 0 && (
      <FieldBox label="Was übernehmen?">
        <Select accessibleName="Punkt der Checkliste" onChange={(e) => { const id = Number((e.detail.selectedOption as HTMLElement).dataset.id) || null; onPunkt(id, punkte.find((x) => x.id === id)?.titel ?? ''); }}>
          <Option data-id="" selected={!punkt}>die ganze Checkliste</Option>
          {punkte.map((x) => <Option key={x.id} data-id={x.id} selected={punkt === x.id}>{'\u00a0\u00a0'.repeat(x.ebene - 1)}{x.nr} {x.titel}{x.blatt ? '' : ' (mit Unterpunkten)'}{x.anlagen ? ` · ${x.anlagen} Dok.` : ''}</Option>)}
        </Select>
      </FieldBox>
    )}
  </>);
}

// ---------------------------------------------------------------- Dialog: Schritte aus einer Checkliste übernehmen

/** Am Thema (themaId) oder im Projekt (projektId, Zusammenspiel Punkt 5: die Aufgaben stehen dann als Vorgänge im Reiter Termine) */
export function VorlageDialog({ themaId, projektId, bis, onClose, onFertig }: { themaId?: number; projektId?: number; bis: string; onClose: () => void; onFertig: (antwort?: unknown) => void }) {
  const [wahl, setWahl] = useState<number | null>(null);
  /** einzelner Punkt oder Knoten statt der ganzen Checkliste (Issue 713) */
  const [punkt, setPunkt] = useState<number | null>(null);
  const [ziel, setZiel] = useState(bis);
  const [mail, setMail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  async function uebernehmen() {
    setBusy(true); setFehler(null);
    try {
      const r = projektId
        ? await api.post<{ text: string }>(`${TCO}/projekte/${projektId}/checkliste`, { checkliste_id: wahl, punkt_id: punkt, ziel })
        : await api.post<{ text: string }>(`${VS}/themen/${themaId}/vorlage`, { checkliste_id: wahl, punkt_id: punkt, ziel, benachrichtigen: mail });
      toast(r.text); onFertig(r);
    }
    catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText="Aufgaben aus einer Checkliste übernehmen" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={!wahl || busy} onClick={uebernehmen}>Übernehmen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {(
        <FormGrid columns={1}>
          <ChecklistenWahl wahl={wahl} punkt={punkt} pflicht basis={projektId ? `${TCO}/projekte/vorlagen` : undefined} onWahl={(id) => { setWahl(id); setPunkt(null); }} onPunkt={(id) => setPunkt(id)} onFehler={setFehler} />
          <FieldBox label="Zieldatum (Termine „x Tage vorher“ rechnen davon)">
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ziel} onChange={(e) => setZiel(e.detail.value)} />
          </FieldBox>
          {!projektId && <CheckBox text="Verantwortliche gleich per E-Mail benachrichtigen" checked={mail} onChange={(e) => setMail(e.target.checked)} />}
          <Text className="portal-muted portal-vs__klein">
            Jeder Schritt ohne Unterschritte wird eine Aufgabe – von der ganzen Checkliste, einem Knoten (seine Unterpunkte) oder einem einzelnen Punkt.
            Hinweise, Dokumente und Links des Punkts gehen mit. Steht in der Vorlage ein Name aus Vorstand oder Helfern, wird er verantwortlich,
            sonst der Einreicher bzw. ein Externer mit dem Namen aus der Vorlage. Danach lässt sich alles anpassen.
          </Text>
        </FormGrid>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Dialog: Schritte als Checkliste speichern

/**
 * Gegenrichtung zu „Aus Checkliste übernehmen“: die Schritte des Themas (ohne „entfällt“) werden eine neue Checkliste.
 * Termine relativ zu „spätestens bis“ (x Tage vorher), Verantwortliche wahlweise mit Namen; danach in der App Checklisten anpassen.
 */
export function AlsChecklisteDialog({ themaId, bis, anzahl, onClose }: { themaId: number; bis: string; anzahl: number; onClose: () => void }) {
  const [info, setInfo] = useState<{ kategorien: { id: number; name: string }[]; checkliste_anlegen: boolean } | null>(null);
  const [f, setF] = useState({ titel: '', kategorie_id: null as number | null, verantwortliche: true });
  const navigate = useNavigate();
  const [fertig, setFertig] = useState<{ id: number; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  useEffect(() => {
    api.get<{ kategorien: { id: number; name: string }[]; checkliste_anlegen: boolean }>(`${VS}/vorlagen`).then(setInfo).catch((e) => setFehler(e.message));
  }, []);
  async function speichern() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ id: number; text: string }>(`${VS}/themen/${themaId}/als-checkliste`, { titel: f.titel.trim() || null, kategorie_id: f.kategorie_id, verantwortliche: f.verantwortliche });
      toast(r.text); setFertig(r);
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Aufgaben als Checkliste speichern" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={fertig ? <>
              <Button design="Emphasized" icon="activities" onClick={() => navigate('/tco/checklisten')}>Zu den Checklisten</Button>
              <Button onClick={onClose}>Schließen</Button>
            </> : <>
              <Button design="Emphasized" disabled={busy || !info?.checkliste_anlegen} onClick={speichern}>Checkliste anlegen</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {fertig ? <MessageStrip design="Positive" hideCloseButton>{fertig.text} Sie steht jetzt auch unter „Aus Checkliste übernehmen“ zur Wahl.</MessageStrip>
        : !info ? <BusyIndicator active /> : (
        <FormGrid columns={1}>
          {!info.checkliste_anlegen && <MessageStrip design="Critical" hideCloseButton>Zum Anlegen einer Checkliste fehlt das Recht „Checklisten pflegen“.</MessageStrip>}
          <FieldBox label="Titel der Checkliste">
            <Input value={f.titel} maxlength={200} placeholder="wie das Thema" style={{ width: '100%' }} onInput={(e) => setF({ ...f, titel: e.target.value })} />
          </FieldBox>
          <FieldBox label="Kategorie">
            <Select accessibleName="Kategorie" onChange={(e) => setF({ ...f, kategorie_id: Number((e.detail.selectedOption as HTMLElement).dataset.id) || null })}>
              <Option data-id="" selected={!f.kategorie_id}>– keine –</Option>
              {info.kategorien.map((k) => <Option key={k.id} data-id={k.id} selected={f.kategorie_id === k.id}>{k.name}</Option>)}
            </Select>
          </FieldBox>
          <CheckBox text="Verantwortliche mit Namen übernehmen" checked={f.verantwortliche} onChange={(e) => setF({ ...f, verantwortliche: e.target.checked })} />
          <Text className="portal-muted portal-vs__klein">
            {anzahl} Aufgabe{anzahl === 1 ? '' : 'n'} (ohne „entfällt“) werden übernommen. Termine werden relativ zu „spätestens bis“ ({dat(bis)}) gespeichert,
            z. B. „14 Tage vorher“ – beim nächsten Thema rechnen sie sich von dessen Zieldatum. Status und Verlauf kommen nicht mit.
          </Text>
        </FormGrid>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Schritte des Themas direkt im Tagesordnungspunkt

/**
 * Checklistenschritte des Themas eines Tagesordnungspunkts – in der Sitzung sichtbar und bearbeitbar wie im Thema-Dialog
 * (abhaken, ändern, Link, Erinnerung, neuer Schritt). Eingeklappt, bis man sie braucht – gleiche Karte wie die Abschnitte links. `stand` erzwingt neues Laden (z. B. nach „Schritt“ am Punkt).
 */
export function ThemaSchritteImTop({ themaId, stand, onGeaendert }: { themaId: number; stand: number; onGeaendert: () => void }) {
  const [t, setT] = useState<ThemaDetail | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [neu, setNeu] = useState(0);
  useEffect(() => {
    api.get<ThemaDetail>(`${VS}/themen/${themaId}`).then(setT).catch((e) => setFehler(e.message));
  }, [themaId, stand, neu]);
  if (fehler) return <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>;
  if (!t || !t.schritte.length) return null;
  return (
    <Section title="Aufgaben" count={`${t.schritte_stand.erledigt}/${t.schritte_stand.gesamt} erledigt`} einklappbar
             status={t.schritte_stand.ueberfaellig > 0 ? <ObjectStatus state="Negative">{t.schritte_stand.ueberfaellig} überfällig</ObjectStatus> : undefined}>
      <SchritteListe themaId={t.id} schritte={t.schritte} pflege={t.schritte_pflege && t.stand !== 'ABGESCHLOSSEN'} bis={t.bis}
                     onGeaendert={() => { setNeu((x) => x + 1); onGeaendert(); }} />
    </Section>
  );
}
