import { useEffect, useRef, useState } from 'react';
import {
  BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, Label, Link, MessageStrip, ObjectStatus, Text, ToggleButton,
} from '@ui5/webcomponents-react';
import { AblageFlaeche, type AblageZiel } from '@core/ablage';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { PdfAnzeige } from '@core/components/PdfAnzeige';
import { usePdf } from '@core/components/PdfDialog';
import { dateiLesen } from '@core/datei';
import { fotoVerkleinern } from '@core/foto';
import { BREITE, DIALOG_BREITE, useKlein } from '@core/geraet';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';
import { ibanGueltig, normalisieren } from '../../../../server/src/lib/sepa';
import { PaperlessSuche } from '../dokumentsuche/PaperlessSuche';
import { TCO } from '../util';
import './ueberweisung.css';

const Z = `${TCO}/zahlungslauf`;
type Weg = 'hand' | 'paperless' | 'foto' | 'qr';
interface Hinweis { schwere: 'W' | 'I'; text: string; neu?: true }
interface Daten { empfaenger: string | null; iban: string | null; bic: string | null; betrag: number | null; zweck: string | null; rechnungsnr: string | null }
interface Gelesen { quelle: 'GEPRUEFT' | 'ERECHNUNG' | 'QR' | 'TEXT' | 'KI'; daten: Daten; ibans: string[]; hinweise: Hinweis[] }
interface Rechnung extends Gelesen { id: number; titel: string }
interface Antwort { ok: boolean; id: number | null; lauf: number | null; text: string; hinweise: Hinweis[] }
interface Datei { name: string; inhalt: string; pdf: boolean; adresse: string }
interface Felder { empfaenger: string; iban: string; bic: string; betrag: string; zweck: string; rechnungsnr: string }

const LEER: Felder = { empfaenger: '', iban: '', bic: '', betrag: '', zweck: '', rechnungsnr: '' };
const WEGE: { id: Weg; text: string; icon: string }[] = [
  { id: 'hand', text: 'Von Hand', icon: 'edit' }, { id: 'paperless', text: 'Aus Paperless', icon: 'document' },
  { id: 'foto', text: 'Foto oder Datei', icon: 'camera' }, { id: 'qr', text: 'QR-Code', icon: 'qr-code' },
];
const GELESEN: Record<Gelesen['quelle'], string> = {
  GEPRUEFT: 'Schon geprüfte Angaben.', ERECHNUNG: 'Aus der E-Rechnung übernommen.', QR: 'Aus dem QR-Code gelesen.', TEXT: 'Aus dem Text des Belegs gelesen.', KI: 'Von der KI gelesen.',
};
/** längste Kante beim Hochladen: groß genug für Texterkennung und QR-Code, klein genug für das Mobilnetz */
const FOTO_PX = 2400;
const ibanText = (s: string) => normalisieren(s).replace(/(.{4})/g, '$1 ').trim();
const betragText = (n: number | null) => (n === null ? '' : n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fehlerText = (e: unknown) => (e as Error).message;

/**
 * „Neue Überweisung“ im Zahlungslauf: von Hand, aus einem Paperless-Dokument, aus Foto/Scan/PDF oder aus dem QR-Code der Rechnung.
 * Links der Beleg, rechts die Angaben zum Vergleichen. Mit `rechnung` wird eine offene Rechnung („Zahlung durch Verein“) geprüft.
 */
export function NeueUeberweisung({ rechnung, ausfuehrung, onClose, onGespeichert }: {
  /** Paperless-Nummer einer offenen Rechnung; negativ = Überweisung ohne Beleg */
  rechnung?: number;
  ausfuehrung: string;
  onClose: () => void;
  /** `lauf`: „Jetzt überweisen“ hat diesen Lauf angelegt */
  onGespeichert: (lauf: number | null) => void;
}) {
  const [weg, setWeg] = useState<Weg>('hand');
  const [dok, setDok] = useState<{ id: number; titel: string } | null>(null);
  const [datei, setDatei] = useState<Datei | null>(null);
  const [f, setF] = useState<Felder>(LEER);
  const [gelesen, setGelesen] = useState<Gelesen | null>(null);
  const [hinweise, setHinweise] = useState<Hinweis[]>([]);
  const [bestaetigt, setBestaetigt] = useState(false);
  const [ablegen, setAblegen] = useState(true);
  const [ausf, setAusf] = useState(ausfuehrung);
  const [vorgaben, setVorgaben] = useState({ ki: false, paperless: true });
  const [liest, setLiest] = useState<'portal' | 'ki' | null>(null);
  const [speichert, setSpeichert] = useState<'lauf' | 'vormerken' | null>(null);
  const [versucht, setVersucht] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kamera = useRef<HTMLInputElement>(null);
  // nur die Antwort auf den letzten Lesevorgang zählt (Beleg zwischendurch gewechselt oder Dialog geschlossen)
  const lauf = useRef(0);
  const klein = useKlein(BREITE.tablet);
  const { blobUrl, error: pdfFehler } = usePdf(dok && dok.id > 0 ? `${Z}/rechnungen/${dok.id}/pdf` : null);

  useEffect(() => { api.get<typeof vorgaben>(`${Z}/ueberweisung/vorgaben`).then(setVorgaben).catch((e) => setError(fehlerText(e))); }, []);
  useEffect(() => () => { if (datei) URL.revokeObjectURL(datei.adresse); }, [datei]);
  useEffect(() => { if (rechnung !== undefined) void dokLesen(rechnung); }, [rechnung]); // eslint-disable-line react-hooks/exhaustive-deps

  const warnungen = hinweise.filter((h) => h.schwere === 'W');
  const setze = (p: Partial<Felder>) => {
    setF((x) => ({ ...x, ...p }));
    // Hinweise zu Empfänger, IBAN und Betrag gelten nur für die alten Angaben; das Portal prüft beim Speichern neu
    if (hinweise.some((h) => h.neu)) { setHinweise((l) => l.filter((h) => !h.neu)); setBestaetigt(false); }
  };

  async function lesen<T extends Gelesen>(art: 'portal' | 'ki', holen: () => Promise<T>): Promise<T | null> {
    const nr = ++lauf.current;
    setLiest(art); setError(null);
    try {
      const g = await holen();
      if (nr !== lauf.current) return null;
      const d = g.daten;
      // was der Beleg nicht hergibt, bleibt stehen (z. B. schon von Hand eingetragen)
      setF((x) => ({
        empfaenger: d.empfaenger ?? x.empfaenger, iban: d.iban ? ibanText(d.iban) : x.iban, bic: d.iban ? d.bic ?? '' : x.bic, betrag: d.betrag === null ? x.betrag : betragText(d.betrag),
        zweck: d.zweck ?? x.zweck, rechnungsnr: d.rechnungsnr ?? x.rechnungsnr,
      }));
      setGelesen(g); setHinweise(g.hinweise); setBestaetigt(false);
      return g;
    } catch (e) {
      if (nr === lauf.current) setError(fehlerText(e));
      return null;
    } finally {
      if (nr === lauf.current) setLiest(null);
    }
  }
  async function dokLesen(id: number, titel = '') {
    setDok({ id, titel });
    const r = await lesen('portal', () => api.get<Rechnung>(`${Z}/rechnungen/${id}`));
    if (r) setDok({ id, titel: r.titel });
  }
  async function dateiNehmen(files: File[], mitBeleg: boolean) {
    const file = files[0];
    if (!file) return;
    setF(LEER); setGelesen(null); setHinweise([]); setError(null);
    let d: Datei;
    try {
      const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      const foto = pdf ? null : await fotoVerkleinern(file, FOTO_PX);
      d = { name: foto?.name ?? file.name, inhalt: foto?.data ?? await dateiLesen(file), pdf, adresse: URL.createObjectURL(file) };
    } catch (e) { setError(fehlerText(e)); return; }
    setDatei(d); setAblegen(mitBeleg && vorgaben.paperless);
    await lesen('portal', () => api.post<Gelesen>(`${Z}/ueberweisung/lesen`, { datei: d.name, inhalt: d.inhalt }));
  }
  const mitKi = () => lesen('ki', () => (dok ? api.post<Rechnung>(`${Z}/rechnungen/${dok.id}/ki`) : api.post<Gelesen>(`${Z}/ueberweisung/lesen`, { datei: datei!.name, inhalt: datei!.inhalt, ki: true })));

  function wechseln(w: Weg) {
    // auf dem Handy gleich die Kamera öffnen, sonst wären es zwei Schritte
    if (w === 'qr' && window.matchMedia?.('(pointer: coarse)').matches) kamera.current?.click();
    if (w === weg) return;
    // „Von Hand“ behält gelesene Angaben, der Beleg gehört aber nicht mehr dazu
    belegWeg(); setWeg(w);
  }
  function belegWeg() { lauf.current++; setLiest(null); setDok(null); setDatei(null); setGelesen(null); setHinweise([]); setBestaetigt(false); }

  const betrag = zahlLesen(f.betrag);
  const iban = normalisieren(f.iban);
  const ibanOk = ibanGueltig(iban);
  const fehlt = {
    empfaenger: !f.empfaenger.trim(), iban: !ibanOk, betrag: betrag === null || !(betrag > 0), zweck: !f.zweck.trim(), bestaetigung: warnungen.length > 0 && !bestaetigt,
  };
  const zustand = (x: boolean) => (versucht && x ? 'Negative' : 'None');

  async function speichern(was: 'lauf' | 'vormerken') {
    setVersucht(true);
    if (Object.values(fehlt).some(Boolean)) { setError(fehlt.bestaetigung && !fehlt.empfaenger && !fehlt.iban && !fehlt.betrag && !fehlt.zweck ? 'Bitte die Auffälligkeiten prüfen und bestätigen.' : 'Bitte die rot markierten Felder ausfüllen.'); return; }
    if (speichert) return;
    setSpeichert(was); setError(null);
    const inhalt = {
      daten: { empfaenger: f.empfaenger.trim(), iban, bic: f.bic || null, betrag: Math.round(betrag! * 100) / 100, zweck: f.zweck.trim(), rechnungsnr: f.rechnungsnr || null },
      bestaetigt: hinweise.map((h) => h.text), ausfuehrung: was === 'lauf' ? ausf : null,
    };
    try {
      const r = dok ? await api.post<Antwort>(`${Z}/rechnungen/${dok.id}/pruefen`, inhalt)
        : await api.post<Antwort>(`${Z}/ueberweisung`, { ...inhalt, ...(datei && ablegen ? { datei: datei.name, inhalt: datei.inhalt } : {}) });
      if (!r.ok) {
        // neue Auffälligkeit durch geänderte Angaben: zeigen und noch einmal bestätigen lassen
        setHinweise([...hinweise.filter((h) => !h.neu && !r.hinweise.some((x) => x.text === h.text)), ...r.hinweise]);
        setBestaetigt(false); setError(r.text);
        return;
      }
      toast(r.text, 8000);
      onGespeichert(r.lauf);
    } catch (e) { setError(fehlerText(e)); } finally { setSpeichert(null); }
  }

  const ziel = (titel: string, mitBeleg: boolean): AblageZiel => ({ titel, annehmen: (files) => dateiNehmen(files, mitBeleg) });
  const beleg = !!datei || !!(dok && dok.id > 0);
  const auswahl = !beleg && !dok && weg !== 'hand';
  const adresse = datei?.adresse ?? blobUrl;
  const feld = (label: string, inhalt: React.ReactNode, klasse = '') => <div className={`zl-ueb__feld ${klasse}`}><Label required showColon>{label}</Label>{inhalt}</div>;
  const kiZeile = vorgaben.ki && beleg && (
    <div className="zl-ueb__ki">
      <Button icon="ai" disabled={!!liest || !!speichert} onClick={() => { void mitKi(); }}>Mit KI neu lesen</Button>
      <Text className="portal-muted portal-small">Nur wenn die Erkennung schlecht ist. Der Beleg geht dafür an die KI, jeder Aufruf kostet etwas.</Text>
    </div>
  );

  return (
    <Dialog open headerText={rechnung !== undefined ? 'Rechnung prüfen und überweisen' : 'Neue Überweisung'} resizable
            style={{ width: beleg || auswahl ? DIALOG_BREITE.XXL : DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste startContent={klein ? undefined : <Text className="portal-muted portal-small">Bezahlt wird erst nach deiner Freigabe bei der Bank.</Text>}
                                endContent={<>
                                  <Button design="Emphasized" icon="journey-depart" loading={speichert === 'lauf'} disabled={!!liest || !!speichert || auswahl} onClick={() => { void speichern('lauf'); }}>Jetzt überweisen</Button>
                                  <Button loading={speichert === 'vormerken'} disabled={!!liest || !!speichert || auswahl} onClick={() => { void speichern('vormerken'); }}>Für Zahlungslauf vormerken</Button>
                                  <Button design="Transparent" onClick={onClose}>Abbrechen</Button>
                                </>} />}>
      <div className="zl-ueb">
        <input ref={kamera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const l = Array.from(e.target.files ?? []); e.target.value = ''; void dateiNehmen(l, false); }} />
        {rechnung === undefined && (
          <div className="zl-ueb__wege" role="group" aria-label="Woher kommen die Angaben?">
            {WEGE.filter((w) => w.id !== 'paperless' || vorgaben.paperless).map((w) => (
              <ToggleButton key={w.id} icon={w.icon} pressed={weg === w.id} disabled={!!speichert} onClick={() => wechseln(w.id)}>{w.text}</ToggleButton>
            ))}
          </div>
        )}
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        {auswahl ? (
          <div className="zl-ueb__auswahl">
            {weg === 'paperless' && <PaperlessSuche waehlenText="Übernehmen" autoFocus waehlen={(t) => dokLesen(t.id, t.titel)} platzhalter="Rechnung in Paperless suchen (Lieferant, Rechnungsnummer …)" />}
            {weg === 'foto' && <AblageFlaeche key="foto" ziel={ziel('Neue Überweisung', true)} accept=".pdf,image/*" multiple={false} scannen groesse="Dialog" titel="Rechnung hier ablegen"
                                             text="PDF, Foto oder Scan hierher ziehen oder klicken. „Scannen“ macht aus mehreren Seiten ein PDF." />}
            {weg === 'qr' && <AblageFlaeche key="qr" ziel={ziel('QR-Code lesen', false)} accept="image/*,.pdf" multiple={false} groesse="Dialog" titel="QR-Code der Rechnung"
                                           text="Foto mit dem QR-Code (GiroCode) aufnehmen oder hierher ziehen. Damit klappt es am zuverlässigsten." />}
          </div>
        ) : (
          <div className={`zl-ueb__teilung${beleg ? '' : ' zl-ueb__teilung--ohne'}`}>
            {beleg && (
              <div className="zl-ueb__beleg">
                {rechnung === undefined && <Link onClick={belegWeg}>Anderen Beleg wählen</Link>}
                {pdfFehler && dok && <MessageStrip design="Negative" hideCloseButton>{pdfFehler}</MessageStrip>}
                {adresse && (datei && !datei.pdf ? <img src={adresse} alt="Foto des Belegs" /> : <PdfAnzeige title="Beleg" src={adresse} style={{ width: '100%', height: klein ? '70vh' : '60vh', border: '1px solid var(--sapList_BorderColor)', boxSizing: 'border-box' }} />)}
                {!adresse && !pdfFehler && <BusyIndicator active />}
                {kiZeile}
              </div>
            )}
            <div className="zl-ueb__form">
              {liest && <div className="zl-ueb__liest" role="status"><BusyIndicator active size="S" /><Text>{liest === 'ki' ? 'Die KI liest den Beleg, das dauert bis zu einer Minute.' : 'Der Beleg wird gelesen.'}</Text></div>}
              {gelesen && !liest && <MessageStrip design="Information" hideCloseButton>{GELESEN[gelesen.quelle]}{beleg ? ' Bitte mit dem Beleg vergleichen.' : ''}</MessageStrip>}
              {!liest && hinweise.map((h) => <MessageStrip key={h.text} design={h.schwere === 'W' ? 'Critical' : 'Information'} hideCloseButton>{h.text}</MessageStrip>)}
              {!liest && warnungen.length > 0 && <CheckBox checked={bestaetigt} valueState={zustand(fehlt.bestaetigung)} text="Ich habe das geprüft und will trotzdem überweisen" wrappingType="Normal" onChange={(e) => setBestaetigt(e.target.checked)} />}
              {feld('Empfänger', <Input accessibleName="Empfänger" value={f.empfaenger} maxlength={70} valueState={zustand(fehlt.empfaenger)} onInput={(e) => setze({ empfaenger: e.target.value })} />)}
              {feld('IBAN', <>
                <Input accessibleName="IBAN" value={f.iban} placeholder="DE00 0000 0000 0000 0000 00" valueState={iban.length >= 15 && !ibanOk ? 'Negative' : zustand(fehlt.iban)}
                       valueStateMessage={<span>Die Prüfziffer stimmt nicht. Bitte Zeichen für Zeichen vergleichen.</span>}
                       onInput={(e) => setze({ iban: e.target.value, bic: '' })} onChange={(e) => setF((x) => ({ ...x, iban: ibanText(e.target.value) }))} />
                {ibanOk && <ObjectStatus state="Positive" showDefaultIcon>Prüfziffer stimmt</ObjectStatus>}
                {(gelesen?.ibans.length ?? 0) > 1 && (
                  <div className="zl-ueb__konten"><Text className="portal-muted portal-small">Weitere Konten auf dem Beleg:</Text>
                    {gelesen!.ibans.filter((x) => x !== iban).map((x) => <Link key={x} onClick={() => setze({ iban: ibanText(x), bic: '' })}>{ibanText(x)}</Link>)}
                  </div>
                )}
              </>)}
              <div className="zl-ueb__paar">
                {feld('Betrag in Euro', <Input accessibleName="Betrag in Euro" className="zl-ueb__betrag" value={f.betrag} placeholder="0,00" valueState={zustand(fehlt.betrag)}
                                              onInput={(e) => setze({ betrag: e.target.value })} onChange={(e) => { const n = zahlLesen(e.target.value); if (n !== null) setF((x) => ({ ...x, betrag: betragText(n) })); }} />)}
                {feld('Ausführung am', <DatePicker accessibleName="Ausführung am" formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={ausf} onChange={(e) => setAusf(e.detail.value)} />)}
              </div>
              {feld('Verwendungszweck', <Input accessibleName="Verwendungszweck" value={f.zweck} maxlength={140} valueState={zustand(fehlt.zweck)} onInput={(e) => setze({ zweck: e.target.value })} />)}
              {datei && vorgaben.paperless && <CheckBox checked={ablegen} wrappingType="Normal" text="Beleg in Paperless ablegen: „Zahlung durch Verein“, Status „Offen“" onChange={(e) => setAblegen(e.target.checked)} />}
              {dok && dok.id > 0 && rechnung === undefined && <Text className="portal-muted portal-small">Das Dokument bekommt in Paperless die Folgeaktion „Zahlung durch Verein“ und den Status „Offen“.</Text>}
              {klein && <Text className="portal-muted portal-small">Bezahlt wird erst nach deiner Freigabe bei der Bank.</Text>}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
