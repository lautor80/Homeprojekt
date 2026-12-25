import { useEffect, useRef, useState } from 'react';
import { Button, CheckBox, Dialog, Icon, MessageStrip, ObjectStatus } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ANLAGEN_HINWEIS, AnlagenRahmen, type RahmenAnlage } from '@core/components/AnlagenRahmen';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { CheckField, FormGrid, TextField } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { dateiLesen } from '@core/datei';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { AuswahlFeld, dat, DatumFeld, eur, heute, M, summe, Tabelle, zahl, zahlText, ZahlFeld, type Einheit, type Kostenart } from './util';

/**
 * Wiederkehrende Kosten (25.12.2026): Verträge ohne Zähler (Versicherung, Internet, Wartung) und Bescheide (Grundsteuer,
 * Müllabfuhr). Einmal anlegen, das Portal rechnet sie in Übersicht und Abrechnung ein, bis ein Beleg sie ersetzt.
 */
interface Anlage { id: number; dateiname: string; url: string | null; groesse: number | null; paperless_id: number | null; ablage_fehler: string | null; erstellt_von: string | null; erstellt_am: string }
export interface Dauerkosten {
  id: number; kostenart_id: number; kostenart: string; umlagefaehig: boolean; einheit_id: number | null; bezeichnung: string; anbieter: string | null; vertragsnummer: string | null;
  geschaetzt: boolean; rhythmus: number; beginn: string; ende: string | null; kuendbar: boolean; mindestlaufzeit_monate: number; frist_wert: number; frist_einheit: 'tage' | 'wochen' | 'monate';
  verlaengerung_monate: number; notiz: string | null; betraege: { id: number; gueltig_ab: string; betrag: number }[];
  fristen: { kuendigenBis: string | null; ampel: 'gruen' | 'gelb' | 'rot' | null; texte: string[] };
  jahresbetrag: number; berechnet: number; stand: 'keine' | 'beleg' | 'teilweise' | 'berechnet'; luecken: string; luecke: { von: string; bis: string } | null; anlagen: Anlage[];
  moeglicheBelege: { id: number; von: string | null; bis: string | null; datum: string; betrag: number; lieferant: string | null }[];
}
const D = `${M}/dauerkosten`;
const RHYTHMUS = [{ key: 1, text: 'monatlich' }, { key: 3, text: 'vierteljährlich' }, { key: 6, text: 'halbjährlich' }, { key: 12, text: 'jährlich' }];
const rhythmusText = (r: number) => RHYTHMUS.find((x) => x.key === r)?.text ?? '';
const betragAm = (d: Pick<Dauerkosten, 'betraege'>, tag = heute()) => d.betraege.filter((b, i) => i === 0 || b.gueltig_ab <= tag).at(-1)?.betrag ?? 0;

function Stand({ d, jahr }: { d: Dauerkosten; jahr: number }) {
  if (d.stand === 'keine') return <ObjectStatus>läuft nicht</ObjectStatus>;
  if (d.stand === 'beleg') return <ObjectStatus state="Positive">Beleg liegt vor</ObjectStatus>;
  if (!d.geschaetzt) return <ObjectStatus state="Information">{d.stand === 'teilweise' ? 'teils mit Beleg' : 'fester Betrag'}</ObjectStatus>;
  return <>{jahr < new Date().getFullYear() ? <ObjectStatus state="Critical">Rechnung fehlt</ObjectStatus> : <ObjectStatus state="Information">geschätzt</ObjectStatus>}{d.stand === 'teilweise' && <div className="portal-muted" style={{ fontSize: '0.75rem' }}>{d.luecken}</div>}</>;
}

/** Reiter „Wiederkehrend“ in Laufende Kosten */
export function WiederkehrendeKosten({ liste, jahr, arten, einheiten, edit, neu, onNeuZu, startId, onGeaendert, onBeleg }: {
  liste: Dauerkosten[]; jahr: number; arten: Kostenart[]; einheiten: Einheit[]; edit: boolean; neu: boolean; onNeuZu: () => void;
  /** aus dem Arbeitsvorrat: diesen Eintrag öffnen */ startId: number | null; onGeaendert: () => void; onBeleg: (d: Dauerkosten) => void;
}) {
  const [offen, setOffen] = useState<number | null>(startId);
  const [zuordnen, setZuordnen] = useState<Dauerkosten | null>(null);
  /** im Dialog angehakt = ersetzt den berechneten Betrag, sonst zusätzlich */
  const [ids, setIds] = useState<number[]>([]);
  const zuordnenOeffnen = (d: Dauerkosten) => { setZuordnen(d); setIds(d.moeglicheBelege.filter((b) => b.von).map((b) => b.id)); };
  const gewaehlt = liste.find((d) => d.id === offen);
  /** nach dem Anlegen gleich nach vorhandenen Belegen fragen */
  const gefragt = useRef<number | null>(null);
  useEffect(() => {
    const d = liste.find((x) => x.id === gefragt.current);
    if (d) { gefragt.current = null; if (d.moeglicheBelege.length) zuordnenOeffnen(d); }
  }, [liste]);
  async function belegeZuordnen() {
    const d = zuordnen!;
    setZuordnen(null);
    try {
      const r = await api.post<{ zugeordnet: number }>(`${D}/${d.id}/belege`, { ids, zusaetzlich: d.moeglicheBelege.map((b) => b.id).filter((x) => !ids.includes(x)) });
      toast(r.zugeordnet ? `${r.zugeordnet} ${r.zugeordnet === 1 ? 'Beleg' : 'Belege'} zugeordnet` : 'Als zusätzliche Kosten gemerkt'); onGeaendert();
    } catch (e) { toast((e as Error).message); }
  }
  return (
    <Section title="Wiederkehrende Kosten" count={liste.length} flush>
      <div className="portal-muted" style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem' }}>
        Das Portal rechnet diese Beträge tageweise in Übersicht und Abrechnung ein. Ein zugeordneter Beleg ersetzt sie in seinem Leistungszeitraum, so zählt nichts doppelt.
      </div>
      <Tabelle<Dauerkosten> schluessel={(d) => d.id} zeilen={liste} leer="Noch nichts angelegt. Lege hier zum Beispiel Versicherung, Grundsteuer, Müllabfuhr oder Internet an." onZeile={(d) => setOffen(d.id)} spalten={[
        { titel: 'Bezeichnung', wert: (d) => <>{d.bezeichnung}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>{[d.anbieter, d.kostenart].filter(Boolean).join(' · ')}{d.umlagefaehig ? '' : ' (nicht umlagefähig)'}</div></>, summe: () => 'Summe' },
        { titel: 'Betrag', rechts: true, wert: (d) => <>{eur(betragAm(d))}<div className="portal-muted" style={{ fontSize: '0.75rem' }}>{rhythmusText(d.rhythmus)}</div></> },
        { titel: 'Je Jahr', rechts: true, wert: (d) => eur(d.jahresbetrag), summe: summe((d) => (d.stand === 'keine' ? 0 : d.jahresbetrag)) },
        { titel: 'Kündbar bis', wert: (d) => (d.fristen.kuendigenBis ? <ObjectStatus state={d.fristen.ampel === 'gelb' ? 'Critical' : d.fristen.ampel === 'rot' ? 'Negative' : 'None'}>{dat(d.fristen.kuendigenBis)}</ObjectStatus> : d.ende ? `endet ${dat(d.ende)}` : '–') },
        { titel: `Stand ${jahr}`, wert: (d) => <Stand d={d} jahr={jahr} /> },
        ...(edit ? [{ titel: '', wert: (d: Dauerkosten) => <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem', justifyContent: 'flex-end' }}>
          {d.moeglicheBelege.length > 0 && <Button design="Attention" onClick={(e) => { e.stopPropagation(); zuordnenOeffnen(d); }}>Doppelt? {d.moeglicheBelege.length} {d.moeglicheBelege.length === 1 ? 'Beleg' : 'Belege'}</Button>}
          {d.stand !== 'keine' && d.stand !== 'beleg' && <Button design="Transparent" icon="receipt" onClick={(e) => { e.stopPropagation(); onBeleg(d); }}>Rechnung</Button>}
        </div> }] : []),
      ]} />
      {(gewaehlt || neu) && <DauerkostenDialog key={gewaehlt?.id ?? 'neu'} d={gewaehlt ?? null} arten={arten} einheiten={einheiten} edit={edit} onGeaendert={onGeaendert}
        onClose={(id) => { setOffen(null); if (neu) { gefragt.current = id; onNeuZu(); } onGeaendert(); }} />}
      {zuordnen && <Dialog open headerText="Vorhandene Belege zuordnen" className="portal-dialog--klein" onClose={(e) => { if (e.target === e.currentTarget) setZuordnen(null); }}
        footer={<FussLeiste endContent={<><Button design="Emphasized" onClick={belegeZuordnen}>Übernehmen</Button><Button onClick={() => setZuordnen(null)}>Später</Button></>} />}>
        <p style={{ marginTop: 0 }}>Welche Belege gehören zu „{zuordnen.bezeichnung}“? Angehakte ersetzen den berechneten Betrag in ihrem Zeitraum, die übrigen zählen zusätzlich.</p>
        {zuordnen.moeglicheBelege.map((b) => <div key={b.id}>
          <CheckBox checked={ids.includes(b.id)} disabled={!b.von} onChange={() => setIds(ids.includes(b.id) ? ids.filter((x) => x !== b.id) : [...ids, b.id])}
            text={`${eur(b.betrag)} ${b.von ? `(${dat(b.von)} – ${dat(b.bis)})` : `vom ${dat(b.datum)}, ohne Leistungszeitraum`}${b.lieferant ? `, ${b.lieferant}` : ''}`} wrappingType="Normal" />
        </div>)}
        {zuordnen.moeglicheBelege.some((b) => !b.von) && <p className="portal-muted" style={{ fontSize: '0.8rem' }}>Einem Beleg ohne Leistungszeitraum kannst du ihn unter „Kosten“ ergänzen und ihn dort zuordnen.</p>}
      </Dialog>}
    </Section>
  );
}

function DauerkostenDialog({ d, arten, einheiten, edit, onGeaendert, onClose }: { d: Dauerkosten | null; arten: Kostenart[]; einheiten: Einheit[]; edit: boolean; onGeaendert: () => void; onClose: (neueId: number | null) => void }) {
  const [f, setF] = useState({
    kostenart_id: d?.kostenart_id ?? null as number | null, einheit_id: d?.einheit_id ?? null as number | null, bezeichnung: d?.bezeichnung ?? '', anbieter: d?.anbieter ?? '',
    vertragsnummer: d?.vertragsnummer ?? '', geschaetzt: d?.geschaetzt ?? false, rhythmus: d?.rhythmus ?? 12, beginn: d?.beginn ?? `${heute().slice(0, 4)}-01-01`, ende: d?.ende ?? '',
    kuendbar: d?.kuendbar ?? false, mindestlaufzeit: String(d?.mindestlaufzeit_monate ?? 12), frist: String(d?.frist_wert ?? 3), frist_einheit: d?.frist_einheit ?? 'monate' as Dauerkosten['frist_einheit'],
    verlaengerung: String(d?.verlaengerung_monate ?? 12), notiz: d?.notiz ?? '', betrag: '',
  });
  const [neuerBetrag, setNeuerBetrag] = useState({ gueltig_ab: `${+heute().slice(0, 4) + 1}-01-01`, betrag: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  const [busy, setBusy] = useState(false);
  const art = arten.find((a) => a.id === f.kostenart_id);
  const mit = async (tun: () => Promise<unknown>) => { setBusy(true); setFehler(null); try { await tun(); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); } };
  const sichern = () => mit(async () => {
    const body = { kostenart_id: f.kostenart_id, einheit_id: art?.schluessel === 'direkt' ? f.einheit_id : null, bezeichnung: f.bezeichnung, anbieter: f.anbieter, vertragsnummer: f.vertragsnummer, geschaetzt: f.geschaetzt,
      rhythmus: f.rhythmus, beginn: f.beginn, ende: f.ende || null, kuendbar: f.kuendbar, mindestlaufzeit_monate: zahl(f.mindestlaufzeit), frist_wert: zahl(f.frist), frist_einheit: f.frist_einheit,
      verlaengerung_monate: zahl(f.verlaengerung), notiz: f.notiz };
    const id = d ? null : (await api.post<{ id: number }>(D, { ...body, betrag: zahl(f.betrag) })).id;
    if (d) await api.put(`${D}/${d.id}`, body);
    toast('Wiederkehrende Kosten gesichert');
    onClose(id);
  });
  const betragSichern = () => mit(async () => { await api.post(`${D}/${d!.id}/betraege`, { gueltig_ab: neuerBetrag.gueltig_ab, betrag: zahl(neuerBetrag.betrag) }); toast('Betrag gesichert'); setNeuerBetrag({ ...neuerBetrag, betrag: '' }); onGeaendert(); });
  const anlagen: RahmenAnlage[] = (d?.anlagen ?? []).map((a) => ({
    key: a.id, name: a.dateiname, href: a.url ?? `${D}/anlagen/${a.id}`, link: !!a.url, groesse: a.groesse,
    symbol: !a.url && a.paperless_id ? <Icon name="documents" accessibleName={`In Paperless abgelegt (Dokument ${String(a.paperless_id).padStart(6, '0')})`} showTooltip />
      : !a.url && a.ablage_fehler ? <Icon name="alert" design="Critical" accessibleName={a.ablage_fehler} showTooltip /> : null,
    info: [a.erstellt_von, dat(a.erstellt_am)].filter(Boolean).join(', '),
    entfernen: edit ? async () => { const r = await api.del<{ text: string }>(`${D}/anlagen/${a.id}`); onGeaendert(); return r.text; } : null,
  }));
  return (
    <Dialog open headerText={d ? d.bezeichnung : 'Wiederkehrende Kosten anlegen'} style={{ width: DIALOG_BREITE.L }} onClose={(e) => { if (e.target === e.currentTarget) onClose(null); }}
      footer={<FussLeiste startContent={d && edit ? <Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button> : undefined} endContent={<>
        {edit && <Button design="Emphasized" loading={busy} disabled={!f.kostenart_id || !f.bezeichnung.trim() || !f.beginn || (!d && !zahl(f.betrag))} onClick={sichern}>Sichern</Button>}
        <Button onClick={() => onClose(null)}>{edit ? 'Abbrechen' : 'Schließen'}</Button>
      </>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      {d && d.fristen.texte.length > 0 && <MessageStrip design={d.fristen.ampel === 'gelb' ? 'Critical' : d.fristen.ampel === 'rot' ? 'Negative' : 'Information'} hideCloseButton style={{ marginBottom: '0.75rem' }}>{d.fristen.texte.join(' ')}</MessageStrip>}
      <FormGrid>
        <TextField label="Bezeichnung (z. B. Wohngebäudeversicherung)" required value={f.bezeichnung} onChange={(x) => setF({ ...f, bezeichnung: x })} />
        <AuswahlFeld label="Kostenart" required value={f.kostenart_id} leer="" onChange={(x) => setF({ ...f, kostenart_id: x })}
          optionen={arten.map((a) => ({ key: a.id, text: `${a.bezeichnung}${a.umlagefaehig ? '' : ' (nicht umlagefähig)'}` }))} />
        <TextField label="Anbieter / Behörde" value={f.anbieter} onChange={(x) => setF({ ...f, anbieter: x })} />
        <TextField label="Vertrags- oder Kassenzeichen" value={f.vertragsnummer} onChange={(x) => setF({ ...f, vertragsnummer: x })} />
        {!d && <ZahlFeld label="Betrag je Zahlung" required value={f.betrag} onChange={(x) => setF({ ...f, betrag: x })} />}
        <AuswahlFeld label="Zahlung" required value={f.rhythmus} onChange={(x) => setF({ ...f, rhythmus: x ?? 12 })} optionen={RHYTHMUS} />
        <DatumFeld label="Beginn" required value={f.beginn} onChange={(x) => setF({ ...f, beginn: x })} />
        <DatumFeld label="Ende (leer = läuft weiter)" value={f.ende} onChange={(x) => setF({ ...f, ende: x })} />
        {art?.schluessel === 'direkt' && <AuswahlFeld label="Wohnung" value={f.einheit_id} leer="(nach Wohnfläche)" onChange={(x) => setF({ ...f, einheit_id: x })} optionen={einheiten.map((e) => ({ key: e.id, text: `${e.kuerzel} – ${e.bezeichnung}` }))} />}
        <AuswahlFeld label="Der Betrag" value={f.geschaetzt ? 'geschaetzt' : 'fest'} onChange={(x) => setF({ ...f, geschaetzt: x === 'geschaetzt' })}
          optionen={[{ key: 'fest', text: 'steht fest (Vertrag, Bescheid)' }, { key: 'geschaetzt', text: 'ist geschätzt, Rechnung folgt' }]} />
        <CheckField label="Vertrag mit Kündigungsfrist" checked={f.kuendbar} onChange={(x) => setF({ ...f, kuendbar: x })} />
        {f.kuendbar && <>
          <ZahlFeld label="Mindestlaufzeit" einheit="Monate" value={f.mindestlaufzeit} onChange={(x) => setF({ ...f, mindestlaufzeit: x })} />
          <ZahlFeld label="Kündigungsfrist" einheit="" value={f.frist} onChange={(x) => setF({ ...f, frist: x })} />
          <AuswahlFeld label="Einheit der Frist" value={f.frist_einheit} onChange={(x) => setF({ ...f, frist_einheit: x ?? 'monate' })} optionen={[{ key: 'tage', text: 'Tage' }, { key: 'wochen', text: 'Wochen' }, { key: 'monate', text: 'Monate' }]} />
          <ZahlFeld label="Verlängert sich um (0 = dann jederzeit kündbar)" einheit="Monate" value={f.verlaengerung} onChange={(x) => setF({ ...f, verlaengerung: x })} />
        </>}
        <TextField label="Notiz" wide value={f.notiz} onChange={(x) => setF({ ...f, notiz: x })} />
      </FormGrid>
      {f.geschaetzt && <p className="portal-muted" style={{ fontSize: '0.8rem' }}>Das Portal erinnert ab Januar an die Rechnung des Vorjahres. Bis sie erfasst ist, lässt sich die Nebenkostenabrechnung nicht festschreiben (nur bei umlagefähigen Kosten).</p>}
      {d && <>
        <h4 style={{ margin: '1rem 0 0.5rem' }}>Beträge ab Stichtag ({rhythmusText(d.rhythmus)})</h4>
        <Tabelle schluessel={(b) => b.id} zeilen={[...d.betraege].reverse()} spalten={[
          { titel: 'Gültig ab', wert: (b) => dat(b.gueltig_ab) },
          { titel: 'Betrag', rechts: true, wert: (b) => eur(b.betrag) },
          ...(edit ? [{ titel: '', wert: (b: Dauerkosten['betraege'][number]) => <><Button design="Transparent" icon="edit" tooltip="Betrag ändern" onClick={() => setNeuerBetrag({ gueltig_ab: b.gueltig_ab, betrag: zahlText(b.betrag) })} /><Button design="Transparent" icon="delete" tooltip="Betrag löschen" disabled={b.id === d.betraege[0].id}
            onClick={() => mit(async () => { await api.del(`${D}/betraege/${b.id}`); onGeaendert(); })} /></> }] : []),
        ]} />
        {edit && <div style={{ marginTop: '0.5rem' }}>
          <FormGrid>
            <DatumFeld label="Betrag gültig ab (vorhandener Tag wird überschrieben)" value={neuerBetrag.gueltig_ab} onChange={(x) => setNeuerBetrag({ ...neuerBetrag, gueltig_ab: x })} />
            <ZahlFeld label="Betrag je Zahlung" value={neuerBetrag.betrag} onChange={(x) => setNeuerBetrag({ ...neuerBetrag, betrag: x })} />
          </FormGrid>
          <Button style={{ marginTop: '0.5rem' }} icon="add" disabled={!zahl(neuerBetrag.betrag) || !neuerBetrag.gueltig_ab} onClick={betragSichern}>Betrag übernehmen</Button>
        </div>}
        <AnlagenRahmen ablageTitel={`„${d.bezeichnung}“`} anlagen={anlagen} hinweis={ANLAGEN_HINWEIS}
          hochladen={edit ? async (files) => {
            const r = await api.post<{ text: string }>(`${D}/${d.id}/anlagen`, { dateien: await Promise.all(files.map(async (x) => ({ name: x.name, data: await dateiLesen(x) }))) });
            onGeaendert(); return r.text;
          } : null}
          verknuepfen={edit ? async (url, bezeichnung) => { const r = await api.post<{ text: string }>(`${D}/${d.id}/links`, { url, bezeichnung }); onGeaendert(); return r.text; } : null} />
        <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType="DAUERKOSTEN" objectKey={String(d.id)} /></div>
      </>}
      {!d && <p className="portal-muted" style={{ fontSize: '0.8rem' }}>Vertrag oder Bescheid kannst du nach dem Sichern am Eintrag ablegen.</p>}
      <ConfirmDialog open={loeschen} danger askReason title="Wiederkehrende Kosten löschen" confirmText="Löschen"
        text="Löscht den Eintrag auch für vergangene Jahre. Ist der Vertrag nur ausgelaufen, trage stattdessen ein Ende ein. Belege und Dokumente in Paperless bleiben erhalten."
        onConfirm={(reason) => { setLoeschen(false); void mit(async () => { await api.del(`${D}/${d!.id}`, { reason }); toast('Gelöscht'); onClose(null); }); }} onCancel={() => setLoeschen(false)} />
    </Dialog>
  );
}

export const dauerText = (d: Pick<Dauerkosten, 'bezeichnung' | 'anbieter'>) => `${d.bezeichnung}${d.anbieter ? ` (${d.anbieter})` : ''}`;
/** Vorgaben für die Rechnung zu wiederkehrenden Kosten: Zeitraum = erste Lücke ohne Beleg im Jahr */
export const rechnungVorlage = (d: Dauerkosten, jahr: number) => ({
  kostenart_id: d.kostenart_id, dauerkosten_id: d.id, lieferant: d.anbieter, einheit_id: d.einheit_id, datum: heute(),
  von: d.luecke?.von ?? `${jahr}-01-01`, bis: d.luecke?.bis ?? `${jahr}-12-31`,
});
