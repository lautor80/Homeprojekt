import { useEffect, useState } from 'react';
import {
  Button, CheckBox, DatePicker, Dialog, Label, MessageStrip, MultiComboBox, MultiComboBoxItem, ObjectStatus, SegmentedButton,
  SegmentedButtonItem, Text, TextArea,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO, dat } from '../util';

/**
 * Platzampel (Issue #805): je Platz Grün/Gelb/Rot aus den Meldungen der Instandhaltung, Zustandsmeldung (Nässe, Frost …),
 * Sperrvorschlag und abgesagte Termine wieder anbieten.
 */
export interface AmpelPlatz {
  platzId: number; platz: string; art: string; farbe: 'GRUEN' | 'GELB' | 'ROT'; grund: string | null; bis: string | null;
  meldungId: number | null; nummer: string | null; gesperrt: boolean; vorschlag: boolean; zustand: boolean;
  /** heute nicht geöffnet (Verfügbarkeit des Platzes) */
  geschlossen: string | null;
}

const FARBE = { GRUEN: 'var(--sapPositiveColor)', GELB: 'var(--sapCriticalColor)', ROT: 'var(--sapNegativeColor)' } as const;
const TEXT = { GRUEN: 'bespielbar', GELB: 'eingeschränkt', ROT: 'nicht bespielbar' } as const;

export const ampelLaden = () => api.get<AmpelPlatz[]>(`${TCO}/platz-ampel`);

/**
 * Zeile mit einer Ampel je Platz; Klick zeigt Grund und „bis“.
 * Plätze, die heute laut Verfügbarkeit nicht geöffnet sind (z. B. Freiplätze im Winter), stehen nur mit `alle` (Instandhaltung) in der Zeile.
 */
export function PlatzAmpel({ nurFrei = false, alle = false, version = 0 }: { nurFrei?: boolean; alle?: boolean; version?: number }) {
  const [liste, setListe] = useState<AmpelPlatz[] | null>(null);
  const [offen, setOffen] = useState<number | null>(null);
  useEffect(() => { ampelLaden().then(setListe).catch(() => setListe([])); }, [version]);
  const zeigen = (liste ?? []).filter((p) => (!nurFrei || p.art === 'FREI') && (alle || !p.geschlossen));
  if (!zeigen.length) return null;
  const sel = zeigen.find((p) => p.platzId === offen);
  return (
    <div style={{ marginBottom: '0.5rem' }}>
      <div role="list" aria-label="Platzampel" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
        {zeigen.map((p) => (
          <button key={p.platzId} role="listitem" type="button" onClick={() => setOffen(offen === p.platzId ? null : p.platzId)}
                  aria-label={`${p.platz}: ${TEXT[p.farbe]}${p.bis ? ` bis ${dat(p.bis)}` : ''}`} aria-expanded={offen === p.platzId}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', minHeight: '2.25rem', padding: '0 0.75rem', borderRadius: '1.2rem',
                    border: '1px solid var(--sapList_BorderColor)', background: offen === p.platzId ? 'var(--sapList_SelectionBackgroundColor)' : 'var(--sapList_Background)',
                    color: 'var(--sapTextColor)', font: 'inherit', cursor: 'pointer' }}>
            <span aria-hidden="true" style={{ width: '0.8rem', height: '0.8rem', borderRadius: '50%', background: FARBE[p.farbe], flex: 'none' }} />
            <span>{p.platz}</span>
            {p.geschlossen && <span className="portal-muted portal-small">geschlossen</span>}
          </button>
        ))}
      </div>
      {sel && (
        <MessageStrip design={sel.farbe === 'ROT' ? 'Negative' : sel.farbe === 'GELB' ? 'Critical' : 'Positive'} hideCloseButton style={{ marginTop: '0.4rem' }}>
          <b>{sel.platz}: {TEXT[sel.farbe]}</b>
          {sel.gesperrt ? ' · gesperrt' : sel.vorschlag ? ' · Sperre beantragt' : ''}
          {sel.bis ? ` · voraussichtlich bis ${dat(sel.bis)}` : ''}
          {sel.grund ? ` – ${sel.grund}` : ''}
          {sel.geschlossen ? ` · heute geschlossen (${sel.geschlossen})` : ''}
        </MessageStrip>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Zustandsmeldung

const heute = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/** Zustand melden: Plätze, gelb/rot, Beschreibung, geplant bis; rot sperrt (Recht vorausgesetzt) bzw. beantragt die Sperre */
export function ZustandDialog({ darfSperren, onClose }: { darfSperren: boolean; onClose: (neu: boolean) => void }) {
  const [orte, setOrte] = useState<{ id: number; bezeichnung: string; typ: string }[]>([]);
  const [anlagen, setAnlagen] = useState<number[]>([]);
  const [auswirkung, setAuswirkung] = useState<'UNBESPIELBAR' | 'EINGESCHRAENKT'>('UNBESPIELBAR');
  const [beschreibung, setBeschreibung] = useState('');
  const [bis, setBis] = useState(heute());
  const [sperren, setSperren] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.get<{ anlagen: { id: number; bezeichnung: string; typ: string }[] }>(`${TCO}/schaden/stamm`)
      .then((s) => setOrte(s.anlagen.filter((a) => a.typ === 'PLATZ' || a.typ === 'HALLE'))).catch((e) => setError(e.message));
  }, []);
  async function melden() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string }>(`${TCO}/schaden/zustand`, { anlagen, auswirkung, beschreibung, geplant_bis: bis, sperren });
      toast(r.text, 8000);
      onClose(true);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Platzzustand melden" style={{ width: DIALOG_BREITE.S }} onClose={() => onClose(false)}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" disabled={busy || !anlagen.length || !beschreibung.trim()} onClick={melden}>Melden</Button>
              <Button onClick={() => onClose(false)}>Abbrechen</Button>
            </>} />}>
      <div className="portal-bk__form">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        <Label required showColon>Plätze</Label>
        <MultiComboBox placeholder="Platz wählen" onSelectionChange={(e) => setAnlagen(e.detail.items.map((i) => Number((i as HTMLElement).dataset.id)))}>
          {orte.map((o) => <MultiComboBoxItem key={o.id} data-id={o.id} text={o.bezeichnung} selected={anlagen.includes(o.id)} />)}
        </MultiComboBox>
        <Label showColon>Zustand</Label>
        <SegmentedButton accessibleName="Zustand" onSelectionChange={(e) => setAuswirkung((e.detail.selectedItems[0] as HTMLElement).dataset.k as typeof auswirkung)}>
          <SegmentedButtonItem data-k="EINGESCHRAENKT" selected={auswirkung === 'EINGESCHRAENKT'}>Gelb: eingeschränkt</SegmentedButtonItem>
          <SegmentedButtonItem data-k="UNBESPIELBAR" selected={auswirkung === 'UNBESPIELBAR'}>Rot: nicht bespielbar</SegmentedButtonItem>
        </SegmentedButton>
        <Label required showColon>Warum?</Label>
        <TextArea rows={2} value={beschreibung} placeholder="z. B. nass nach Regen, Frost" onInput={(e) => setBeschreibung(e.target.value)} />
        <Label required showColon>Geplant bis</Label>
        <DatePicker value={bis} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" onChange={(e) => e.detail.value && setBis(e.detail.value)} />
        <Text className="portal-muted portal-small">Danach schließt sich die Meldung von selbst und die Ampel springt auf Grün.</Text>
        {auswirkung === 'UNBESPIELBAR' && (darfSperren
          ? <CheckBox text="Platz sofort sperren und alle Termine bis dahin absagen" checked={sperren} onChange={(e) => setSperren(e.target.checked)} />
          : <MessageStrip design="Information" hideCloseButton>Die Sperre wird beim Vorstand beantragt; bis zur Entscheidung zeigt die Ampel Rot, Termine bleiben bestehen.</MessageStrip>)}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Sperrvorschlag und abgesagte Termine (Detail einer Meldung)

interface Absage {
  id: number; platz: string; datum: string; zeit_von: string; zeit_bis: string; art: 'EINZEL' | 'ABO' | 'FEST'; bezeichnung: string;
  status: string; angebot_bis: string | null; entschieden_von: string | null; moeglich: boolean; hinweis: string | null;
}
const ART = { EINZEL: 'Buchung', ABO: 'Abo-Termin', FEST: 'Training/Medenspiel' } as const;
const STAND: Record<string, { text: string; state: 'None' | 'Information' | 'Positive' | 'Negative' | 'Critical' }> = {
  ABGESAGT: { text: 'abgesagt', state: 'None' }, ANGEBOTEN: { text: 'angeboten', state: 'Information' }, ANGENOMMEN: { text: 'angenommen', state: 'Positive' },
  ABGELEHNT: { text: 'abgelehnt', state: 'Negative' }, VERFALLEN: { text: 'verfallen', state: 'Critical' },
};

export function SperrvorschlagLeiste({ id, busy, aktion }: { id: number; busy: boolean; aktion: (fn: () => Promise<{ text: string }>) => Promise<void> }) {
  const [ablehnen, setAblehnen] = useState(false);
  const [grund, setGrund] = useState('');
  const [danach, setDanach] = useState<'GELB' | 'GRUEN'>('GELB');
  const url = `${TCO}/instandhaltung/${id}/sperrvorschlag`;
  return (
    <MessageStrip design="Critical" hideCloseButton>
      <b>Sperre beantragt.</b> Annehmen sperrt den Platz bis „geplant bis“ und sagt alle Termine darin ab.
      <div className="portal-row" style={{ marginTop: '0.35rem', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <Button design="Emphasized" icon="locked" disabled={busy} onClick={() => aktion(() => api.post(url, { annehmen: true }))}>Annehmen und sperren</Button>
        {!ablehnen
          ? <Button disabled={busy} onClick={() => setAblehnen(true)}>Ablehnen …</Button>
          : <>
              <TextArea rows={1} style={{ minWidth: '14rem' }} placeholder="Begründung (Pflicht)" value={grund} onInput={(e) => setGrund(e.target.value)} />
              <SegmentedButton accessibleName="Ampel danach" onSelectionChange={(e) => setDanach((e.detail.selectedItems[0] as HTMLElement).dataset.k as typeof danach)}>
                <SegmentedButtonItem data-k="GELB" selected={danach === 'GELB'}>danach Gelb</SegmentedButtonItem>
                <SegmentedButtonItem data-k="GRUEN" selected={danach === 'GRUEN'}>danach Grün</SegmentedButtonItem>
              </SegmentedButton>
              <Button disabled={busy || !grund.trim()} onClick={() => aktion(() => api.post(url, { annehmen: false, begruendung: grund, danach }))}>Ablehnen</Button>
            </>}
      </div>
    </MessageStrip>
  );
}

/** abgesagte Termine einer Meldung: wieder anbieten (Auswahl), Training/Medenspiel für die Platzverwaltung annehmen/ablehnen */
export function AbgesagteTermine({ id, version, edit, onChanged }: { id: number; version: number; edit: boolean; onChanged: () => void }) {
  const [liste, setListe] = useState<Absage[] | null>(null);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const laden = () => api.get<Absage[]>(`${TCO}/instandhaltung/${id}/absagen`).then((l) => { setListe(l); setSel(new Set()); }).catch((e) => setError(e.message));
  useEffect(() => { laden(); }, [id, version]); // eslint-disable-line react-hooks/exhaustive-deps
  async function tun(fn: () => Promise<{ text: string }>) {
    setBusy(true); setError(null);
    try { toast((await fn()).text, 6000); await laden(); onChanged(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  if (!liste?.length) return null;
  const moeglich = liste.filter((a) => a.moeglich);
  return (
    <Section title={`Abgesagte Termine (${liste.length})`} plain
             actions={edit && moeglich.length ? <>
               <Button design="Transparent" disabled={busy} onClick={() => setSel(new Set(moeglich.map((a) => a.id)))}>Alle wählbaren</Button>
               <Button icon="redo" disabled={busy || !sel.size} onClick={() => tun(() => api.post(`${TCO}/instandhaltung/${id}/absagen/anbieten`, { ids: [...sel] }))}>
                 Wieder anbieten ({sel.size})
               </Button>
             </> : undefined}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
      <div style={{ display: 'grid', gridTemplateColumns: 'auto auto minmax(0, 1fr) auto auto', gap: '0.3rem 0.75rem', alignItems: 'center' }}>
        {liste.map((a) => (
          <div key={a.id} style={{ display: 'contents' }}>
            <CheckBox accessibleName={`${a.platz} ${dat(a.datum)} ${a.zeit_von} wählen`} disabled={!edit || !a.moeglich} checked={sel.has(a.id)}
                      onChange={(e) => { const n = new Set(sel); if (e.target.checked) n.add(a.id); else n.delete(a.id); setSel(n); }} />
            <Text>{dat(a.datum)} {a.zeit_von}–{a.zeit_bis}</Text>
            <Text>{a.platz} · {ART[a.art]}: {a.bezeichnung}{a.hinweis ? ` – ${a.hinweis}` : ''}</Text>
            <ObjectStatus state={STAND[a.status]?.state ?? 'None'}>
              {STAND[a.status]?.text ?? a.status}{a.status === 'ANGEBOTEN' && a.angebot_bis ? ` bis ${new Date(a.angebot_bis).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
            </ObjectStatus>
            <span>
              {edit && a.status === 'ANGEBOTEN' && a.art === 'FEST' && <>
                <Button design="Transparent" icon="accept" tooltip="Termin findet wieder statt" disabled={busy} onClick={() => tun(() => api.post(`${TCO}/platz-angebote/${a.id}`, { annehmen: true }))} />
                <Button design="Transparent" icon="decline" tooltip="bleibt abgesagt" disabled={busy} onClick={() => tun(() => api.post(`${TCO}/platz-angebote/${a.id}`, { annehmen: false }))} />
              </>}
            </span>
          </div>
        ))}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- Angebote an mich („Meine Buchungen“)

interface Angebot { id: number; platz: string; datum: string; zeit_von: string; zeit_bis: string; angebot_bis: string; bezeichnung: string }

export function MeineAngebote({ onChanged }: { onChanged: () => void }) {
  const [liste, setListe] = useState<Angebot[]>([]);
  const [busy, setBusy] = useState(false);
  const laden = () => api.get<Angebot[]>(`${TCO}/platz-angebote`).then(setListe).catch(() => setListe([]));
  useEffect(() => { laden(); }, []);
  async function antworten(id: number, annehmen: boolean) {
    setBusy(true);
    try { toast((await api.post<{ text: string }>(`${TCO}/platz-angebote/${id}`, { annehmen })).text); await laden(); onChanged(); }
    catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  }
  if (!liste.length) return null;
  return (
    <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
      <b>Abgesagte Termine wieder möglich</b> – der Platz ist früher bespielbar. Die Zeit ist für dich reserviert:
      {liste.map((a) => (
        <div key={a.id} className="portal-row" style={{ gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginTop: '0.25rem' }}>
          <Text>{a.platz}, {dat(a.datum)} {a.zeit_von}–{a.zeit_bis} Uhr · bis {new Date(a.angebot_bis).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })} Uhr</Text>
          <Button design="Positive" icon="accept" disabled={busy} onClick={() => antworten(a.id, true)}>Annehmen</Button>
          <Button design="Transparent" icon="decline" disabled={busy} onClick={() => antworten(a.id, false)}>Ablehnen</Button>
        </div>
      ))}
    </MessageStrip>
  );
}
