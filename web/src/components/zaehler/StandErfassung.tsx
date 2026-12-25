import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BusyIndicator, Button, DatePicker, Dialog, Icon, Input, Link, MessageStrip, Option, Select, Text, TextArea,
} from '@ui5/webcomponents-react';
import { ApiError, api } from '@core/api';
import { AppPage } from '@core/components/AppPage';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { portalAdresse } from '@core/branding';
import { heute } from '@core/datum';
import { fotoVerkleinern } from '@core/foto';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { alsAppGeoeffnet } from '@core/push';
import { druckFenster } from '@core/dateiAnsicht';
import { fotoAuswerten, istEinspeisung, type BildZeile, type FotoWerte } from '../../../../server/src/zaehlerfoto';
import type { Pruefung, StandArt } from '../../../../server/src/zaehlerstand';

/**
 * Zählerstand erfassen – ein Baustein für alle Zähler-Apps (TC Oberthal → Instandhaltung → Zählerstände und
 * Vermietung → Zähler, 20.12.2026). Als Dialog (Übersicht, Detail) und als Handy-Seite am Zähler (QR-Code, Rundgang mit
 * „Nächster Zähler“). Stand mit deutschem Komma; Foto direkt mit der Kamera (`capture="environment"`), im Browser auf
 * höchstens 1600 px verkleinert und als JPEG-data:-URL gesendet. Während der Eingabe prüft der Server entprellt
 * (`adressen.pruefen`): Verbrauch seit der vorigen Ablesung, Fehler (Speichern gesperrt) und Warnung (Speichern nur nach
 * Bestätigung, dann mit `bestaetigt: true`; der Server antwortet ohne Bestätigung mit 409).
 * Foto zuerst: Der Server liest Zählernummer und Stand aus dem Foto (`adressen.erkennen`, lokal ohne KI-Dienst), die
 * Auswertung gegen die sichtbaren Zähler steht in server/src/zaehlerfoto.ts. Die Werte sind ein Vorschlag zum Prüfen.
 * Server-Seite: server/src/zaehlerstand.ts (Prüfregeln) und server/src/lib/zaehlerstand.ts (Eingabe, Foto).
 */

/** Was die Erfassung von einem Zähler braucht – jede App bildet ihre Zähler darauf ab */
export interface ErfassZaehler {
  id: number;
  /** z. B. „Z0001 · Strom Clubhaus“ oder „Heizstrom Wärmepumpe“ */
  titel: string;
  /** Standort bzw. Wohnung – Untertitel und Reihenfolge des Rundgangs */
  ort?: string | null;
  /** Nummer auf dem Typenschild */
  geraetNr?: string | null;
  /** Einheit der Ablesung (kWh, m³ …) */
  einheit: string;
  /** Einheit des Verbrauchs (nach Umrechnung); leer = wie einheit */
  verbrauchseinheit?: string | null;
  aktiv: boolean;
  letzte: { datum: string; stand: number } | null;
}

/** Ein vorhandener Stand zum Ändern */
export interface ErfassStand { id: number; zaehler_id: number; datum: string; stand: number; art: StandArt; notiz: string | null; hatFoto: boolean }

/** Server-Adressen der App */
export interface ErfassAdressen {
  pruefen: (zaehlerId: number) => string;
  anlegen: (zaehlerId: number) => string;
  aendern: (standId: number) => string;
  foto: (standId: number) => string;
  /** Foto lesen (Zählernummer, Stand) */
  erkennen: string;
}

export interface Gespeichert { id: number; zaehlerId: number; verbrauch: number | null }

/** alle Arten; eine App kann weniger anbieten (Vermietung: nur Ablesung und Schätzung) */
export const STAND_ARTEN_ALLE: { key: StandArt; text: string }[] = [
  { key: 'ABLESUNG', text: 'Ablesung' },
  { key: 'SCHAETZUNG', text: 'Schätzung' },
  { key: 'AUSBAU', text: 'Zählerwechsel: Ausbau (Endstand alt)' },
  { key: 'EINBAU', text: 'Zählerwechsel: Einbau (Anfangsstand neu)' },
];

interface Optionen {
  zaehler: ErfassZaehler[];
  adressen: ErfassAdressen;
  arten?: { key: StandArt; text: string }[];
  zaehlerId?: number;
  /** Vorgabe für das Datum statt heute (z. B. Auszugstag) */
  datum?: string;
  bearbeiten?: ErfassStand;
  onGespeichert: (g: Gespeichert) => void;
}

const dat = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
/** Zählerstand: alle Nachkommastellen zeigen, die erfasst wurden (höchstens 3) */
export const standText = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: 3 });
const zahl = (v: number) => v.toLocaleString('de-DE', { maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 10 ? 1 : 2 });
export const mitEinheit = (v: number | null | undefined, einheit: string) => (v === null || v === undefined ? '–' : `${zahl(v)}${einheit ? ` ${einheit}` : ''}`);
const vEinheit = (z: ErfassZaehler) => z.verbrauchseinheit || z.einheit;

/**
 * Eingabe eines Zählerstands mit deutschem Komma: „12.345,6“ → 12345.6; ohne Komma gilt ein einzelner Punkt als
 * Dezimalzeichen (Ziffernblock am Handy). Leer oder ungültig → null.
 */
export function standLesen(s: string): number | null {
  let t = s.trim().replace(/\s/g, '');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if ((t.match(/\./g) ?? []).length > 1) t = t.replace(/\./g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
const standEingabe = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

export function useStandErfassung({ zaehler, adressen, arten = STAND_ARTEN_ALLE, zaehlerId, datum: datumVorgabe, bearbeiten, onGespeichert }: Optionen) {
  const [zid, setZid] = useState<number>(bearbeiten?.zaehler_id ?? zaehlerId ?? 0);
  const [datum, setDatum] = useState(bearbeiten?.datum ?? datumVorgabe ?? heute());
  const [stand, setStand] = useState(bearbeiten ? standEingabe(bearbeiten.stand) : '');
  const [art, setArt] = useState<StandArt>(bearbeiten?.art ?? 'ABLESUNG');
  const [notiz, setNotiz] = useState(bearbeiten?.notiz ?? '');
  /** undefined = Foto unverändert, null = entfernen, string = neues Foto (data:-URL) */
  const [foto, setFoto] = useState<string | null | undefined>(undefined);
  const [pruefung, setPruefung] = useState<Pruefung | null>(null);
  const [prueft, setPrueft] = useState(false);
  const [frage, setFrage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lauf = useRef(0);
  /** Textstellen des neuen Fotos; `liest` = der Server liest gerade */
  const [fotoText, setFotoText] = useState<BildZeile[] | null>(null);
  const [liest, setLiest] = useState(false);
  const [fotoFehler, setFotoFehler] = useState<string | null>(null);
  const fotoLauf = useRef(0);
  /** aktuelle Eingabe für die Antwort des Servers – was selbst eingetippt ist, überschreibt das Foto nicht */
  const eingabe = useRef({ stand, ausFoto: '' });
  eingabe.current.stand = stand;
  const zidJetzt = useRef(zid);
  zidJetzt.current = zid;

  useEffect(() => { if (!bearbeiten && zaehlerId) setZid(zaehlerId); }, [zaehlerId, bearbeiten]);
  const wert = standLesen(stand);
  const z = zaehler.find((x) => x.id === zid) ?? null;
  const gelesen: FotoWerte | null = fotoText ? fotoAuswerten(fotoText, zaehler, zid || null) : null;

  /** Anzeige zeigt die Einspeisung, der Zähler ist aber keiner für Einspeisung: Stand nicht eintragen */
  const falschesRegister = (w: FotoWerte, id: number) => w.einspeisung && !istEinspeisung(zaehler.find((x) => x.id === id)?.titel);

  /** Vorschlag aus dem Foto übernehmen: den Zähler nur, wenn noch keiner gewählt ist, den Stand nur in ein leeres Feld */
  function uebernehmen(zeilen: BildZeile[], gewaehlt: number) {
    const w = fotoAuswerten(zeilen, zaehler, gewaehlt || null);
    if (!gewaehlt && w.zaehlerId) setZid(w.zaehlerId);
    const fremd = !!gewaehlt && !!w.zaehlerId && w.zaehlerId !== gewaehlt;   // Foto eines anderen Zählers: Stand nicht eintragen
    if (eingabe.current.stand.trim() && eingabe.current.stand !== eingabe.current.ausFoto) return;
    eingabe.current.ausFoto = fremd || falschesRegister(w, gewaehlt || w.zaehlerId || 0) ? '' : standEingabe(w.stand);
    setStand(eingabe.current.ausFoto);
  }
  /** Zähler von Hand wechseln – das Komma im Stand hängt am vorigen Stand des Zählers, deshalb neu auswerten */
  function zaehlerWechseln(id: number) {
    setZid(id);
    if (fotoText && id) uebernehmen(fotoText, id);
  }
  function fotoVergessen() {
    fotoLauf.current++;
    setFotoText(null); setLiest(false); setFotoFehler(null);
  }

  // Live-Prüfung, entprellt (nur bei neuen Ständen – beim Ändern prüft der Server beim Sichern)
  useEffect(() => {
    setPruefung(null);
    if (bearbeiten || !zid || wert === null || !datum) { setPrueft(false); return; }
    const n = ++lauf.current;
    setPrueft(true);
    const t = setTimeout(() => {
      api.post<Pruefung>(adressen.pruefen(zid), { datum, stand: wert, art, notiz: null })
        .then((p) => { if (n === lauf.current) setPruefung(p); })
        .catch((e) => { if (n === lauf.current) setPruefung({ fehler: (e as Error).message, warnung: null, verbrauch: null, tagesverbrauch: null, vorher: null }); })
        .finally(() => { if (n === lauf.current) setPrueft(false); });
    }, 450);
    return () => clearTimeout(t);
  }, [zid, datum, wert, art, bearbeiten]); // eslint-disable-line react-hooks/exhaustive-deps

  function zuruecksetzen(naechster?: number) {
    if (naechster !== undefined) setZid(naechster);
    setDatum(heute()); setStand(''); setArt('ABLESUNG'); setNotiz(''); setFoto(undefined); setPruefung(null); setError(null); setFrage(null);
    eingabe.current.ausFoto = ''; fotoVergessen();
  }

  async function fotoWaehlen(f: File | undefined) {
    if (!f) return;
    setError(null);
    let data: string;
    try { data = (await fotoVerkleinern(f)).data; } catch (e) { setError((e as Error).message); return; }
    setFoto(data);
    fotoVergessen();
    if (bearbeiten) return;   // beim Ändern steht der Stand schon da
    const n = fotoLauf.current;
    setLiest(true);
    try {
      const { zeilen } = await api.post<{ zeilen: BildZeile[] }>(adressen.erkennen, { foto: data });
      if (n !== fotoLauf.current) return;
      setFotoText(zeilen);
      uebernehmen(zeilen, zidJetzt.current);
    } catch (e) {
      if (n === fotoLauf.current) setFotoFehler((e as Error).message);
    } finally { if (n === fotoLauf.current) setLiest(false); }
  }
  function fotoEntfernen() {
    setFoto(bearbeiten?.hatFoto ? null : undefined);
    fotoVergessen();
  }

  async function speichern(bestaetigt = false) {
    setError(null);
    if (!zid) { setError('Bitte einen Zähler wählen.'); return; }
    if (!datum) { setError('Bitte das Datum der Ablesung angeben.'); return; }
    if (wert === null) { setError('Bitte den Zählerstand als Zahl eingeben (Komma als Dezimalzeichen).'); return; }
    if (!bestaetigt && pruefung?.warnung) { setFrage(pruefung.warnung); return; }
    setFrage(null); setBusy(true);
    const body = { datum, stand: wert, art, notiz: notiz.trim() || null, ...(foto !== undefined ? { foto } : {}), ...(bestaetigt ? { bestaetigt: true } : {}) };
    try {
      if (bearbeiten) {
        await api.put(adressen.aendern(bearbeiten.id), body);
        toast('Zählerstand geändert');
        onGespeichert({ id: bearbeiten.id, zaehlerId: zid, verbrauch: null });
      } else {
        const r = await api.post<{ id: number; pruefung: Pruefung }>(adressen.anlegen(zid), body);
        toast('Zählerstand gesichert');
        onGespeichert({ id: r.id, zaehlerId: zid, verbrauch: r.pruefung?.verbrauch ?? null });
      }
    } catch (e) {
      // Warnung ohne Bestätigung: 409 mit Text → Bestätigungsdialog, danach erneut mit bestaetigt: true
      if (e instanceof ApiError && e.status === 409) setFrage(e.message);
      else setError((e as Error).message);
    } finally { setBusy(false); }
  }

  const gesperrt = busy || !zid || wert === null || !!pruefung?.fehler;
  return {
    zid, zaehlerWechseln, datum, setDatum, stand, setStand, art, setArt, notiz, setNotiz, foto, fotoWaehlen, fotoEntfernen, liest, gelesen, nurEinspeisung: !!gelesen && falschesRegister(gelesen, zid), fotoFehler, arten, adressen,
    pruefung, prueft, frage, setFrage, busy, error, setError, speichern, zuruecksetzen, gesperrt, wert, z, zaehler, bearbeiten,
  };
}
export type StandErfassung = ReturnType<typeof useStandErfassung>;

/** Rollbereich der Seite (oder das Dokument) ganz nach oben – scrollIntoView ließe die Meldung unter dem festen Seitenkopf */
function nachOben(el: HTMLElement | null) {
  // auch durch Shadow DOM: der Rollbereich der Seite liegt im UI5-Seitenrahmen (Slot → Elternteil → Host)
  const hoch = (e: Element): Element | null => e.assignedSlot ?? e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null);
  for (let p = el ? hoch(el) : null; p; p = hoch(p)) {
    if (p.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(p).overflowY)) { p.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const nachOrt = (a: ErfassZaehler, b: ErfassZaehler) => (a.ort ?? '').localeCompare(b.ort ?? '', 'de') || a.titel.localeCompare(b.titel, 'de');

/** Was auf dem Foto gelesen wurde – mit Warnung, wenn es zu einem anderen Zähler gehört */
function FotoErgebnis({ s, waehlbar }: { s: StandErfassung; waehlbar: boolean }) {
  const abstand = { marginTop: '0.5rem' };
  if (s.liest) return <div className="portal-row" style={abstand}><BusyIndicator active size="S" /><Text>Zählernummer und Stand werden gelesen …</Text></div>;
  if (s.fotoFehler) return <MessageStrip design="Critical" hideCloseButton style={abstand}>{s.fotoFehler}</MessageStrip>;
  const g = s.gelesen;
  if (!g) return null;
  const anderer = g.zaehlerId && g.zaehlerId !== s.zid ? s.zaehler.find((x) => x.id === g.zaehlerId) ?? null : null;
  const fremd = !anderer && !g.zaehlerId && !!g.nummer && !!s.z?.geraetNr;
  const stand = g.stand === null ? null : `${standText(g.stand)} ${s.z?.einheit ?? ''}`.trim();
  const nichtUebernommen = g.stand !== null && s.wert !== null && s.wert !== g.stand;
  if (anderer) {
    return (
      <MessageStrip design="Critical" hideCloseButton style={abstand}>
        {`Das Foto zeigt die Zählernummer ${g.nummer}. Sie gehört zu „${anderer.titel}“, gewählt ist „${s.z?.titel ?? 'kein Zähler'}“.`}
        {waehlbar && <div style={abstand}><Button onClick={() => s.zaehlerWechseln(anderer.id)}>{`Zu „${anderer.titel}“ wechseln`}</Button></div>}
      </MessageStrip>
    );
  }
  if (s.nurEinspeisung) {
    return (
      <MessageStrip design="Critical" hideCloseButton style={abstand}>
        Die Anzeige zeigt gerade die Einspeisung (Kennzahl 2.8.0), nicht den Bezug. Warte, bis links 1.8.0 steht, und mach dann ein neues Foto.
      </MessageStrip>
    );
  }
  return (
    <>
      {fremd && (
        <MessageStrip design="Critical" hideCloseButton style={abstand}>
          {`Auf dem Foto steht die Zählernummer ${g.nummer}, hinterlegt ist ${s.z!.geraetNr}. Bitte prüfe, ob es der richtige Zähler ist.`}
        </MessageStrip>
      )}
      <MessageStrip design={g.stand !== null && g.standSicher ? 'Information' : 'Critical'} hideCloseButton style={abstand}>
        {g.nummer && !fremd && `Zählernummer ${g.nummer}${!g.zaehlerId && s.z ? ' (bei diesem Zähler noch nicht hinterlegt)' : ''}. `}
        {stand === null ? 'Den Stand konnte das Portal nicht lesen. Bitte tippe ihn ein oder mach ein neues Foto.'
          : g.standSicher ? `Gelesener Stand: ${stand}. Bitte vergleiche ihn mit dem Zählwerk.`
            : `Gelesener Stand: ${stand}, aber unsicher. Bitte prüfe jede Ziffer.`}
        {nichtUebernommen && ' Deine Eingabe bleibt stehen.'}
      </MessageStrip>
    </>
  );
}

/** Die Eingabefelder (ohne Knöpfe) – Zähler wählbar, wenn kein fester Zähler vorgegeben ist */
export function StandFelder({ s, zaehlerWaehlbar = true, reihenfolge }: { s: StandErfassung; zaehlerWaehlbar?: boolean; reihenfolge?: (a: ErfassZaehler, b: ErfassZaehler) => number }) {
  const datei = useRef<HTMLInputElement>(null);
  // Handy: Zahlentastatur mit Komma statt voller Tastatur. UI5 kennt kein inputmode; type="Number" nähme kein Komma an.
  const standFeld = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = standFeld.current;
    const setzen = () => el?.shadowRoot?.querySelector('input')?.setAttribute('inputmode', 'decimal');
    setzen();
    const t = setTimeout(setzen, 300); // falls das innere Feld erst nach dem ersten Zeichnen entsteht
    return () => clearTimeout(t);
  }, []);
  const z = s.z;
  const einheit = z?.einheit ?? '';
  const ve = z ? vEinheit(z) : '';
  const vorher = s.pruefung?.vorher ?? (s.bearbeiten ? null : z?.letzte ?? null);
  const auswahl = s.zaehler.filter((x) => x.aktiv || x.id === s.zid).sort(reihenfolge ?? nachOrt);
  const fotoAnzeige = s.foto ? s.foto : s.foto === undefined && s.bearbeiten?.hatFoto ? s.adressen.foto(s.bearbeiten.id) : null;
  const p = s.pruefung;
  // Neue Ablesung: Foto zuerst, daraus kommen Zähler und Stand; beim Ändern steht es wie bisher am Ende
  const fotoFeld = (
    <FieldBox label="Foto vom Zählwerk">
      <input ref={datei} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
             onChange={(e) => { s.fotoWaehlen(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="portal-row">
        {fotoAnzeige && <img src={fotoAnzeige} alt="Foto vom Zählwerk" style={{ width: '6rem', height: '6rem', objectFit: 'cover', borderRadius: '0.5rem' }} />}
        <Button icon="camera" onClick={() => datei.current?.click()}>{fotoAnzeige ? 'Anderes Foto' : 'Foto aufnehmen / wählen'}</Button>
        {fotoAnzeige && <Button design="Transparent" icon="delete" onClick={s.fotoEntfernen}>Foto entfernen</Button>}
      </div>
      <Text className="portal-muted portal-small">{s.bearbeiten ? 'Optional – hilft bei Rückfragen. Das Foto wird vor dem Hochladen verkleinert.'
        : 'Optional – das Portal liest Zählernummer und Stand aus dem Foto. Am besten gerade von vorn, ohne Blitz, das Zählwerk groß im Bild.'}</Text>
      {!s.bearbeiten && <FotoErgebnis s={s} waehlbar={zaehlerWaehlbar} />}
    </FieldBox>
  );
  return (
    <FormGrid columns={1}>
      {s.error && <MessageStrip design="Negative" onClose={() => s.setError(null)}>{s.error}</MessageStrip>}
      {!s.bearbeiten && fotoFeld}
      {zaehlerWaehlbar && !s.bearbeiten ? (
        <FieldBox label="Zähler" required>
          <Select style={{ width: '100%' }} onChange={(e) => s.zaehlerWechseln(Number((e.detail.selectedOption as HTMLElement).dataset.id))}>
            <Option data-id="0" selected={!s.zid}>Bitte wählen …</Option>
            {auswahl.map((x) => (
              <Option key={x.id} data-id={x.id} selected={x.id === s.zid}>{`${x.titel}${x.ort ? ` (${x.ort})` : ''}`}</Option>
            ))}
          </Select>
        </FieldBox>
      ) : z && (
        <FieldBox label="Zähler"><Text>{`${z.titel}${z.ort ? ` (${z.ort})` : ''}`}</Text></FieldBox>
      )}
      {z && (
        <Text className="portal-muted">
          {vorher ? `Voriger Stand: ${standText(vorher.stand)} ${einheit} am ${dat(vorher.datum)}` : 'Noch keine Ablesung – dies wird der Anfangsstand.'}
          {z.geraetNr ? ` · Gerät Nr. ${z.geraetNr}` : ''}
        </Text>
      )}
      <FieldBox label="Datum" required>
        <DatePicker style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={s.datum} maxDate={heute()}
                    onChange={(e) => s.setDatum(e.detail.value)} />
      </FieldBox>
      <FieldBox label={`Zählerstand${einheit ? ` (${einheit})` : ''}`} required>
        <Input ref={standFeld as never} style={{ width: '100%' }} value={s.stand} placeholder="z. B. 12345,6" data-kein-autofill
               valueState={s.stand.trim() && s.wert === null ? 'Negative' : 'None'}
               onInput={(e) => s.setStand(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter' && !s.gesperrt) s.speichern(); }}>
          {s.stand.trim() && s.wert === null && <div slot="valueStateMessage">Bitte nur Ziffern und ein Komma eingeben.</div>}
        </Input>
      </FieldBox>
      {s.arten.length > 1 && (
        <FieldBox label="Art">
          <Select style={{ width: '100%' }} onChange={(e) => s.setArt((e.detail.selectedOption as HTMLElement).dataset.k as StandArt)}>
            {s.arten.map((a) => <Option key={a.key} data-k={a.key} selected={a.key === s.art}>{a.text}</Option>)}
          </Select>
        </FieldBox>
      )}
      {s.prueft && <Text className="portal-muted portal-small">Wird geprüft …</Text>}
      {p?.fehler && <MessageStrip design="Negative" hideCloseButton>{p.fehler}</MessageStrip>}
      {!p?.fehler && p?.warnung && <MessageStrip design="Critical" hideCloseButton>{p.warnung} Beim Sichern wird eine Bestätigung verlangt.</MessageStrip>}
      {!p?.fehler && p && p.verbrauch !== null && (
        <MessageStrip design={p.warnung ? 'Critical' : 'Information'} hideCloseButton>
          {`Verbrauch seit ${p.vorher ? dat(p.vorher.datum) : 'der vorigen Ablesung'}: ${mitEinheit(p.verbrauch, ve)}`}
          {p.tagesverbrauch !== null ? ` (Ø ${mitEinheit(p.tagesverbrauch, ve)} je Tag)` : ''}
        </MessageStrip>
      )}
      <FieldBox label="Notiz">
        <TextArea rows={2} maxlength={500} value={s.notiz} placeholder="optional, z. B. Jahresablesung, Mieterwechsel" onInput={(e) => s.setNotiz(e.target.value)} />
      </FieldBox>
      {s.bearbeiten && fotoFeld}
    </FormGrid>
  );
}

/** Bestätigung bei einer Warnung des Servers (z. B. ungewöhnlich hoher Verbrauch) */
export function WarnungBestaetigen({ s }: { s: StandErfassung }) {
  return (
    <ConfirmDialog open={!!s.frage} title="Zählerstand prüfen" confirmText="Trotzdem sichern"
                   text={`${s.frage ?? ''}\n\nIst der Stand richtig abgelesen? Dann trotzdem sichern.`}
                   onConfirm={() => s.speichern(true)} onCancel={() => s.setFrage(null)} />
  );
}

/** Dialog „Zählerstand erfassen“ bzw. „Zählerstand ändern“ */
export function StandErfassenDialog({ onClose, ...o }: Optionen & { onClose: () => void }) {
  const s = useStandErfassung(o);
  return (
    <>
      <Dialog open headerText={o.bearbeiten ? 'Zählerstand ändern' : 'Zählerstand erfassen'} onClose={onClose} style={{ width: DIALOG_BREITE.S }}
              footer={<FussLeiste endContent={<>
                <Button design="Emphasized" icon="save" disabled={s.gesperrt} loading={s.busy} onClick={() => s.speichern()}>Sichern</Button>
                <Button onClick={onClose}>Abbrechen</Button>
              </>} />}>
        <StandFelder s={s} zaehlerWaehlbar={!o.zaehlerId} />
      </Dialog>
      <WarnungBestaetigen s={s} />
    </>
  );
}

/**
 * Handy-Seite am Zähler (QR-Code „…/erfassen?zaehler=<id>“): Zähler vorbelegt, Stand eintippen, Foto, Sichern. Danach
 * Erfolgsmeldung und „Nächster Zähler“ in der Reihenfolge des Rundgangs (`reihenfolge`, sonst Ort und Titel).
 */
export function ZaehlerRundgang({ titelSeite, zaehler, laden, error, adressen, arten, reihenfolge, aktionen, kopf }: {
  titelSeite?: string; zaehler: ErfassZaehler[] | null; laden: () => void; error?: string | null; adressen: ErfassAdressen;
  arten?: { key: StandArt; text: string }[]; reihenfolge?: (a: ErfassZaehler, b: ErfassZaehler) => number;
  /** Knöpfe oben rechts, z. B. „Alle Zähler“ */
  aktionen?: ReactNode;
  /** Inhalt über dem Formular, z. B. Hinweis zum Haus */
  kopf?: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const zaehlerId = Number(params.get('zaehler')) || undefined;
  const [erfolg, setErfolg] = useState<{ text: string; zaehlerId: number } | null>(null);
  const zeilen = zaehler ?? [];
  const folge = zeilen.filter((z) => z.aktiv).sort(reihenfolge ?? nachOrt);

  const s = useStandErfassung({
    zaehler: zeilen, zaehlerId, adressen, arten,
    onGespeichert: (g: Gespeichert) => {
      const z = zeilen.find((x) => x.id === g.zaehlerId);
      setErfolg({
        zaehlerId: g.zaehlerId,
        text: `Zählerstand für ${z ? z.titel : 'den Zähler'} gesichert.${g.verbrauch !== null && z ? ` Verbrauch seit der vorigen Ablesung: ${mitEinheit(g.verbrauch, vEinheit(z))}.` : ''}`,
      });
      s.zuruecksetzen();
      laden();
      // Meldung und „Weiter“ oben zeigen – am Handy steht der Knopf „Sichern“ unten
      setTimeout(() => nachOben(oben.current), 50);
    },
  });
  const oben = useRef<HTMLDivElement>(null);

  const naechsterNach = (ab: number) => folge[(folge.findIndex((z) => z.id === ab) + 1) % Math.max(1, folge.length)];
  function naechster() {
    const n = naechsterNach(erfolg?.zaehlerId ?? s.zid);
    setErfolg(null);
    if (!n) return;
    s.zuruecksetzen(n.id);
    const p = new URLSearchParams(params); p.set('zaehler', String(n.id));
    setParams(p, { replace: true });
  }

  const z = s.z;
  return (
    <AppPage title={titelSeite ?? 'Zählerstand erfassen'} subtitle={z ? `${z.titel}${z.ort ? ` · ${z.ort}` : ''}` : 'Zähler wählen und Stand eintragen'} actions={aktionen}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {kopf}
      <div ref={oben} />
      {erfolg && (
        <MessageStrip design="Positive" onClose={() => setErfolg(null)} style={{ marginBottom: '0.5rem' }}>
          {erfolg.text}
          {folge.length > 1 && <div style={{ marginTop: '0.5rem' }}>
            <Button design="Emphasized" icon="navigation-right-arrow" onClick={naechster}>{`Weiter: ${naechsterNach(erfolg.zaehlerId)?.titel ?? 'nächster Zähler'}`}</Button>
          </div>}
        </MessageStrip>
      )}
      {!zaehler ? (!error && <BusyIndicator active style={{ display: 'block', padding: '2rem 0' }} />) : (
        <Section>
          <div style={{ maxWidth: '34rem' }}>
            {zaehlerId && !zeilen.some((x) => x.id === zaehlerId) && (
              <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>Der Zähler aus dem QR-Code ist nicht (mehr) vorhanden – bitte unten wählen.</MessageStrip>
            )}
            <StandFelder s={s} reihenfolge={reihenfolge} />
            <div className="portal-row" style={{ marginTop: '1rem' }}>
              <Button design="Emphasized" icon="save" disabled={s.gesperrt} loading={s.busy} onClick={() => s.speichern()}>Zählerstand sichern</Button>
              {folge.length > 1 && <Button icon="navigation-right-arrow" onClick={naechster}>Nächster Zähler</Button>}
            </div>
          </div>
        </Section>
      )}
      <WarnungBestaetigen s={s} />
    </AppPage>
  );
}

/** Zählernummer mit Kamera-Knopf für die Stammdaten eines Zählers: liest die Nummer vom Foto des Typenschilds */
export function NummerFeld({ label, value, onChange, erkennen, placeholder }: {
  label: string; value: string; onChange: (v: string) => void;
  /** Adresse wie ErfassAdressen.erkennen */
  erkennen: string; placeholder?: string;
}) {
  const datei = useRef<HTMLInputElement>(null);
  const [liest, setLiest] = useState(false);
  const [hinweis, setHinweis] = useState<string | null>(null);
  async function lesen(f: File | undefined) {
    if (!f) return;
    setHinweis(null); setLiest(true);
    try {
      const { zeilen } = await api.post<{ zeilen: BildZeile[] }>(erkennen, { foto: (await fotoVerkleinern(f)).data });
      const { nummer } = fotoAuswerten(zeilen, []);
      if (nummer) onChange(nummer);
      setHinweis(nummer ? 'Vom Foto gelesen. Bitte mit dem Typenschild vergleichen.' : 'Auf dem Foto war keine Zählernummer zu lesen.');
    } catch (e) { setHinweis((e as Error).message); } finally { setLiest(false); }
  }
  return (
    <FieldBox label={label}>
      <input ref={datei} type="file" accept="image/*" capture="environment" style={{ display: 'none' }}
             onChange={(e) => { void lesen(e.target.files?.[0]); e.target.value = ''; }} />
      <div style={{ display: 'flex', gap: '0.25rem' }}>
        <Input style={{ flex: 1, minWidth: 0 }} value={value} placeholder={placeholder} data-kein-autofill onInput={(e) => onChange(e.target.value)} />
        <Button icon="camera" design="Transparent" tooltip="Nummer vom Foto lesen" accessibleName="Nummer vom Foto lesen" loading={liest} onClick={() => datei.current?.click()} />
      </div>
      {hinweis && <Text className="portal-muted portal-small">{hinweis}</Text>}
    </FieldBox>
  );
}

/** QR-Code zum Ausdrucken: führt am Zähler direkt zur Erfassung mit vorbelegtem Zähler */
export function QrDialog({ qrUrl, pfad, titel, untertitel, onClose }: {
  /** Adresse des QR-Bilds (SVG vom Server) */
  qrUrl: string;
  /** Seite im Portal, die der QR-Code öffnet (z. B. /tco/zaehler/erfassen?zaehler=3) */
  pfad: string;
  titel: string; untertitel?: string | null; onClose: () => void;
}) {
  const link = `${portalAdresse()}${pfad}`;
  function drucken() {
    const w = druckFenster('width=480,height=640');
    if (!w) { toast('Bitte Pop-ups für das Portal erlauben, um den QR-Code zu drucken.'); return; }
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>QR-Code ${esc(titel)}</title>
      <style>body{font-family:Arial,Helvetica,sans-serif;text-align:center;margin:2rem}img{width:6cm;height:6cm}h1{font-size:16pt;margin:.5rem 0 0}p{margin:.25rem 0;font-size:11pt}</style>
      </head><body><img src="${esc(new URL(qrUrl, window.location.origin).href)}" alt="QR-Code">
      <h1>${esc(titel)}</h1>${untertitel ? `<p>${esc(untertitel)}</p>` : ''}<p>Zählerstand erfassen: QR-Code scannen</p></body></html>`);
    w.document.close();
    // Drucken, sobald das Bild da ist – von hier aus angestoßen (ein Skript im Dokument selbst ließe die Content-Security-Policy nicht zu)
    const bild = w.document.querySelector('img');
    const druck = () => setTimeout(() => w.print(), 200);
    if (bild?.complete) druck(); else bild?.addEventListener('load', druck);
  }
  return (
    <Dialog open headerText={`QR-Code ${titel}`} onClose={onClose} style={{ width: DIALOG_BREITE.S }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="print" onClick={drucken}>Drucken</Button>
              <Button onClick={onClose}>Schließen</Button>
            </>} />}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', textAlign: 'center' }}>
        <img src={qrUrl} alt={`QR-Code für ${titel}`} style={{ width: '10rem', height: '10rem', background: '#fff', padding: '0.5rem', borderRadius: '0.5rem' }} />
        <Text><Icon name="hint" style={{ verticalAlign: 'middle', marginRight: '0.25rem' }} />QR-Code am Zähler anbringen: Wer ihn scannt, landet nach der Anmeldung direkt bei der Erfassung dieses Zählers.</Text>
        <Link href={link} target={alsAppGeoeffnet() ? undefined : '_blank'} wrappingType="Normal">{link}</Link>
      </div>
    </Dialog>
  );
}
