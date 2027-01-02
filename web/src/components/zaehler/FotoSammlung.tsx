import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BusyIndicator, Button, CheckBox, DatePicker, Dialog, Input, MessageStrip, ObjectStatus, Option, OptionGroup, Select, Text } from '@ui5/webcomponents-react';
import { AblageFlaeche, type AblageZiel } from '@core/ablage';
import { ApiError, api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox } from '@core/components/FormFields';
import { Section } from '@core/components/Section';
import { useLoad } from '@core/components/useLoad';
import { heute } from '@core/datum';
import { aufnahmeDatum, fotoVerkleinern } from '@core/foto';
import { DIALOG_BREITE } from '@core/geraet';
import { benutzerId } from '@core/session';
import { toast } from '@core/toast';
import type { BildZeile } from '../../../../server/src/zaehlerfoto';
import type { Pruefung } from '../../../../server/src/zaehlerstand';
import { beurteilen, uebernehmen, zaehlerWaehlen, type FotoZeile, type SammelZaehler, type Urteil } from './sammelRegeln';
import { mitEinheit, standLesen, standText } from './StandErfassung';

/**
 * Mehrere Zählerfotos auf einmal (25.12.2026, Torsten): Fotos ablegen, das Portal liest sie nacheinander, ordnet jedes über die
 * Zählernummer einem Zähler zu und zeigt alles als Liste. Gesichert wird erst nach dem Prüfen, in zeitlicher Reihenfolge.
 * Baustein für jede Zähler-App; Erkennung und Prüfregeln sind dieselben wie bei StandErfassung.tsx, die Regeln der Liste stehen
 * in sammelRegeln.ts.
 */
export interface SammelAdressen {
  erkennen: string;
  pruefen: (z: SammelZaehler) => string;
  anlegen: (z: SammelZaehler) => string;
  /** gelesene Nummer beim Zähler hinterlegen; fehlt sie, darf der Benutzer keine Zähler pflegen */
  nummer?: (z: SammelZaehler) => string;
}

/**
 * Die Liste überlebt einen Seitenwechsel (z. B. zu „Zähler“, um einen fehlenden anzulegen), nicht aber das Neuladen oder den
 * Wechsel des Benutzers. Die Fotos liegen bis zum Sichern nur im Browser.
 */
interface Speicher { zeilen: FotoZeile[]; liest: boolean; hoerer: Set<() => void> }
const speicher = new Map<string, Speicher>();
function speicherFuer(app: string): Speicher {
  const k = `${app}|${benutzerId() ?? ''}`;
  return speicher.get(k) ?? speicher.set(k, { zeilen: [], liest: false, hoerer: new Set() }).get(k)!;
}
function setzen(s: Speicher, f: (z: FotoZeile[]) => FotoZeile[]) { s.zeilen = f(s.zeilen); s.hoerer.forEach((h) => h()); }
const aendern = (s: Speicher, id: number, f: Partial<FotoZeile>) => setzen(s, (zs) => zs.map((z) => (z.id === id ? { ...z, ...f } : z)));
let nr = 0;

const pause = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** Fotos nacheinander lesen – der Server hat nur einen Thread dafür */
async function lesen(s: Speicher, adresse: string) {
  if (s.liest) return;
  s.liest = true;
  try {
    for (let z; (z = s.zeilen.find((x) => x.phase === 'wartet'));) {
      const { id, data } = z;
      aendern(s, id, { phase: 'liest' });
      for (let versuch = 1; ; versuch++) {
        try {
          const { zeilen } = await api.post<{ zeilen: BildZeile[] }>(adresse, { foto: data });
          aendern(s, id, { phase: 'gelesen', text: zeilen });
        } catch (e) {
          if (e instanceof ApiError && e.status === 429 && versuch < 6) { await pause(4000); continue; }   // andere lesen gerade auch
          aendern(s, id, { phase: 'gelesen', lesefehler: (e as Error).message });
        }
        break;
      }
    }
  } finally { s.liest = false; }
}

const HOECHSTENS = 40;
const STATUS = { liest: ['None', 'wird geprüft'], offen: ['Critical', 'Angabe fehlt'], fehler: ['Negative', 'so nicht möglich'], pruefen: ['Critical', 'bitte prüfen'], bereit: ['Positive', 'bereit'] } as const satisfies Record<Urteil['art'], readonly [string, string]>;

export function FotoSammlung({ app, laden, adressen, onGesichert }: {
  /** Schlüssel der App – mehrere Seiten derselben App teilen sich die Liste */
  app: string; laden: () => Promise<SammelZaehler[]>; adressen: SammelAdressen; onGesichert: () => void;
}) {
  const s = speicherFuer(app);
  const zeilen = useSyncExternalStore((h) => { s.hoerer.add(h); return () => { s.hoerer.delete(h); }; }, () => s.zeilen);
  const zs = useLoad(laden, []);
  const zaehler = zs.data;
  const [sichert, setSichert] = useState(false);
  const [gross, setGross] = useState<FotoZeile | null>(null);
  const [ergebnis, setErgebnis] = useState<string | null>(null);

  // gelesene Fotos zuordnen, sobald auch die Zähler geladen sind
  useEffect(() => {
    if (!zaehler || !zeilen.some((z) => z.phase === 'gelesen' && !z.uebernommen)) return;
    setzen(s, (alle) => alle.map((z) => (z.phase === 'gelesen' && !z.uebernommen ? uebernehmen(z, zaehler) : z)));
  }, [zeilen, zaehler, s]);
  const offen = zeilen.length > 0;
  useEffect(() => {
    if (!offen) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, [offen]);

  const ziel: AblageZiel = {
    titel: 'Zählerfotos',
    annehmen: async (files) => {
      setErgebnis(null);
      const fehler: string[] = [];
      const platz = HOECHSTENS - s.zeilen.length;
      if (files.length > platz) fehler.push(`Höchstens ${HOECHSTENS} Fotos auf einmal, ${files.length - Math.max(0, platz)} übergangen.`);
      for (const f of files.slice(0, Math.max(0, platz))) {
        try {
          const tag = aufnahmeDatum(await f.slice(0, 256 * 1024).arrayBuffer());
          const datumAusFoto = !!tag && tag <= heute();
          const { data } = await fotoVerkleinern(f);
          setzen(s, (alle) => [...alle, { id: ++nr, name: f.name, data, phase: 'wartet', text: null, lesefehler: null, uebernommen: false, zaehlerId: 0,
            datum: datumAusFoto ? tag! : heute(), datumAusFoto, stand: '', selbst: false, geprueft: false, nummerMerken: true, pruefung: null, meldung: null }]);
          void lesen(s, adressen.erkennen);
        } catch (e) { fehler.push((e as Error).message); }
      }
      if (fehler.length) throw new Error(fehler.join(' '));
    },
  };

  const urteile = new Map(zeilen.map((z) => [z.id, beurteilen(z, standLesen(z.stand), zaehler ?? [], zeilen)]));
  const bereit = zeilen.filter((z) => urteile.get(z.id)!.art === 'bereit').sort((a, b) => a.datum.localeCompare(b.datum));
  const lesend = zeilen.filter((z) => z.phase !== 'gelesen').length;
  const ohneDatum = zeilen.filter((z) => !z.datumAusFoto);

  async function sichern() {
    setSichert(true); setErgebnis(null);
    let n = 0;
    // älteste zuerst, damit jeder Stand gegen den vorigen geprüft wird
    for (const z of bereit) {
      const x = zaehler!.find((q) => q.id === z.zaehlerId)!;
      const nummer = urteile.get(z.id)!.neueNummer;
      try {
        await api.post(adressen.anlegen(x), { datum: z.datum, stand: standLesen(z.stand), art: 'ABLESUNG', notiz: null, foto: z.data, ...(z.geprueft ? { bestaetigt: true } : {}) });
        n++;
        setzen(s, (alle) => alle.filter((q) => q.id !== z.id));
        if (nummer && z.nummerMerken && adressen.nummer) await api.post(adressen.nummer(x), { nummer }).catch((e) => toast(`Zählernummer nicht hinterlegt: ${(e as Error).message}`, 6000));
      } catch (e) {
        // Warnung, die erst durch ein anderes Foto dieser Runde entsteht: nachfragen wie sonst auch
        if (e instanceof ApiError && e.status === 409) aendern(s, z.id, { geprueft: false, pruefung: { fehler: null, warnung: e.message, verbrauch: null, tagesverbrauch: null, vorher: null } });
        else aendern(s, z.id, { meldung: (e as Error).message });
      }
    }
    setSichert(false);
    if (n) { setzen(s, (alle) => alle.map((q) => ({ ...q, pruefung: null }))); setErgebnis(`${n} ${n === 1 ? 'Zählerstand' : 'Zählerstände'} gesichert.`); await zs.reload(); onGesichert(); }
  }

  if (zs.error) return <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{zs.error}</MessageStrip>;
  return (
    <Section title="Zählerfotos" count={zeilen.length || undefined}
      status={lesend > 0 ? <ObjectStatus state="Information">{`${lesend} ${lesend === 1 ? 'Foto wird' : 'Fotos werden'} noch gelesen`}</ObjectStatus> : undefined}>
      <AblageFlaeche ziel={ziel} kompakt accept="image/*" text="Zählerfotos hierher ziehen oder klicken, auch mehrere auf einmal" />
      {ergebnis && <MessageStrip design="Positive" style={{ marginTop: '0.75rem' }} onClose={() => setErgebnis(null)}>{ergebnis}</MessageStrip>}
      {ohneDatum.length > 0 && (
        <div style={{ marginTop: '0.75rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'end' }}>
          <FieldBox label="Datum für Fotos ohne Aufnahmedatum">
            <DatePicker formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" maxDate={heute()} value={ohneDatum.every((z) => z.datum === ohneDatum[0].datum) ? ohneDatum[0].datum : ''}
              onChange={(e) => { const datum = e.detail.value; if (datum && zaehler) setzen(s, (alle) => alle.map((z) => (z.datumAusFoto ? z : z.uebernommen ? uebernehmen({ ...z, datum }, zaehler) : { ...z, datum }))); }} />
          </FieldBox>
        </div>
      )}
      {offen && <ul style={{ listStyle: 'none', margin: '0.75rem 0 0', padding: 0 }}>
        {zeilen.map((z) => <Zeile key={z.id} s={s} z={z} zaehler={zaehler ?? []} urteil={urteile.get(z.id)!} adressen={adressen} gesperrt={sichert} onGross={() => setGross(z)} />)}
      </ul>}
      {offen && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center', paddingTop: '0.75rem', borderTop: '1px solid var(--sapList_BorderColor)' }}>
          <Button design="Emphasized" icon="save" loading={sichert} disabled={sichert || !bereit.length} onClick={sichern}>{bereit.length === 1 ? '1 Stand sichern' : `${bereit.length} Stände sichern`}</Button>
          <Text className="portal-muted">{bereit.length < zeilen.length ? 'Was noch offen ist, bleibt in der Liste.' : 'Noch nicht gesichert. Vergleiche die Stände mit den Fotos.'}</Text>
        </div>
      )}
      {gross && (
        <Dialog open headerText={gross.name} style={{ width: DIALOG_BREITE.M }} onClose={() => setGross(null)} footer={<FussLeiste endContent={<Button onClick={() => setGross(null)}>Schließen</Button>} />}>
          <img src={gross.data} alt="Zählerfoto" style={{ width: '100%', display: 'block' }} />
        </Dialog>
      )}
    </Section>
  );
}

const tagText = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

function Zeile({ s, z, zaehler, urteil, adressen, gesperrt, onGross }: {
  s: Speicher; z: FotoZeile; zaehler: SammelZaehler[]; urteil: Urteil; adressen: SammelAdressen; gesperrt: boolean; onGross: () => void;
}) {
  const x = zaehler.find((q) => q.id === z.zaehlerId);
  const wert = standLesen(z.stand);
  // dieselbe Prüfung wie beim einzelnen Erfassen, entprellt; jede Änderung der Zeile leert `pruefung` und stößt sie neu an
  const ungeprueft = !z.pruefung;
  useEffect(() => {
    if (!ungeprueft || !x || wert === null || !z.datum || !z.uebernommen) return;
    let weg = false;
    const t = setTimeout(() => {
      api.post<Pruefung>(adressen.pruefen(x), { datum: z.datum, stand: wert, art: 'ABLESUNG', notiz: null })
        .catch((e): Pruefung => ({ fehler: (e as Error).message, warnung: null, verbrauch: null, tagesverbrauch: null, vorher: null }))
        .then((pruefung) => { if (!weg) aendern(s, z.id, { pruefung }); });
    }, 400);
    return () => { clearTimeout(t); weg = true; };
  }, [ungeprueft, x?.id, wert, z.datum, z.uebernommen, z.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Handy: Zahlentastatur mit Komma (UI5 kennt kein inputmode)
  const feld = useRef<HTMLElement>(null);
  const fertig = z.phase === 'gelesen' && z.uebernommen;
  useEffect(() => {
    if (!fertig) return;
    const t = setTimeout(() => feld.current?.shadowRoot?.querySelector('input')?.setAttribute('inputmode', 'decimal'), 300);
    return () => clearTimeout(t);
  }, [fertig]);

  const gruppen = [...new Set(zaehler.map((q) => q.gruppe ?? ''))];
  const option = (q: SammelZaehler) => <Option key={q.id} data-id={q.id} selected={q.id === z.zaehlerId}>{`${q.titel}${q.ort ? ` (${q.ort})` : ''}`}</Option>;
  const waehlbar = zaehler.filter((q) => q.aktiv || q.id === z.zaehlerId);
  const p = z.pruefung;
  const vorher = x?.staende.findLast((q) => q.datum < z.datum);
  const [farbe, text] = STATUS[urteil.art];
  return (
    <li style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem 1rem', alignItems: 'flex-start', padding: '0.75rem 0', borderTop: '1px solid var(--sapList_BorderColor)' }}>
      <button type="button" onClick={onGross} aria-label={`Foto ${z.name} groß anzeigen`} title="Foto groß anzeigen" style={{ padding: 0, border: 0, background: 'none', cursor: 'zoom-in' }}>
        <img src={z.data} alt="" style={{ width: '7rem', height: '7rem', objectFit: 'cover', borderRadius: '0.5rem', display: 'block' }} />
      </button>
      {!fertig ? <div className="portal-row" style={{ flex: '1 1 14rem' }}><BusyIndicator active size="S" /><Text>{z.phase === 'wartet' ? 'Wartet …' : 'Zählernummer und Stand werden gelesen …'}</Text></div> : (
        <div style={{ flex: '1 1 16rem', minWidth: 0 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 0.75rem', alignItems: 'end' }}>
            <div style={{ flex: '2 1 15rem', minWidth: 0 }}><FieldBox label="Zähler" required>
              <Select accessibleName="Zähler" style={{ width: '100%' }} disabled={gesperrt} valueState={x ? 'None' : 'Critical'}
                onChange={(e) => setzen(s, (alle) => zaehlerWaehlen(alle, z.id, Number((e.detail.selectedOption as HTMLElement).dataset.id), zaehler))}>
                <Option data-id="0" selected={!z.zaehlerId}>Bitte wählen …</Option>
                {gruppen.length > 1 ? gruppen.map((g) => <OptionGroup key={g} headerText={g}>{waehlbar.filter((q) => (q.gruppe ?? '') === g).map(option)}</OptionGroup>) : waehlbar.map(option)}
              </Select>
            </FieldBox></div>
            <div style={{ flex: '1 1 9rem' }}><FieldBox label="Datum" required>
              <DatePicker accessibleName="Datum" style={{ width: '100%' }} formatPattern="dd.MM.yyyy" valueFormat="yyyy-MM-dd" value={z.datum} maxDate={heute()} disabled={gesperrt}
                onChange={(e) => { const datum = e.detail.value; setzen(s, (alle) => alle.map((q) => (q.id === z.id ? uebernehmen({ ...q, datum }, zaehler) : q))); }} />
            </FieldBox></div>
            <div style={{ flex: '1 1 9rem' }}><FieldBox label={`Stand${x ? ` (${x.einheit})` : ''}`} required>
              <Input ref={feld as never} accessibleName="Stand" style={{ width: '100%' }} value={z.stand} disabled={gesperrt} data-kein-autofill valueState={wert === null ? 'Critical' : 'None'}
                onInput={(e) => aendern(s, z.id, { stand: e.target.value, selbst: true, geprueft: false, pruefung: null, meldung: null })} />
            </FieldBox></div>
          </div>
          <div style={{ marginTop: '0.5rem' }}>
            <ObjectStatus state={farbe} showDefaultIcon={farbe !== 'None'}>{text}</ObjectStatus>
            {urteil.hinweise.map((h) => <div key={h}>{h}</div>)}
            <div className="portal-muted" style={{ fontSize: '0.8rem' }}>
              {[x && gruppen.length > 1 && x.gruppe, vorher && x ? `voriger Stand ${standText(vorher.stand)} ${x.einheit} am ${tagText(vorher.datum)}` : x && 'noch kein früherer Stand', p && !p.fehler && p.verbrauch !== null && x && `Verbrauch seitdem ${mitEinheit(p.verbrauch, x.verbrauchseinheit || x.einheit)}`].filter(Boolean).join(' · ')}
            </div>
            {(urteil.art === 'pruefen' || (urteil.art === 'bereit' && z.geprueft)) && <CheckBox text="Stimmt so" checked={z.geprueft} disabled={gesperrt} onChange={(e) => aendern(s, z.id, { geprueft: e.target.checked })} />}
            {urteil.neueNummer && adressen.nummer && <div><CheckBox text={`Zählernummer ${urteil.neueNummer} beim Zähler hinterlegen`} wrappingType="Normal" checked={z.nummerMerken} disabled={gesperrt} onChange={(e) => aendern(s, z.id, { nummerMerken: e.target.checked })} /></div>}
          </div>
        </div>
      )}
      <Button design="Transparent" icon="delete" tooltip="Foto aus der Liste entfernen" disabled={gesperrt} onClick={() => setzen(s, (alle) => alle.filter((q) => q.id !== z.id))} />
    </li>
  );
}
