import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Button, CheckBox, DatePicker, Dialog, FlexBox, Input, Label, MessageStrip, ObjectStatus, Option, Select, Text, Title,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api, qs } from '@core/api';
import { ImportSchritte } from '@core/components/ImportDialog';
import { dat, dateiLesen, eur } from '../util';
import { KontoBox, ZuordnenDialog } from './FiDialoge';
import { AblageFlaeche } from '@core/ablage';
import { fiBelegZiel } from './ablage';
import { F, betragParse, betragText, rechnungsKonto, heute, type BankDatei, type Konto, type OffeneRechnung, type Position, type Rueck } from './typen';
import { anderweitigBelegt } from './belegwahl';
import { aufteilen } from './positionen';
import { DIALOG_BREITE } from '@core/geraet';
import { useFunktion } from '@core/session';
import { useBankVorgang } from './BankVorgang';
import { BankZugangDialog } from './BankZugang';

interface AbrufKonto { konto: string | null; iban: string; ibanRoh: string | null; zugang: string }
const addTage = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

interface Row {
  uid: number;
  sel: boolean;
  neu: boolean;               // false = bereits gebucht
  datum: string;
  text: string;
  name: string;
  zweck: string;
  betrag: number;
  betragEingabe: string;      // manuell
  statusText: string;
  herkunft: string;
  art: 'regel' | 'historie' | 'keine' | 'hand';
  positionen: (Position & { eingabe: string })[];
  summenmodus: boolean;       // manuell: Betrag = Summe der Positionen
  belege: number[];
  belegText: string;
  notiz: string;
  laufid: string | null;     // Sollstellung: Positionen kommen aus dem Lauf
  rueck: Rueck | null;       // Rücklastschrift einer Hallen-Lastschrift: Positionen kommen aus dem Lauf
  zahlerIban: string | null; // IBAN des Zahlungsbeteiligten (Bankdatei) – wird an der Buchung gespeichert
  sicher: boolean;           // eindeutiger Treffer (Server, fi/sicher.ts) – „Nur sichere Treffer buchen“
  sicherText: string;
  zahlerText: string;        // über die IBAN erkannter Zahler mit offenen Posten
  /** ursprünglicher Vorschlag des Imports – beim Buchen für die Trefferqualität mitgeschickt */
  vorschlag: { quelle: string | null; konten: string[]; rechnungen: string[] } | null;
}

let uid = 1;
const pos = (gkonto = '', betrag = 0, text = '', rgnr: string | null = null, abzug = false) => ({ gkonto, betrag, text, rgnr, abzug, eingabe: betrag ? betragText(abzug ? Math.abs(betrag) : betrag) : '' });

/** Positionen mit berechnetem Restbetrag (Position 1 = Rest) bzw. Kopfbetrag im Summenmodus; Abzüge (SumUp-Gebühren) siehe positionen.ts */
function berechnet(r: Row): { betrag: number; positionen: Position[] } {
  return aufteilen(r.betrag, r.positionen.map((x) => ({ gkonto: x.gkonto, betrag: betragParse(x.eingabe) ?? 0, text: x.text || null, rgnr: x.rgnr ?? null, abzug: x.abzug })), r.summenmodus);
}

/**
 * modus „bank“: nur die in den Stammdaten als „Konten mit Bankdatei“ hinterlegten Konten, Umsätze aus der CSV-Datei.
 * modus „manuell“: nur „Kasse und Konten ohne Bankdatei“ (z. B. Kasse, Sparkasse) – Buchungen von Hand erfassen.
 * Angeboten werden nur Konten, die im Kontenstamm existieren und im aktuellen Geschäftsjahr verwendet werden.
 */
export function BankimportDialog({ open, modus, start, konten, bankkonten, manuellKonten, rechnungen, vorlage, onClose, onDone }: {
  open: boolean; modus: 'bank' | 'manuell'; start: string; konten: Konto[]; bankkonten: string[]; manuellKonten: string[]; rechnungen: OffeneRechnung[];
  /** manuell: erste Buchung vorbelegen (z. B. Kassendifferenz aus dem Kassensturz) – Gegenkonto wählt der Bucher */
  vorlage?: { datum: string; text: string; betrag: number; belege?: number[] } | null;
  onClose: () => void; onDone: (text: string, warnungen: string[]) => void;
}) {
  const hinterlegt = modus === 'bank' ? bankkonten : manuellKonten;
  const geldkonten = hinterlegt.filter((k) => konten.some((x) => x.konto === k && x.aktiv));
  const ungueltig = hinterlegt.filter((k) => !geldkonten.includes(k));
  const [konto, setKonto] = useState(start);
  const [datei, setDatei] = useState<BankDatei | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [gebuchtZeigen, setGebuchtZeigen] = useState(false);
  const [kontostand, setKontostand] = useState<{ betrag: number; letzteBuchung: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [belegFuer, setBelegFuer] = useState<Row | null>(null);
  const manuell = modus === 'manuell';
  const an = useFunktion();

  useEffect(() => {
    if (!open) return;
    setKonto(geldkonten.includes(start) ? start : geldkonten[0] ?? '');
  }, [open, modus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setDatei(null); setError(null); setKontostand(null);
    // manuell: gleich eine leere Buchung zum Erfassen
    setRows(manuell && open && konto ? [vorlage && konto === start
      ? { ...leer(), datum: vorlage.datum, text: vorlage.text, betrag: vorlage.betrag, betragEingabe: betragText(vorlage.betrag), belege: vorlage.belege ?? [], statusText: 'Kassendifferenz aus dem Kassensturz' }
      : leer()] : []);
    if (open && konto && manuell) {
      api.get<{ betrag: number; letzteBuchung: string | null }>(`${F}/kontostand${qs({ konto })}`).then(setKontostand);
    }
  }, [konto, open, modus]); // eslint-disable-line react-hooks/exhaustive-deps

  function anzeigen(d: BankDatei) {
    setDatei(d);
    // die Automatik hat beim Einlesen schon gebucht: Liste dahinter auffrischen, der Dialog bleibt für den Rest offen
    if (d.automatik?.gebucht) onDone(d.automatik.text, d.automatik.warnungen);
    setRows(d.umsaetze.map((u) => ({
      uid: uid++, sel: u.status === 'neu', neu: u.status === 'neu', datum: u.datum, text: u.buchungsText, name: u.name, zweck: u.zweck,
      betrag: u.betrag, betragEingabe: betragText(u.betrag), statusText: u.statusText, herkunft: u.herkunft, art: u.art,
      positionen: u.positionen.length ? u.positionen.map((p, i) => pos(p.gkonto, i === 0 ? 0 : p.betrag, p.text ?? '', p.rgnr ?? null, i > 0 && !!p.abzug)) : [pos()],
      summenmodus: false, belege: u.belegVorschlag?.doks ?? [], belegText: u.belegVorschlag?.text ?? '', notiz: '', laufid: u.laufid,
      rueck: u.rueck ?? null, sicher: u.sicher,
      sicherText: u.sicherGrund ? `${u.sicher ? 'Sicherer Treffer' : 'Bitte prüfen'}: ${u.sicherGrund}` : '', zahlerIban: u.zahlerIban ?? null, zahlerText: u.zahlerText ?? '',
      vorschlag: { quelle: u.quelle ?? null, konten: u.positionen.map((p) => p.gkonto), rechnungen: u.positionen.map((p) => p.rgnr ?? '').filter(Boolean) },
    })));
  }

  async function dateiLaden(f: File) {
    setBusy(true); setError(null);
    try {
      anzeigen(await api.post<BankDatei>(`${F}/bank/lesen`, { konto, data: await dateiLesen(f), automatik: true }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // ---- Bankabruf per FinTS: Konto ↔ IBAN ↔ Bankzugang; „Von der Bank abrufen“ holt neu, „Abgerufene laden“ nur aus dem Portal
  const abrufAn = !manuell && an('tco.fi.bankabruf');
  const [abrufKonten, setAbrufKonten] = useState<AbrufKonto[]>([]);
  const [abrufIban, setAbrufIban] = useState('');
  const [abrufVon, setAbrufVon] = useState(() => addTage(heute(), -30));
  const [zugang, setZugang] = useState(false);
  const bank = useBankVorgang();
  const ladeAbrufKonten = () => api.get<{ konten: AbrufKonto[] }>(`${F}/bank/abrufkonten`).then((r) => setAbrufKonten(r.konten)).catch(() => setAbrufKonten([]));
  useEffect(() => { if (open && abrufAn) void ladeAbrufKonten(); }, [open, abrufAn]);
  const abrufPassend = abrufKonten.find((k) => k.konto === konto) ?? null;
  const abrufFrei = abrufKonten.filter((k) => !k.konto);
  const abrufZiel = abrufPassend ?? abrufFrei.find((k) => (k.ibanRoh ?? k.iban) === abrufIban) ?? (abrufFrei.length === 1 ? abrufFrei[0] : null);

  async function abgerufeneLaden(neuAbrufen: boolean) {
    if (!abrufZiel) return;
    setBusy(true); setError(null);
    try {
      const hinweise: string[] = [];
      if (neuAbrufen) {
        const r = await bank.starten({ art: 'abrufen', verbindung: abrufZiel.zugang });
        hinweise.push(r.text, ...r.hinweise);
      }
      const d = await api.post<BankDatei>(`${F}/bank/eingang`, { konto, iban: abrufPassend ? null : abrufZiel.ibanRoh, von: abrufVon, automatik: true });
      anzeigen({ ...d, hinweise: [...hinweise, ...d.hinweise] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const upd = (u: number, f: (r: Row) => Row) => setRows((l) => l.map((r) => (r.uid === u ? f(r) : r)));
  const updPos = (u: number, i: number, p: Partial<Row['positionen'][number]>) =>
    upd(u, (r) => ({ ...r, art: 'hand', positionen: r.positionen.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const leer = (): Row => ({ uid: uid++, sel: true, neu: true, datum: heute(), text: '', name: '', zweck: '', betrag: 0, betragEingabe: '', statusText: 'manuelle Buchung',
    herkunft: '', art: 'hand', positionen: [pos()], summenmodus: false, belege: [], belegText: '', notiz: '', laufid: null, rueck: null, zahlerIban: null, zahlerText: '', sicher: false, sicherText: '', vorschlag: null });
  const neueZeile = (vorlage?: Row) => setRows((l) => [...l, vorlage
    ? { ...vorlage, uid: uid++, belege: [], belegText: '', notiz: '', statusText: `Kopie von ${vorlage.text}`, laufid: null, rueck: null, zahlerIban: null, zahlerText: '', sicher: false, sicherText: '', vorschlag: null }
    : leer()]);

  // leere, unberührte Erfasszeilen zählen nicht
  const ausgewaehlt = rows.filter((r) => r.neu && r.sel && !(manuell && !r.text.trim() && !r.betrag && r.positionen.every((p) => !p.gkonto && !p.eingabe)));
  /** sichere, unveränderte und angehakte Treffer – auch ohne eingeschaltete Automatik mit einem Klick buchbar */
  const sichere = manuell ? [] : ausgewaehlt.filter((r) => r.sicher && r.art !== 'hand');
  const summeNeu = Math.round(ausgewaehlt.reduce((s, r) => s + berechnet(r).betrag, 0) * 100) / 100;
  const saldoNeu = datei ? Math.round((datei.saldoFi + summeNeu) * 100) / 100 : kontostand ? Math.round((kontostand.betrag + summeNeu) * 100) / 100 : null;
  const differenz = datei?.endsaldo !== null && datei && saldoNeu !== null ? Math.round((datei.endsaldo! - saldoNeu) * 100) / 100 : null;
  const sichtbar = rows.filter((r) => r.neu || gebuchtZeigen);

  async function buchen(auswahl: Row[]) {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string; warnungen: string[] }>(`${F}/buchen`, {
        konto, modus, iban: datei?.iban ?? null,
        umsaetze: auswahl.map((x) => {
          const b = berechnet(x);
          return { datum: x.datum, text: x.text, betrag: b.betrag, positionen: b.positionen, belege: x.belege, notiz: x.notiz || null, laufid: x.laufid,
            rueck: x.rueck ? { laufid: x.rueck.laufid, e2e: x.rueck.e2e } : null, zahlerIban: x.zahlerIban, vorschlag: x.vorschlag };
        }),
      });
      onDone(datei?.endsaldo !== null && datei ? `${r.text} · Endsaldo Bank ${eur(datei.endsaldo)}` : r.text, r.warnungen);
      const fertig = new Set(auswahl.map((x) => x.uid));
      if (manuell || !rows.some((x) => x.neu && !fertig.has(x.uid))) { onClose(); return; }
      // nur ein Teil gebucht: Dialog bleibt für den Rest offen
      const summe = auswahl.reduce((s, x) => s + berechnet(x).betrag, 0);
      setRows((l) => l.map((x) => (fertig.has(x.uid) ? { ...x, neu: false, statusText: 'gerade gebucht' } : x)));
      setDatei((f) => (f ? { ...f, saldoFi: Math.round((f.saldoFi + summe) * 100) / 100 } : f));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const rgOptionen = useMemo(() => rechnungen.map((r) => ({ key: r.rgnr_txt, text: `${r.rgnr_txt} – ${r.kunde} · offen ${eur(r.offen)} von ${eur(r.betrag)}` })), [rechnungen]);

  const zeile = (r: Row) => {
    const b = berechnet(r);
    const fehlt = r.neu && b.positionen.some((p) => !p.gkonto);
    const rand = !r.neu ? 'var(--sapList_BorderColor)' : fehlt ? 'var(--sapCriticalColor)' : r.art === 'historie' ? 'var(--sapInformativeColor)' : 'var(--sapPositiveColor)';
    const box = (
      <div style={{ borderLeft: `4px solid ${rand}`, padding: '0.5rem 0.75rem', marginBottom: '0.5rem', background: 'var(--sapList_Background)', opacity: r.neu ? 1 : 0.6 }}>
        <FlexBox wrap="Wrap" style={{ gap: '0.75rem' }} alignItems="Start">
          <CheckBox checked={r.sel && r.neu} disabled={!r.neu} onChange={(e) => upd(r.uid, (x) => ({ ...x, sel: e.target.checked }))} />
          <div style={{ width: manuell ? '9rem' : '7.5rem' }}>
            {manuell
              ? <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={r.datum} style={{ width: '9rem' }} onChange={(e) => upd(r.uid, (x) => ({ ...x, datum: e.detail.value }))} />
              : <Text>{dat(r.datum)}</Text>}
          </div>
          <div style={{ flex: 1, minWidth: '14rem' }}>
            {!manuell && <><Text style={{ fontWeight: 'bold' }}>{r.name || '–'}</Text><br /><Text style={{ color: 'var(--sapContent_LabelColor)' }}>{r.zweck}</Text><br /></>}
            {r.neu && <Input value={r.text} maxlength={60} placeholder="Buchungstext" style={{ width: '100%', marginTop: '0.25rem' }}
                             onInput={(e) => upd(r.uid, (x) => ({ ...x, text: e.target.value }))} />}
            {r.neu && <Input value={r.notiz} maxlength={255} placeholder="Notiz (optional)" style={{ width: '100%', marginTop: '0.25rem' }}
                             onInput={(e) => upd(r.uid, (x) => ({ ...x, notiz: e.target.value }))} />}
          </div>
          <div style={{ width: '9rem', textAlign: 'right' }}>
            {manuell && !r.summenmodus
              ? <Input value={r.betragEingabe} placeholder="+ Ein / − Aus" style={{ width: '9rem' }} onInput={(e) => {
                  const v = e.target.value;
                  upd(r.uid, (x) => ({ ...x, betragEingabe: v, betrag: betragParse(v) ?? 0 }));
                }} />
              : <ObjectStatus state={b.betrag > 0 ? 'Positive' : b.betrag < 0 ? 'Negative' : 'None'}>{eur(b.betrag)}</ObjectStatus>}
          </div>
          <div style={{ width: '24rem', maxWidth: '100%' }}>
            {r.neu && r.laufid ? (() => {
              const l = datei?.laeufe.find((x) => x.laufid === r.laufid);
              return (
                <div>
                  <ObjectStatus state={l && l.summe === r.betrag ? 'Positive' : 'Critical'} showDefaultIcon>
                    {l ? `${l.text}, ${eur(l.summe)}` : `Sollstellung Lauf ${Number(r.laufid)}`}
                  </ObjectStatus><br />
                  <Label wrappingType="Normal">Wird je Position auf die Erlöskonten aufgeteilt{l && l.summe !== r.betrag ? ' – Summe passt nicht zur Gutschrift (Rücklastschrift?)' : ''}.</Label><br />
                  <Button design="Transparent" icon="decline" onClick={() => upd(r.uid, (x) => ({ ...x, laufid: null, art: 'hand', herkunft: '' }))}>Zuordnung aufheben</Button>
                </div>
              );
            })() : r.neu && r.rueck ? (
              <div>
                <ObjectStatus state="Negative" showDefaultIcon>Rücklastschrift {r.rueck.e2e} · Hallenrechnung {r.rueck.rechnungen.join(', ')}</ObjectStatus><br />
                <Label wrappingType="Normal">
                  Erlös und Bankgebühr ({eur(r.rueck.gebuehr)}) werden zurückgebucht; die Rechnung ist danach wieder offen (Zahlart Überweisung)
                  {r.rueck.aufRechnung > 0 ? ` und trägt die Rücklastschriftgebühr von ${eur(r.rueck.aufRechnung)}` : ''} – bitte anschließend neu versenden.
                </Label><br />
                <Button design="Transparent" icon="decline" onClick={() => upd(r.uid, (x) => ({ ...x, rueck: null, art: 'hand', herkunft: '', positionen: [pos()] }))}>Zuordnung aufheben</Button>
              </div>
            ) : r.neu ? r.positionen.map((p, i) => (
              <div key={i} style={{ marginBottom: '0.35rem' }}>
                <FlexBox style={{ gap: '0.25rem' }} alignItems="Center">
                  <KontoBox konten={konten} value={p.gkonto} ohne={konto} style={{ flex: 1 }} placeholder="Gegenkonto wählen …"
                            onChange={(k) => updPos(r.uid, i, { gkonto: k, abzug: k === p.gkonto && p.abzug })} />
                  {p.gkonto && !konten.some((x) => x.konto === p.gkonto && x.aktiv) && (
                    <ObjectStatus state="Negative" showDefaultIcon>{konten.some((x) => x.konto === p.gkonto) ? 'nicht in Verwendung' : 'nicht im Kontenstamm'}</ObjectStatus>
                  )}
                  {r.positionen.length > 1 && (i > 0 || r.summenmodus
                    ? <Input value={p.eingabe} placeholder="Betrag" style={{ width: '6.5rem' }} onInput={(e) => updPos(r.uid, i, { eingabe: e.target.value })} />
                    : <Text style={{ width: '6.5rem', textAlign: 'right' }}>{betragText(b.positionen[0]?.betrag ?? 0)}</Text>)}
                  {r.positionen.length > 1 && <Button design="Transparent" icon="decline" onClick={() => upd(r.uid, (x) => ({ ...x, positionen: x.positionen.filter((_, j) => j !== i) }))} />}
                </FlexBox>
                {r.positionen.length > 1 && <Input value={p.text ?? ''} placeholder="Text der Position" maxlength={60} style={{ width: '100%', marginTop: '0.15rem' }}
                                                   onInput={(e) => updPos(r.uid, i, { text: e.target.value })} />}
                {i > 0 && p.abzug && (
                  <Label wrappingType="Normal" style={{ marginTop: '0.15rem' }}>
                    Gebühr wird abgezogen: Einzahlung {betragText(r.betrag)} = {betragText(b.positionen[0]?.betrag ?? 0)} − {betragText(Math.abs(b.positionen[i]?.betrag ?? 0))}
                  </Label>
                )}
                {/* Hallenrechnung: wählbar an 8003 (Hallenmiete) und 8009 (Sonstige Erlöse); ein gesetzter Bezug bleibt bei jedem Kontowechsel, bis der Anwender ihn hier aufhebt */}
                {(p.rgnr || rechnungsKonto(p.gkonto)) && (
                  <Select style={{ width: '100%', marginTop: '0.15rem' }} onChange={(e) => updPos(r.uid, i, { rgnr: (e.detail.selectedOption as HTMLElement).dataset.key || null })}>
                    <Option data-key="" selected={!p.rgnr}>{p.rgnr ? 'keine Hallenrechnung (Zuordnung aufheben)' : 'Hallenrechnung wählen …'}</Option>
                    {p.rgnr && !rgOptionen.some((o) => o.key === p.rgnr) && <Option data-key={p.rgnr} selected>{p.rgnr}</Option>}
                    {rgOptionen.map((o) => <Option key={o.key} data-key={o.key} selected={o.key === p.rgnr}>{o.text}</Option>)}
                  </Select>
                )}
              </div>
            )) : <Text>{r.statusText}</Text>}
            {r.neu && !r.laufid && !r.rueck && !manuell && r.betrag > 0 && (datei?.laeufe.length ?? 0) > 0 && (
              <Select style={{ width: '100%', marginTop: '0.15rem' }} onChange={(e) => {
                const id = (e.detail.selectedOption as HTMLElement).dataset.key;
                const l = datei!.laeufe.find((x) => x.laufid === id);
                if (l) upd(r.uid, (x) => ({ ...x, laufid: l.laufid, art: 'hand', positionen: [pos(l.konto)], herkunft: 'von Hand: Sollstellung' }));
              }}>
                <Option data-key="" selected>Sollstellung zuordnen …</Option>
                {datei!.laeufe.map((l) => <Option key={l.laufid} data-key={l.laufid}>{l.text} · {eur(l.summe)}</Option>)}
              </Select>
            )}
            {r.neu && !r.laufid && !r.rueck && (
              <FlexBox style={{ gap: '0.25rem' }} wrap="Wrap">
                <Button design="Transparent" icon="add" onClick={() => upd(r.uid, (x) => ({ ...x, art: 'hand', positionen: [...x.positionen, pos()] }))}>
                  {r.positionen.length > 1 ? 'Weitere Position' : 'Aufteilen'}
                </Button>
                {manuell && r.positionen.length > 1 && (
                  <Button design="Transparent" icon={r.summenmodus ? 'sum' : 'edit'} onClick={() => upd(r.uid, (x) => ({
                    ...x, summenmodus: !x.summenmodus,
                    positionen: x.summenmodus ? x.positionen : x.positionen.map((p, j) => (j === 0 ? { ...p, eingabe: betragText(berechnet(x).positionen[0]?.betrag ?? 0) } : p)),
                  }))}>{r.summenmodus ? 'Summenmodus aus' : 'Betrag aus Positionen'}</Button>
                )}
                {manuell && <Button design="Transparent" icon="copy" onClick={() => neueZeile(r)}>Kopieren</Button>}
                {manuell && <Button design="Transparent" icon="delete" onClick={() => setRows((l) => l.filter((x) => x.uid !== r.uid))}>Entfernen</Button>}
              </FlexBox>
            )}
          </div>
          <div style={{ width: '13rem' }}>
            {r.neu && (
              <Button design={r.belegText && r.belege.length ? 'Attention' : 'Default'} icon="attachment" onClick={() => setBelegFuer(r)}>
                {r.belege.length ? (r.belegText ? `Vorschlag ${r.belege.join(', ')}` : `Beleg ${r.belege.join(', ')}`) : 'Beleg'}
              </Button>
            )}
            <br />
            <Label wrappingType="Normal">{r.neu ? [r.statusText !== 'neu' ? r.statusText : '', r.sicherText, r.herkunft, r.zahlerText, r.belegText].filter(Boolean).join(' · ') || 'neu' : ''}</Label>
          </div>
        </FlexBox>
      </div>
    );
    // Beleg direkt auf den Umsatz ziehen: Ablage in Paperless, beim Buchen zugeordnet
    return r.neu
      ? <AblageFlaeche key={r.uid} ziel={fiBelegZiel([], `Umsatz ${dat(r.datum)} ${r.text || r.name}`.trim(),
          (ids) => ids.length && upd(r.uid, (x) => ({ ...x, belege: [...new Set([...x.belege, ...ids])], belegText: '' })))}>{box}</AblageFlaeche>
      : <div key={r.uid}>{box}</div>;
  };

  return createPortal(<>
    <Dialog open={open} resizable onClose={onClose} style={{ width: DIALOG_BREITE.XXL, height: '94vh' }}
            headerText={manuell ? 'Manuelle Buchung – Kasse und Konten ohne Bankdatei' : 'Importieren: Bankumsätze kontieren (Bankimport)'}
            footer={<FussLeiste startContent={<Text>{ausgewaehlt.length} Umsatz/Umsätze ausgewählt · {eur(summeNeu)}</Text>} endContent={<>
              {sichere.length > 0 && sichere.length < ausgewaehlt.length && (
                <Button disabled={busy} tooltip="Nur eindeutige Zahlungseingänge zu offenen Rechnungen buchen, der Rest bleibt hier stehen" onClick={() => buchen(sichere)}>
                  Nur sichere Treffer buchen ({sichere.length})
                </Button>
              )}
              <Button design="Emphasized" disabled={!ausgewaehlt.length} loading={busy} onClick={() => buchen(ausgewaehlt)}>
                {manuell ? 'Erfasste Buchungen buchen' : 'Ausgewählte Umsätze buchen'}
              </Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {!manuell && <ImportSchritte schritt={!datei ? 1 : ausgewaehlt.length ? 3 : 2} />}
      <FlexBox style={{ gap: '1rem', marginBottom: '0.75rem' }} alignItems="End" wrap="Wrap">
        <div>
          <Label>Konto (FI)</Label><br />
          <Select style={{ width: '18rem' }} disabled={!geldkonten.length} onChange={(e) => setKonto((e.detail.selectedOption as HTMLElement).dataset.key!)}>
            {geldkonten.map((k) => (
              <Option key={k} data-key={k} selected={k === konto}>{k} – {konten.find((x) => x.konto === k)?.name ?? ''}</Option>
            ))}
          </Select>
        </div>
        {manuell && konto && <Button icon="add" onClick={() => neueZeile()}>Weitere Buchung</Button>}
        {datei && <CheckBox text="Bereits gebuchte Umsätze einblenden" checked={gebuchtZeigen} onChange={(e) => setGebuchtZeigen(e.target.checked)} />}
      </FlexBox>

      {!manuell && konto && (
        <div style={{ marginBottom: '0.75rem' }}>
          <AblageFlaeche ziel={{ titel: `Bankdatei Konto ${konto}`, annehmen: (fs) => { dateiLaden(fs[0]); } }} accept=".csv,.txt,.xml,.zip,.sta,.mt940,.940,text/csv,text/plain,text/xml,application/xml,application/zip" multiple={false}
                         groesse={datei ? 'Dot' : 'Spot'} titel="Bankdatei (CSV, camt oder MT940) hier ablegen"
                         text="Umsatzexport der Bank hierher ziehen oder klicken zum Auswählen (CSV, camt.052/.053 als XML oder ZIP, MT940) – danach werden die Umsätze abgeglichen und Belege vorgeschlagen." />
          {abrufAn && (
            <FlexBox wrap="Wrap" alignItems="End" style={{ gap: '0.75rem', marginTop: '0.5rem' }}>
              {!abrufPassend && abrufFrei.length > 1 && (
                <div><Label>Bankkonto</Label><br />
                  <Select style={{ width: '16rem' }} onChange={(e) => setAbrufIban((e.detail.selectedOption as HTMLElement).dataset.i ?? '')}>
                    <Option data-i="" selected={!abrufIban}>– Bankkonto wählen –</Option>
                    {abrufFrei.map((k) => <Option key={k.iban} data-i={k.ibanRoh ?? k.iban} selected={abrufIban === (k.ibanRoh ?? k.iban)}>{k.iban}</Option>)}
                  </Select>
                </div>
              )}
              {abrufZiel && <div><Label>Umsätze ab</Label><br />
                <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={abrufVon} style={{ width: '9rem' }} onChange={(e) => setAbrufVon(e.detail.value)} /></div>}
              {abrufZiel && <Button icon="download" disabled={busy} onClick={() => abgerufeneLaden(true)}>Von der Bank abrufen</Button>}
              {abrufZiel && <Button design="Transparent" disabled={busy} tooltip="Schon abgerufene Umsätze (z. B. vom nächtlichen Abruf) laden, ohne die Bank zu fragen" onClick={() => abgerufeneLaden(false)}>Abgerufene laden</Button>}
              <Button design="Transparent" icon="action-settings" onClick={() => setZugang(true)}>Bankzugang</Button>
              {!abrufZiel && <Label wrappingType="Normal">Für Konto {konto} ist noch kein Bankkonto per FinTS abrufbar – unter „Bankzugang“ einrichten.</Label>}
            </FlexBox>
          )}
        </div>
      )}
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem', whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
      {datei?.automatik?.text && <MessageStrip design={datei.automatik.gebucht ? 'Positive' : 'Information'} hideCloseButton style={{ marginBottom: '0.5rem' }}>{datei.automatik.text}. Übersicht: FI-Belege → Automatik.</MessageStrip>}
      {(datei?.automatik?.warnungen ?? []).map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}
      {(datei?.hinweise ?? []).map((h) => <MessageStrip key={h} design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}
      {!geldkonten.length && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          {manuell
            ? 'Es ist kein Konto für manuelle Buchungen hinterlegt. Bitte unter Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank bei „Kasse und Konten ohne Bankdatei“ eintragen (z. B. Kasse, Sparkasse).'
            : 'Es ist kein Konto mit Bankdatei hinterlegt. Bitte unter Administration → Einstellungen → TC Oberthal → Finanzen → Konten und Bank bei „Konten mit Bankdatei“ eintragen.'}
        </MessageStrip>
      )}
      {ungueltig.length > 0 && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          In den Stammdaten hinterlegt, aber im Kontenstamm nicht vorhanden oder {new Date().getFullYear()} nicht in Verwendung: {ungueltig.join(', ')}
        </MessageStrip>
      )}
      {manuell && konto && <MessageStrip hideCloseButton style={{ marginBottom: '0.5rem' }}>Buchungen ohne Bankdatei erfassen: + Einzahlung / − Auszahlung, Gegenkonto wählen. Für eine Umbuchung (z. B. Kasse → Bank) das andere Geldkonto als Gegenkonto wählen.</MessageStrip>}

      {datei && (
        <FlexBox style={{ gap: '2rem', marginBottom: '0.75rem' }} wrap="Wrap">
          <div><Label>Datei</Label><br /><Text>{datei.info || '–'}</Text></div>
          <div><Label>Umsätze</Label><br /><Text>{dat(datei.von)} bis {dat(datei.bis)} · {datei.umsaetze.length} in der Datei · {datei.umsaetze.filter((u) => u.status === 'neu').length} neu · {datei.umsaetze.filter((u) => u.status !== 'neu').length} bereits gebucht</Text></div>
          <div><Label>Endsaldo Bank per {dat(datei.bis)}</Label><br /><Title level="H5">{datei.endsaldo === null ? '–' : eur(datei.endsaldo)}</Title></div>
          <div><Label>Saldo lt. FI inkl. ausgewählter Umsätze</Label><br /><Title level="H5">{eur(saldoNeu)}</Title></div>
          {differenz !== null && <div><Label>Differenz zur Bank</Label><br />
            <ObjectStatus state={differenz === 0 ? 'Positive' : 'Critical'} showDefaultIcon>{eur(differenz)}</ObjectStatus></div>}
        </FlexBox>
      )}
      {manuell && kontostand && (
        <FlexBox style={{ gap: '2rem', marginBottom: '0.75rem' }}>
          <div><Label>Kontostand aktuell{kontostand.letzteBuchung ? ` (letzte Buchung ${dat(kontostand.letzteBuchung)})` : ''}</Label><br /><Title level="H5">{eur(kontostand.betrag)}</Title></div>
          <div><Label>Kontostand neu inkl. erfasster Buchungen</Label><br /><Title level="H5">{eur(saldoNeu)}</Title></div>
        </FlexBox>
      )}

      {!datei && !manuell && !busy && <Text>Noch keine Bankdatei geladen</Text>}
      {manuell && !rows.length && <Text>Keine Buchung erfasst</Text>}
      {sichtbar.map(zeile)}
    </Dialog>
    {bank.dialog}
    {abrufAn && <BankZugangDialog open={zugang} onClose={() => { setZugang(false); void ladeAbrufKonten(); }} />}
    <ZuordnenDialog open={!!belegFuer} ziele={[]} vorauswahl={belegFuer?.belege ?? []}
                    belegt={anderweitigBelegt(rows, belegFuer?.uid)}
                    titel={belegFuer ? `Beleg zum Umsatz wählen – ${dat(belegFuer.datum)} ${belegFuer.text} ${eur(belegFuer.betrag)}` : ''}
                    onClose={() => setBelegFuer(null)}
                    onPick={(ids) => belegFuer && upd(belegFuer.uid, (x) => ({ ...x, belege: ids, belegText: '' }))} />
  </>, document.body);
}
