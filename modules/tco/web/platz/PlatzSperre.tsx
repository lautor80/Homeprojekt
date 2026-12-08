import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CheckBox, DatePicker, Dialog, Input, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { heute } from '@core/datum';
import { DIALOG_BREITE, istKlein } from '@core/geraet';
import { TCO, dat } from '../util';

/**
 * Plätze sperren (Regen, Platzpflege): Plätze, Tage und Uhrzeit wählen, betroffene Buchungen sehen, sperren. Die Buchungen
 * werden storniert, die Buchenden benachrichtigt (Einstellung „Absage durch den Verein“). Platzverwaltung → Belegung
 * (tco.platz:admin) und Platz buchen für den Hallenwart (tco.platzbuchung:verwalten) – server/platz/sperre.ts.
 */
export interface SperrPlatz { id: number; name: string; art: 'HALLE' | 'FREI'; zeit_von: string; zeit_bis: string }
interface Betroffen { bid: string; datum: string; von: string; bis: string; platz: string; kunde: string; art: 'Einzel' | 'Abo' }

const UHR = Array.from({ length: 49 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

export function PlatzSperreDialog({ plaetze, datum, verwalten, onClose, onFertig }: {
  plaetze: SperrPlatz[]; datum: string; verwalten?: boolean; onClose: () => void; onFertig: (text: string) => void;
}) {
  const basis = `${TCO}/platz/${verwalten ? 'verwalten' : 'admin'}/sperre`;
  // Vorauswahl: Freiplätze (Regen) – gibt es keine, alle
  const [ids, setIds] = useState<number[]>(() => { const f = plaetze.filter((p) => p.art === 'FREI'); return (f.length ? f : plaetze).map((p) => p.id); });
  const [von, setVon] = useState(datum < heute() ? heute() : datum);
  const [bisDatum, setBisDatum] = useState(datum < heute() ? heute() : datum);
  const gewaehlt = plaetze.filter((p) => ids.includes(p.id));
  const frueh = gewaehlt.map((p) => p.zeit_von).sort()[0] ?? '08:00';
  const spaet = gewaehlt.map((p) => (p.zeit_bis === '00:00' ? '24:00' : p.zeit_bis)).sort().pop() ?? '22:00';
  // heute: ab der nächsten halben Stunde
  const jetztAb = useMemo(() => { const d = new Date(); const m = Math.ceil((d.getHours() * 60 + d.getMinutes()) / 30) * 30; return UHR[Math.min(48, m / 30)]; }, []);
  const [zeitVon, setZeitVon] = useState(() => (von === heute() && jetztAb > frueh ? jetztAb : frueh));
  const [zeitBis, setZeitBis] = useState(spaet);
  const [grund, setGrund] = useState('Regen – Plätze nicht bespielbar');
  const [betroffen, setBetroffen] = useState<Betroffen[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const eingabe = { plaetze: ids, datum_von: von, datum_bis: bisDatum < von ? von : bisDatum, von: zeitVon, bis: zeitBis, grund };
  const ok = ids.length > 0 && zeitVon < zeitBis && !!grund.trim();

  // betroffene Buchungen laufend zeigen
  useEffect(() => {
    if (!ok) { setBetroffen(null); return; }
    let aktiv = true;
    const t = setTimeout(() => {
      api.post<{ betroffen: Betroffen[] }>(`${basis}/vorschau`, eingabe)
        .then((r) => { if (aktiv) { setBetroffen(r.betroffen); setFehler(null); } })
        .catch((e) => { if (aktiv) { setBetroffen(null); setFehler((e as Error).message); } });
    }, 250);
    return () => { aktiv = false; clearTimeout(t); };
  }, [ids.join(','), von, bisDatum, zeitVon, zeitBis]); // eslint-disable-line react-hooks/exhaustive-deps

  async function sperren() {
    setBusy(true); setFehler(null);
    try { onFertig((await api.post<{ text: string }>(basis, eingabe)).text); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  const umschalten = (id: number, an: boolean) => setIds(an ? [...new Set([...ids, id])] : ids.filter((x) => x !== id));
  const gruppe = (art: 'HALLE' | 'FREI') => plaetze.filter((p) => p.art === art).map((p) => p.id);

  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Plätze sperren" style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="locked" disabled={busy || !ok} onClick={sperren}>
                {betroffen?.length ? `Sperren und ${betroffen.length} Buchung(en) absagen` : 'Sperren'}
              </Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-mz__form">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <FormGrid>
          <FieldBox label="Plätze" required wide>
            <div className="portal-row" style={{ flexWrap: 'wrap', gap: '0 0.75rem' }}>
              {plaetze.map((p) => <CheckBox key={p.id} text={p.name} checked={ids.includes(p.id)} onChange={(e) => umschalten(p.id, e.target.checked)} />)}
            </div>
            <div className="portal-row" style={{ flexWrap: 'wrap', gap: '0.25rem' }}>
              {gruppe('FREI').length > 0 && <Button design="Transparent" onClick={() => setIds(gruppe('FREI'))}>alle Freiplätze</Button>}
              {gruppe('HALLE').length > 0 && <Button design="Transparent" onClick={() => setIds(gruppe('HALLE'))}>Halle</Button>}
              <Button design="Transparent" onClick={() => setIds(plaetze.map((p) => p.id))}>alle</Button>
            </div>
          </FieldBox>
          <FieldBox label="Von (Tag)" required>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={von} minDate={heute()} style={{ width: '100%' }}
                        onChange={(e) => { if (e.detail.valid && e.detail.value) { setVon(e.detail.value); if (bisDatum < e.detail.value) setBisDatum(e.detail.value); } }} />
          </FieldBox>
          <FieldBox label="Bis (Tag)" required>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={bisDatum} minDate={von} style={{ width: '100%' }}
                        onChange={(e) => e.detail.valid && e.detail.value && setBisDatum(e.detail.value)} />
          </FieldBox>
          <FieldBox label="Uhrzeit von" required>
            <Select style={{ width: '100%' }} onChange={(e) => setZeitVon((e.detail.selectedOption as HTMLElement).dataset.u!)}>
              {UHR.slice(0, -1).map((u) => <Option key={u} data-u={u} selected={u === zeitVon}>{u} Uhr</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="Uhrzeit bis" required>
            <Select style={{ width: '100%' }} onChange={(e) => setZeitBis((e.detail.selectedOption as HTMLElement).dataset.u!)}>
              {UHR.slice(1).map((u) => <Option key={u} data-u={u} selected={u === zeitBis}>{u} Uhr</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="Grund (steht in der Nachricht an die Buchenden)" required wide>
            <Input style={{ width: '100%' }} value={grund} maxlength={200} onInput={(e) => setGrund(e.target.value)} />
          </FieldBox>
        </FormGrid>
        {betroffen && (betroffen.length ? (
          <MessageStrip design="Critical" hideCloseButton>
            <b>{betroffen.length} Buchung(en) werden abgesagt</b> und nicht berechnet; die Buchenden werden benachrichtigt:
            <ul style={{ margin: '0.25rem 0 0', paddingLeft: '1.25rem' }}>
              {betroffen.slice(0, 20).map((b) => <li key={`${b.bid}|${b.datum}`}>{dat(b.datum)} {b.von}–{b.bis} · {b.platz} · {b.kunde || 'ohne Namen'}{b.art === 'Abo' ? ' (Abo-Termin)' : ''}</li>)}
              {betroffen.length > 20 && <li>… und {betroffen.length - 20} weitere</li>}
            </ul>
          </MessageStrip>
        ) : <MessageStrip design="Information" hideCloseButton>In dieser Zeit ist nichts gebucht.</MessageStrip>)}
        <Text className="portal-muted portal-small">
          Die Sperre steht danach als „Gesperrt: …“ im Kalender (aufheben: Platzverwaltung → Training &amp; Sperrzeiten). Training und Medenspiele bleiben eingetragen.
        </Text>
      </div>
    </Dialog>,
    document.body,
  );
}
