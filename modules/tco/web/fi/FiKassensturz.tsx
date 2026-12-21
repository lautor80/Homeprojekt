import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, DatePicker, Dialog, Input, Label, MessageStrip, ObjectStatus, Option, Select, Text, TextArea, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { PdfDialog } from '@core/components/PdfDialog';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { api, qs } from '@core/api';
import { istKlein } from '@core/geraet';
import { betragLesen, runden } from '@core/zahlen';
import { toast } from '@core/toast';
import { dat, eur } from '../util';
import { ALLE_STUECKE, stueckText, useZaehlung, Zaehlliste, type Stueckelung } from '../kasse/Zaehlliste';
import { F, heute, type Konto } from './typen';

/**
 * Kassensturz der Vereinskasse (Konto 1000) in den FI-Belegen: Bargeld nach Scheinen und Münzen zählen – dieselbe Zählhilfe
 * wie an der Theke, hier mit jeder Münze einzeln – und mit dem Buchbestand zum Stichtag vergleichen. Gespeichert wird ein
 * Protokoll mit Stückelung, Differenz, Grund, wer gezählt hat und Zeuge. Eine Differenz bucht der Kassenwart selbst über
 * „Differenz buchen“ (öffnet die manuelle Buchung vorbelegt).
 */
interface Protokoll {
  id: number; konto: string; stichtag: string; soll: number; gezaehlt: number; differenz: number;
  stueckelung: Stueckelung | null; bemerkung: string | null; gezaehlt_von: string; zeuge: string | null; erfasst_von: string; erfasst_am: string;
  /** Protokoll-PDF in Paperless (null: noch nicht abgelegt) */
  doc_id: number | null;
  /** Korrekturen: 1 = Original; Kommentar und wer/wann der letzten Korrektur, gebuchte Kassendifferenz, frühere Fassungen */
  fassung: number; korrektur_grund: string | null; korrigiert_von: string | null; korrigiert_am: string | null; gebucht: number;
  fassungen: { fassung: number; gezaehlt: number; differenz: number; erfasst_von: string; erfasst_am: string; korrektur_grund: string | null }[];
}
interface Stand { konto: string; stichtag: string; soll: number; letzteBuchung: string | null; protokolle: Protokoll[]; ich: string }

/** Konten für den Kassensturz: hinterlegte „Kasse und Konten ohne Bankdatei“, die Geldkonten sind; Vorschlag Konto 1000 */
export function kassenKonten(konten: Konto[], manuellKonten: string[]): Konto[] {
  return manuellKonten.map((k) => konten.find((x) => x.konto === k && x.aktiv && (x.kennzahl === 'BA' || x.kennzahl === 'BK'))).filter((x): x is Konto => !!x);
}

/** Zuletzt erfasste Zählung mit Stückelung (Protokolle kommen nach Stichtag sortiert – maßgeblich ist die zuletzt gespeicherte) */
export function letzteZaehlung<T extends { id: number; stueckelung: Record<string, number | undefined> | null }>(protokolle: T[]): T | null {
  return protokolle.filter((p) => p.stueckelung && Object.keys(p.stueckelung).length).sort((a, b) => b.id - a.id)[0] ?? null;
}

export function KassensturzDialog({ open, konten, start, stichtag: startTag, buchen, differenz, onClose, onDifferenz }: {
  open: boolean; konten: Konto[]; start: string;
  /** Stichtag vorbelegen (Knopf „Zählen“ in der Tageszeile); sonst heute */
  stichtag?: string; buchen: boolean;
  /** manuelle Buchung erlaubt und eingeschaltet → Knopf „Differenz buchen“ */
  differenz: boolean; onClose: () => void;
  /** „Differenz buchen“: manuelle Buchung auf dem Konto mit Betrag (+ = mehr in der Kasse) vorbelegen */
  onDifferenz: (konto: string, d: { datum: string; text: string; betrag: number; belege?: number[] }) => void;
}) {
  const [konto, setKonto] = useState(start);
  const [stichtag, setStichtag] = useState(heute());
  const [stand, setStand] = useState<Stand | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [zaehlliste, setZaehlliste] = useState(true);
  const zl = useZaehlung(ALLE_STUECKE);
  const [summeText, setSummeText] = useState('');
  const [bemerkung, setBemerkung] = useState('');
  const [von, setVon] = useState('');
  const [zeuge, setZeuge] = useState('');
  const [gespeichert, setGespeichert] = useState<Protokoll | null>(null);
  const [offen, setOffen] = useState<number | null>(null);
  /** Vorschlag aus der letzten Zählung (Torsten 21.12.2026): Anzahlen vorbelegen, nachzählen und ändern */
  const [vorlage, setVorlage] = useState<Protokoll | null>(null);
  const [hinweise, setHinweise] = useState<string[]>([]);
  const [pdf, setPdf] = useState<Protokoll | null>(null);
  /** Korrektur eines gespeicherten Kassensturzes (Torsten 21.12.2026): erst Kommentar, dann neue Fassung */
  const [frage, setFrage] = useState<Protokoll | null>(null);
  const [korrektur, setKorrektur] = useState<{ p: Protokoll; grund: string } | null>(null);
  /** nur beim ersten Laden nach dem Öffnen vorbelegen – ein späterer Wechsel des Stichtags überschreibt nichts */
  const vorschlagen = useRef(false);

  useEffect(() => {
    if (!open) return;
    setKonto(konten.some((k) => k.konto === start) ? start : konten[0]?.konto ?? '');
    setStichtag(startTag && startTag <= heute() ? startTag : heute()); zl.setStueck({}); setSummeText(''); setBemerkung(''); setZeuge(''); setGespeichert(null); setFehler(null); setOffen(null); setVorlage(null); setHinweise([]); setKorrektur(null); setFrage(null); vorschlagen.current = true;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !konto || !stichtag) return;
    setStand(null); setFehler(null);
    api.get<Stand>(`${F}/kassensturz${qs({ konto, stichtag })}`).then((s) => {
      setStand(s); setVon((v) => v || s.ich);
      // letzte Zählung mit Stückelung vorschlagen (einmal je Öffnen)
      if (!vorschlagen.current) return;
      vorschlagen.current = false;
      const letzte = letzteZaehlung(s.protokolle);
      if (letzte) {
        zl.setStueck(Object.fromEntries(Object.entries(letzte.stueckelung ?? {}).map(([k, n]) => [k, String(n)])));
        setVorlage(letzte); setZaehlliste(true);
      }
    }).catch((e) => setFehler(e.message));
  }, [open, konto, stichtag]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;
  const g = zaehlliste ? (zl.hatListe && zl.ok ? zl.summe : NaN) : betragLesen(summeText) ?? NaN;
  const soll = stand?.soll ?? null;
  const diff = soll !== null && Number.isFinite(g) ? runden(g - soll) : null;
  const abweichung = diff !== null && Math.abs(diff) >= 0.01;
  const grundFehlt = abweichung && !bemerkung.trim();
  const ok = buchen && !gespeichert && Number.isFinite(g) && g >= 0 && soll !== null && !grundFehlt && !!von.trim() && stichtag <= heute();
  const gesperrt = !!gespeichert;
  const fest = gesperrt || !!korrektur;   // Konto und Stichtag einer Korrektur bleiben

  /** Korrektur beginnen: Werte der gespeicherten Fassung zum Ändern übernehmen */
  function korrigieren(p: Protokoll, grund: string) {
    vorschlagen.current = false;
    setKorrektur({ p, grund }); setFrage(null); setGespeichert(null); setVorlage(null); setHinweise([]); setFehler(null); setOffen(null);
    setKonto(p.konto); setStichtag(p.stichtag);
    const liste = !!p.stueckelung && Object.keys(p.stueckelung).length > 0;
    setZaehlliste(liste);
    zl.setStueck(liste ? Object.fromEntries(Object.entries(p.stueckelung ?? {}).map(([k, n]) => [k, String(n)])) : {});
    setSummeText(liste ? '' : String(p.gezaehlt).replace('.', ','));
    setBemerkung(p.bemerkung ?? ''); setVon(p.gezaehlt_von); setZeuge(p.zeuge ?? '');
  }
  const kontoName = konten.find((k) => k.konto === konto)?.name ?? '';

  async function speichern() {
    setBusy(true); setFehler(null);
    try {
      const daten = { gezaehlt: g, stueckelung: zaehlliste ? zl.stueckelung() : null, bemerkung: bemerkung.trim() || null, gezaehlt_von: von.trim(), zeuge: zeuge.trim() || null };
      if (korrektur) {
        const p = await api.post<Protokoll & { warnungen: string[] }>(`${F}/kassensturz/${korrektur.p.id}/korrigieren`, { ...daten, grund: korrektur.grund });
        setGespeichert(p); setHinweise(p.warnungen ?? []); setKorrektur(null);
        setStand((s) => (s ? { ...s, protokolle: s.protokolle.map((x) => (x.id === p.id ? p : x)) } : s));
        toast(`Fassung ${p.fassung} gespeichert${p.doc_id ? ', neue Version in Paperless' : ''}`);
        return;
      }
      const p = await api.post<Protokoll & { warnungen: string[] }>(`${F}/kassensturz`, { konto, stichtag, ...daten });
      setGespeichert(p); setHinweise(p.warnungen ?? []);
      setStand((s) => (s ? { ...s, protokolle: [p, ...s.protokolle] } : s));
      toast(p.doc_id ? `Kassensturz ${dat(p.stichtag)} gespeichert, PDF in Paperless abgelegt` : `Kassensturz ${dat(p.stichtag)} gespeichert`);
    } catch (e) {
      setFehler((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // das Protokoll-PDF hängt als Beleg an der Differenzbuchung (Torsten 21.12.2026)
  const differenzBuchen = (p: Protokoll) => onDifferenz(p.konto, { datum: p.stichtag, text: `Kassendifferenz Kassensturz ${dat(p.stichtag)}`, betrag: p.differenz, belege: p.doc_id ? [p.doc_id] : [] });

  async function ablegen(p: Protokoll) {
    setBusy(true); setFehler(null);
    try {
      const n = await api.post<Protokoll & { warnungen: string[] }>(`${F}/kassensturz/${p.id}/ablegen`, {});
      setHinweise(n.warnungen ?? []);
      setStand((s) => (s ? { ...s, protokolle: s.protokolle.map((x) => (x.id === n.id ? n : x)) } : s));
      if (gespeichert?.id === n.id) setGespeichert(n);
      if (n.doc_id) toast('Protokoll-PDF in Paperless abgelegt');
    } catch (e) {
      setFehler((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <Dialog open stretch={istKlein()} headerText={korrektur ? `Kassensturz korrigieren – ${konto} ${kontoName} · Fassung ${korrektur.p.fassung + 1}` : `Kassensturz – ${konto} ${kontoName}${gespeichert && gespeichert.fassung > 1 ? ` · Fassung ${gespeichert.fassung}` : ''}`} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {gespeichert && Math.abs(gespeichert.differenz) >= 0.01 && differenz && (
                <Button design="Emphasized" icon="add" onClick={() => differenzBuchen(gespeichert)} tooltip="Öffnet die manuelle Buchung mit Konto, Datum und Betrag – das Gegenkonto wählst du selbst">Differenz buchen</Button>
              )}
              {gespeichert && <Button icon="pdf-attachment" onClick={() => setPdf(gespeichert)}>PDF</Button>}
              {gespeichert && buchen && <Button icon="edit" disabled={busy} tooltip="Gespeicherten Kassensturz korrigieren – nur mit Kommentar, es entsteht eine neue Fassung" onClick={() => setFrage(gespeichert)}>Korrigieren</Button>}
              {gespeichert && !gespeichert.doc_id && buchen && <Button icon="upload" disabled={busy} onClick={() => ablegen(gespeichert)}>In Paperless ablegen</Button>}
              {!gespeichert && <Button design="Emphasized" icon="save" disabled={busy || !ok} onClick={speichern}>{korrektur ? 'Korrektur speichern' : 'Kassensturz speichern'}</Button>}
              <Button onClick={onClose}>{gespeichert ? 'Schließen' : 'Abbrechen'}</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {korrektur && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Korrektur von Fassung {korrektur.p.fassung} ({dat(korrektur.p.stichtag)}): {korrektur.grund}. Gespeichert wird Fassung {korrektur.p.fassung + 1}; die bisherige
          bleibt erhalten, in Paperless entsteht eine neue Version. Eine schon gebuchte Kassendifferenz steckt im Buchbestand – die Differenz ist dann der noch zu buchende Rest.
        </MessageStrip>
      )}
      {gespeichert && (
        <MessageStrip design={Math.abs(gespeichert.differenz) < 0.01 ? 'Positive' : 'Critical'} hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Kassensturz gespeichert{gespeichert.doc_id ? ', Protokoll-PDF in Paperless abgelegt' : ''}. {Math.abs(gespeichert.differenz) < 0.01
            ? 'Kasse und Buchhaltung stimmen überein.'
            : `Differenz ${gespeichert.differenz > 0 ? '+' : ''}${eur(gespeichert.differenz)} – mit „Differenz buchen“ gleichst du die Buchhaltung an das gezählte Geld an${gespeichert.doc_id ? '; das Protokoll hängt dort als Beleg' : ''}.`}
        </MessageStrip>
      )}
      {hinweise.map((h) => <MessageStrip key={h} design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>{h}</MessageStrip>)}
      <div className="portal-kasse__sturz">
        <div className="portal-kasse__spalte">
          <div className="portal-kasse__feld">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Label required>Bargeld zählen</Label>
              <Button design="Transparent" disabled={gesperrt} onClick={() => setZaehlliste(!zaehlliste)}>{zaehlliste ? 'Nur Summe eingeben' : 'Nach Scheinen und Münzen'}</Button>
            </div>
            {vorlage && !gespeichert && zaehlliste && (
              <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.25rem' }}>
                Vorgeschlagen: die letzte Zählung vom {dat(vorlage.stichtag)} ({eur(vorlage.gezaehlt)}). Bitte nachzählen und die Anzahlen ändern, die nicht mehr stimmen.{' '}
                <Button design="Transparent" icon="clear-all" onClick={() => { zl.setStueck({}); setVorlage(null); }}>Liste leeren</Button>
              </MessageStrip>
            )}
            {zaehlliste ? <Zaehlliste z={zl} disabled={gesperrt} />
              : <Input value={summeText} disabled={gesperrt} inputMode="decimal" placeholder="Bargeld in der Kasse" onInput={(e) => setSummeText(e.target.value)} style={{ width: '100%' }} />}
          </div>
        </div>
        <div className="portal-kasse__spalte">
          {konten.length > 1 && (
            <div className="portal-kasse__feld">
              <Label>Konto</Label>
              <Select disabled={fest} onChange={(e) => setKonto((e.detail.selectedOption as HTMLElement).dataset.key!)} style={{ width: '100%' }}>
                {konten.map((k) => <Option key={k.konto} data-key={k.konto} selected={k.konto === konto}>{k.konto} – {k.name}</Option>)}
              </Select>
            </div>
          )}
          <div className="portal-kasse__feld">
            <Label required>Stichtag</Label>
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={stichtag} disabled={fest} maxDate={heute()}
                        onChange={(e) => e.detail.value && setStichtag(e.detail.value)} style={{ width: '100%' }} />
          </div>
          <div className="portal-kasse__feld">
            <Label>Soll und Ist zum Stichtag</Label>
            <div className="portal-kasse__sollist">
              <span>Buchbestand laut FI{stand?.letzteBuchung ? ` (letzte Buchung ${dat(stand.letzteBuchung)})` : ''}</span><span>{soll === null ? '…' : eur(soll)}</span>
              <span>Gezählt</span><span>{Number.isFinite(g) ? eur(g) : '–'}</span>
              <span><b>Differenz</b></span>
              <span>{diff === null ? '–' : <ObjectStatus state={abweichung ? 'Critical' : 'Positive'}>{abweichung ? `${diff > 0 ? '+' : ''}${eur(diff)}` : 'stimmt'}</ObjectStatus>}</span>
            </div>
          </div>
          {abweichung && !gespeichert && <MessageStrip design="Critical" hideCloseButton>Differenz {diff! > 0 ? '+' : ''}{eur(diff!)} – bitte unten kurz den Grund eintragen.</MessageStrip>}
          <div className="portal-kasse__feld"><Label required={abweichung}>Grund / Bemerkung</Label><TextArea value={bemerkung} rows={2} disabled={gesperrt} onInput={(e) => setBemerkung(e.target.value)} /></div>
          <div className="portal-kasse__feld"><Label required>Gezählt von</Label><Input value={von} disabled={gesperrt} maxlength={80} onInput={(e) => setVon(e.target.value)} style={{ width: '100%' }} /></div>
          <div className="portal-kasse__feld"><Label>Zeuge (wer war dabei)</Label><Input value={zeuge} disabled={gesperrt} maxlength={80} placeholder="freiwillig – Vier-Augen-Prinzip" onInput={(e) => setZeuge(e.target.value)} style={{ width: '100%' }} /></div>
          <Text className="portal-muted portal-small">Der Kassensturz wird als Protokoll gespeichert, gebucht wird dabei nichts. Eine Differenz gleichst du danach mit „Differenz buchen“ aus.</Text>
        </div>
      </div>
      {!!stand?.protokolle.length && (
        <div className="portal-kasse__verlauf">
          <Title level="H6" style={{ marginBottom: '0.25rem' }}>Frühere Kassenstürze ({stand.protokolle.length})</Title>
          {stand.protokolle.map((p) => (
            <div key={p.id}>
              <div className="portal-kasse__eintrag" role="button" tabIndex={0} onClick={() => setOffen(offen === p.id ? null : p.id)}
                   onKeyDown={(e) => { if (e.key === 'Enter') setOffen(offen === p.id ? null : p.id); }}>
                <span>{dat(p.stichtag)}</span>
                <span>{p.gezaehlt_von}{p.zeuge ? ` · Zeuge ${p.zeuge}` : ''}{p.bemerkung ? ` · ${p.bemerkung}` : ''}{p.fassung > 1 ? ` · Fassung ${p.fassung}` : ''}</span>
                <span>{eur(p.gezaehlt)}</span>
                <ObjectStatus state={Math.abs(p.differenz) < 0.01 ? 'Positive' : 'Critical'}>{Math.abs(p.differenz) < 0.01 ? 'stimmt' : `${p.differenz > 0 ? '+' : ''}${eur(p.differenz)}`}</ObjectStatus>
              </div>
              {offen === p.id && (
                <div className="portal-kasse__stueck">
                  Buchbestand {eur(p.soll)} · gezählt {eur(p.gezaehlt)} · erfasst von {p.erfasst_von} am {dat(p.erfasst_am.slice(0, 10))} {p.erfasst_am.slice(11, 16)}<br />
                  {p.stueckelung && Object.keys(p.stueckelung).length
                    ? ALLE_STUECKE.filter((w) => p.stueckelung?.[String(w)]).map((w) => `${p.stueckelung![String(w)]} × ${stueckText(w)}`).join(' · ')
                    : 'nur Summe eingegeben'}
                  <br />
                  {p.fassung > 1 && <>Fassung {p.fassung}, korrigiert von {p.korrigiert_von} am {dat((p.korrigiert_am ?? '').slice(0, 10))}: {p.korrektur_grund}<br /></>}
                  {p.fassungen.map((f) => (
                    <span key={f.fassung}>Fassung {f.fassung} ({f.korrektur_grund ?? 'Original'}): gezählt {eur(f.gezaehlt)}, Differenz {eur(f.differenz)} · {f.erfasst_von}, {dat(f.erfasst_am.slice(0, 10))}<br /></span>
                  ))}
                  <Button design="Transparent" icon="pdf-attachment" onClick={() => setPdf(p)}>PDF</Button>
                  {!p.doc_id && buchen && <Button design="Transparent" icon="upload" disabled={busy} onClick={() => ablegen(p)}>In Paperless ablegen</Button>}
                  {buchen && !korrektur && <Button design="Transparent" icon="edit" disabled={busy} onClick={() => setFrage(p)}>Korrigieren</Button>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog open={!!frage} title="Kassensturz korrigieren" askReason confirmText="Korrigieren"
                     text={frage ? `Der Kassensturz vom ${dat(frage.stichtag)} (Fassung ${frage.fassung}) ist gespeichert${frage.doc_id ? ' und als PDF in Paperless abgelegt' : ''}. Eine Korrektur erzeugt Fassung ${frage.fassung + 1}${frage.doc_id ? ' und eine neue Version des Paperless-Dokuments' : ''}; die bisherige Fassung bleibt erhalten.\n\nBitte begründe die Korrektur.` : ''}
                     onConfirm={(grund) => frage && korrigieren(frage, grund)} onCancel={() => setFrage(null)} />
      {pdf && <PdfDialog url={`${F}/kassensturz/${pdf.id}/pdf`} title={`Kassensturz ${pdf.konto} ${dat(pdf.stichtag)}`} filename={`Kassensturz_${pdf.konto}_${pdf.stichtag}.pdf`} onClose={() => setPdf(null)} />}
    </Dialog>,
    document.body,
  );
}
