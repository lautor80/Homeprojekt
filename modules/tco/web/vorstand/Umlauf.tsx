import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, DatePicker, Dialog, Icon, Input, Link, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text, TextArea, Title,
} from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api, qs } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { PdfDialog } from '@core/components/PdfDialog';
import { ResponsiveTable } from '@core/components/ResponsiveTable';
import { Empty, Section } from '@core/components/Section';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';
import { dat } from '../util';
import { FormatText } from './FormatText';
import { VS } from './typen';
import { UMLAUF_ANLAGEN_LEER, UmlaufAnlagen, type UmlaufAnlage, type UmlaufAnlagenNeu } from './UmlaufAnlagen';
import { useKlein } from '@core/geraet';
import './vorstand.css';
import './signatur.css';

/**
 * Umlaufbeschluss (Online-Freigabe von Kleinigkeiten zwischen den Sitzungen): starten aus einem Thema oder neu, abstimmen am Rechner
 * und am Handy (Seite /tco/umlauf?u=<id>, Link aus E-Mail, Push und Arbeitsvorrat), Reiter „Umlaufbeschlüsse“ in den
 * Vorstandssitzungen mit Filter und Stimmliste als PDF. Server: modules/tco/server/vorstand/umlauf*.ts
 */
export type UmlaufStimme = 'ZUSTIMMUNG' | 'ABLEHNUNG' | 'ENTHALTUNG' | 'SITZUNG';
export type UmlaufStatus = 'OFFEN' | 'ANGENOMMEN' | 'NICHT_ZUSTANDE' | 'SITZUNG' | 'ZURUECKGEZOGEN';
export interface UmlaufPerson { adrnr: string; name: string; rolle: string | null; stimme: UmlaufStimme | null; stimme_text: string | null; kommentar: string | null; am: string | null }
export interface Umlauf {
  id: number; thema_id: number; thema_titel: string; titel: string; text: string; begruendung: string | null; betrag: number | null;
  regel: Regel; grundlage: string | null; frist: string; status: UmlaufStatus; status_text: string; ergebnis_text: string | null;
  nr: string | null; antragsteller: string; eigenes: boolean; erstellt_am: string; abgeschlossen_am: string | null; abgeschlossen_von: string | null;
  folge: { titel: string; adrnr: string | null; name: string | null; faellig: string | null; schritt_id: number | null } | null;
  sitzung: { id: number; nr: string } | null; paperless_id: number | null; paperless_fehler: string | null;
  zaehlung: { zustimmung: number; ablehnung: number; enthaltung: number; sitzung: number; abgegeben: number; berechtigt: number; fehlen: string[] };
  personen: UmlaufPerson[]; verlauf: { id: number; name: string; stimme: UmlaufStimme; stimme_text: string; kommentar: string | null; erstellt_am: string; weg: string }[];
  meine: UmlaufStimme | null; darf_abstimmen: boolean; frist_vorbei: boolean;
}

export const UMLAUF_STATE: Record<UmlaufStatus, 'Information' | 'Positive' | 'Negative' | 'Critical' | 'None'> = {
  OFFEN: 'Information', ANGENOMMEN: 'Positive', NICHT_ZUSTANDE: 'Negative', SITZUNG: 'Critical', ZURUECKGEZOGEN: 'None',
};
const STIMMEN: { s: UmlaufStimme; text: string; design: 'Positive' | 'Negative' | 'Default' | 'Attention'; icon: string }[] = [
  { s: 'ZUSTIMMUNG', text: 'Zustimmung', design: 'Positive', icon: 'accept' },
  { s: 'ABLEHNUNG', text: 'Ablehnung', design: 'Negative', icon: 'decline' },
  { s: 'ENTHALTUNG', text: 'Enthaltung', design: 'Default', icon: 'less' },
  { s: 'SITZUNG', text: 'In Sitzung besprechen', design: 'Attention', icon: 'group' },
];
const STIMME_STATE: Record<UmlaufStimme, 'Positive' | 'Negative' | 'None' | 'Critical'> = { ZUSTIMMUNG: 'Positive', ABLEHNUNG: 'Negative', ENTHALTUNG: 'None', SITZUNG: 'Critical' };
const zeit = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const eur = (n: number) => `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
export const umlaufPfad = (id: number) => `/tco/umlauf?u=${id}`;

// ---------------------------------------------------------------- Starten

interface Vorlage {
  cfg: { regel: Regel; grundlage: string | null; betrag_max: number | null; frist_tage: number };
  regel_text: string; regeln: Record<Regel, string>; berechtigte: { adrnr: string; name: string; rolle: string | null; login: boolean }[];
  frist: string; frist_min: string; frist_max: string; personen: { adrnr: string; name: string }[];
}

/** Dialog „Umlaufbeschluss starten“ – mit Thema (aus dem Parkplatz) oder ohne (dann entsteht ein Thema) */
type Regel = 'EINSTIMMIG' | 'MEHRHEIT' | 'ZWEIDRITTEL';
const REGEL_KURZ: Record<Regel, string> = { EINSTIMMIG: 'einstimmig erforderlich', MEHRHEIT: 'Mehrheit', ZWEIDRITTEL: 'Zweidrittelmehrheit' };
const REGEL_LANG: Record<Regel, string> = {
  EINSTIMMIG: 'Angenommen ist der Umlauf nur, wenn alle zustimmen; eine Enthaltung zählt wie keine Zustimmung.',
  MEHRHEIT: 'Angenommen bei mehr Zustimmung als Ablehnung, wenn mindestens die Hälfte abstimmt.',
  ZWEIDRITTEL: 'Angenommen ist der Umlauf, sobald zwei Drittel der Vorstandsmitglieder zugestimmt haben; Enthaltung und fehlende Stimme zählen nicht als Zustimmung.',
};

export function UmlaufStarten({ thema, onClose, onFertig }: {
  thema?: { id: number; titel: string; beschreibung: string | null; betrag?: number | null } | null; onClose: () => void; onFertig: (id: number) => void;
}) {
  const [v, setV] = useState<Vorlage | null>(null);
  const [f, setF] = useState({ titel: thema?.titel ?? '', text: '', begruendung: thema?.beschreibung ?? '', betrag: thema?.betrag == null ? '' : String(thema.betrag).replace('.', ','), frist: '', grundlage: '', folge: false, folge_titel: '', folge_adrnr: '', folge_faellig: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Anlagen, die mit dem Start abgelegt werden (Dateien nach Paperless, Links verknüpft) */
  const [anl, setAnl] = useState<UmlaufAnlagenNeu>(UMLAUF_ANLAGEN_LEER);
  useEffect(() => {
    api.get<Vorlage>(`${VS}/umlauf/vorlage`).then((r) => { setV(r); setF((x) => ({ ...x, frist: x.frist || r.frist, grundlage: x.grundlage || r.cfg.grundlage || '' })); }).catch((e) => setFehler((e as Error).message));
  }, []);
  const betrag = zahlLesen(f.betrag);
  const zuHoch = betrag != null && v?.cfg.betrag_max != null && betrag > v.cfg.betrag_max;
  const ohne = v?.berechtigte.filter((b) => !b.login) ?? [];
  const anzahl = v?.berechtigte.length ?? 0;
  const noetig = Math.ceil((anzahl * 2) / 3);
  const blockiert = !!v && anzahl - ohne.length < noetig;
  const ok = !!v && f.titel.trim() && f.text.trim() && /^\d{4}-\d{2}-\d{2}$/.test(f.frist) && !zuHoch && !blockiert && (betrag == null || !Number.isNaN(betrag))
    && (!f.folge || (f.folge_titel.trim() && f.folge_adrnr));

  async function starten() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ id: number; text: string; hinweise: string[] }>(`${VS}/umlauf`, {
        thema_id: thema?.id ?? null, titel: f.titel, text: f.text, begruendung: f.begruendung || null, betrag, frist: f.frist, grundlage: f.grundlage.trim() || null,
        folge_titel: f.folge ? f.folge_titel : null, folge_adrnr: f.folge ? f.folge_adrnr : null, folge_faellig: f.folge ? f.folge_faellig || null : null,
        dateien: anl.dateien.map(({ name, data }) => ({ name, data })), links: anl.links.map((l) => ({ url: l.url, bezeichnung: l.bezeichnung || null })),
      });
      toast([r.text, ...r.hinweise].join(' '), r.hinweise.length ? 8000 : 4000);
      onFertig(r.id);
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }

  return (
    <Dialog open headerText={thema ? `Online abstimmen: ${thema.titel}` : 'Umlaufbeschluss starten'} onClose={onClose} style={{ width: DIALOG_BREITE.XL }}
            footer={<FussLeiste endContent={<><Button design="Emphasized" icon="paper-plane" disabled={!ok || busy} onClick={starten}>Umlauf starten</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {!v ? <BusyIndicator active /> : (<>
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Für Kleinigkeiten zwischen den Sitzungen, z. B. Balleinkauf.
          {v.cfg.betrag_max != null ? ` Bis ${eur(v.cfg.betrag_max)}.` : ''} Satzungsfragen, Personal, Beiträge und Ausschlüsse gehören in die Sitzung.
          Jede Stimme „In Sitzung besprechen“ beendet den Umlauf. Das Ergebnis kommt automatisch ins nächste Protokoll.
        </MessageStrip>
        {blockiert && (
          <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>
            Nur {anzahl - ohne.length} von {anzahl} Vorstandsmitgliedern haben einen Portalzugang – nötig sind {noetig} Zustimmungen. Bitte in der Sitzung beschließen.
          </MessageStrip>
        )}
        <div className="portal-vs__umlauf-spalten">
        <FormGrid>
          <FieldBox label="Titel" required wide><Input value={f.titel} maxlength={200} onInput={(e) => setF({ ...f, titel: e.target.value })} style={{ width: '100%' }} /></FieldBox>
          <FieldBox label="Wortlaut des Beschlusses" required wide>
            <TextArea rows={3} growing growingMaxRows={8} value={f.text} placeholder="z. B. Der Vorstand beschließt, neue Netze für die Plätze 1–3 für 450 € zu kaufen."
                      onInput={(e) => setF({ ...f, text: e.target.value })} />
            <Text className="portal-muted portal-small">Abgestimmt wird über genau diesen Text – nach dem Start lässt er sich nicht mehr ändern.</Text>
          </FieldBox>
          <FieldBox label="Begründung" wide>
            <TextArea rows={2} growing growingMaxRows={8} value={f.begruendung} placeholder="Warum, warum jetzt, Angebot …" onInput={(e) => setF({ ...f, begruendung: e.target.value })} />
          </FieldBox>
          <FieldBox label={`Betrag (€)${v.cfg.betrag_max != null ? `, höchstens ${eur(v.cfg.betrag_max)}` : ''}`}>
            <Input value={f.betrag} placeholder="leer = kein Betrag" valueState={zuHoch ? 'Negative' : 'None'} onInput={(e) => setF({ ...f, betrag: e.target.value })}
                   valueStateMessage={<div>Über der Grenze für Umlaufbeschlüsse – bitte in der Sitzung beschließen.</div>} />
          </FieldBox>
          <FieldBox label="Angenommen, wenn" wide>
            <Text>zwei Drittel der Vorstandsmitglieder zugestimmt haben – hier {noetig} von {anzahl}.</Text>
            <Text className="portal-muted portal-small">Sobald die Zahl erreicht ist, steht das Ergebnis fest, auch vor Fristende. Enthaltung und fehlende Stimme zählen nicht als Zustimmung.{ohne.length ? ` Ohne Portalzugang: ${ohne.map((x) => x.name).join(', ')}.` : ''}</Text>
          </FieldBox>
          <FieldBox label="Abstimmen bis (einschließlich)" required>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.frist} minDate={v.frist_min} maxDate={v.frist_max} onChange={(e) => setF({ ...f, frist: e.detail.value })} />
          </FieldBox>
          <FieldBox label="Folgeaufgabe nach Annahme" wide>
            <SegmentedButton accessibleName="Folgeaufgabe" onSelectionChange={(e) => setF({ ...f, folge: (e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.f === 'ja' })}>
              <SegmentedButtonItem data-f="nein" selected={!f.folge}>keine</SegmentedButtonItem>
              <SegmentedButtonItem data-f="ja" selected={f.folge}>Aufgabe anlegen</SegmentedButtonItem>
            </SegmentedButton>
          </FieldBox>
          {f.folge && (<>
            <FieldBox label="Was ist zu tun" required><Input value={f.folge_titel} placeholder="z. B. Netze bestellen" onInput={(e) => setF({ ...f, folge_titel: e.target.value })} /></FieldBox>
            <FieldBox label="Wer" required>
              <Select onChange={(e) => setF({ ...f, folge_adrnr: (e.detail.selectedOption as HTMLElement).dataset.a ?? '' })}>
                <Option data-a="" selected={!f.folge_adrnr}>– bitte wählen –</Option>
                {v.personen.map((p) => <Option key={p.adrnr} data-a={p.adrnr} selected={f.folge_adrnr === p.adrnr}>{p.name}</Option>)}
              </Select>
            </FieldBox>
            <FieldBox label="Bis"><DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={f.folge_faellig} onChange={(e) => setF({ ...f, folge_faellig: e.detail.value })} /></FieldBox>
          </>)}
        </FormGrid>
        <UmlaufAnlagen neu={anl} setNeu={setAnl} titel={`Umlaufbeschluss${f.titel.trim() ? ` „${f.titel.trim()}“` : ''}`} />
        </div>
        <Text className="portal-muted" style={{ display: 'block', marginTop: '0.75rem' }}>
          Abstimmen: {v.berechtigte.map((b) => `${b.name}${b.login ? '' : ' (ohne Zugang)'}`).join(', ') || 'niemand – Vorstandsgruppe prüfen'}. Sie bekommen eine E-Mail und eine Nachricht aufs Handy;
          am letzten Tag erinnert das Portal, wer noch nicht abgestimmt hat.{thema ? ' Anlagen des Themas sehen alle, die abstimmen.' : ' Für Anlagen und Rückfragen entsteht ein Thema im Parkplatz.'}
        </Text>
      </>)}
    </Dialog>
  );
}

// ---------------------------------------------------------------- Abstimmen (Detail)

interface DetailDaten { umlauf: Umlauf; berechtigt: boolean; pflege: boolean; lesen: boolean; ich: { adrnr: string; name: string } | null; anlagen: UmlaufAnlage[]; anlagen_rw?: boolean }

/** Ansicht eines Umlaufs mit eigener Stimme – im Dialog (Vorstandssitzungen) und als Seite (Handy) */
export function UmlaufAnsicht({ id, handy, onGeaendert, onThema }: { id: number; handy?: boolean; onGeaendert?: () => void; onThema?: (id: number) => void }) {
  const navigate = useNavigate();
  const [d, setD] = useState<DetailDaten | null>(null);
  const [k, setK] = useState('');
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [pdf, setPdf] = useState(false);
  const [zurueck, setZurueck] = useState<string | null>(null);
  /** schmal (Handy, enger Dialog): Anlagen unter dem Wortlaut statt rechts daneben */
  const schmal = useKlein(899) || !!handy;
  const laden = useCallback(() => api.get<DetailDaten>(`${VS}/umlauf/${id}`).then(setD).catch((e) => setFehler((e as Error).message)), [id]);
  useEffect(() => { laden(); }, [laden]);
  async function lauf(fn: () => Promise<{ text: string; hinweise?: string[] }>) {
    setBusy(true); setFehler(null);
    try {
      const r = await fn();
      toast([r.text, ...(r.hinweise ?? [])].join(' '), 6000);
      setK('');
      await laden();
      onGeaendert?.();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  if (!d) return fehler ? <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip> : <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />;
  const u = d.umlauf;
  const abstimmen = (s: UmlaufStimme) => {
    if (s === 'SITZUNG' && !k.trim()) { setFehler('Bitte kurz begründen, warum das Thema in die Sitzung soll (Feld Kommentar).'); return; }
    void lauf(() => api.post(`${VS}/umlauf/${u.id}/stimme`, { stimme: s, kommentar: k.trim() || null, weg: handy ? 'HANDY' : 'PORTAL' }));
  };
  const anlagen = <UmlaufAnlagen umlaufId={u.id} titel={`Umlaufbeschluss „${u.titel}“`} anlagen={d.anlagen} rw={!!d.anlagen_rw} onGeaendert={laden} />;
  return (
    <div className={schmal ? undefined : 'portal-vs__umlauf-spalten'}>
    <div className="portal-sig__seite" style={handy ? undefined : { maxWidth: 'none', margin: 0 }}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
      <div className="portal-vs__umlauf-kopf">
        <Title level="H3">{u.nr ? `${u.nr} · ` : ''}{u.titel}</Title>
        <ObjectStatus state={UMLAUF_STATE[u.status]} inverted>{u.status_text}</ObjectStatus>
      </div>
      <Text className="portal-muted">
        Gestartet {dat(u.erstellt_am.slice(0, 10))} von {u.antragsteller} · abstimmen bis {dat(u.frist)} · {REGEL_KURZ[u.regel]}{u.grundlage ? ` (${u.grundlage})` : ''}
        {u.betrag != null ? ` · ${eur(u.betrag)}` : ''}
      </Text>
      <section className="portal-sig__beschluss">
        <strong>Wortlaut</strong>
        <FormatText text={u.text} />
        {u.begruendung && <><span className="portal-muted portal-small">Begründung</span><FormatText text={u.begruendung} kompakt /></>}
        {u.folge && <span className="portal-small">Nach Annahme: Aufgabe „{u.folge.titel}“ für {u.folge.name ?? '–'}{u.folge.faellig ? ` bis ${dat(u.folge.faellig)}` : ''}</span>}
      </section>
      {schmal && anlagen}
      {u.ergebnis_text && <MessageStrip design={u.status === 'ANGENOMMEN' ? 'Positive' : u.status === 'ZURUECKGEZOGEN' ? 'Information' : 'Critical'} hideCloseButton>{u.ergebnis_text}</MessageStrip>}

      {u.darf_abstimmen && (
        <section className="portal-sig__block">
          <Title level="H4">Deine Stimme{d.ich ? ` (${d.ich.name})` : ''}</Title>
          {u.meine && <Text>Bisher: <strong>{STIMMEN.find((x) => x.s === u.meine)?.text}</strong> – bis zum Abschluss änderbar, es gilt die letzte Stimme.</Text>}
          <TextArea rows={2} growing value={k} maxlength={2000} placeholder="Kommentar (optional, bei „In Sitzung besprechen“ Pflicht) – erscheint auch beim Thema" onInput={(e) => setK(e.target.value)} />
          <div className="portal-sig__gross portal-vs__umlauf-wahl">
            {STIMMEN.map((x) => (
              <Button key={x.s} icon={x.icon} design={u.meine === x.s ? (x.design === 'Default' ? 'Emphasized' : x.design) : 'Default'} disabled={busy} aria-pressed={u.meine === x.s}
                      onClick={() => abstimmen(x.s)}>{x.text}</Button>
            ))}
          </div>
          <Text className="portal-muted portal-small">
            {REGEL_LANG[u.regel]}
            {' '}„In Sitzung besprechen“ beendet den Umlauf sofort.
          </Text>
        </section>
      )}
      {!u.darf_abstimmen && u.status === 'OFFEN' && (
        <Text className="portal-muted">{d.berechtigt ? `Die Frist ist am ${dat(u.frist)} abgelaufen – das Ergebnis folgt mit dem nächsten Lauf.` : 'Abstimmen können nur die Vorstandsmitglieder, die beim Start dabei waren.'}</Text>
      )}

      <section className="portal-sig__block">
        <Title level="H4">Stimmen ({u.zaehlung.abgegeben} von {u.zaehlung.berechtigt})</Title>
        <div className="portal-sig__liste">
          {u.personen.map((p) => (
            <div key={p.adrnr} className="portal-sig__zeile">
              <span className="portal-sig__name">{p.name}{p.rolle ? <span className="portal-muted"> · {p.rolle}</span> : null}</span>
              {p.stimme ? <ObjectStatus state={STIMME_STATE[p.stimme]} inverted>{p.stimme_text}</ObjectStatus> : <span className="portal-muted">noch keine Stimme</span>}
              {p.am && <span className="portal-muted portal-small">{zeit(p.am)} Uhr</span>}
              {p.kommentar && <span className="portal-sig__kommentar">„{p.kommentar}“</span>}
            </div>
          ))}
        </div>
        {u.verlauf.length > u.zaehlung.abgegeben && (
          <details className="portal-small"><summary>Verlauf aller Stimmen ({u.verlauf.length})</summary>
            {[...u.verlauf].reverse().map((s) => <div key={s.id}>{zeit(s.erstellt_am)} Uhr · {s.name}: {s.stimme_text}{s.weg === 'HANDY' ? ' (Handy)' : ''}{s.kommentar ? ` – „${s.kommentar}“` : ''}</div>)}
          </details>
        )}
      </section>

      {(d.lesen || d.pflege) && (
        <div className="portal-sig__paperless">
          {d.lesen && (onThema
            ? <Button design="Transparent" icon="bookmark" onClick={() => onThema(u.thema_id)}>Thema „{u.thema_titel}“</Button>
            : <Button design="Transparent" icon="bookmark" onClick={() => navigate('/tco/vorstand?tab=themen')}>Themenparkplatz</Button>)}
          {u.sitzung && <Button design="Transparent" icon="meeting-room" onClick={() => navigate(`/tco/vorstand/${u.sitzung!.id}`)}>Im Protokoll {u.sitzung.nr}</Button>}
          {d.lesen && <Button design="Transparent" icon="pdf-attachment" onClick={() => setPdf(true)}>Stimmliste (PDF)</Button>}
          {d.pflege && u.status === 'OFFEN' && u.zaehlung.fehlen.length > 0 && (
            <Button design="Transparent" icon="bell" disabled={busy} onClick={() => lauf(() => api.post(`${VS}/umlauf/${u.id}/erinnern`))}>Erinnern ({u.zaehlung.fehlen.length})</Button>
          )}
          {u.status === 'OFFEN' && (u.eigenes || d.pflege) && <Button design="Transparent" icon="undo" disabled={busy} onClick={() => setZurueck('')}>Zurückziehen</Button>}
          {d.pflege && u.status !== 'OFFEN' && u.status !== 'ZURUECKGEZOGEN' && (
            u.paperless_id
              ? <Text className="portal-muted portal-small"><Icon name="document" /> In Paperless (DOKID {String(u.paperless_id).padStart(6, '0')})</Text>
              : <Button design="Transparent" icon="upload" disabled={busy} onClick={() => lauf(() => api.post(`${VS}/umlauf/${u.id}/paperless`))}>In Paperless ablegen</Button>
          )}
          {d.lesen && <ChangeHistoryButton objectType="VS_UMLAUF" objectKey={String(u.id)} />}
        </div>
      )}
      {u.paperless_fehler && !u.paperless_id && <MessageStrip design="Critical" hideCloseButton>Paperless: {u.paperless_fehler}</MessageStrip>}
      {pdf && <PdfDialog url={`${VS}/umlauf/${u.id}/pdf`} title={`Stimmliste ${u.nr ?? u.titel}`} filename={`Umlaufbeschluss ${(u.nr ?? u.titel).replace('/', '-')}.pdf`} onClose={() => setPdf(false)} />}
      {zurueck !== null && (
        <Dialog open headerText="Umlauf zurückziehen" onClose={() => setZurueck(null)}
                footer={<FussLeiste endContent={<>
                  <Button design="Emphasized" disabled={busy} onClick={() => { const g = zurueck; setZurueck(null); void lauf(() => api.post(`${VS}/umlauf/${u.id}/zurueckziehen`, { grund: g || null })); }}>Zurückziehen</Button>
                  <Button onClick={() => setZurueck(null)}>Abbrechen</Button></>} />}>
          <Text>Die Abstimmung endet ohne Ergebnis; das Thema liegt wieder im Parkplatz. Grund (optional):</Text>
          <Input value={zurueck} style={{ width: '100%', marginTop: '0.5rem' }} onInput={(e) => setZurueck(e.target.value)} />
        </Dialog>
      )}
    </div>
    {!schmal && anlagen}
    </div>
  );
}

/** Seite für Handy, E-Mail und Arbeitsvorrat: /tco/umlauf?u=<id> */
export function UmlaufSeite() {
  const [params] = useSearchParams();
  const id = Number(params.get('u')) || 0;
  return (
    <AppPage title="Umlaufbeschluss" subtitle="Online abstimmen zwischen den Sitzungen">
      {id ? <UmlaufAnsicht id={id} handy /> : <MessageStrip design="Negative" hideCloseButton>Dieser Link ist unvollständig.</MessageStrip>}
    </AppPage>
  );
}

// ---------------------------------------------------------------- Reiter in den Vorstandssitzungen

interface ListeDaten { umlaeufe: Umlauf[]; zaehler: { offen: number; meine: number; uebertrag: number }; pflege: boolean }

export function UmlaufReiter({ onFehler, onThema, onGeaendert }: { onFehler: (t: string) => void; onThema: (id: number) => void; onGeaendert: () => void }) {
  const [params, setParams] = useSearchParams();
  const gewaehlt = Number(params.get('umlauf')) || null;
  const [filter, setFilter] = useState<'OFFEN' | 'ABGESCHLOSSEN' | ''>('');
  const [suche, setSuche] = useState('');
  const [d, setD] = useState<ListeDaten | null>(null);
  const [neu, setNeu] = useState(false);
  const laden = useCallback(() => api.get<ListeDaten>(`${VS}/umlauf${qs({ status: filter || undefined, suche: suche.trim() || undefined })}`).then(setD).catch((e) => onFehler((e as Error).message)), [filter, suche, onFehler]);
  useEffect(() => { const t = setTimeout(laden, suche ? 250 : 0); return () => clearTimeout(t); }, [laden, suche]);
  const waehlen = (id: number | null) => { const p = new URLSearchParams(params); if (id) p.set('umlauf', String(id)); else p.delete('umlauf'); setParams(p, { replace: true }); };
  const spalten: AnalyticalTableColumnDefinition[] = [
    { Header: 'Umlauf', accessor: 'titel', minWidth: 240, Cell: ({ row }: Cell) => (
      <span className="portal-vs__zelle2"><Link onClick={() => waehlen(row.original.id)}>{row.original.nr ? `${row.original.nr} · ` : ''}{row.original.titel}</Link>
        <span className="portal-muted">{row.original.antragsteller} · {dat((row.original as Umlauf).erstellt_am.slice(0, 10))}</span></span>) },
    { Header: 'Frist', accessor: 'frist', width: 110, Cell: ({ value }: Cell) => dat(value) },
    { Header: 'Stimmen', id: 'stimmen', width: 190, Cell: ({ row }: Cell) => {
      const z = (row.original as Umlauf).zaehlung;
      return <span>{z.abgegeben}/{z.berechtigt} · <span style={{ color: 'var(--sapPositiveTextColor)' }}>{z.zustimmung} ✓</span>{z.ablehnung ? ` · ${z.ablehnung} ✗` : ''}{z.enthaltung ? ` · ${z.enthaltung} ○` : ''}</span>;
    } },
    { Header: 'Meine', accessor: 'meine', width: 130, Cell: ({ row }: Cell) => {
      const u = row.original as Umlauf;
      return u.meine ? STIMMEN.find((x) => x.s === u.meine)?.text : u.darf_abstimmen ? <ObjectStatus state="Critical">offen</ObjectStatus> : '–';
    } },
    { Header: 'Stand', accessor: 'status_text', width: 190, Cell: ({ row }: Cell) => <ObjectStatus state={UMLAUF_STATE[(row.original as Umlauf).status]} inverted>{row.original.status_text}</ObjectStatus> },
    { Header: 'Protokoll', id: 'sitzung', width: 120, Cell: ({ row }: Cell) => (row.original.sitzung ? row.original.sitzung.nr : (row.original as Umlauf).status === 'OFFEN' || (row.original as Umlauf).status === 'ZURUECKGEZOGEN' ? '–' : <span className="portal-muted">folgt</span>) },
  ];
  return (
    <Section flush plain>
      <div className="portal-vs__filter">
        <SegmentedButton accessibleName="Umlaufbeschlüsse" onSelectionChange={(e) => setFilter(((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.f ?? '') as typeof filter)}>
          <SegmentedButtonItem data-f="" selected={filter === ''}>Alle</SegmentedButtonItem>
          <SegmentedButtonItem data-f="OFFEN" selected={filter === 'OFFEN'}>Laufend{d ? ` (${d.zaehler.offen})` : ''}</SegmentedButtonItem>
          <SegmentedButtonItem data-f="ABGESCHLOSSEN" selected={filter === 'ABGESCHLOSSEN'}>Abgeschlossen</SegmentedButtonItem>
        </SegmentedButton>
        <Input placeholder="Suche in Titel, Wortlaut, Begründung" value={suche} showClearIcon onInput={(e) => setSuche(e.target.value)} style={{ width: '18rem' }} />
        <span style={{ flex: 1 }} />
        <Button design="Emphasized" icon="paper-plane" onClick={() => setNeu(true)}>Umlaufbeschluss starten</Button>
      </div>
      {d && d.zaehler.meine > 0 && <MessageStrip design="Critical" hideCloseButton style={{ margin: '0.5rem 0' }}>Bei {d.zaehler.meine} laufenden Umläufen fehlt deine Stimme.</MessageStrip>}
      {d && d.zaehler.uebertrag > 0 && <MessageStrip design="Information" hideCloseButton style={{ margin: '0.5rem 0' }}>
        {d.zaehler.uebertrag} abgeschlossene{d.zaehler.uebertrag === 1 ? 'r Umlauf ist' : ' Umläufe sind'} noch in keinem Protokoll – sie kommen mit der nächsten Vorstandssitzung automatisch in die Tagesordnung.
      </MessageStrip>}
      {!d ? <BusyIndicator active /> : !d.umlaeufe.length ? <Empty>Noch keine Umlaufbeschlüsse. Kleinigkeiten zwischen den Sitzungen lassen sich hier oder aus einem Thema im Parkplatz online entscheiden.</Empty>
        : <ResponsiveTable columns={spalten} data={d.umlaeufe} titelSpalten={1} visibleRows={Math.min(Math.max(d.umlaeufe.length, 3), 20)} />}
      {gewaehlt && (
        <Dialog open headerText="Umlaufbeschluss" onClose={() => waehlen(null)} style={{ width: DIALOG_BREITE.XL }}
                footer={<FussLeiste endContent={<Button onClick={() => waehlen(null)}>Schließen</Button>} />}>
          <UmlaufAnsicht id={gewaehlt} onGeaendert={() => { laden(); onGeaendert(); }} onThema={(tid) => { waehlen(null); onThema(tid); }} />
        </Dialog>
      )}
      {neu && <UmlaufStarten onClose={() => setNeu(false)} onFertig={(id) => { setNeu(false); laden(); onGeaendert(); waehlen(id); }} />}
    </Section>
  );
}

// ---------------------------------------------------------------- Meine Aufgaben

/** Abschnitt „Offene Abstimmungen“ in Meine Aufgaben – laufende Umläufe ohne oder mit änderbarer eigener Stimme */
export function MeineAbstimmungen() {
  const navigate = useNavigate();
  const [l, setL] = useState<Umlauf[] | null>(null);
  useEffect(() => { api.get<{ umlaeufe: Umlauf[] }>(`${VS}/meine/umlauf`).then((r) => setL(r.umlaeufe)).catch(() => setL([])); }, []);
  if (!l?.length) return null;
  return (
    <Section title="Offene Abstimmungen (Umlaufbeschluss)" count={l.length}>
      <div className="portal-vs__aliste" role="list">
        {l.map((u) => (
          <div key={u.id} role="listitem" tabIndex={0} className="portal-vs__azeile" onClick={() => navigate(umlaufPfad(u.id))}
               onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(umlaufPfad(u.id)); } }}>
            <span className="portal-vs__azeile-kopf"><b>{u.titel}</b><ObjectStatus state={u.meine ? 'Positive' : 'Critical'} inverted>{u.meine ? STIMMEN.find((x) => x.s === u.meine)?.text : 'Stimme fehlt'}</ObjectStatus></span>
            <span className="portal-vs__azeile-info"><span>bis {dat(u.frist)}</span><span className="portal-muted">{u.zaehlung.abgegeben} von {u.zaehlung.berechtigt} haben abgestimmt · von {u.antragsteller}</span></span>
          </div>
        ))}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- Hinweis in der Sitzung: abgeschlossene Umläufe übernehmen

/** Streifen in der Sitzung: VS – abgeschlossene Umläufe übernehmen; ordentliche GV – Liste der Umlaufbeschlüsse seit der letzten GV erneuern */
export function UmlaufUebertrag({ sitzungId, rw, onUebernehmen }: { sitzungId: number; rw: boolean; onUebernehmen: (fn: () => Promise<{ text: string }>) => void }) {
  type Stand = { ausstehend: number; naechste: boolean; gv?: { anzahl: number; aktuell: boolean; vorhanden: boolean; von: string; bis: string } };
  const [d, setD] = useState<Stand | null>(null);
  const laden = useCallback(() => api.get<Stand>(`${VS}/sitzungen/${sitzungId}/umlauf`).then(setD).catch(() => setD(null)), [sitzungId]);
  useEffect(() => { laden(); }, [laden]);
  if (!rw || !d) return null;
  const los = () => onUebernehmen(async () => { const r = await api.post<{ text: string }>(`${VS}/sitzungen/${sitzungId}/umlauf`); await laden(); return r; });
  if (d.gv) {
    // GV: nur melden, wenn die Liste fehlt (es gibt Beschlüsse) oder nicht mehr stimmt
    if (d.gv.aktuell || (!d.gv.vorhanden && !d.gv.anzahl)) return null;
    return (
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
        {d.gv.anzahl === 1 ? 'Ein angenommener Umlaufbeschluss' : `${d.gv.anzahl} angenommene Umlaufbeschlüsse`} seit der letzten Generalversammlung ({dat(d.gv.von)} bis {dat(d.gv.bis)})
        {d.gv.vorhanden ? ' – die Liste in der Tagesordnung ist nicht mehr aktuell.' : ' – bei Bedarf als eigenen Punkt nach dem Bericht des Präsidenten aufnehmen (optional).'}
        <Button design="Transparent" icon="approvals" style={{ marginLeft: '0.5rem' }} onClick={los}>{d.gv.vorhanden ? 'Liste erneuern' : 'Als Punkt aufnehmen'}</Button>
      </MessageStrip>
    );
  }
  if (!d.ausstehend) return null;
  const n = d.ausstehend;
  return (
    <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
      {n === 1 ? 'Ein abgeschlossener Umlaufbeschluss steht' : `${n} abgeschlossene Umlaufbeschlüsse stehen`} noch in keinem Protokoll.
      <Button design="Transparent" icon="approvals" style={{ marginLeft: '0.5rem' }} onClick={los}>In diese Sitzung übernehmen</Button>
    </MessageStrip>
  );
}
