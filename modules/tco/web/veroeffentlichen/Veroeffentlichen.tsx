import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ImmichAuswahl } from '../immich/ImmichAuswahl';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Button, CheckBox, DateTimePicker, Dialog, FlexBox, Input, Label, Link, List, ListItemStandard, MessageStrip, MultiComboBox, MultiComboBoxItem, ObjectStatus,
  RadioButton, SegmentedButton, SegmentedButtonItem, Text, TextArea,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { fehlerMelden } from '@core/fehler';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { MasterDetail } from '@core/components/MasterDetail';
import { ObjectHeader } from '@core/components/ObjectHeader';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { TCO } from '../util';
import { FormatEditor, FormatText } from '../vorstand/FormatText';
import { fotoVerkleinern } from '../instandhaltung/foto';
import {
  altText, BILDER_MAX, galerieSpalten, IG_HASHTAGS_MAX, IG_TEXT_MAX, igHashtags, igZuschnitt, KANAL_STATUS_TEXT, KANAL_TEXT, KANAL_TEXT_MAX, kategorienAutomatisch, STATUS_TEXT, ZUORDNUNG, ZUORDNUNG_KEYS,
  type Bildrechte, type Kanal, type KanalStatus, type PersonInfo, type Status, type WpKategorie, type Zuordnung, type ZuordnungKey,
} from '../../server/veroeffentlichen/regeln';
import './veroeffentlichen.css';

/**
 * App „Veröffentlichen“ (Mitglieder → Veröffentlichen, Issue 697–699): Beiträge einmal schreiben, Bildrechte prüfen, im
 * Vier-Augen-Prinzip freigeben und auf die Homepage (WordPress), die Facebook-Seite und zu Instagram übertragen. Links die Beiträge (zur Freigabe zuerst),
 * rechts der Beitrag: 1. Inhalt, 2. Bilder und Bildrechte, 3. Kanäle und Zeitpunkt, 4. Freigabe – daneben die Vorschau.
 */
const V = `${TCO}/veroeffentlichen`;

type State = 'None' | 'Information' | 'Positive' | 'Critical' | 'Negative';
interface KanalZeile {
  kanal: Kanal; aktiv: boolean; text: string | null; kategorien: number[] | null; status: KanalStatus;
  extern_id: string | null; extern_link: string | null; extern_status: string | null; fehler: string | null; veroeffentlicht_am: string | null;
}
interface Bild { id: number; pos: number; dateiname: string; alt: string | null; groesse: number; personen: boolean | null; extern_ok: boolean; markiert: PersonInfo[] }
interface Darf { edit: boolean; freigeben: boolean; freigabe_grund?: string | null; schnittstellen?: boolean }
interface Beitrag {
  id: number; titel: string; text: string; link: string | null; herkunft: string; status: Status; geplant_am: string | null;
  rueckgabe_text: string | null; rueckgabe_am: string | null; rueckgabe_von: string | null; eingereicht_am: string | null; eingereicht_von: string | null;
  freigegeben_am: string | null; freigegeben_von: string | null; veroeffentlicht_am: string | null; erstellt_von: string | null; geaendert_am: string; geaendert_von: string | null;
  bilder: Bild[]; kanaele: KanalZeile[]; bildrechte: Bildrechte; fehlt: string[]; zuordnung: ZuordnungKey[]; html: string; jahr: number; facebook_text: string; instagram_text: string; darf: Darf; meldung?: string;
  /** Album der Veranstaltung in Immich (Beitrag aus einem Termin mit Bildern) */
  immich_album?: string | null;
}
interface ListenZeile {
  id: number; titel: string; status: Status; geplant_am: string | null; veroeffentlicht_am: string | null; geaendert_am: string; erstellt_von: string | null; bilder: number;
  rueckgabe_text: string | null; kanaele: { kanal: Kanal; status: KanalStatus; link: string | null; fehler: string | null }[];
}
interface Cfg { wp_status: 'draft' | 'publish'; wp_zuordnung: Zuordnung }
interface Uebersicht { liste: ListenZeile[]; cfg: Cfg; kanaele_fertig: Kanal[]; wordpress: boolean; facebook: boolean; immich: boolean; darf: Darf }
/** Kategorien der Homepage mit der gültigen Zuordnung (leer, wenn WordPress nicht erreichbar ist – dann steht der Grund im Hinweis) */
interface Kategorien { kategorien: WpKategorie[]; zuordnung: Partial<Record<ZuordnungKey, number[]>>; hinweis: string | null }
interface Person { adrnr: string; name: string; minderjaehrig: boolean; einwilligung: boolean }
type Filter = 'alle' | 'entwurf' | 'freigabe' | 'geplant' | 'fertig' | 'fehler';

const STATUS_STATE: Record<Status, State> = { ENTWURF: 'None', ZUR_FREIGABE: 'Critical', GEPLANT: 'Information', VEROEFFENTLICHT: 'Positive' };
const KANAL_STATE: Record<KanalStatus, State> = { OFFEN: 'None', OK: 'Positive', FEHLER: 'Negative', ZURUECKGENOMMEN: 'None' };
const KANAL_KURZ: Record<Kanal, string> = { WORDPRESS: 'W', FACEBOOK: 'f', INSTAGRAM: 'IG' };
const zeit = (ts: string | null | undefined) => (ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }) : '');
/** ISO-Zeitpunkt ↔ Wert des DateTimePickers (Ortszeit, yyyy-MM-ddTHH:mm) */
const lokal = (ts: string | null) => {
  if (!ts) return '';
  const d = new Date(ts), z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
};
const iso = (wert: string) => (wert ? new Date(wert).toISOString() : null);
const hatFehler = (z: ListenZeile) => z.kanaele.some((k) => k.status === 'FEHLER');
const passt = (z: ListenZeile, f: Filter) => f === 'alle' || (f === 'entwurf' && z.status === 'ENTWURF') || (f === 'freigabe' && z.status === 'ZUR_FREIGABE')
  || (f === 'geplant' && z.status === 'GEPLANT') || (f === 'fertig' && z.status === 'VEROEFFENTLICHT') || (f === 'fehler' && hatFehler(z));

/** Mehrfachauswahl der Kategorien aus WordPress */
function KategorienWahl({ kategorien, wahl, name, disabled, onChange }: { kategorien: WpKategorie[]; wahl: number[]; name: string; disabled?: boolean; onChange: (ids: number[]) => void }) {
  return (
    <MultiComboBox style={{ width: '100%' }} accessibleName={name} disabled={disabled || !kategorien.length} placeholder="keine" noTypeahead
                   onSelectionChange={(e) => onChange(e.detail.items.map((x) => Number((x as HTMLElement).dataset.k)).filter(Boolean))}>
      {kategorien.map((k) => <MultiComboBoxItem key={k.id} data-k={k.id} text={k.name} selected={wahl.includes(k.id)} />)}
    </MultiComboBox>
  );
}

function KanalMarke({ kanal, aus }: { kanal: Kanal; aus?: boolean }) {
  return <span className={`pub-kanal pub-kanal--${kanal.toLowerCase()}${aus ? ' pub-kanal--aus' : ''}`} title={KANAL_TEXT[kanal]} aria-label={KANAL_TEXT[kanal]}>{KANAL_KURZ[kanal]}</span>;
}

export function Veroeffentlichen() {
  const params = useParams();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const id = Number(params.id) || null;
  const [u, setU] = useState<Uebersicht | null>(null);
  const [filter, setFilter] = useState<Filter>(() => (['entwurf', 'freigabe', 'geplant', 'fertig', 'fehler'].includes(query.get('filter') ?? '') ? query.get('filter') as Filter : 'alle'));
  const [error, setError] = useState<string | null>(null);
  const [dlg, setDlg] = useState<'vorlage' | 'cfg' | 'bausteine' | null>(null);

  const laden = useCallback(() => api.get<Uebersicht>(V).then(setU).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { laden(); }, [laden]);
  const oeffnen = (n: number | null) => navigate(n ? `/tco/veroeffentlichen/${n}` : '/tco/veroeffentlichen');

  async function neu(body: Record<string, unknown> = {}) {
    setError(null);
    try {
      const r = await api.post<{ id: number }>(V, body);
      await laden();
      setFilter('alle');
      oeffnen(r.id);
    } catch (e) { setError((e as Error).message); }
  }

  const zahl = (f: Filter) => u?.liste.filter((z) => passt(z, f)).length ?? 0;
  const liste = u?.liste.filter((z) => passt(z, filter)) ?? [];
  const darf = u?.darf ?? { edit: false, freigeben: false };
  return (
    <AppPage title="Veröffentlichen" subtitle="Beiträge einmal schreiben, Bildrechte prüfen, im Vier-Augen-Prinzip freigeben und auf der Homepage und der Facebook-Seite veröffentlichen"
             actions={(
               <>
                 {darf.freigeben && <Button icon="action-settings" design="Transparent" onClick={() => setDlg('cfg')}>Einstellungen</Button>}
                 {darf.freigeben && <Button icon="world" design="Transparent" tooltip="Was die Homepage aus dem Portal holt: Termine, Mitmachen, Ergebnisse, Sponsoren" onClick={() => setDlg('bausteine')}>Homepage-Bausteine</Button>}
                 {darf.edit && <Button icon="copy" onClick={() => setDlg('vorlage')}>Aus Termin / Spielbericht</Button>}
                 {darf.edit && <Button icon="add" design="Emphasized" onClick={() => neu()}>Neuer Beitrag</Button>}
               </>
             )}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {u && !u.wordpress && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Die Homepage ist noch nicht angebunden – Beiträge lassen sich vorbereiten und freigeben, aber nicht übertragen.
          {' '}{darf.schnittstellen ? <Link onClick={() => navigate('/admin/schnittstellen')}>Administration → Schnittstellen → Homepage</Link> : 'Einrichten unter Administration → Schnittstellen → Homepage.'}
        </MessageStrip>
      )}
      <div className="pub-kacheln" role="group" aria-label="Beiträge filtern">
        {([['alle', 'Alle', 'None'], ['freigabe', 'warten auf Freigabe', 'Critical'], ['entwurf', 'Entwürfe', 'None'], ['geplant', 'geplant', 'Information'],
          ['fertig', 'veröffentlicht', 'Positive'], ['fehler', 'Fehler bei der Übertragung', 'Negative']] as [Filter, string, State][]).map(([f, text, state]) => (
          <button key={f} type="button" className={`pub-kachel${filter === f ? ' pub-kachel--an' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            <span className={`pub-kachel__zahl pub-kachel__zahl--${zahl(f) ? state.toLowerCase() : 'none'}`}>{zahl(f)}</span>
            <span className="pub-kachel__text">{text}</span>
          </button>
        ))}
      </div>
      <MasterDetail
        masterWidth="23rem"
        emptyTitle="Kein Beitrag ausgewählt"
        emptyText={darf.edit ? 'Links einen Beitrag wählen oder über „Neuer Beitrag“ einen Entwurf anlegen.' : 'Links einen Beitrag wählen.'}
        onBack={() => oeffnen(null)}
        master={(
          <List onItemClick={(e) => oeffnen(Number((e.detail.item as HTMLElement).dataset.id))} noDataText={filter === 'alle' ? 'Noch keine Beiträge' : 'Kein Beitrag in dieser Auswahl'}>
            {liste.map((z) => (
              <ListItemStandard key={z.id} data-id={z.id} type="Active" selected={z.id === id}
                                icon={z.status === 'ENTWURF' ? 'edit' : z.status === 'ZUR_FREIGABE' ? 'approvals' : z.status === 'GEPLANT' ? 'date-time' : 'paper-plane'}
                                description={`${z.kanaele.map((k) => KANAL_TEXT[k.kanal]).join(', ') || 'kein Kanal'} · ${z.status === 'GEPLANT' && z.geplant_am ? `am ${zeit(z.geplant_am)}`
                                  : z.status === 'VEROEFFENTLICHT' ? zeit(z.veroeffentlicht_am) : `${z.erstellt_von ?? ''}`}${z.bilder ? ` · ${z.bilder} Bild${z.bilder === 1 ? '' : 'er'}` : ''}`}
                                additionalText={hatFehler(z) ? 'Fehler' : z.status === 'ENTWURF' && z.rueckgabe_text ? 'zurückgegeben' : STATUS_TEXT[z.status]}
                                additionalTextState={hatFehler(z) ? 'Negative' : z.status === 'ENTWURF' && z.rueckgabe_text ? 'Critical' : STATUS_STATE[z.status]}>
                {z.titel || '(ohne Titel)'}
              </ListItemStandard>
            ))}
          </List>
        )}
        detail={id && u ? <Detail key={id} id={id} cfg={u.cfg} wordpress={u.wordpress} facebook={u.facebook} immich={u.immich} fertig={u.kanaele_fertig} onGeaendert={laden} onWeg={() => { oeffnen(null); laden(); }} /> : null}
      />
      {dlg === 'vorlage' && <VorlageDialog onClose={() => setDlg(null)} onWahl={(b) => { setDlg(null); neu(b); }} />}
      {dlg === 'bausteine' && <BausteineDialog onClose={() => setDlg(null)} />}
      {dlg === 'cfg' && u && <CfgDialog cfg={u.cfg} onClose={() => setDlg(null)} onFertig={() => { setDlg(null); laden(); }} />}
    </AppPage>
  );
}

// ---------------------------------------------------------------- Beitrag
function Detail({ id, cfg, wordpress, facebook, immich, fertig, onGeaendert, onWeg }: { id: number; cfg: Cfg; wordpress: boolean; facebook: boolean; immich: boolean; fertig: Kanal[]; onGeaendert: () => void; onWeg: () => void }) {
  const [b, setB] = useState<Beitrag | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [immichDlg, setImmichDlg] = useState(false);
  const [frage, setFrage] = useState<'loeschen' | 'zurueck' | 'freigeben' | 'zuruecknehmen' | null>(null);
  const [zurKanal, setZurKanal] = useState<Kanal>('WORDPRESS');
  const [kat, setKat] = useState<Kategorien>({ kategorien: [], zuordnung: {}, hinweis: null });
  const [personen, setPersonen] = useState<Person[] | null>(null);
  const datei = useRef<HTMLInputElement>(null);
  const kamera = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.get<Beitrag>(`${V}/${id}`).then(setB).catch((e) => setError((e as Error).message));
  }, [id]);
  // cfg ändert sich nach dem Sichern der Einstellungen – dann gilt eine neue Zuordnung
  useEffect(() => { api.get<Kategorien>(`${V}/kategorien`).then(setKat).catch(fehlerMelden('Kategorien der Homepage')); }, [cfg]);
  const edit = !!b && b.darf.edit && b.status === 'ENTWURF';
  useEffect(() => {
    if (edit && personen === null) api.get<{ personen: Person[] }>(`${V}/personen`).then((r) => setPersonen(r.personen)).catch(() => setPersonen([]));
  }, [edit, personen]);

  const setze = (x: Partial<Beitrag>) => { setB((alt) => (alt ? { ...alt, ...x } : alt)); setGeaendert(true); };
  const setzeKanal = (kanal: Kanal, x: Partial<KanalZeile>) => setze({ kanaele: b!.kanaele.map((k) => (k.kanal === kanal ? { ...k, ...x } : k)) });
  const eingabe = (x: Beitrag) => ({
    titel: x.titel, text: x.text, link: x.link || null, geplant_am: x.geplant_am,
    kanaele: x.kanaele.map((k) => ({ kanal: k.kanal, aktiv: k.aktiv, text: k.text, kategorien: k.kategorien })),
  });

  /** Aufruf mit Sperre und Fehleranzeige; die Antwort ist der neue Stand des Beitrags */
  async function tun(fn: () => Promise<Beitrag>, o: { liste?: boolean } = {}) {
    setBusy(true); setError(null);
    try {
      const r = await fn();
      setB(r); setGeaendert(false);
      if (r.meldung) toast(r.meldung);
      if (o.liste !== false) onGeaendert();
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  const sichern = () => tun(() => api.put<Beitrag>(`${V}/${id}`, eingabe(b!)));
  /** erst sichern (falls geändert), dann die Aktion */
  const nachSichern = async (fn: () => Promise<Beitrag>) => { if (!geaendert || await sichern()) await tun(fn); };

  async function bilderHochladen(files: FileList | null) {
    if (!files?.length || !b) return;
    if (geaendert && !(await sichern())) return;
    setBusy(true); setError(null);
    try {
      let stand = b;
      for (const f of Array.from(files)) {
        // im Browser verkleinert und als JPEG neu gezeichnet – Kamera- und Ortsdaten (EXIF, GPS) entfallen dabei
        const foto = await fotoVerkleinern(f);
        stand = await api.post<Beitrag>(`${V}/${id}/bilder`, { dateiname: foto.name, data: foto.data });
      }
      setB(stand); onGeaendert();
    } catch (e) { setError((e as Error).message); } finally {
      setBusy(false);
      if (datei.current) datei.current.value = '';
      if (kamera.current) kamera.current.value = '';
    }
  }
  /** ein Foto über seinen Link oder mehrere gewählte (Kennungen), in der gewählten Reihenfolge */
  async function ausImmich(links: string[]) {
    if (geaendert && !(await sichern())) return;
    setImmichDlg(false);
    setBusy(true); setError(null);
    let da = 0;
    try {
      for (const link of links) { setB(await api.post<Beitrag>(`${V}/${id}/bilder/immich`, { link })); da++; }
    } catch (e) {
      setError(links.length > 1 ? `${da} von ${links.length} Fotos übernommen. ${(e as Error).message}` : (e as Error).message);
    } finally { setBusy(false); if (da) onGeaendert(); }
  }
  const bildSetzen = (bild: Bild, x: Partial<{ alt: string | null; personen: boolean | null; extern_ok: boolean; adrnrn: string[] }>) => nachSichern(() => api.put<Beitrag>(`${V}/${id}/bilder/${bild.id}`, {
    personen: bild.personen, extern_ok: bild.extern_ok, adrnrn: bild.markiert.map((m) => m.adrnr), ...x,
  }));

  async function loeschen() {
    setBusy(true); setError(null);
    try { await api.del(`${V}/${id}`); toast('Beitrag gelöscht'); onWeg(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  if (!b) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  const wp = b.kanaele.find((k) => k.kanal === 'WORDPRESS')!;
  const fb = b.kanaele.find((k) => k.kanal === 'FACEBOOK')!;
  const mitFb = fertig.includes('FACEBOOK');
  const ig = b.kanaele.find((k) => k.kanal === 'INSTAGRAM')!;
  const mitIg = fertig.includes('INSTAGRAM');
  const igTags = igHashtags(b.instagram_text);
  const aufHomepage = b.kanaele.some((k) => k.status === 'OK' && k.extern_id);
  const pruefung = (bildId: number) => b.bildrechte.bilder.find((p) => p.bild_id === bildId);
  const geplant = !!b.geplant_am;
  const automatisch = kategorienAutomatisch(b.zuordnung, kat.zuordnung as Record<ZuordnungKey, number[]>);
  const gewaehlt = wp.kategorien ?? automatisch;

  return (
    <>
      <ObjectHeader
        title={b.titel || '(ohne Titel)'} icon="paper-plane"
        subtitle={`${b.herkunft === 'TERMIN' ? 'aus Termin · ' : b.herkunft === 'SPIELBERICHT' ? 'aus Spielbericht · ' : ''}verfasst von ${b.erstellt_von ?? 'unbekannt'} · geändert ${zeit(b.geaendert_am)}${b.geaendert_von ? ` von ${b.geaendert_von}` : ''}`}
        status={(
          <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem' }}>
            <ObjectStatus state={STATUS_STATE[b.status]} inverted>{STATUS_TEXT[b.status]}</ObjectStatus>
            {b.status === 'GEPLANT' && <Text>am {zeit(b.geplant_am)} Uhr</Text>}
            {b.freigegeben_von && b.status !== 'ENTWURF' && <Text className="portal-muted">freigegeben von {b.freigegeben_von}, {zeit(b.freigegeben_am)}</Text>}
            {b.kanaele.filter((k) => k.aktiv).map((k) => <KanalMarke key={k.kanal} kanal={k.kanal} />)}
          </FlexBox>
        )}
        actions={(
          <>
            {edit && <Button design={geaendert ? 'Emphasized' : 'Default'} icon="save" disabled={busy || !geaendert} onClick={sichern}>Sichern</Button>}
            {b.darf.edit && (b.status === 'VEROEFFENTLICHT' || b.status === 'GEPLANT') && (
              <Button icon="edit" disabled={busy} tooltip="Zurück in den Entwurf – nach dem Ändern erneut einreichen und freigeben lassen"
                      onClick={() => tun(() => api.post<Beitrag>(`${V}/${id}/ueberarbeiten`))}>Überarbeiten</Button>
            )}
            {edit && !aufHomepage && <Button icon="delete" design="Transparent" disabled={busy} onClick={() => setFrage('loeschen')}>Löschen</Button>}
            <ChangeHistoryButton objectType="PUB_BEITRAG" objectKey={String(id)} />
          </>
        )}
      />
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {b.status === 'ENTWURF' && b.rueckgabe_text && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          <b>Zurückgegeben von {b.rueckgabe_von}</b> ({zeit(b.rueckgabe_am)}): {b.rueckgabe_text}
        </MessageStrip>
      )}

      <div className="pub-spalten">
        <div className="pub-spalten__links">
          <Section title="1. Inhalt">
            <FormGrid>
              <FieldBox label="Titel" required wide>
                <Input style={{ width: '100%' }} value={b.titel} readonly={!edit} maxlength={200} onInput={(e) => setze({ titel: e.target.value })} />
              </FieldBox>
              <FieldBox label="Text" required wide>
                {edit ? <FormatEditor label="Text des Beitrags" value={b.text} rows={10} onChange={(t) => setze({ text: t })} /> : <FormatText text={b.text} />}
              </FieldBox>
              <FieldBox label="Link (optional, z. B. Anmeldung)" wide>
                <Input style={{ width: '100%' }} type="URL" value={b.link ?? ''} readonly={!edit} placeholder="https://…" onInput={(e) => setze({ link: e.target.value || null })} />
              </FieldBox>
            </FormGrid>
          </Section>

          <Section title="2. Bilder und Bildrechte" count={b.bilder.length}
                   status={b.bilder.length ? <ObjectStatus state={b.bildrechte.ok ? 'Positive' : 'Negative'}>{b.bildrechte.ok ? 'Bildrechte geprüft' : 'Bildrechte offen'}</ObjectStatus> : undefined}
                   actions={edit && b.bilder.length < BILDER_MAX ? (
                     <>
                       <Button icon="camera" className="pub-nur-handy" disabled={busy} onClick={() => kamera.current?.click()}>Kamera</Button>
                       {immich && <Button icon="picture" disabled={busy} tooltip="Fotos aus den Alben des Vereins übernehmen, z. B. aus dem Album einer Veranstaltung" onClick={() => setImmichDlg(true)}>Aus Immich</Button>}
                       <Button icon="add-photo" disabled={busy} onClick={() => datei.current?.click()}>Bild hinzufügen</Button>
                     </>
                   ) : undefined}>
            <input ref={datei} type="file" multiple accept="image/*" style={{ display: 'none' }} onChange={(e) => bilderHochladen(e.target.files)} />
            <input ref={kamera} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => bilderHochladen(e.target.files)} />
            {b.bilder.length === 0 && <Empty>Noch kein Bild. Auf der Homepage steht das erste Bild oben im Beitrag und auf der Kachel unter „Events“, weitere stehen als Galerie unter dem Text.</Empty>}
            {b.bilder.map((bild, i) => {
              const p = pruefung(bild.id);
              return (
                <div key={bild.id} className="pub-bild">
                  <img className="pub-bild__bild" src={`${V}/${id}/bilder/${bild.id}`} alt={`Bild ${i + 1}: ${bild.dateiname}`} loading="lazy" />
                  <div className="pub-bild__daten">
                    <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.25rem 0.5rem' }}>
                      <Text style={{ fontWeight: 'bold' }}>Bild {i + 1}{i === 0 ? ' · Beitragsbild' : ''}</Text>
                      {edit && (
                        <>
                          <Button design="Transparent" icon="navigation-up-arrow" disabled={busy || i === 0} tooltip="Nach vorn" accessibleName={`Bild ${i + 1} nach vorn`}
                                  onClick={() => nachSichern(() => api.post<Beitrag>(`${V}/${id}/bilder/${bild.id}/verschieben`, { richtung: -1 }))} />
                          <Button design="Transparent" icon="navigation-down-arrow" disabled={busy || i === b.bilder.length - 1} tooltip="Nach hinten" accessibleName={`Bild ${i + 1} nach hinten`}
                                  onClick={() => nachSichern(() => api.post<Beitrag>(`${V}/${id}/bilder/${bild.id}/verschieben`, { richtung: 1 }))} />
                          <Button design="Transparent" icon="delete" disabled={busy} tooltip="Bild entfernen" accessibleName={`Bild ${i + 1} entfernen`}
                                  onClick={() => nachSichern(() => api.del<Beitrag>(`${V}/${id}/bilder/${bild.id}`))} />
                        </>
                      )}
                    </FlexBox>
                    <Label for={`alt-${bild.id}`}>Bildbeschreibung</Label>
                    <Input id={`alt-${bild.id}`} key={`${bild.id}-${bild.alt ?? ''}`} style={{ width: '100%' }} value={bild.alt ?? ''} readonly={!edit} maxlength={300}
                           placeholder={altText(null, b.titel || 'Titel des Beitrags', i + 1, b.bilder.length)}
                           onChange={(e) => { if ((e.target.value.trim() || null) !== bild.alt) bildSetzen(bild, { alt: e.target.value.trim() || null }); }} />
                    <Label>Sind auf dem Bild Personen erkennbar?</Label>
                    <FlexBox wrap="Wrap" style={{ gap: '0 0.5rem' }}>
                      <RadioButton name={`pers-${bild.id}`} text="Ja" checked={bild.personen === true} disabled={!edit || busy} onChange={() => bildSetzen(bild, { personen: true })} />
                      <RadioButton name={`pers-${bild.id}`} text="Nein (z. B. Plätze, Gruppe von hinten)" checked={bild.personen === false} disabled={!edit || busy}
                                   onChange={() => bildSetzen(bild, { personen: false })} />
                    </FlexBox>
                    {bild.personen && (
                      <>
                        {edit && (
                          <MultiComboBox style={{ width: '100%' }} placeholder="Mitglieder markieren – Name tippen" disabled={busy} accessibleName={`Personen auf Bild ${i + 1}`}
                                         onSelectionChange={(e) => bildSetzen(bild, { adrnrn: e.detail.items.map((x) => (x as HTMLElement).dataset.k!).filter(Boolean) })}>
                            {(personen ?? []).map((x) => (
                              <MultiComboBoxItem key={x.adrnr} data-k={x.adrnr} text={x.name} selected={bild.markiert.some((m) => m.adrnr === x.adrnr)}
                                                 additionalText={`${x.minderjaehrig ? 'unter 18 · ' : ''}${x.einwilligung ? 'Einwilligung ja' : 'keine Einwilligung'}`} />
                            ))}
                          </MultiComboBox>
                        )}
                        {bild.markiert.map((m) => (
                          <FlexBox key={m.adrnr} justifyContent="SpaceBetween" alignItems="Center" className="pub-person">
                            <Text>{m.name}{m.alter !== null && m.alter < 18 ? ' · unter 18' : ''}</Text>
                            <ObjectStatus state={m.einwilligung ? 'Positive' : 'Negative'}>{m.einwilligung ? 'Einwilligung Bild/Name: ja' : 'keine Einwilligung'}</ObjectStatus>
                          </FlexBox>
                        ))}
                        <CheckBox text="Gäste oder Externe auf dem Bild: Die Einwilligung liegt mir vor" checked={bild.extern_ok} disabled={!edit || busy}
                                  onChange={(e) => bildSetzen(bild, { extern_ok: e.target.checked })} />
                      </>
                    )}
                    {p?.fehler.map((f) => <MessageStrip key={f} design="Negative" hideCloseButton>{f}</MessageStrip>)}
                    {p?.hinweise.map((h) => <MessageStrip key={h} design="Critical" hideCloseButton>{h}</MessageStrip>)}
                  </div>
                </div>
              );
            })}
            {b.bildrechte.hinweise.map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>{h}</MessageStrip>)}
            <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
              Bilder werden beim Hochladen verkleinert und ohne Ort (GPS) und Kameradaten gespeichert, höchstens {BILDER_MAX} je Beitrag.
              {' '}Die Einwilligung kommt aus dem Mitgliedsstamm (Feld „Verwendung Bild/Name“ aus dem Mitgliedsantrag). Ohne Einwilligung einer markierten Person
              {' '}lässt sich der Beitrag nicht einreichen: Bild entfernen oder die Einwilligung im Mitgliedsstamm nachtragen lassen.
            </Text>
          </Section>

          <Section title="3. Kanäle und Zeitpunkt">
            <div className="pub-kanalblock">
              <FlexBox justifyContent="SpaceBetween" alignItems="Center" wrap="Wrap">
                <CheckBox checked={wp.aktiv} disabled={!edit} onChange={(e) => setzeKanal('WORDPRESS', { aktiv: e.target.checked })}
                          text="Homepage (WordPress)" />
                <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
                  <KanalMarke kanal="WORDPRESS" />
                  <ObjectStatus state={wordpress ? 'Positive' : 'Critical'}>{wordpress ? 'angebunden' : 'nicht eingerichtet'}</ObjectStatus>
                </FlexBox>
              </FlexBox>
              {wp.aktiv && (
                <FormGrid>
                  <FieldBox label="Kategorien auf der Homepage">
                    <KategorienWahl kategorien={kat.kategorien} wahl={gewaehlt} name="Kategorien auf der Homepage" disabled={!edit} onChange={(ids) => setzeKanal('WORDPRESS', { kategorien: ids })} />
                    {kat.hinweis && wordpress ? <Text className="portal-muted portal-small">Kategorien nicht geladen: {kat.hinweis}</Text>
                      : wp.kategorien === null ? <Text className="portal-muted portal-small">automatisch nach der Zuordnung: {b.zuordnung.map((z) => ZUORDNUNG[z].text).join(', ')}</Text>
                        : edit ? <Link onClick={() => setzeKanal('WORDPRESS', { kategorien: null })}>selbst gewählt – wieder automatisch zuordnen</Link>
                          : <Text className="portal-muted portal-small">selbst gewählt</Text>}
                  </FieldBox>
                  <FieldBox label="Erscheint unter">
                    <Text>Events und Events {b.jahr} (Schlagwort „{b.jahr}“)</Text>
                  </FieldBox>
                  <FieldBox label="In WordPress">
                    <Text>{wp.extern_status === 'publish' ? 'bleibt veröffentlicht' : cfg.wp_status === 'publish' ? 'wird sofort veröffentlicht' : 'wird als Entwurf angelegt (dort ansehen und veröffentlichen)'}</Text>
                  </FieldBox>
                </FormGrid>
              )}
            </div>
            {mitFb && (
              <div className={`pub-kanalblock${facebook || fb.aktiv ? '' : ' pub-kanalblock--aus'}`}>
                <FlexBox justifyContent="SpaceBetween" alignItems="Center" wrap="Wrap">
                  <CheckBox checked={fb.aktiv} disabled={!edit || (!facebook && !fb.aktiv)} onChange={(e) => setzeKanal('FACEBOOK', { aktiv: e.target.checked })}
                            text="Facebook-Seite" />
                  <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
                    <KanalMarke kanal="FACEBOOK" aus={!facebook} />
                    <ObjectStatus state={facebook ? 'Positive' : 'None'}>{facebook ? 'angebunden' : 'nicht eingerichtet'}</ObjectStatus>
                  </FlexBox>
                </FlexBox>
                {!facebook && <Text className="portal-muted portal-small">Einrichten unter Administration → Schnittstellen → Facebook (Seiten-Token der Vereinsseite).</Text>}
                {fb.aktiv && (
                  <>
                    <FieldBox label="Eigener Text für Facebook (leer = Titel und Text des Beitrags)">
                      <TextArea value={fb.text ?? ''} rows={3} growing growingMaxRows={10} maxlength={KANAL_TEXT_MAX} disabled={!edit} style={{ width: '100%' }}
                                placeholder="z. B. kürzer und lockerer als auf der Homepage" accessibleName="Eigener Text für Facebook"
                                onInput={(e) => setzeKanal('FACEBOOK', { text: e.target.value || null })} />
                    </FieldBox>
                    <Text className="portal-muted portal-small">
                      Auf Facebook ist der Beitrag mit der Freigabe sofort öffentlich – einen Entwurf gibt es dort nicht. Fett, kursiv und Farben entfallen,
                      {' '}Aufzählungen und Verknüpfungen bleiben lesbar; die Vorschau rechts zeigt den Text nach dem Sichern.
                    </Text>
                  </>
                )}
              </div>
            )}
            {mitIg && (
              <div className={`pub-kanalblock${facebook || ig.aktiv ? '' : ' pub-kanalblock--aus'}`}>
                <FlexBox justifyContent="SpaceBetween" alignItems="Center" wrap="Wrap">
                  <CheckBox checked={ig.aktiv} disabled={!edit || (!facebook && !ig.aktiv)} onChange={(e) => setzeKanal('INSTAGRAM', { aktiv: e.target.checked })}
                            text="Instagram" />
                  <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}>
                    <KanalMarke kanal="INSTAGRAM" aus={!facebook} />
                    <ObjectStatus state={facebook ? 'Positive' : 'None'}>{facebook ? 'über die Facebook-Seite' : 'nicht eingerichtet'}</ObjectStatus>
                  </FlexBox>
                </FlexBox>
                {!facebook && <Text className="portal-muted portal-small">Instagram läuft über den Zugang der Facebook-Seite: einrichten unter Administration → Schnittstellen → Facebook.</Text>}
                {ig.aktiv && (
                  <>
                    <FieldBox label={`Eigener Text für Instagram (leer = Titel und Text des Beitrags) · ${b.instagram_text.length} von ${IG_TEXT_MAX} Zeichen, ${igTags} von ${IG_HASHTAGS_MAX} Hashtags`}>
                      <TextArea value={ig.text ?? ''} rows={3} growing growingMaxRows={10} maxlength={IG_TEXT_MAX} disabled={!edit} style={{ width: '100%' }}
                                placeholder="z. B. kurz, mit #Hashtags" accessibleName="Eigener Text für Instagram"
                                onInput={(e) => setzeKanal('INSTAGRAM', { text: e.target.value || null })} />
                    </FieldBox>
                    <Text className="portal-muted portal-small">
                      Instagram braucht mindestens ein Bild; mehrere werden ein Karussell. Die Bilder werden aus der Mitte auf 4:5 (hoch) bis 1,91:1 (quer)
                      {' '}zugeschnitten, im Karussell alle wie das erste – die Vorschau rechts zeigt den Ausschnitt. Links sind auf Instagram nicht anklickbar,
                      {' '}statt des Links steht „Link in der Bio“. <b>Ein Instagram-Beitrag lässt sich nicht ändern:</b> Nach „Überarbeiten“ wird er neu angelegt
                      {' '}und der alte gelöscht (mit Likes und Kommentaren).
                    </Text>
                  </>
                )}
              </div>
            )}
            {(['FACEBOOK', 'INSTAGRAM'] as Kanal[]).filter((k) => !fertig.includes(k)).map((k) => (
              <div key={k} className="pub-kanalblock pub-kanalblock--aus">
                <FlexBox justifyContent="SpaceBetween" alignItems="Center" wrap="Wrap">
                  <CheckBox disabled text={KANAL_TEXT[k]} />
                  <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}><KanalMarke kanal={k} aus /><ObjectStatus state="None">folgt mit der nächsten Stufe</ObjectStatus></FlexBox>
                </FlexBox>
              </div>
            ))}
            <Label style={{ display: 'block', marginTop: '0.75rem' }}>Veröffentlichen</Label>
            <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0 0.5rem' }}>
              <RadioButton name={`wann-${id}`} text="sofort nach der Freigabe" checked={!geplant} disabled={!edit} onChange={() => setze({ geplant_am: null })} />
              <RadioButton name={`wann-${id}`} text="am" checked={geplant} disabled={!edit}
                           onChange={() => setze({ geplant_am: b.geplant_am ?? new Date(Date.now() + 86_400_000).toISOString() })} />
              <DateTimePicker value={lokal(b.geplant_am)} valueFormat="yyyy-MM-dd'T'HH:mm" displayFormat="dd.MM.yyyy HH:mm" placeholder="TT.MM.JJJJ hh:mm" disabled={!edit}
                              accessibleName="Zeitpunkt der Veröffentlichung" onChange={(e) => setze({ geplant_am: iso(e.detail.value) })} />
            </FlexBox>
          </Section>

          <Section title="4. Freigabe und Übertragung">
            {b.status === 'ENTWURF' && (
              <>
                {b.fehlt.length > 0
                  ? <MessageStrip design="Critical" hideCloseButton>Noch offen: {b.fehlt.join(' ')}</MessageStrip>
                  : <MessageStrip design="Positive" hideCloseButton>Alles vollständig – der Beitrag kann zur Freigabe.</MessageStrip>}
                <Text className="portal-muted portal-small" style={{ display: 'block', margin: '0.5rem 0' }}>
                  Vier-Augen-Prinzip: Freigeben muss jemand anderes als die Person, die den Beitrag geschrieben oder zuletzt bearbeitet hat.
                </Text>
                {edit && (
                  <FlexBox justifyContent="End">
                    <Button design="Emphasized" icon="approvals" disabled={busy || (!geaendert && b.fehlt.length > 0)} onClick={() => nachSichern(() => api.post<Beitrag>(`${V}/${id}/einreichen`))}>
                      Zur Freigabe einreichen
                    </Button>
                  </FlexBox>
                )}
              </>
            )}
            {b.status === 'ZUR_FREIGABE' && (
              <>
                <Text style={{ display: 'block', marginBottom: '0.5rem' }}>Eingereicht von {b.eingereicht_von} am {zeit(b.eingereicht_am)}.</Text>
                <MessageStrip design={b.bildrechte.ok ? 'Positive' : 'Negative'} hideCloseButton>
                  {b.bildrechte.ok ? `Bildrechte geprüft: ${b.bilder.length} Bild${b.bilder.length === 1 ? '' : 'er'}, keine Person ohne Einwilligung.` : b.bildrechte.fehler.join(' ')}
                </MessageStrip>
                {b.darf.freigeben && b.darf.freigabe_grund && <MessageStrip design="Information" hideCloseButton style={{ marginTop: '0.5rem' }}>{b.darf.freigabe_grund}</MessageStrip>}
                {b.darf.freigeben && (
                  <FlexBox justifyContent="End" wrap="Wrap" style={{ gap: '0.5rem', marginTop: '0.75rem' }}>
                    <Button design="Negative" icon="undo" disabled={busy} onClick={() => setFrage('zurueck')}>Zurückgeben</Button>
                    <Button design="Emphasized" icon="accept" disabled={busy || !!b.darf.freigabe_grund} onClick={() => setFrage('freigeben')}>
                      {b.geplant_am && new Date(b.geplant_am) > new Date() ? 'Freigeben und planen' : 'Freigeben und jetzt übertragen'}
                    </Button>
                  </FlexBox>
                )}
                {!b.darf.freigeben && <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>Freigeben darf, wer die Berechtigung „Beiträge freigeben“ hat.</Text>}
              </>
            )}
            {b.status === 'GEPLANT' && (
              <>
                <MessageStrip design="Information" hideCloseButton>
                  Freigegeben von {b.freigegeben_von}. Der Beitrag wird am <b>{zeit(b.geplant_am)} Uhr</b> von selbst übertragen (spätestens 5 Minuten danach).
                </MessageStrip>
                {b.darf.freigeben && <FlexBox justifyContent="End" style={{ marginTop: '0.75rem' }}><Button icon="undo" disabled={busy} onClick={() => setFrage('zurueck')}>Zurückgeben</Button></FlexBox>}
              </>
            )}
            {(b.status === 'VEROEFFENTLICHT' || b.kanaele.some((k) => k.extern_id)) && (
              <div className="pub-stand">
                {b.kanaele.filter((k) => k.aktiv || k.extern_id).map((k) => (
                  <div key={k.kanal} className="pub-stand__zeile">
                    <FlexBox alignItems="Center" style={{ gap: '0.5rem' }}><KanalMarke kanal={k.kanal} /><Text>{KANAL_TEXT[k.kanal]}</Text></FlexBox>
                    <div>
                      <ObjectStatus state={KANAL_STATE[k.status]}>
                        {k.status === 'OK' ? (k.extern_status === 'publish' ? 'veröffentlicht' : 'als Entwurf in WordPress') : k.status === 'ZURUECKGENOMMEN' && k.kanal !== 'WORDPRESS' ? `bei ${KANAL_TEXT[k.kanal]} gelöscht` : KANAL_STATUS_TEXT[k.status]}
                        {k.status === 'OK' && k.veroeffentlicht_am ? ` · ${zeit(k.veroeffentlicht_am)}` : ''}
                      </ObjectStatus>
                      {k.fehler && <Text className="pub-stand__fehler">{k.fehler}</Text>}
                    </div>
                    <FlexBox wrap="Wrap" style={{ gap: '0.25rem' }}>
                      {k.status === 'OK' && k.extern_link && <Link href={k.extern_link} target="_blank">ansehen</Link>}
                      {b.darf.freigeben && k.status === 'OK' && <Button design="Transparent" disabled={busy} onClick={() => { setZurKanal(k.kanal); setFrage('zuruecknehmen'); }}>Zurücknehmen</Button>}
                    </FlexBox>
                  </div>
                ))}
                {b.darf.freigeben && b.status === 'VEROEFFENTLICHT' && (
                  <FlexBox justifyContent="End" style={{ marginTop: '0.75rem' }}>
                    <Button icon="synchronize" disabled={busy} tooltip="Fehlgeschlagene Übertragung nachholen bzw. den Stand erneut übertragen"
                            onClick={() => tun(() => api.post<Beitrag>(`${V}/${id}/uebertragen`))}>Erneut übertragen</Button>
                  </FlexBox>
                )}
              </div>
            )}
          </Section>
        </div>

        <div className="pub-spalten__rechts">
          <Section title="Vorschau">
            {(wp.aktiv || (!fb.aktiv && !ig.aktiv)) && <Vorschau b={b} id={id} kategorien={kat.kategorien.filter((k) => gewaehlt.includes(k.id)).map((k) => k.name)} />}
            {mitFb && fb.aktiv && <VorschauFacebook b={b} id={id} />}
            {mitIg && ig.aktiv && <VorschauInstagram b={b} id={id} />}
          </Section>
        </div>
      </div>

      {immichDlg && <ImmichDialog album={b.immich_album ?? null} frei={BILDER_MAX - b.bilder.length} onClose={() => setImmichDlg(false)} onWahl={ausImmich} />}
      <ConfirmDialog open={frage === 'loeschen'} danger title="Beitrag löschen?" confirmText="Löschen" text="Der Entwurf wird mit seinen Bildern gelöscht."
                     onCancel={() => setFrage(null)} onConfirm={() => { setFrage(null); loeschen(); }} />
      <ConfirmDialog open={frage === 'zurueck'} askReason title="Beitrag zurückgeben?" confirmText="Zurückgeben"
                     text={`„${b.titel}“ geht mit deinem Kommentar zurück an ${b.erstellt_von ?? 'die Verfasserin bzw. den Verfasser'} und wird wieder ein Entwurf.`}
                     onCancel={() => setFrage(null)} onConfirm={(kommentar) => { setFrage(null); tun(() => api.post<Beitrag>(`${V}/${id}/zurueckgeben`, { kommentar })); }} />
      <ConfirmDialog open={frage === 'freigeben'} title="Beitrag freigeben?" confirmText="Freigeben"
                     text={b.geplant_am && new Date(b.geplant_am) > new Date()
                       ? `„${b.titel}“ wird am ${zeit(b.geplant_am)} Uhr von selbst übertragen.`
                       : [
                         wp.aktiv ? `„${b.titel}“ wird jetzt auf die Homepage übertragen – ${wp.extern_status === 'publish' || cfg.wp_status === 'publish' ? 'und ist dort sofort öffentlich sichtbar' : 'als Entwurf in WordPress'}.` : '',
                         mitFb && fb.aktiv ? `${wp.aktiv ? 'Auf der Facebook-Seite' : `„${b.titel}“ wird jetzt auf der Facebook-Seite veröffentlicht und`} ist ${wp.aktiv ? 'er' : 'dort'} sofort öffentlich sichtbar.` : '',
                         mitIg && ig.aktiv ? 'Auf Instagram ist er sofort öffentlich und lässt sich dort nicht mehr ändern – nur löschen.' : '',
                       ].filter(Boolean).join(' ')}
                     onCancel={() => setFrage(null)} onConfirm={() => { setFrage(null); tun(() => api.post<Beitrag>(`${V}/${id}/freigeben`)); }} />
      <ConfirmDialog open={frage === 'zuruecknehmen'} danger title={zurKanal === 'WORDPRESS' ? 'Von der Homepage zurücknehmen?' : `Bei ${KANAL_TEXT[zurKanal]} löschen?`}
                     confirmText={zurKanal === 'WORDPRESS' ? 'Zurücknehmen' : 'Löschen'}
                     text={zurKanal === 'FACEBOOK'
                       ? 'Der Beitrag wird auf der Facebook-Seite endgültig gelöscht, mit seinen Kommentaren und „Gefällt mir“-Angaben. Im Portal bleibt er erhalten und lässt sich neu übertragen.'
                       : zurKanal === 'INSTAGRAM'
                       ? 'Der Beitrag wird auf Instagram endgültig gelöscht, mit seinen Kommentaren und Likes. Im Portal bleibt er erhalten und lässt sich neu übertragen.'
                       : 'Der Beitrag wandert in WordPress in den Papierkorb und ist auf der Homepage nicht mehr zu sehen. Im Portal bleibt er erhalten.'}
                     onCancel={() => setFrage(null)} onConfirm={() => { setFrage(null); tun(() => api.post<Beitrag>(`${V}/${id}/zuruecknehmen`, { kanal: zurKanal })); }} />
    </>
  );
}

// ---------------------------------------------------------------- Vorschau
/**
 * Homepage-Vorschau im Aufbau der Homepage: Kopfband mit Datum und Titel, erstes Bild, Text, Link, Galerie – darunter die
 * Kachel, mit der der Beitrag unter „Events“ steht. Farben und Maße wie auf www.tc-oberthal.de (veroeffentlichen.css).
 */
function Vorschau({ b, id, kategorien }: { b: Beitrag; id: number; kategorien: string[] }) {
  const [erstes, ...weitere] = b.bilder;
  // der Server liefert das HTML des gesicherten Standes – ungesicherte Änderungen zeigt die Vorschau nach „Sichern“
  const html = useMemo(() => ({ __html: b.html }), [b.html]);
  const wann = b.veroeffentlicht_am ?? b.geplant_am;
  const datum = (wann ? new Date(wann) : new Date()).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
  const titel = b.titel || '(ohne Titel)';
  const bild = (x: Bild, i: number) => <img key={x.id} src={`${V}/${id}/bilder/${x.id}`} alt={altText(x.alt, b.titel, i + 1, b.bilder.length)} loading="lazy" />;
  return (
    <div className="pub-vorschau pub-hp">
      <div className="pub-vorschau__kopf">Homepage{kategorien.length ? ` · ${kategorien.join(', ')}` : ''}</div>
      <div className="pub-hp__band">
        <span>{datum}</span>
        <h3>{titel}</h3>
      </div>
      <div className="pub-hp__inhalt">
        {erstes && bild(erstes, 0)}
        {/* HTML aus dem Server: Text immer maskiert, nur Absätze, Listen, Hervorhebungen und geprüfte Verknüpfungen */}
        <div dangerouslySetInnerHTML={html} />
        {b.link && <p><a href={b.link} target="_blank" rel="noreferrer">Mehr erfahren</a></p>}
        {weitere.length === 1 && bild(weitere[0], 1)}
        {weitere.length > 1 && <div className="pub-hp__galerie" style={{ '--spalten': galerieSpalten(weitere.length) * 2 } as CSSProperties} data-rest={weitere.length % galerieSpalten(weitere.length)}>{weitere.map((x, i) => bild(x, i + 1))}</div>}
      </div>
      <div className="pub-hp__kachelkopf">Kachel unter „Events“ und „Events {b.jahr}“</div>
      <div className="pub-hp__kachel">
        {erstes ? <img src={`${V}/${id}/bilder/${erstes.id}`} alt="" loading="lazy" /> : <Text className="portal-muted portal-small">Ohne Bild steht hier nur der Titel.</Text>}
        <span>{datum}</span>
        <b>{titel}</b>
      </div>
    </div>
  );
}

/** Facebook-Vorschau: reiner Text (ohne Formatierung), darunter die Bilder bzw. ohne Bilder die Verknüpfung */
function VorschauFacebook({ b, id }: { b: Beitrag; id: number }) {
  return (
    <div className="pub-vorschau pub-vorschau--facebook">
      <div className="pub-vorschau__kopf">Facebook</div>
      <div className="pub-vorschau__text">
        <p className="pub-vorschau__schlicht">{b.facebook_text || '(ohne Text)'}</p>
        {!b.bilder.length && b.link && <p><a href={b.link} target="_blank" rel="noreferrer">{b.link}</a></p>}
      </div>
      {b.bilder.length > 0 && (
        <div className={`pub-vorschau__raster${b.bilder.length === 1 ? ' pub-vorschau__raster--eins' : ''}`}>
          {b.bilder.map((x) => <img key={x.id} src={`${V}/${id}/bilder/${x.id}`} alt="" loading="lazy" />)}
        </div>
      )}
    </div>
  );
}

/**
 * Instagram-Vorschau: das erste Bild im Ausschnitt, wie ihn das Portal zuschneidet (Seitenverhältnis 4:5 bis 1,91:1, im
 * Karussell alle wie das erste), darunter die weiteren Bilder klein und die Bildunterschrift ohne Formatierung.
 */
function VorschauInstagram({ b, id }: { b: Beitrag; id: number }) {
  const [verhaeltnis, setVerhaeltnis] = useState<number | null>(null);
  const [erstes, ...weitere] = b.bilder;
  const ratio = verhaeltnis ?? 1;
  return (
    <div className="pub-vorschau pub-vorschau--instagram">
      <div className="pub-vorschau__kopf">Instagram{b.bilder.length > 1 ? ` · Karussell mit ${b.bilder.length} Bildern` : ''}</div>
      {erstes
        ? (
          <img className="pub-vorschau__ig" style={{ aspectRatio: String(ratio) }} src={`${V}/${id}/bilder/${erstes.id}`} alt=""
               onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) setVerhaeltnis(igZuschnitt(i.naturalWidth, i.naturalHeight).verhaeltnis); }} />
        )
        : <MessageStrip design="Critical" hideCloseButton>Instagram braucht mindestens ein Bild.</MessageStrip>}
      {weitere.length > 0 && (
        <div className="pub-vorschau__ig-weitere">
          {weitere.map((x) => <img key={x.id} style={{ aspectRatio: String(ratio) }} src={`${V}/${id}/bilder/${x.id}`} alt="" loading="lazy" />)}
        </div>
      )}
      <div className="pub-vorschau__text">
        <p className="pub-vorschau__schlicht">{b.instagram_text || '(ohne Text)'}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Vorlage wählen
function VorlageDialog({ onClose, onWahl }: { onClose: () => void; onWahl: (b: { aus: 'TERMIN' | 'SPIELBERICHT'; id: number }) => void }) {
  const [v, setV] = useState<{ termine: { id: number; titel: string; beginn: string }[]; spiele: { id: number; liga: string; heim: string; gast: string; datum: string }[] } | null>(null);
  const [art, setArt] = useState<'TERMIN' | 'SPIELBERICHT'>('TERMIN');
  const [wahl, setWahl] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<NonNullable<typeof v>>(`${V}/vorlagen`).then(setV).catch((e) => setError((e as Error).message)); }, []);
  const eintraege = art === 'TERMIN'
    ? (v?.termine ?? []).map((t) => ({ id: t.id, text: t.titel, zusatz: zeit(t.beginn) }))
    : (v?.spiele ?? []).map((s) => ({ id: s.id, text: `${s.heim} – ${s.gast}`, zusatz: `${s.liga} · ${new Date(`${s.datum}T12:00:00`).toLocaleDateString('de-DE')}` }));
  return (
    <Dialog open headerText="Beitrag aus Vorlage" className="portal-dialog--klein" onClose={onClose}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!wahl} onClick={() => wahl && onWahl({ aus: art, id: wahl })}>Beitrag anlegen</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FlexBox direction="Column" style={{ gap: '0.75rem', minWidth: 'min(460px, 84vw)' }}>
        {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
        <SegmentedButton accessibleName="Art der Vorlage" onSelectionChange={(e) => { setArt((e.detail.selectedItems[0] as HTMLElement).dataset.k as 'TERMIN' | 'SPIELBERICHT'); setWahl(null); }}>
          <SegmentedButtonItem data-k="TERMIN" selected={art === 'TERMIN'}>Termin</SegmentedButtonItem>
          <SegmentedButtonItem data-k="SPIELBERICHT" selected={art === 'SPIELBERICHT'}>Spielergebnis</SegmentedButtonItem>
        </SegmentedButton>
        <Text className="portal-muted portal-small">
          {art === 'TERMIN' ? 'Termine des Vereinskalenders (letzte 30 Tage bis in sechs Monaten): Titel, Datum, Ort und Beschreibung werden übernommen.'
            : 'Spielberichte der letzten 60 Tage: nur das Mannschaftsergebnis, keine Spielernamen und keine Einzelergebnisse.'}
        </Text>
        <List selectionMode="Single" noDataText={v ? 'Nichts gefunden' : 'Lädt …'} style={{ maxHeight: '45vh', overflow: 'auto' }}
              onSelectionChange={(e) => setWahl(Number((e.detail.selectedItems[0] as HTMLElement | undefined)?.dataset.id) || null)}>
          {eintraege.map((x) => <ListItemStandard key={x.id} data-id={x.id} selected={wahl === x.id} description={x.zusatz}>{x.text}</ListItemStandard>)}
        </List>
      </FlexBox>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Einstellungen
/** Bild aus Immich: aus den Alben wählen (ImmichAuswahl, wie in den Folien) oder den Link auf das Foto einfügen */
function ImmichDialog({ album, frei, onClose, onWahl }: {
  /** Album der Veranstaltung: dann öffnet die Auswahl gleich darin */
  album: string | null; frei: number; onClose: () => void; onWahl: (links: string[]) => void;
}) {
  const [link, setLink] = useState('');
  const [auswahl, setAuswahl] = useState(!!album);
  if (auswahl) {
    return <ImmichAuswahl startAlbum={album} max={frei} onMehrere={(l) => onWahl(l.map((f) => f.id))} onClose={() => (album ? onClose() : setAuswahl(false))}
                          hinweis="Das Portal holt verkleinerte Fassungen ohne Orts- und Kameradaten und speichert sie am Beitrag. Danach fragt es die Bildrechte ab." />;
  }
  return (
    <Dialog open headerText="Bild aus Immich" className="portal-dialog--klein" onClose={onClose}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={!link.trim()} onClick={() => onWahl([link.trim()])}>Übernehmen</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FlexBox direction="Column" style={{ gap: '0.5rem', minWidth: 'min(460px, 84vw)' }}>
        <Button icon="picture" design="Emphasized" onClick={() => setAuswahl(true)}>Aus den Alben wählen</Button>
        <Label>oder Link auf das Foto</Label>
        <Input style={{ width: '100%' }} value={link} placeholder="https://…/photos/…" maxlength={500} onInput={(e) => setLink(e.target.value)} />
        <Text className="portal-muted portal-small">
          Das Foto in Immich öffnen und die Adresse aus dem Browser kopieren. Das Portal holt eine verkleinerte Fassung ohne Orts- und Kameradaten
          und speichert sie am Beitrag. Die Bildrechte werden danach wie bei jedem anderen Bild abgefragt.
        </Text>
      </FlexBox>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Homepage-Bausteine (#640)
interface HpDaten {
  cfg: { termine: boolean; mitmachen: boolean; ergebnisse: boolean; sponsoren: boolean };
  stand: { termine: number; ergebnisse: number; sponsoren: number; sponsoren_ohne_logo: number };
  portal: string | null; basis: string; plugin_version: string;
}
const HP = `${V.replace(/\/veroeffentlichen$/, '')}/homepage`;

/** Was die Homepage aus dem Portal holt (WordPress-Plugin „TCO Portal“): je Baustein ein Schalter, Kurzbefehl und aktueller Stand */
function BausteineDialog({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState<HpDaten | null>(null);
  const [c, setC] = useState<HpDaten['cfg'] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<HpDaten>(`${HP}/einstellungen`).then((r) => { setD(r); setC(r.cfg); }).catch((e) => setError((e as Error).message)); }, []);
  async function sichern() {
    if (!c) return;
    setBusy(true); setError(null);
    try { await api.put(`${HP}/einstellungen`, c); toast('Homepage-Bausteine gesichert'); onClose(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  const zeilen: { key: keyof HpDaten['cfg']; titel: string; kurz: string; stand: string }[] = d ? [
    { key: 'termine', titel: 'Termine', kurz: '[tco_termine anzahl="5"]', stand: `${d.stand.termine} kommende Termine mit „Auf der Vereinshomepage zeigen“ (Haken im Vereinskalender)` },
    { key: 'mitmachen', titel: 'Mitmachen', kurz: '[tco_mitmachen]', stand: 'Knöpfe zu Schnuppertraining und Mitgliedsantrag' },
    { key: 'ergebnisse', titel: 'Mannschaftsergebnisse', kurz: '[tco_ergebnisse anzahl="10"]', stand: `${d.stand.ergebnisse} entschiedene Spielberichte, nur das Mannschaftsergebnis ohne Spielernamen` },
    { key: 'sponsoren', titel: 'Sponsoren', kurz: '[tco_sponsoren]',
      stand: `${d.stand.sponsoren} Sponsoren mit „Auf der Vereinshomepage zeigen“${d.stand.sponsoren_ohne_logo ? `, davon ${d.stand.sponsoren_ohne_logo} ohne Logo (erscheinen mit Namen)` : ''}` },
  ] : [];
  return (
    <Dialog open headerText="Homepage-Bausteine" className="portal-dialog--klein" onClose={onClose}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy || !c} onClick={sichern}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FlexBox direction="Column" style={{ gap: '0.5rem', width: 'min(560px, 84vw)' }}>
        {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
        <Text>
          Die Homepage holt diese Inhalte selbst aus dem Portal, ohne doppelte Pflege. Öffentlich ist nur, was hier eingeschaltet
          und am einzelnen Termin bzw. Sponsor angehakt ist.
        </Text>
        {d && !d.portal && <MessageStrip design="Critical" hideCloseButton>Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen). Bis dahin gilt {d.basis}.</MessageStrip>}
        {c && zeilen.map((z) => (
          <div key={z.key} className="pub-baustein">
            <CheckBox text={z.titel} checked={c[z.key]} onChange={(e) => setC({ ...c, [z.key]: e.target.checked })} />
            <Text className="portal-muted portal-small">{z.stand}</Text>
            <code className="pub-baustein__kurz">{z.kurz}</code>
          </div>
        ))}
        {d && (
          <>
            <Label style={{ marginTop: '0.5rem' }}>WordPress-Plugin „TCO Portal“ (Version {d.plugin_version})</Label>
            <Text className="portal-muted portal-small">
              Einmal herunterladen und in WordPress unter Plugins → Installieren → Plugin hochladen einspielen und aktivieren. Danach die
              Kurzbefehle oben in eine Seite einfügen (Block „Shortcode“). Die Homepage speichert die Daten 15 Minuten zwischen.
            </Text>
            <FlexBox><Button icon="download" onClick={() => { window.location.href = `${HP}/plugin.zip`; }}>Plugin herunterladen</Button></FlexBox>
          </>
        )}
      </FlexBox>
    </Dialog>
  );
}

function CfgDialog({ cfg, onClose, onFertig }: { cfg: Cfg; onClose: () => void; onFertig: () => void }) {
  const [status, setStatus] = useState(cfg.wp_status);
  const [kat, setKat] = useState<Kategorien | null>(null);
  // nur geänderte Zeilen werden gesichert – die übrigen folgen weiter dem Vorschlag nach dem Namen
  const [z, setZ] = useState<Zuordnung>(cfg.wp_zuordnung);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get<Kategorien>(`${V}/kategorien`).then(setKat).catch((e) => setKat({ kategorien: [], zuordnung: {}, hinweis: (e as Error).message }));
  }, []);
  async function sichern() {
    setBusy(true); setError(null);
    try {
      await api.put(`${V}/einstellungen`, { wp_status: status, ...(kat?.kategorien.length ? { wp_zuordnung: z } : {}) });
      toast('Einstellungen gesichert'); onFertig();
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText="Einstellungen Veröffentlichen" className="portal-dialog--klein" onClose={onClose}
            footer={<FussLeiste endContent={<><Button design="Emphasized" disabled={busy} onClick={sichern}>Sichern</Button><Button onClick={onClose}>Abbrechen</Button></>} />}>
      <FlexBox direction="Column" style={{ gap: '0.5rem', width: 'min(620px, 84vw)' }}>
        {error && <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip>}
        {kat?.hinweis && <MessageStrip design="Critical" hideCloseButton>{kat.hinweis}</MessageStrip>}
        <Label>Neue Beiträge auf der Homepage</Label>
        <RadioButton name="pub-wp-status" text="als Entwurf in WordPress anlegen (dort ansehen und veröffentlichen)" checked={status === 'draft'} onChange={() => setStatus('draft')} />
        <RadioButton name="pub-wp-status" text="gleich veröffentlichen (nach der Freigabe im Portal sofort öffentlich)" checked={status === 'publish'} onChange={() => setStatus('publish')} />
        {!!kat?.kategorien.length && (
          <>
            <Label style={{ marginTop: '0.5rem' }}>Zuordnung zu den Kategorien der Homepage</Label>
            <Text className="portal-muted portal-small">
              Die Kategorien kommen aus WordPress. Ein Beitrag bekommt die Kategorien aller Zeilen, die auf ihn passen; am Beitrag lassen sie sich
              ändern. Neue Kategorien legst du in WordPress an, sie stehen danach hier zur Wahl.
            </Text>
            <div className="pub-zuordnung">
              {ZUORDNUNG_KEYS.map((k) => (
                <div key={k} className="pub-zuordnung__zeile">
                  <Text>{ZUORDNUNG[k].text}</Text>
                  <KategorienWahl kategorien={kat.kategorien} wahl={z[k] ?? kat.zuordnung[k] ?? []} name={`Kategorien für ${ZUORDNUNG[k].text}`} onChange={(ids) => setZ((alt) => ({ ...alt, [k]: ids }))} />
                </div>
              ))}
            </div>
          </>
        )}
        <Text className="portal-muted portal-small">
          Das Vier-Augen-Prinzip ist fest eingebaut und lässt sich nicht abschalten. Die Zugangsdaten der Homepage stehen unter Administration → Schnittstellen → Homepage.
        </Text>
      </FlexBox>
    </Dialog>
  );
}
