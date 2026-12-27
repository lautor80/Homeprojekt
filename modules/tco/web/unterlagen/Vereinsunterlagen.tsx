import { useCallback, useEffect, useState } from 'react';
import { Button, CheckBox, DatePicker, Dialog, Input, Link, MessageStrip, ObjectStatus, Option, Select, Text, TextArea } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { ANLAGEN_HINWEIS, AnlagenRahmen } from '@core/components/AnlagenRahmen';
import { Empty, Section } from '@core/components/Section';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';
import { AblageSymbol, dateienLesen } from '../vorstand/AnlageAblage';
import '../haushalt/haushalt.css';

/**
 * Kapitel „Vereinsunterlagen“ (docs/tco/vereinsunterlagen.md): Register der wichtigen Dokumente des Vereins –
 * Freistellungsbescheid, Satzung, Vereinsregisterauszug, Vorstandsliste, Versicherungsnachweis, Bankbestätigung. Die Datei
 * liegt in Paperless, das Portal führt Art, Datum, Gültigkeit und die Verknüpfung. Gültige Unterlagen stehen im
 * Förderschreiben als Anlage zur Auswahl; läuft eine ab, steht sie im Arbeitsvorrat des Vorstands.
 */
type Art = 'FREISTELLUNG' | 'FESTSTELLUNG' | 'SATZUNG' | 'REGISTER' | 'VORSTAND' | 'VERSICHERUNG' | 'BANK' | 'SONSTIGES';
type Stand = 'GUELTIG' | 'LAEUFT_AB' | 'ABGELAUFEN' | 'INAKTIV';
interface Unterlage {
  id: number; art: Art; art_text: string; bezeichnung: string; datum: string | null; gueltig_bis: string | null; notiz: string | null;
  paperless_id: number | null; dateiname: string | null; groesse: number | null; aktiv: boolean; geaendert_am: string; geaendert_von: string | null; stand: Stand;
}
interface Daten { unterlagen: Unterlage[]; arten: Record<Art, string>; gueltig_jahre: Partial<Record<Art, number>>; vorlauf_tage: number; pflege: boolean; paperless: boolean; hinweis: string | null }
type UE = { id: number | null; art: Art; bezeichnung: string; datum: string; gueltig_bis: string; notiz: string; aktiv: boolean };
const U = `${TCO}/unterlagen`;
const STAND: Record<Stand, { text: string; state: 'None' | 'Positive' | 'Critical' | 'Negative' }> = {
  GUELTIG: { text: 'gültig', state: 'Positive' }, LAEUFT_AB: { text: 'läuft ab', state: 'Critical' }, ABGELAUFEN: { text: 'abgelaufen', state: 'Negative' }, INAKTIV: { text: 'nicht mehr aktiv', state: 'None' },
};
const plusJahre = (iso: string, jahre: number) => `${Number(iso.slice(0, 4)) + jahre}${iso.slice(4)}`;

export function UnterlagenKapitel() {
  const [d, setD] = useState<Daten | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ue, setUe] = useState<UE | null>(null);
  /** bei einer neuen Unterlage vorgemerkt: Datei bzw. Verknüpfung – abgelegt wird mit dem Sichern */
  const [vor, setVor] = useState<{ datei?: File; link?: { url: string; bezeichnung: string | null } } | null>(null);
  const [weg, setWeg] = useState<Unterlage | null>(null);

  const laden = useCallback(async () => {
    try { const r = await api.get<Daten>(U); setD(r); return r; } catch (e) { setError((e as Error).message); return null; }
  }, []);
  useEffect(() => { laden(); }, [laden]);

  if (!d) return error ? <MessageStrip design="Negative" hideCloseButton>{error}</MessageStrip> : null;
  const offen = ue?.id ? d.unterlagen.find((x) => x.id === ue.id) ?? null : null;
  const oeffnen = (u: Unterlage | null) => {
    setVor(null); setError(null);
    setUe(u ? { id: u.id, art: u.art, bezeichnung: u.bezeichnung, datum: u.datum ?? '', gueltig_bis: u.gueltig_bis ?? '', notiz: u.notiz ?? '', aktiv: u.aktiv }
      : { id: null, art: 'FREISTELLUNG', bezeichnung: d.arten.FREISTELLUNG, datum: '', gueltig_bis: '', notiz: '', aktiv: true });
  };
  /** Art bzw. Datum ändern: Bezeichnung (solange sie noch die der Art ist) und „gültig bis“ (solange leer oder vorgeschlagen) mitziehen */
  const setze = (x: Partial<UE>) => setUe((e) => {
    if (!e) return e;
    const n = { ...e, ...x };
    if (x.art && (!e.bezeichnung.trim() || e.bezeichnung === d.arten[e.art])) n.bezeichnung = d.arten[x.art];
    const altJ = d.gueltig_jahre[e.art], neuJ = d.gueltig_jahre[n.art];
    const vorgeschlagen = !e.gueltig_bis || (!!altJ && !!e.datum && e.gueltig_bis === plusJahre(e.datum, altJ));
    if ((x.art !== undefined || x.datum !== undefined) && vorgeschlagen) n.gueltig_bis = neuJ && n.datum ? plusJahre(n.datum, neuJ) : '';
    return n;
  });

  async function sichern() {
    if (!ue) return;
    setBusy(true); setError(null);
    try {
      const { id, ...b } = ue;
      const r = id ? await api.put<{ id: number; text: string }>(`${U}/${id}`, b) : await api.post<{ id: number; text: string }>(U, b);
      let text = r.text;
      // vorgemerkte Datei bzw. Verknüpfung der neuen Unterlage jetzt ablegen
      if (vor?.datei) {
        const [f] = await dateienLesen([vor.datei]);
        const a = await api.post<{ text: string; warnungen: string[] }>(`${U}/${r.id}/datei`, f);
        text = a.text; if (a.warnungen.length) setError(a.warnungen.join('\n'));
      } else if (vor?.link) text = (await api.post<{ text: string }>(`${U}/${r.id}/verknuepfen`, vor.link)).text;
      toast(text, 5000);
      setUe(null); setVor(null);
    } catch (e) {
      setError((e as Error).message);
    } finally { await laden(); setBusy(false); }
  }
  /** Datei ablegen: bei einer vorhandenen Unterlage sofort nach Paperless, bei einer neuen vormerken */
  const hochladen = d.pflege && d.paperless && ue ? async (files: File[]) => {
    if (!files.length) return;
    if (!ue.id) { setVor({ datei: files[0] }); return files.length > 1 ? 'Je Unterlage eine Datei – die erste ist vorgemerkt.' : undefined; }
    const [f] = await dateienLesen([files[0]]);
    const r = await api.post<{ text: string; warnungen: string[] }>(`${U}/${ue.id}/datei`, f);
    await laden();
    return r.warnungen.length ? `${r.text} ${r.warnungen.join(' ')}` : r.text;
  } : null;
  const verknuepfen = d.pflege && d.paperless && ue ? async (url: string, bezeichnung: string | null) => {
    if (!ue.id) { setVor({ link: { url, bezeichnung } }); return; }
    const r = await api.post<{ text: string }>(`${U}/${ue.id}/verknuepfen`, { url, bezeichnung });
    await laden();
    return r.text;
  } : null;
  const anlagen = offen?.paperless_id ? [{
    key: offen.id, name: offen.dateiname ?? `Dokument ${offen.paperless_id}`, href: `${U}/${offen.id}/datei`, groesse: offen.groesse,
    symbol: <AblageSymbol a={{ url: null, paperless_id: offen.paperless_id }} />, info: `DOKID ${String(offen.paperless_id).padStart(6, '0')}`,
    entfernen: d.pflege ? async () => { const r = await api.del<{ text: string }>(`${U}/${offen.id}/datei`); await laden(); return r.text; } : null,
  }] : vor ? [{ key: 'vor', name: vor.datei?.name ?? vor.link?.bezeichnung ?? 'Paperless-Dokument', groesse: vor.datei?.size ?? null, info: 'vorgemerkt – wird mit dem Sichern abgelegt', entfernen: () => setVor(null) }] : [];

  return (
    <>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '1rem' }}>
        Hier liegen die Dokumente, die der Verein immer wieder braucht: Freistellungsbescheid, Satzung, Vereinsregisterauszug, Vorstandsliste, Versicherungsnachweis.
        Die Dateien gehen nach Paperless, das Portal merkt sich Art, Datum und Gültigkeit. Gültige Unterlagen kannst du im Förderschreiben als Anlage ankreuzen;
        {` ${d.vorlauf_tage}`} Tage vor dem Ablauf steht die Unterlage im Arbeitsvorrat des Vorstands.
      </MessageStrip>
      {!d.paperless && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>Paperless ist nicht eingerichtet (Administration → Schnittstellen) – Dateien lassen sich erst danach ablegen.</MessageStrip>}
      {d.hinweis && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{d.hinweis} (Einstellungen → Finanzen → Zuwendungsbestätigungen)</MessageStrip>}
      {error && !ue && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}

      <Section title="Vereinsunterlagen" count={d.unterlagen.length} flush
               actions={d.pflege && <Button design="Transparent" icon="add" disabled={busy} onClick={() => oeffnen(null)}>Unterlage</Button>}>
        {d.unterlagen.length === 0 ? <Empty>Noch keine Unterlage. Mit „Unterlage“ z. B. den Freistellungsbescheid anlegen und die Datei hineinziehen.</Empty> : (
          <div className="hh-roll">
            <table className="hh-tab">
              <thead><tr><th>Unterlage</th><th>Datum</th><th>gültig bis</th><th>Datei</th><th /></tr></thead>
              <tbody>
                {d.unterlagen.map((u) => (
                  <tr key={u.id}>
                    <td className="name"><b>{u.bezeichnung}</b><small>{u.art_text}{u.notiz ? ` · ${u.notiz}` : ''}</small></td>
                    <td>{u.datum ? dat(u.datum) : '–'}</td>
                    <td>{u.gueltig_bis ? dat(u.gueltig_bis) : 'unbefristet'} <ObjectStatus state={STAND[u.stand].state}>{STAND[u.stand].text}</ObjectStatus></td>
                    <td>{u.paperless_id
                      ? <Link href={`${U}/${u.id}/datei`} target="_blank">{u.dateiname ?? `DOKID ${String(u.paperless_id).padStart(6, '0')}`}</Link>
                      : <span className="portal-muted">noch keine Datei</span>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {d.pflege && <Button design="Transparent" icon="edit" tooltip="Bearbeiten, Datei ablegen" onClick={() => oeffnen(u)} />}
                      {d.pflege && <Button design="Transparent" icon="delete" tooltip="Aus dem Register entfernen" disabled={busy} onClick={() => setWeg(u)} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Dialog open={!!ue} headerText={ue?.id ? 'Unterlage bearbeiten' : 'Neue Unterlage'} onClose={() => setUe(null)}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" disabled={busy || !ue?.bezeichnung.trim()} onClick={sichern}>Sichern</Button>
                <Button onClick={() => setUe(null)}>Abbrechen</Button>
              </>} />}>
        {ue && (
          <div className="hh-dialog" style={{ width: 'min(42rem, 90vw)' }}>
            {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              <label className="hh-feld" style={{ flex: '1 1 14rem' }}><span>Art</span>
                <Select accessibleName="Art" onChange={(ev) => setze({ art: (ev.detail.selectedOption as HTMLElement).dataset.k as Art })}>
                  {(Object.keys(d.arten) as Art[]).map((k) => <Option key={k} data-k={k} selected={ue.art === k}>{d.arten[k]}</Option>)}
                </Select></label>
              <label className="hh-feld" style={{ flex: '2 1 18rem' }}><span>Bezeichnung (so steht sie in der Anlagenliste)</span>
                <Input value={ue.bezeichnung} maxlength={200} style={{ width: '100%' }} onInput={(ev) => setze({ bezeichnung: ev.target.value })} /></label>
            </div>
            <div className="hh-leiste" style={{ paddingBottom: 0 }}>
              <label className="hh-feld" style={{ flex: '1 1 10rem' }}><span>Datum der Unterlage</span>
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ue.datum} accessibleName="Datum der Unterlage" onChange={(ev) => setze({ datum: ev.detail.value })} /></label>
              <label className="hh-feld" style={{ flex: '1 1 10rem' }}><span>gültig bis (leer = unbefristet)</span>
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ue.gueltig_bis} accessibleName="gültig bis" onChange={(ev) => setze({ gueltig_bis: ev.detail.value })} /></label>
            </div>
            {d.gueltig_jahre[ue.art] && <Text className="portal-muted">Vorschlag für „gültig bis“: {d.gueltig_jahre[ue.art]} Jahre ab dem Datum des Bescheids, wie bei den Zuwendungsbestätigungen – bitte am Bescheid prüfen.</Text>}
            <label className="hh-feld"><span>Notiz</span>
              <TextArea rows={2} growing value={ue.notiz} maxlength={2000} onInput={(ev) => setze({ notiz: ev.target.value })} /></label>
            <CheckBox text="aktiv (steht zur Auswahl; abwählen, wenn eine neuere Fassung gilt)" checked={ue.aktiv} onChange={(ev) => setze({ aktiv: ev.target.checked })} />
            <AnlagenRahmen titel="Datei" ablageTitel={`Vereinsunterlage „${ue.bezeichnung || 'neu'}“`} anlagen={anlagen} hochladen={hochladen} verknuepfen={verknuepfen}
                           leer={d.paperless ? 'noch keine Datei' : 'Paperless ist nicht eingerichtet'}
                           hinweis={`${ANLAGEN_HINWEIS} Je Unterlage eine Datei: eine neue ersetzt die Verknüpfung, das alte Dokument bleibt in Paperless.`} />
          </div>
        )}
      </Dialog>

      <ConfirmDialog open={!!weg} title="Unterlage entfernen" confirmText="Entfernen" danger
                     text={weg ? `„${weg.bezeichnung}“ aus dem Register entfernen? Das Dokument bleibt in Paperless.` : ''}
                     onCancel={() => setWeg(null)}
                     onConfirm={() => { const w = weg; setWeg(null); if (!w) return; setBusy(true);
                       api.post<{ text: string }>(`${U}/${w.id}/loeschen`, {}).then((r) => toast(r.text, 5000)).catch((e) => setError((e as Error).message)).finally(() => { laden(); setBusy(false); }); }} />
    </>
  );
}
