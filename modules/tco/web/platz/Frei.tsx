import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, CheckBox, Dialog, MessageStrip, Option, SegmentedButton, SegmentedButtonItem, Select, Text, ToggleButton,
} from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Empty, Section } from '@core/components/Section';
import { heute } from '@core/datum';
import { DIALOG_BREITE, istKlein } from '@core/geraet';
import { toast } from '@core/toast';
import { TCO, dat } from '../util';

/**
 * Platz buchen: „Freie Zeit suchen“ und „Sag mir, wenn frei wird“ (server/platz/frei.ts).
 */
const PB = `${TCO}/platz`;
const WT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const tagKurz = (d: string) => WT[(new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7];
const UHR = Array.from({ length: 33 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`).concat(['23:00', '23:30', '24:00']).filter((u, i, a) => a.indexOf(u) === i);

export interface Treffer { platz_id: number; platz: string; art: string; datum: string; von: string; bis: string }

/** Suche: Zeitraum, Wochentage, Uhrzeit, Dauer, Art → freie Zeiten; Antippen öffnet den Buchungsdialog */
export function FreieZeitDialog({ arten, onClose, onWahl }: { arten: ('HALLE' | 'FREI')[]; onClose: () => void; onWahl: (t: Treffer, dauer: number) => void }) {
  // die letzte Suche merken – wer jede Woche dienstags abends spielt, sucht so mit einem Tipp
  const gemerkt = (() => { try { return JSON.parse(localStorage.getItem('tco.platz.suche') ?? 'null'); } catch { return null; } })() as null | { tage: number; wt: string; von: string; bis: string; dauer: number; art: string };
  const [tage, setTage] = useState(gemerkt?.tage ?? 7);
  const [wt, setWt] = useState(gemerkt?.wt ?? '1234567');
  const [von, setVon] = useState(gemerkt?.von ?? '17:00');
  const [bis, setBis] = useState(gemerkt?.bis ?? '22:00');
  const [dauer, setDauer] = useState(gemerkt?.dauer ?? 60);
  const [art, setArt] = useState<'ALLE' | 'HALLE' | 'FREI'>((gemerkt?.art as 'ALLE') ?? 'ALLE');
  const [erg, setErg] = useState<{ treffer: Treffer[]; mehr: boolean } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function suchen() {
    setBusy(true); setFehler(null);
    try {
      setErg(await api.post<{ treffer: Treffer[]; mehr: boolean }>(`${PB}/suche`, { ab: heute(), tage, wochentage: wt, zeit_von: von, zeit_bis: bis, dauer, art }));
      try { localStorage.setItem('tco.platz.suche', JSON.stringify({ tage, wt, von, bis, dauer, art })); } catch { /* egal */ }
    } catch (e) { setFehler((e as Error).message); setErg(null); } finally { setBusy(false); }
  }
  useEffect(() => { void suchen(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const tageListe = [...new Set((erg?.treffer ?? []).map((t) => t.datum))];
  const umschalten = (n: number) => { const s = String(n); setWt(wt.includes(s) ? wt.replace(s, '') : [...wt, s].sort().join('')); };
  return createPortal(
    <Dialog open stretch={istKlein()} headerText="Freie Zeit suchen" style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="search" disabled={busy || !wt || von >= bis} onClick={suchen}>Suchen</Button>
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      <div className="portal-mz__form">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <FormGrid>
          <FieldBox label="Zeitraum" wide>
            <SegmentedButton onSelectionChange={(e) => setTage(Number((e.detail.selectedItems[0] as HTMLElement).dataset.n))}>
              {[7, 14].map((n) => <SegmentedButtonItem key={n} data-n={n} selected={tage === n}>nächste {n} Tage</SegmentedButtonItem>)}
            </SegmentedButton>
          </FieldBox>
          <FieldBox label="Wochentage" wide>
            <div className="portal-row" style={{ flexWrap: 'wrap', gap: '0.25rem' }}>
              {WT.map((t, i) => <ToggleButton key={t} pressed={wt.includes(String(i + 1))} onClick={() => umschalten(i + 1)}>{t}</ToggleButton>)}
            </div>
          </FieldBox>
          <FieldBox label="ab">
            <Select style={{ width: '100%' }} onChange={(e) => setVon((e.detail.selectedOption as HTMLElement).dataset.u!)}>
              {UHR.slice(0, -1).map((u) => <Option key={u} data-u={u} selected={u === von}>{u} Uhr</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="bis spätestens">
            <Select style={{ width: '100%' }} onChange={(e) => setBis((e.detail.selectedOption as HTMLElement).dataset.u!)}>
              {UHR.slice(1).map((u) => <Option key={u} data-u={u} selected={u === bis}>{u} Uhr</Option>)}
            </Select>
          </FieldBox>
          <FieldBox label="Dauer">
            <Select style={{ width: '100%' }} onChange={(e) => setDauer(Number((e.detail.selectedOption as HTMLElement).dataset.d))}>
              {[60, 90, 120].map((d) => <Option key={d} data-d={d} selected={d === dauer}>{d === 60 ? '1 Std.' : d === 90 ? '1,5 Std.' : '2 Std.'}</Option>)}
            </Select>
          </FieldBox>
          {arten.length > 1 && (
            <FieldBox label="Plätze">
              <Select style={{ width: '100%' }} onChange={(e) => setArt((e.detail.selectedOption as HTMLElement).dataset.a as 'ALLE')}>
                <Option data-a="ALLE" selected={art === 'ALLE'}>alle</Option>
                <Option data-a="HALLE" selected={art === 'HALLE'}>Halle</Option>
                <Option data-a="FREI" selected={art === 'FREI'}>Freiplätze</Option>
              </Select>
            </FieldBox>
          )}
        </FormGrid>
        {busy && <BusyIndicator active style={{ display: 'block', padding: '1rem 0' }} />}
        {!busy && erg && !erg.treffer.length && <Empty>In diesem Zeitraum ist nichts frei. Tipp: eine belegte Zeit im Kalender antippen und vormerken.</Empty>}
        {!busy && erg && tageListe.map((d) => (
          <Section key={d} title={`${tagKurz(d)} ${dat(d)}`} flush>
            <div className="portal-row" style={{ flexWrap: 'wrap', gap: '0.25rem' }}>
              {erg.treffer.filter((t) => t.datum === d).map((t) => (
                <Button key={`${t.platz_id}-${t.von}`} onClick={() => onWahl(t, dauer)} tooltip={`${t.platz} am ${dat(d)} ab ${t.von} Uhr buchen`}>
                  {t.von} · {t.platz}
                </Button>
              ))}
            </div>
          </Section>
        ))}
        {!busy && erg?.mehr && <Text className="portal-muted portal-small">Es gibt noch mehr freie Zeiten – Zeitraum oder Uhrzeit enger fassen.</Text>}
      </div>
    </Dialog>,
    document.body,
  );
}

/** belegte Zeit antippen → vormerken (auf diesem Platz oder jedem Platz der Art) */
export function VormerkDialog({ platz, platzId, art, datum, von, bis, onClose }: {
  platz: string; platzId: number; art: 'HALLE' | 'FREI'; datum: string; von: string; bis: string; onClose: () => void;
}) {
  const [jeder, setJeder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  async function merken() {
    setBusy(true); setFehler(null);
    try {
      toast((await api.post<{ text: string }>(`${PB}/vormerkungen`, { platz_id: platzId, datum, von, bis, jeder_platz: jeder })).text, 6000);
      onClose();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText="Belegt – vormerken?" style={{ width: DIALOG_BREITE.S }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="bell" disabled={busy} onClick={merken}>Sag mir, wenn frei wird</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-mz__form">
        {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)}>{fehler}</MessageStrip>}
        <Text><b>{platz}</b>, {tagKurz(datum)} {dat(datum)}, {von}–{bis} Uhr ist belegt.</Text>
        <Text>Wird die Zeit frei (z. B. jemand storniert), bekommst du eine Nachricht. Wer zuerst bucht, bekommt den Platz.</Text>
        <CheckBox text={art === 'HALLE' ? 'auch ein anderer Hallenplatz ist recht' : 'auch ein anderer Freiplatz ist recht'} checked={jeder} onChange={(e) => setJeder(e.target.checked)} />
      </div>
    </Dialog>,
    document.body,
  );
}

interface Vormerkung { id: number; platz: string; art: string; jeder_platz: boolean; datum: string; von: string; bis: string }

/** Meine Buchungen: offene Vormerkungen mit Löschen */
export function MeineVormerkungen() {
  const [liste, setListe] = useState<Vormerkung[] | null>(null);
  const laden = () => api.get<{ liste: Vormerkung[] }>(`${PB}/vormerkungen`).then((r) => setListe(r.liste)).catch(() => setListe([]));
  useEffect(() => { void laden(); }, []);
  if (!liste?.length) return null;
  async function loeschen(id: number) {
    try { toast((await api.del<{ text: string }>(`${PB}/vormerkungen/${id}`)).text); await laden(); } catch (e) { toast((e as Error).message); }
  }
  return (
    <Section title="Vorgemerkt – Nachricht, wenn frei wird" count={liste.length} flush>
      <div className="portal-mz__liste">
        {liste.map((v) => (
          <div key={v.id} className="portal-mz__eintrag portal-mz__eintrag--gesperrt" style={{ gridTemplateColumns: 'auto minmax(0, 1fr) auto' }}>
            <div className="portal-mz__tag">
              <span className="portal-mz__tag-nr">{Number(v.datum.slice(8, 10))}</span>
              <span className="portal-mz__tag-wt">{tagKurz(v.datum)}</span>
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="portal-mz__art">{v.jeder_platz ? (v.art === 'HALLE' ? 'Halle (jeder Platz)' : 'jeder Freiplatz') : v.platz} · {v.von}–{v.bis} Uhr</div>
              <div className="portal-mz__info"><span>{dat(v.datum)}</span></div>
            </div>
            <Button design="Transparent" icon="delete" tooltip="Vormerkung löschen" onClick={() => loeschen(v.id)} />
          </div>
        ))}
      </div>
    </Section>
  );
}
