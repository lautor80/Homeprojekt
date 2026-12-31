import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button, CheckBox, DatePicker, Dialog, FlexBox, Input, Link, MessageStrip, ObjectStatus, Tab, TabContainer, Text, TextArea,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { FieldBox, FormGrid, TextField } from '@core/components/FormFields';
import { Empty, Section } from '@core/components/Section';
import { toast } from '@core/toast';
import { einstellungLink } from '@core/einstellungen';
import { schnittstelleLink } from '@core/schnittstellen';
import { AblageOrdnerEinstellung } from './Ablageordner';
import { SperrHinweis, useSperre } from '@core/sperre';
import { T, type Werte } from './util';
import { AblageFlaeche } from '@core/ablage';
import { heute as tagHeute } from '@core/datum';
import { zahlLesen } from '@core/zahlen';
import { DIALOG_BREITE } from '@core/geraet';

interface Firma {
  name: string; strasse: string; plz: string; ort: string; land: string; ustid: string; steuernr: string; kontakt: string;
  telefon: string; fax: string; email: string; bank: string; iban: string; bic: string;
  zahlungsziel_tage: number; ust_satz: number; rechnung_startnr: number; logo: string | null;
  auftragsbedingungen?: string;
  paperless?: boolean;
}
interface Produkt { prod_key: string; text: string; preis: number; gueltig_bis: string | null; sort: number }
interface MailText { art: 'T' | 'L' | 'R' | 'U'; sprache: 'D' | 'E'; text: string }

const WERTE_TITEL: Record<keyof Werte, string> = {
  FAHRZEUGTYP: 'Fahrzeugtypen', LADEGUT: 'Ladegut', LADEWEISE: 'Ladeweisen', PALETTENTAUSCH: 'Palettentausch',
};
const ART_TITEL = { T: 'Transportauftrag', L: 'Lieferschein', R: 'Rechnung', U: 'Erinnerung an Frachtführer' };

/** Karten nebeneinander, auf schmalen Bildschirmen untereinander */
const raster = (min: string) => ({ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}, 100%), 1fr))`, gap: '0 1rem', alignItems: 'start' });
/** Auf sehr breiten Bildschirmen nicht über die ganze Breite ziehen */
const BREITE = { maxWidth: '96rem' };

/** Logo der Ausdrucke – gepflegt im Kapitel Portal → Erscheinungsbild (#232, E2: alle Logos an einer Stelle) */
export function FirmaLogo() { return <FirmaTab nurLogo />; }

/** Kapitel „Firma und Bank“ der App Einstellungen (#232, E1) – bisher Reiter „Firmendaten“ der Stammdaten */
export function FirmaTab({ nurLogo = false }: { nurLogo?: boolean }) {
  const [f, setF] = useState<Firma | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sperre = useSperre('FIRMA', '1', true, { bezeichnung: 'Firmendaten Transport' });
  useEffect(() => { api.get<Firma>(`${T}/firma`).then(setF).catch((e) => setError(e.message)); }, []);
  if (!f) return error ? <MessageStrip design="Negative">{error}</MessageStrip> : null;
  const s = (k: keyof Firma) => (v: string) => setF({ ...f, [k]: v });

  async function logo(files: FileList | File[] | null) {
    const file = files?.[0];
    if (!file) return;
    if (file.size > 400_000) return setError('Logo ist zu groß (max. 400 KB).');
    const r = new FileReader();
    r.onload = () => setF({ ...f!, logo: String(r.result) });
    r.readAsDataURL(file);
  }
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.put(`${T}/firma`, f);
      toast('Firmendaten gesichert');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const fuss = (
    <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
      <ChangeHistoryButton objectType="FIRMA" objectKey="1" />
      <Button design="Emphasized" icon="save" loading={busy} disabled={!sperre.eigen} onClick={save}>Sichern</Button>
    </>} />
  );
  if (nurLogo) {
    return (
      <>
        <SperrHinweis s={sperre} />
        {error && <MessageStrip design="Negative" style={{ marginBottom: '1rem' }}>{error}</MessageStrip>}
        <FormGrid>
          <FieldBox label="Logo für Ausdrucke (PNG/JPEG, Seitenverhältnis ca. 6:1)" wide>
            <FlexBox alignItems="Center" style={{ gap: '1rem' }}>
              {f.logo && <img src={f.logo} alt="Logo" style={{ maxHeight: 48, maxWidth: 300 }} />}
              <div style={{ flex: 1, maxWidth: '28rem' }}>
                <AblageFlaeche ziel={{ titel: 'Logo für Ausdrucke', annehmen: (fs) => { logo(fs); } }} accept="image/png,image/jpeg" multiple={false}
                               groesse="Dot" titel="Logo hier ablegen" text="PNG oder JPEG hierher ziehen oder klicken zum Auswählen" />
              </div>
              {f.logo && <Button design="Transparent" icon="delete" onClick={() => setF({ ...f, logo: null })}>Entfernen</Button>}
            </FlexBox>
          </FieldBox>
        </FormGrid>
        {fuss}
      </>
    );
  }
  return (
    <>
      <SperrHinweis s={sperre} />
      {error && <MessageStrip design="Negative" style={{ marginBottom: '1rem' }}>{error}</MessageStrip>}
      <div style={raster('30rem')}>
      <Section title="Rechnungssteller">
        <FormGrid>
          <TextField label="Name" required value={f.name} onChange={s('name')} />
          <TextField label="Ansprechpartner" value={f.kontakt} onChange={s('kontakt')} />
          <TextField label="Straße" value={f.strasse} onChange={s('strasse')} />
          <FieldBox label="PLZ / Ort">
            <FlexBox style={{ gap: '0.5rem' }}>
              <Input style={{ width: '4rem' }} value={f.land} onInput={(e) => s('land')(e.target.value.toUpperCase())} />
              <Input style={{ width: '6rem' }} value={f.plz} onInput={(e) => s('plz')(e.target.value)} />
              <Input style={{ flex: 1 }} value={f.ort} onInput={(e) => s('ort')(e.target.value)} />
            </FlexBox>
          </FieldBox>
          <TextField label="Telefon" value={f.telefon} onChange={s('telefon')} />
          <TextField label="Fax" value={f.fax} onChange={s('fax')} />
          <TextField label="E-Mail (Pflicht für E-Rechnung)" type="Email" value={f.email} onChange={s('email')} />
          <TextField label="USt-IdNr." value={f.ustid} onChange={s('ustid')} />
          <TextField label="Steuernummer (nur für nicht steuerbare Leistungen)" value={f.steuernr} onChange={s('steuernr')} />
        </FormGrid>
      </Section>
      <Section title="Bank und Rechnung">
        <FormGrid>
          <TextField label="Bank" value={f.bank} onChange={s('bank')} />
          <TextField label="IBAN" value={f.iban} onChange={s('iban')} />
          <TextField label="BIC" value={f.bic} onChange={s('bic')} />
          <TextField label="Zahlungsziel (Tage)" type="Number" value={String(f.zahlungsziel_tage)} onChange={(v) => setF({ ...f, zahlungsziel_tage: Number(v) })} />
          <TextField label="USt-Satz (%)" type="Number" value={String(f.ust_satz)} onChange={(v) => setF({ ...f, ust_satz: Number(v) })} />
          <TextField label="Erste Rechnungsnummer je Jahr" type="Number" value={String(f.rechnung_startnr)} onChange={(v) => setF({ ...f, rechnung_startnr: Number(v) })} />
          <FieldBox label="Logo für Ausdrucke" wide>
            <Link onClick={() => { window.location.assign(einstellungLink('core', 'erscheinungsbild')); }}>Einstellungen → Portal → Erscheinungsbild</Link>
          </FieldBox>
        </FormGrid>
      </Section>
      <Section title="Auftragsbedingungen (Transportauftrag)">
        <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
          Stehen am Ende jedes Transportauftrags an den Unternehmer. Absätze durch eine Leerzeile trennen.
        </Text>
        <TextArea rows={14} style={{ width: '100%' }} value={f.auftragsbedingungen ?? ''} maxlength={10000}
                  onInput={(e) => setF({ ...f, auftragsbedingungen: e.target.value })} />
      </Section>
      </div>
      <AblageOrdnerEinstellung />
      {!f.paperless && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Für Euroflex ist kein eigenes Paperless eingetragen: Ausdrucke und Dateien werden nur im Ablageordner auf dem PC gespeichert, nicht in Paperless –
          auch nicht im Paperless von TC Oberthal. Ein eigenes Paperless lässt sich unter Administration → Schnittstellen bei „Paperless-ngx Euroflex“ eintragen.
        </MessageStrip>
      )}
      <MessageStrip design="Information" hideCloseButton>
        Paperless-ngx {f.paperless ? 'ist eingerichtet' : 'ist nicht eingerichtet'} – Euroflex hat ein eigenes Paperless: Adresse und API-Token stehen unter Administration → Schnittstellen bei „Paperless-ngx Euroflex“.
      </MessageStrip>
      {fuss}
    </>
  );
}

function ProdukteTab() {
  const [list, setList] = useState<Produkt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sperre = useSperre('PRODUKT', '*', true, { bezeichnung: 'Produkte Transport' });
  useEffect(() => { api.get<Produkt[]>(`${T}/produkte`).then(setList).catch((e) => setError(e.message)); }, []);
  if (!list) return error ? <MessageStrip design="Negative">{error}</MessageStrip> : null;
  const set = (i: number, k: keyof Produkt, v: string | number | null) => setList(list.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  async function save() {
    setError(null);
    try {
      await api.put(`${T}/produkte`, list!.map((p, i) => ({ ...p, sort: i + 1 })));
      toast('Produkte gesichert');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const heute = tagHeute();
  const th = { padding: '0.5rem', fontWeight: 'normal', color: 'var(--sapContent_LabelColor)' } as const;
  const hinzufuegen = () => setList([...list, { prod_key: '', text: '', preis: 0, gueltig_bis: null, sort: list.length + 1 }]);
  return (
    <div style={{ maxWidth: '68rem' }}>
      <SperrHinweis s={sperre} />
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '1rem' }}>{error}</MessageStrip>}
      <Section title="Produkte" count={list.length}
               actions={<Button icon="add" design="Transparent" disabled={!sperre.eigen} onClick={hinzufuegen}>Produkt hinzufügen</Button>}
               flush>
        <Text className="portal-muted" style={{ display: 'block', padding: '0.75rem 1rem 0' }}>
          Gültige Produkte erscheinen als Vorschlag in der Trägerbestellung neuer Holzträgeraufträge.
        </Text>
        {list.length ? (
          <div style={{ padding: '0.5rem 0.5rem 0.75rem' }}><div className="portal-tabrahmen">
            <table style={{ width: '100%', minWidth: '44rem', borderCollapse: 'collapse' }}>
              <thead><tr style={{ textAlign: 'left', borderBottom: '1px solid var(--sapList_BorderColor)' }}>
                <th style={{ ...th, width: '7.5rem' }}>Schlüssel</th>
                <th style={th}>Bezeichnung</th>
                <th style={{ ...th, width: '9.5rem', textAlign: 'right' }}>Preis</th>
                <th style={{ ...th, width: '10.5rem' }}>Gültig bis</th>
                <th style={{ ...th, width: '6.5rem' }}>Status</th>
                <th style={{ width: '2.75rem' }} />
              </tr></thead>
              <tbody>
                {list.map((p, i) => {
                  const abgelaufen = !!p.gueltig_bis && p.gueltig_bis < heute;
                  return (
                    <tr key={i} style={{ borderBottom: '1px solid var(--sapList_BorderColor)' }}>
                      <td style={{ padding: '0.25rem 0.5rem' }}><Input style={{ width: '100%' }} value={p.prod_key} readonly={!sperre.eigen} onInput={(e) => set(i, 'prod_key', e.target.value)} /></td>
                      <td style={{ padding: '0.25rem 0.5rem' }}><Input style={{ width: '100%' }} value={p.text} readonly={!sperre.eigen} onInput={(e) => set(i, 'text', e.target.value)} /></td>
                      <td style={{ padding: '0.25rem 0.5rem' }}>
                        <Input style={{ width: '100%', textAlign: 'right' }} value={p.preis.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                               readonly={!sperre.eigen} icon={<Text style={{ padding: '0 0.5rem' }}>EUR</Text>}
                               onChange={(e) => set(i, 'preis', (zahlLesen(e.target.value) || 0))} />
                      </td>
                      <td style={{ padding: '0.25rem 0.5rem' }}>
                        <DatePicker style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" placeholder="unbegrenzt"
                                    value={p.gueltig_bis && p.gueltig_bis < '2999' ? p.gueltig_bis : ''} readonly={!sperre.eigen}
                                    onChange={(e) => set(i, 'gueltig_bis', e.detail.value || null)} />
                      </td>
                      <td style={{ padding: '0.25rem 0.5rem' }}>
                        <ObjectStatus state={abgelaufen ? 'Critical' : 'Positive'}>{abgelaufen ? 'abgelaufen' : 'gültig'}</ObjectStatus>
                      </td>
                      <td><Button icon="delete" design="Transparent" tooltip="Produkt entfernen" disabled={!sperre.eigen} onClick={() => setList(list.filter((_, j) => j !== i))} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div></div>
        ) : (
          <Empty>Noch keine Produkte – über „Produkt hinzufügen“ anlegen oder mit dem SAP-Import (ZEU_PRODUKTE) übernehmen.</Empty>
        )}
      </Section>
      <FussLeiste endContent={<Button design="Emphasized" icon="save" disabled={!sperre.eigen} onClick={save}>Sichern</Button>} />
    </div>
  );
}

function WerteTab() {
  const [werte, setWerte] = useState<Werte | null>(null);
  const [neu, setNeu] = useState<Record<string, string>>({});
  const [einfuegen, setEinfuegen] = useState<keyof Werte | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sperre = useSperre('WERT', '*', true, { bezeichnung: 'Wertelisten Transport' });
  const lade = () => api.get<Werte>(`${T}/werte`).then(setWerte).catch((e) => setError(e.message));
  useEffect(() => { lade(); }, []);
  if (!werte) return error ? <MessageStrip design="Negative">{error}</MessageStrip> : null;
  async function aendern(typ: string, key: string, text: string, aktiv: boolean) {
    try {
      await api.put(`${T}/werte/${typ}/${key}`, { text, aktiv });
      toast('Gesichert');
      lade();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function anlegen(typ: string) {
    try {
      await api.post(`${T}/werte`, { typ, text: neu[typ] ?? '' });
      setNeu({ ...neu, [typ]: '' });
      lade();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <SperrHinweis s={sperre} />
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '1rem' }}>{error}</MessageStrip>}
      <div style={raster('22rem')}>
        {(Object.keys(WERTE_TITEL) as (keyof Werte)[]).map((typ) => (
          <Section key={typ} title={WERTE_TITEL[typ]} count={werte[typ].length}
                   actions={<Button icon="paste" design="Transparent" disabled={!sperre.eigen} tooltip="Mehrere Werte als Text einfügen (Copy & Paste)"
                                    onClick={() => setEinfuegen(typ)}>Einfügen</Button>}>
            {!werte[typ].length && <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.5rem' }}>Noch keine Werte – einzeln anlegen oder über „Einfügen“ mehrere auf einmal.</Text>}
            {werte[typ].map((w) => (
              <WertZeile key={w.key} gesperrt={!sperre.eigen} schluessel={w.key} text={w.text} aktiv={w.aktiv ?? true} onSave={(t, a) => aendern(typ, w.key, t, a)} />
            ))}
            <FlexBox style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
              <Input style={{ flex: 1 }} placeholder="Neuer Wert" value={neu[typ] ?? ''} onInput={(e) => setNeu({ ...neu, [typ]: e.target.value })} />
              <Button icon="add" disabled={!sperre.eigen || !(neu[typ] ?? '').trim()} onClick={() => anlegen(typ)}>Anlegen</Button>
            </FlexBox>
          </Section>
        ))}
      </div>
      <WerteEinfuegen typ={einfuegen} vorhanden={einfuegen ? werte[einfuegen] : []} onClose={() => setEinfuegen(null)}
                      onDone={(text) => { setEinfuegen(null); toast(text); lade(); }} />
    </>
  );
}

/**
 * Mehrere Listenwerte per Copy & Paste: eine Zeile je Wert. „Schlüssel;Text“ oder „Schlüssel⇥Text“
 * (z. B. zwei Spalten aus Excel) übernimmt den Schlüssel, sonst wird er fortlaufend vergeben.
 */
export function werteAusText(text: string): { key?: string; text: string }[] {
  const out: { key?: string; text: string }[] = [];
  const gesehen = new Set<string>();
  for (const roh of text.split(/\r?\n/)) {
    const z = roh.trim();
    if (!z) continue;
    const m = /^([^\t;]{1,10})\s*[\t;]\s*(.+)$/.exec(z);
    const e = m && !/\s/.test(m[1].trim()) ? { key: m[1].trim(), text: m[2].trim() } : { text: z.replace(/\t+/g, ' ') };
    const k = e.text.toLowerCase();
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    out.push(e);
  }
  return out;
}

function WerteEinfuegen({ typ, vorhanden, onClose, onDone }: {
  typ: keyof Werte | null; vorhanden: { key: string; text: string }[]; onClose: () => void; onDone: (text: string) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (typ) { setText(''); setError(null); } }, [typ]);
  const zeilen = werteAusText(text);
  const texte = new Set(vorhanden.map((v) => v.text.toLowerCase()));
  const schluessel = new Set(vorhanden.map((v) => v.key));
  const doppelt = (z: { key?: string; text: string }) => texte.has(z.text.toLowerCase()) || (!!z.key && schluessel.has(z.key));
  const zuLang = zeilen.filter((z) => z.text.length > 60).length;
  const neu = zeilen.filter((z) => !doppelt(z)).length;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ neu: number; uebersprungen: number }>(`${T}/werte/masse`, { typ, zeilen });
      onDone(`${r.neu} Wert(e) angelegt${r.uebersprungen ? `, ${r.uebersprungen} bereits vorhanden` : ''}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!typ} headerText={`${typ ? WERTE_TITEL[typ] : ''}: Werte einfügen`} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="paste" loading={busy} disabled={!neu || zuLang > 0} onClick={save}>{neu ? `${neu} Wert(e) anlegen` : 'Anlegen'}</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{error}</MessageStrip>}
      <Text style={{ display: 'block', marginBottom: '0.5rem' }}>
        Eine Zeile je Wert, z. B. aus Excel oder einer E-Mail kopiert. Mit „Schlüssel;Text“ oder zwei Spalten (Tabulator)
        wird der Schlüssel übernommen, sonst fortlaufend vergeben. Vorhandene Werte werden übersprungen.
      </Text>
      <TextArea rows={10} growing growingMaxRows={20} style={{ width: '100%' }} value={text} placeholder={'Sattelzug\nKühlzug\n…'}
                onInput={(e) => setText(e.target.value)} />
      {zeilen.length > 0 && (
        <div style={{ marginTop: '0.75rem', maxHeight: '14rem', overflowY: 'auto', border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {zeilen.map((z, i) => (
                <tr key={i} style={{ borderBottom: '1px solid var(--sapList_BorderColor)' }}>
                  <td style={{ padding: '0.35rem 0.75rem', width: '6rem', color: 'var(--sapContent_LabelColor)' }}>{z.key ?? 'neu'}</td>
                  <td style={{ padding: '0.35rem 0.5rem' }}>{z.text}</td>
                  <td style={{ padding: '0.35rem 0.75rem', width: '9rem', textAlign: 'right' }}>
                    {z.text.length > 60 ? <ObjectStatus state="Negative">zu lang (max. 60)</ObjectStatus>
                      : doppelt(z) ? <ObjectStatus state="None">schon vorhanden</ObjectStatus>
                        : <ObjectStatus state="Positive">wird angelegt</ObjectStatus>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}

function WertZeile({ schluessel, text, aktiv, gesperrt, onSave }: { gesperrt: boolean; schluessel: string; text: string; aktiv: boolean; onSave: (t: string, a: boolean) => void }) {
  const [t, setT] = useState(text);
  const [a, setA] = useState(aktiv);
  const geaendert = t !== text || a !== aktiv;
  return (
    <FlexBox alignItems="Center" style={{ gap: '0.5rem', marginBottom: '0.25rem' }}>
      <Text style={{ width: '2.5rem', flexShrink: 0, color: 'var(--sapContent_LabelColor)' }}>{schluessel}</Text>
      <Input style={{ flex: 1 }} value={t} onInput={(e) => setT(e.target.value)} />
      <CheckBox text="aktiv" checked={a} onChange={(e) => setA(e.target.checked)} />
      <Button icon="save" design="Transparent" disabled={gesperrt || !geaendert} onClick={() => onSave(t, a)} />
    </FlexBox>
  );
}

/** Kapitel „E-Mail-Texte“ der App Einstellungen (#232, E1) – bisher Reiter der Stammdaten */
export function MailtexteTab() {
  const [list, setList] = useState<MailText[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sperre = useSperre('MAILTEXT', '*', true, { bezeichnung: 'E-Mail-Texte Transport' });
  useEffect(() => { api.get<MailText[]>(`${T}/mailtexte`).then(setList).catch((e) => setError(e.message)); }, []);
  if (!list) return error ? <MessageStrip design="Negative">{error}</MessageStrip> : null;
  async function save() {
    try {
      await api.put(`${T}/mailtexte`, list);
      toast('E-Mail-Texte gesichert');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <SperrHinweis s={sperre} />
      {error && <MessageStrip design="Negative" style={{ marginBottom: '1rem' }}>{error}</MessageStrip>}
      <MessageStrip hideCloseButton style={{ marginBottom: '1rem' }}>
        Platzhalter: {'{ANREDE}'} (z. B. „Sehr geehrter Herr Müller“), {'{AUFTRAG}'}, {'{RECHNUNG}'}; in der Erinnerung an
        Frachtführer {'{ANREDE}'}, {'{TERMINE}'} (die heutigen Lade- und Entladetermine, je Fahrt eine Zeile) und {'{ANTWORT}'} (Link zur Antwortseite und Formular).
        Deutsch wird verwendet, wenn der Empfänger in Deutschland sitzt, sonst Englisch.
      </MessageStrip>
      <div style={raster('26rem')}>
        {list.map((m, i) => (
          <Section key={`${m.art}${m.sprache}`} title={`${ART_TITEL[m.art]} – ${m.sprache === 'D' ? 'Deutsch' : 'Englisch'}`}>
            <TextArea rows={7} growing style={{ width: '100%' }} value={m.text} readonly={!sperre.eigen}
                      onInput={(e) => setList(list.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
          </Section>
        ))}
      </div>
      <FussLeiste endContent={<Button design="Emphasized" icon="save" disabled={!sperre.eigen} onClick={save}>Sichern</Button>} />
    </>
  );
}

export function Stammdaten() {
  // Reiter per Adresse aufrufbar, z. B. /transport/stammdaten?tab=WERTE
  const navigate = useNavigate();
  const aufruf = new URLSearchParams(window.location.search).get('tab');
  // #232, E1: Firmendaten und E-Mail-Texte sind Kapitel der App Einstellungen – alte Adressen (?tab=FIRMA, ?tab=MAIL) springen dorthin
  // #232, S4: der Datenimport aus SAP steht im Reiter „SAP“ der App Schnittstellen
  const umgezogen = aufruf === 'FIRMA' ? einstellungLink('transport', 'firma') : aufruf === 'MAIL' ? einstellungLink('transport', 'mailtexte')
    : aufruf === 'IMPORT' ? schnittstelleLink('SAP') : null;
  useEffect(() => { if (umgezogen) navigate(umgezogen, { replace: true }); }, [umgezogen, navigate]);
  const [tab, setTabState] = useState(() => (aufruf && !umgezogen ? aufruf : 'PROD'));
  const setTab = (t: string) => {
    setTabState(t);
    const u = new URL(window.location.href);
    if (t === 'PROD') u.searchParams.delete('tab'); else u.searchParams.set('tab', t);
    window.history.replaceState(null, '', u);
  };
  return (
    <AppPage title="Stammdaten Transport" subtitle="Produkte und Wertelisten – Firmendaten und E-Mail-Texte stehen unter Administration → Einstellungen, der Datenimport aus SAP unter Administration → Schnittstellen"
             actions={<Button design="Transparent" icon="action-settings" tooltip="Firmendaten, Bank, Logo, Auftragsbedingungen und E-Mail-Texte: Administration → Einstellungen → Euroflex"
                              onClick={() => navigate(einstellungLink('transport', 'firma'))}>Einstellungen</Button>}>
      <TabContainer tabLayout="Inline" onTabSelect={(e) => setTab((e.detail.tab as HTMLElement).dataset.key!)} style={{ marginBottom: '1rem' }}>
        <Tab data-key="PROD" text="Produkte" icon="product" selected={tab === 'PROD'} />
        <Tab data-key="WERTE" text="Wertelisten" icon="list" selected={tab === 'WERTE'} />
      </TabContainer>
      <div style={BREITE}>
        {tab === 'PROD' && <ProdukteTab />}
        {tab === 'WERTE' && <WerteTab />}
      </div>
    </AppPage>
  );
}

