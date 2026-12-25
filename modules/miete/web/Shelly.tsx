import { useState } from 'react';
import { Button, Dialog, MessageStrip, ObjectStatus, SegmentedButton, SegmentedButtonItem } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { DIAGRAMM_RAHMEN } from '@core/components/diagramm';
import { FussLeiste } from '@core/components/DialogFuss';
import { CheckField, FormGrid, TextField } from '@core/components/FormFields';
import { Saeulen } from '@core/components/Saeulen';
import { Empty } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { AuswahlFeld, dat, heute, M, monatText, Tabelle, type Zaehler } from './util';

/**
 * Shelly-Stromzähler je Zähler (25.12.2026, Torsten): Zeile auf der Zählerkarte, Verlauf (Tag/Monat) und Einrichtung. Die Werte
 * stehen neben den Ablesungen, nicht darin: Nur Trend und Hochrechnung schreiben die letzte Ablesung damit fort.
 */
export interface ShellyKurz { zaehler_id: number; modell: string | null; aktiv: boolean; leistung: number | null; letzter_abruf: string | null; letzter_fehler: string | null; heute: number | null }
interface Zugang { weg: 'lokal' | 'cloud'; aktiv: boolean; kanal: number | null; modell: string | null; leistung: number | null; letzter_abruf: string | null; letzter_fehler: string | null;
  adresse?: string | null; cloud_server?: string | null; geraete_id?: string | null; schluessel?: boolean }
interface Tag { datum: string; tage: number; bezug: number | null; einspeisung: number | null; standBezug: number; standEinspeisung: number }
interface Daten { zugang: Zugang | null; tage: Tag[]; abgleich: { von: string; bis: string; zaehler: number; shelly: number } | null }
interface Messung { bezug: number; einspeisung: number; leistung: number | null; kanaele: number; modell: string | null }

const kwh = (v: number, stellen = 1) => `${v.toLocaleString('de-DE', { maximumFractionDigits: stellen })} kWh`;
const zeit = (iso: string) => {
  const d = new Date(iso), uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `${uhr} Uhr` : `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${uhr} Uhr`;
};
const leistungText = (w: number) => (w < 0 ? `${Math.round(-w).toLocaleString('de-DE')} W Einspeisung` : `${Math.round(w).toLocaleString('de-DE')} W`);

/** Zeile auf der Zählerkarte */
export function ShellyZeile({ s, onVerlauf }: { s: ShellyKurz; onVerlauf: () => void }) {
  return (
    <div style={{ padding: '0 0.75rem 0.25rem', fontSize: '0.85rem', display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
      <span>Shelly: {s.letzter_abruf
        ? <><b>{s.leistung !== null ? leistungText(s.leistung) : 'verbunden'}</b>{s.heute !== null ? ` · heute ${kwh(s.heute)}` : ''} · gelesen {zeit(s.letzter_abruf)}</>
        : 'eingerichtet, noch nicht gelesen'}</span>
      {!s.aktiv && <ObjectStatus>Abruf aus</ObjectStatus>}
      {s.letzter_fehler && <ObjectStatus state="Negative" showDefaultIcon title={s.letzter_fehler}>Abruf gestört</ObjectStatus>}
      <Button design="Transparent" icon="line-chart" onClick={onVerlauf}>Verlauf</Button>
    </div>
  );
}

/** Tage zu Monaten zusammenfassen (neueste zuerst) */
function jeMonat(tage: Tag[]) {
  const m = new Map<string, { monat: string; bezug: number; einspeisung: number; tage: number }>();
  for (const t of tage) {
    if (t.bezug === null) continue;
    const k = t.datum.slice(0, 7), x = m.get(k) ?? { monat: k, bezug: 0, einspeisung: 0, tage: 0 };
    m.set(k, { ...x, bezug: x.bezug + t.bezug, einspeisung: x.einspeisung + (t.einspeisung ?? 0), tage: x.tage + t.tage });
  }
  return [...m.values()].reverse();
}

export function ShellyVerlauf({ z, pflegen, onEinrichten, onClose }: { z: Zaehler; pflegen: boolean; onEinrichten: () => void; onClose: (neu: boolean) => void }) {
  const d = useLoad(() => api.get<Daten>(`${M}/zaehler/${z.id}/shelly`), [z.id]);
  const [modus, setModus] = useState<'tag' | 'monat'>('tag');
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [neu, setNeu] = useState(false);
  const zugang = d.data?.zugang, tage = d.data?.tage ?? [], ab = d.data?.abgleich;
  const mitWert = tage.filter((t) => t.bezug !== null);
  const mitEinspeisung = tage.some((t) => t.standEinspeisung > 0);
  const monate = jeMonat(tage);
  const punkte = modus === 'tag'
    ? mitWert.slice(-31).map((t) => ({ key: t.datum, label: `${t.datum.slice(8)}.${t.datum.slice(5, 7)}.`, wert: t.bezug ?? 0, text: `${dat(t.datum)}: ${kwh(t.bezug ?? 0, 2)}${t.tage > 1 ? ` (${t.tage} Tage)` : ''}` }))
    : monate.slice(0, 13).reverse().map((m) => ({ key: m.monat, label: `${m.monat.slice(5)}/${m.monat.slice(2, 4)}`, wert: m.bezug, text: `${monatText(m.monat)}: ${kwh(m.bezug)}` }));

  async function abrufen() {
    setBusy(true); setFehler(null);
    try { await api.post(`${M}/zaehler/${z.id}/shelly/abruf`, {}); toast('Shelly gelesen'); setNeu(true); d.reload(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const abweichung = ab && ab.zaehler > 0 ? (ab.shelly / ab.zaehler - 1) * 100 : null;
  return (
    <Dialog open headerText={`Shelly – ${z.bezeichnung}`} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(neu)}
      footer={<FussLeiste startContent={pflegen ? <Button design="Transparent" icon="action-settings" onClick={onEinrichten}>Einrichten</Button> : undefined}
        endContent={<>{pflegen && <Button disabled={busy} onClick={abrufen}>{busy ? 'Lese …' : 'Jetzt lesen'}</Button>}<Button onClick={() => onClose(neu)}>Schließen</Button></>} />}>
      {(fehler ?? d.error ?? zugang?.letzter_fehler) && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler ?? d.error ?? zugang?.letzter_fehler}</MessageStrip>}
      {zugang && <div className="portal-muted" style={{ fontSize: '0.85rem', marginBottom: '0.5rem' }}>
        {[zugang.modell, zugang.leistung !== null && `zuletzt ${leistungText(zugang.leistung)}`, zugang.letzter_abruf && `gelesen ${zeit(zugang.letzter_abruf)}`].filter(Boolean).join(' · ')}</div>}
      {ab && <MessageStrip design={abweichung !== null && Math.abs(abweichung) > 5 ? 'Critical' : 'Positive'} hideCloseButton style={{ marginBottom: '0.75rem' }}>
        Abgleich {dat(ab.von)} – {dat(ab.bis)}: Dein Zähler zählte {kwh(ab.zaehler)}, der Shelly {kwh(ab.shelly)}
        {abweichung !== null ? ` (${abweichung >= 0 ? '+' : '−'}${Math.abs(abweichung).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %)` : ''}.
        {abweichung !== null && abweichung > 5 && mitEinspeisung ? ' Speist eine Phase ein, während eine andere Strom bezieht, zählt der Shelly beides, dein Zähler nur den Unterschied.' : ''}
      </MessageStrip>}
      {!d.loading && !mitWert.length && <Empty>{tage.length ? 'Der Anfangsstand ist gespeichert. Den Verbrauch je Tag siehst du ab morgen.' : 'Noch keine Werte. Das Portal liest den Shelly jede Stunde.'}</Empty>}
      {mitWert.length > 0 && <>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.25rem' }}>
          <SegmentedButton onSelectionChange={(e) => setModus(((e.detail.selectedItems[0] as HTMLElement).dataset.m as 'tag' | 'monat') ?? 'tag')}>
            <SegmentedButtonItem data-m="tag" selected={modus === 'tag'}>je Tag</SegmentedButtonItem>
            <SegmentedButtonItem data-m="monat" selected={modus === 'monat'}>je Monat</SegmentedButtonItem>
          </SegmentedButton>
        </div>
        <div style={DIAGRAMM_RAHMEN}>
          <Saeulen titel={`Netzbezug laut Shelly je ${modus === 'tag' ? 'Tag' : 'Monat'} in kWh`} punkte={punkte} achsenText={(v) => v.toLocaleString('de-DE')} tooltip={(i) => punkte[i].text} hoehe={200} />
        </div>
        {modus === 'tag'
          ? <Tabelle<Tag> schluessel={(t) => t.datum} zeilen={[...tage].reverse().slice(0, 62)} spalten={[
            { titel: 'Tag', fest: true, wert: (t) => `${dat(t.datum)}${t.datum === heute() ? ' (bis jetzt)' : ''}` },
            { titel: 'Bezug (kWh)', rechts: true, wert: (t) => (t.bezug === null ? 'Anfangsstand' : t.bezug.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (t.tage > 1 ? ` (${t.tage} Tage)` : '')) },
            ...(mitEinspeisung ? [{ titel: 'Einspeisung (kWh)', rechts: true, wert: (t: Tag) => (t.einspeisung === null ? '' : t.einspeisung.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) }] : []),
            { titel: 'Zählwerk Shelly', rechts: true, wert: (t) => t.standBezug.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) },
          ]} />
          : <Tabelle schluessel={(m) => m.monat} zeilen={monate} spalten={[
            { titel: 'Monat', fest: true, wert: (m) => monatText(m.monat) },
            { titel: 'Bezug (kWh)', rechts: true, wert: (m) => m.bezug.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) },
            ...(mitEinspeisung ? [{ titel: 'Einspeisung (kWh)', rechts: true, wert: (m: { einspeisung: number }) => m.einspeisung.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }] : []),
            { titel: 'Tage', rechts: true, wert: (m) => m.tage },
          ]} />}
      </>}
      <div className="portal-muted" style={{ fontSize: '0.8rem', marginTop: '0.5rem' }}>
        Trend und Hochrechnung schreiben deine letzte Ablesung mit den Tageswerten des Shelly fort (Bezug minus Einspeisung je Tag); jede neue Ablesung ist der neue Startwert. Kosten und Nebenkosten rechnen weiter nur mit deinen abgelesenen Zählerständen.
      </div>
    </Dialog>
  );
}

export function ShellyEinrichten({ z, onClose }: { z: Zaehler; onClose: (neu: boolean) => void }) {
  const d = useLoad(() => api.get<Daten>(`${M}/zaehler/${z.id}/shelly`), [z.id]);
  if (d.error) return <Dialog open headerText="Shelly einrichten" onClose={() => onClose(false)} footer={<FussLeiste endContent={<Button onClick={() => onClose(false)}>Schließen</Button>} />}>
    <MessageStrip design="Negative" hideCloseButton>{d.error}</MessageStrip></Dialog>;
  return d.data ? <Formular z={z} zugang={d.data.zugang} tage={d.data.tage.length} onClose={onClose} /> : null;
}

function Formular({ z, zugang, tage, onClose }: { z: Zaehler; zugang: Zugang | null; tage: number; onClose: (neu: boolean) => void }) {
  const [f, setF] = useState({ weg: zugang?.weg ?? 'lokal' as 'lokal' | 'cloud', adresse: zugang?.adresse ?? '', cloud_server: zugang?.cloud_server ?? '', cloud_token: '',
    geraete_id: zugang?.geraete_id ?? '', kanal: zugang?.kanal ?? null as number | null, aktiv: zugang?.aktiv ?? true });
  const [vorhanden, setVorhanden] = useState(!!zugang);
  const [schluessel, setSchluessel] = useState(!!zugang?.schluessel);
  const [fehler, setFehler] = useState<string | null>(zugang?.letzter_fehler ?? null);
  const [test, setTest] = useState<Messung | null>(null);
  const [busy, setBusy] = useState(false);
  const [neu, setNeu] = useState(false);
  const [loeschen, setLoeschen] = useState(false);
  const unvollstaendig = f.weg === 'lokal' ? !f.adresse.trim() : !f.cloud_server.trim() || !f.geraete_id.trim() || (!schluessel && !f.cloud_token.trim());

  async function lauf(fn: () => Promise<void>) {
    setBusy(true); setFehler(null);
    try { await fn(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  async function speichern() {
    await api.put(`${M}/zaehler/${z.id}/shelly`, { ...f, cloud_token: f.cloud_token || undefined });
    setVorhanden(true); setNeu(true); setSchluessel(f.weg === 'cloud'); setF((x) => ({ ...x, cloud_token: '' }));
  }
  const sichern = () => lauf(async () => {
    await speichern();
    // gleich den Anfangsstand holen, damit der Verbrauch ab heute zählt
    if (f.aktiv) await api.post(`${M}/zaehler/${z.id}/shelly/abruf`, {});
    toast('Shelly eingerichtet'); onClose(true);
  });
  const testen = () => lauf(async () => { setTest(null); await speichern(); setTest(await api.post<Messung>(`${M}/zaehler/${z.id}/shelly/test`, {})); });
  const entfernen = (reason: string) => lauf(async () => { setLoeschen(false); await api.del(`${M}/zaehler/${z.id}/shelly`, { reason }); toast('Shelly entfernt'); onClose(true); });
  // Kanäle: bekannt nach dem Test, sonst bis zu drei (Phasen)
  const anzahl = Math.max(test?.kanaele ?? 3, (f.kanal ?? 0) + 1);

  return (
    <Dialog open headerText={`Shelly einrichten – ${z.bezeichnung}`} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(neu)}
      footer={<FussLeiste startContent={vorhanden ? <Button design="Transparent" icon="delete" disabled={busy} onClick={() => setLoeschen(true)}>Entfernen</Button> : undefined}
        endContent={<>
          <Button design="Emphasized" disabled={busy || unvollstaendig} onClick={sichern}>Sichern</Button>
          <Button disabled={busy || unvollstaendig} onClick={testen}>{busy ? 'Moment …' : 'Verbindung testen'}</Button>
          <Button onClick={() => onClose(neu)}>Schließen</Button></>} />}>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        {f.weg === 'lokal'
          ? 'Der Shelly muss im selben Netz sein wie der Portal-Server. Die Adresse steht in der Shelly-App unter Einstellungen → Geräteinformationen. Gib dem Gerät in der FRITZ!Box am besten eine feste Adresse.'
          : 'Schlüssel und Server findest du in der Shelly-App unter Benutzereinstellungen → Autorisierungs-Cloud-Schlüssel, die Geräte-ID beim Gerät unter Einstellungen → Geräteinformationen. Änderst du dein Shelly-Passwort, gilt ein neuer Schlüssel.'}
      </MessageStrip>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <AuswahlFeld label="Weg" value={f.weg} optionen={[{ key: 'lokal', text: 'Direkt im Heimnetz' }, { key: 'cloud', text: 'Über die Shelly-Cloud' }]} onChange={(v) => { setF({ ...f, weg: v ?? 'lokal' }); setTest(null); }} />
        {f.weg === 'lokal'
          ? <TextField label="Adresse im Heimnetz" required value={f.adresse} placeholder="z. B. 192.168.178.50" onChange={(adresse) => setF({ ...f, adresse })} />
          : <>
            <TextField label="Server" required value={f.cloud_server} placeholder="z. B. shelly-103-eu.shelly.cloud" onChange={(cloud_server) => setF({ ...f, cloud_server })} />
            <TextField label="Geräte-ID" required value={f.geraete_id} onChange={(geraete_id) => setF({ ...f, geraete_id })} />
            <TextField label={schluessel ? 'Schlüssel (leer = unverändert)' : 'Schlüssel'} required={!schluessel} type="Password" value={f.cloud_token} onChange={(cloud_token) => setF({ ...f, cloud_token })} />
          </>}
        <AuswahlFeld label="Messung" value={f.kanal} leer="alle Phasen bzw. Kanäle zusammen" optionen={Array.from({ length: anzahl }, (_, i) => ({ key: i, text: `nur Kanal ${i + 1}` }))} onChange={(kanal) => setF({ ...f, kanal })} />
        <CheckField label="Stündlich lesen" checked={f.aktiv} onChange={(aktiv) => setF({ ...f, aktiv })} />
      </FormGrid>
      {test && <MessageStrip design="Positive" hideCloseButton style={{ marginTop: '0.75rem' }}>
        Verbunden{test.modell ? ` mit ${test.modell}` : ''} ({test.kanaele === 1 ? '1 Kanal' : `${test.kanaele} Kanäle`}). Zählwerk Bezug <b>{kwh(test.bezug)}</b>, Einspeisung {kwh(test.einspeisung)}
        {test.leistung !== null ? `, gerade ${leistungText(test.leistung)}` : ''}. Bitte mit der Shelly-App vergleichen.
      </MessageStrip>}
      <ConfirmDialog open={loeschen} danger askReason title="Shelly entfernen" confirmText="Entfernen"
        text={`Die Verbindung und ${tage === 1 ? 'ein gespeicherter Tag' : `${tage} gespeicherte Tage`} des Shelly werden gelöscht. Die Ablesungen des Zählers bleiben. Soll nur der Abruf ruhen, schalte „Stündlich lesen“ aus.`}
        onConfirm={entfernen} onCancel={() => setLoeschen(false)} />
    </Dialog>
  );
}
