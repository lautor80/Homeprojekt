import { useEffect, useState, type ClipboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  BusyIndicator, Button, Dialog, FlexBox, Input, Label, MessageStrip, ObjectStatus, Option, SegmentedButton, SegmentedButtonItem, Select, Text, TextArea,
} from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { H, RG_STATUS, eur } from './util';
import { anteileVerteilen } from '../server/halle/spieltag-anteile';
import { zahlLesen } from '@core/zahlen';
import { fehlerMelden } from '@core/fehler';
import { DIALOG_BREITE } from '@core/geraet';
import { dateiLesen } from '@core/datei';

/**
 * Rechnungen ohne Hallenbuchung (z. B. „Teilnahme Winterhallenrunde“): eine Position, je Person eine Rechnung – oder auf der
 * Rechnung ihres Hauptzahlers: ein weiterer Eintrag in der Auswahl der Zuordnung („… – Rechnung an <Zahler>“), vorbelegt mit dem
 * abweichenden Zahler des Mitgliederstamms; „Rechnung an anderen Zahler …“ öffnet die Suche in derselben Zeile.
 * Personen einzeln suchen, als Namensliste einfügen oder per Bild aus der Zwischenablage (Texterkennung über Paperless).
 * Jede erkannte Zeile wird zur Entscheidung vorgelegt: Mitglied/Kunde aus den Vorschlägen, neuer Kunde oder auslassen.
 * „Aus Spielbericht“: Spieler eines Spieltags der Winterhallenrunde (TC Oberthal bzw. SG) übernehmen; der Gesamtbetrag
 * wird anteilig ihrer Einsätze (Einzel und Doppel) verteilt; der Spieltag gilt danach als verrechnet und wird nicht erneut angeboten.
 */
interface Kandidat { key: string; art: 'M' | 'K'; name: string; info: string; zahler?: string | null; zahlerName?: string | null }
interface Treffer { zeile: string; vorschlaege: (Kandidat & { punkte: number })[]; vorname: string; nachname: string; gewicht?: number }
/** Spieltag der Winterhallenrunde mit Spielbericht (eigene Mannschaft bzw. SG) */
interface Spieltag { id: number; datum: string; uhrzeit: string | null; liga: string; heim: string; gast: string; status: string; mannschaft: string; eigene: string[]; spieler: number; einzel: number; doppel: number }
const datumKurz = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
interface Produkt { prod_key: string; text: string; preis: number | null; valid_from: string; valid_to: string }
/** Sonstige Produkte (Schlüssel ab 400): Preis bzw. Gesamtbetrag vorbelegt, aber änderbar */
const istSonstigesProdukt = (key: string) => /^\d{3}$/.test(key) && Number(key) >= 400;
const komma = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
/**
 * Entscheidung je Zeile: Schlüssel eines Kandidaten, NEU (Kunde anlegen) oder AUS (auslassen);
 * Ziel-Rechnung (null = noch nicht geprüft, NEU = neue Rechnung) und optional abweichender Betrag.
 */
interface Zeile {
  id: string; zeile: string; wahl: string; vorschlaege: Treffer['vorschlaege']; vorname: string; nachname: string; email: string; rgnr: string | null; betrag: string;
  /** Neuer Kunde (Einmalkunde): Verein/Firma, Anschrift und Telefon – Firma steht auf der Rechnung über dem Namen */
  firma?: string; strasse?: string; plz?: string; ort?: string; telefon?: string;
  /** Anteil an der Splitbuchung (Einsätze aus dem Spielbericht; sonst 1) und Herkunft SB = aus Spielbericht */
  gewicht: number; quelle?: 'SB';
  /** aus Spielbericht: Schlüssel und Name des Spielers (Kontrolle Winterhallenrunde) und Grund, falls ausgelassen */
  spieler?: string; spielerName?: string; grund?: string;
  /**
   * Hauptzahler (Schlüssel M:/K:): Die Position kommt auf dessen Rechnung. undefined = noch nicht vorbelegt (dann gilt der
   * abweichende Zahler des Mitgliederstamms), null = die Person zahlt selbst.
   */
  zahler?: string | null;
  /** „Rechnung an anderen Zahler …“ gewählt: Suche nach dem Zahler in der Zeile anzeigen */
  zahlerSuche?: boolean;
}

/** bestehende Rechnung einer Person */
interface PersonRechnung { rgnr: string; status: string; betrag: number; angelegt_am: string | null; versendet: string | null; aenderbar: boolean }
const zahl = (v: string) => zahlLesen(v) ?? 0;

let lfd = 0;
const zeileAus = (t: Treffer): Zeile => ({
  id: `z${++lfd}`, zeile: t.zeile, vorschlaege: t.vorschlaege, vorname: t.vorname, nachname: t.nachname, email: '', rgnr: null, betrag: '', gewicht: t.gewicht ?? 1,
  wahl: t.vorschlaege[0] && t.vorschlaege[0].punkte >= 90 ? t.vorschlaege[0].key : t.vorschlaege[0]?.key ?? 'NEU',
});

export function SammelDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (text: string) => void }) {
  const [kand, setKand] = useState<Kandidat[]>([]);
  const [produkte, setProdukte] = useState<Produkt[]>([]);
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [text, setText] = useState('');
  const [pos, setPos] = useState({ prod_key: '', beschreibung: '', menge: '1', preis: '' });
  /** JE = Betrag je Person, SPLIT = Gesamtbetrag auf die Personen aufteilen (Splitbuchung) */
  const [modus, setModus] = useState<'JE' | 'SPLIT'>('JE');
  const [gesamt, setGesamt] = useState('');
  /** bestehende Rechnungen je Person (Schlüssel M:/K:) */
  const [rgs, setRgs] = useState<Record<string, PersonRechnung[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState<string | null>(null);
  /** Paperless-Beleg der Namensliste (Screenshot) – wird beim Sichern mit den Positionen verknüpft */
  const [beleg, setBeleg] = useState<{ id: number; eigen: boolean; titel?: string } | null>(null);
  const [dokid, setDokid] = useState('');
  /** aus Spielbericht: Spieltage der Winterhallenrunde (ohne verrechnete), gewählter und übernommener Spieltag */
  const [spieltage, setSpieltage] = useState<Spieltag[]>([]);
  const [spieltagId, setSpieltagId] = useState('');
  const [sbSpieltag, setSbSpieltag] = useState<number | null>(null);
  const [sbText, setSbText] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setZeilen([]); setText(''); setError(null); setOcrText(null); setPos({ prod_key: '', beschreibung: '', menge: '1', preis: '' }); setBeleg(null); setDokid('');
    setModus('JE'); setGesamt(''); setRgs({}); setSpieltagId(''); setSbSpieltag(null); setSbText(null);
    api.get<Spieltag[]>(`${H}/sammel/spieltage`).then(setSpieltage).catch(() => setSpieltage([]));
    const h = new Date().toLocaleDateString('sv-SE');
    api.get<Kandidat[]>(`${H}/sammel/kandidaten`).then(setKand).catch((e) => setError(e.message));
    api.get<{ produkte: Produkt[]; sonstige?: Produkt[] }>(`${H}/preise`)
      .then((r) => setProdukte([...r.produkte, ...(r.sonstige ?? [])].filter((p) => p.valid_from <= h && p.valid_to >= h))).catch(fehlerMelden('Produkte'));
  }, [open]);

  /** Hauptzahler der Zeile: gewählt, sonst der abweichende Zahler laut Mitgliederstamm */
  const zahlerVon = (z: Zeile): string | null => (z.wahl === 'NEU' || z.wahl === 'AUS' ? null : z.zahler !== undefined ? z.zahler : kand.find((k) => k.key === z.wahl)?.zahler ?? null);
  /** Rechnungsempfänger der Zeile: der Hauptzahler, sonst die Person selbst */
  const ziel = (z: Zeile): string => zahlerVon(z) ?? z.wahl;
  // nach Auswahl der Person: bestehende Rechnungen laden und – falls änderbar – als Ziel vorschlagen
  const offeneKeys = zeilen.map(ziel).filter((k) => /^[MK]:/.test(k) && !(k in rgs));
  useEffect(() => {
    if (!open || !offeneKeys.length) return;
    api.post<Record<string, PersonRechnung[]>>(`${H}/sammel/rechnungen`, { keys: [...new Set(offeneKeys)] })
      .then((r) => setRgs((alt) => ({ ...alt, ...r })))
      .catch(() => setRgs((alt) => ({ ...alt, ...Object.fromEntries(offeneKeys.map((k) => [k, []])) })));
  }, [open, offeneKeys.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (zeilen.some((z) => z.rgnr === null && ziel(z) in rgs)) {
      setZeilen((l) => l.map((z) => (z.rgnr === null && ziel(z) in rgs ? { ...z, rgnr: rgs[ziel(z)].find((x) => x.aenderbar)?.rgnr ?? 'NEU' } : z)));
    }
  }, [rgs, zeilen]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;

  /** eigener, nicht verwendeter Beleg wird beim Verwerfen bzw. Ersetzen in Paperless wieder gelöscht */
  const verwerfen = (b = beleg) => { if (b?.eigen) api.post(`${H}/sammel/verwerfen`, { dokid: b.id }).catch(() => undefined); };
  const schliessen = () => { verwerfen(); onClose(); };

  const frei = pos.prod_key === '093';
  /** Sonstiges Produkt: Preis aus dem Produkt vorbelegt, aber änderbar (je Person bzw. als Gesamtbetrag) */
  const sonstiges = istSonstigesProdukt(pos.prod_key);
  const preisFrei = frei || sonstiges;
  const produkt = produkte.find((p) => p.prod_key === pos.prod_key);
  const einzel = preisFrei ? (zahlLesen(pos.preis) ?? 0) : produkt?.preis ?? 0;
  const menge = (zahlLesen(pos.menge) || 0);
  const aktiv = zeilen.filter((z) => z.wahl !== 'AUS');
  const zahlerFehlt = aktiv.some((z) => z.zahlerSuche && !zahlerVon(z));
  const fehlerNeu = aktiv.some((z) => z.wahl === 'NEU' && !z.nachname.trim() && !z.firma?.trim());
  // Beträge je Person: fester Preis × Menge oder Anteil am Gesamtbetrag; manuell geänderte Beträge zählen vorab
  const manuell = (z: Zeile) => z.betrag.trim() !== '' && Number.isFinite(zahl(z.betrag));
  const gesamtCent = Math.round(zahl(gesamt || '0') * 100);
  const anteile = (() => {
    const m = new Map<string, number>();
    if (modus === 'JE') { for (const z of aktiv) m.set(z.id, manuell(z) ? zahl(z.betrag) : Math.round(einzel * menge * 100) / 100); return m; }
    const fest = aktiv.filter(manuell);
    const frei = aktiv.filter((z) => !manuell(z));
    const rest = gesamtCent - fest.reduce((x, z) => x + Math.round(zahl(z.betrag) * 100), 0);
    fest.forEach((z) => m.set(z.id, zahl(z.betrag)));
    // im Verhältnis der Gewichte (Einsätze aus dem Spielbericht, sonst gleichmäßig); Cent-Rest nach größtem Rest
    const cent = anteileVerteilen(rest, frei.map((z) => z.gewicht));
    frei.forEach((z, i) => m.set(z.id, cent[i] / 100));
    return m;
  })();
  const summe = Math.round(aktiv.reduce((x, z) => x + (anteile.get(z.id) ?? 0), 0) * 100) / 100;
  const splitFehler = modus === 'SPLIT' && (gesamtCent <= 0 ? 'Bitte den Gesamtbetrag angeben.' : Math.round(summe * 100) !== gesamtCent ? `Die Beträge ergeben ${eur(summe)} statt ${eur(gesamtCent / 100)}.` : null);
  const posOk = !!pos.prod_key && (modus === 'SPLIT' || menge > 0) && (!frei || (pos.beschreibung.trim() && (modus === 'SPLIT' || Number.isFinite(einzel))));
  const preisFehlt = preisFrei && modus === 'JE' && (!pos.preis.trim() || !Number.isFinite(einzel));
  const betragFalsch = aktiv.some((z) => z.betrag.trim() !== '' && !manuell(z));
  const pruefung = aktiv.some((z) => z.rgnr === null && z.wahl !== 'NEU');
  const ueberZahler = aktiv.filter((z) => zahlerVon(z)).length;
  /** Gründe, warum (noch) nicht gesichert werden kann – stehen sichtbar über der Fußzeile (#29) */
  const sperren = [
    !aktiv.length && 'Unter „2 · Personen“ ist noch keine Person ausgewählt.',
    !pos.prod_key && 'Unter „1 · Rechnungsposition“ fehlt das Produkt (für freie Texte „093 – Sonstiges“).',
    frei && !pos.beschreibung.trim() && 'Unter „1 · Rechnungsposition“ fehlt der Text auf der Rechnung.',
    !!pos.prod_key && modus === 'JE' && !(menge > 0) && 'Die Menge muss größer als null sein.',
    preisFehlt && 'Unter „1 · Rechnungsposition“ fehlt der Preis.',
    fehlerNeu && 'Bei einem neuen Kunden fehlt der Nachname oder der Verein/die Firma.',
    zahlerFehlt && 'Bei „Rechnung an anderen Zahler“ fehlt der Zahler.',
    betragFalsch && 'Ein Betrag je Person ist keine Zahl.',
    splitFehler,
    pruefung && 'Die Rechnungen der Personen werden noch geprüft …',
  ].filter((x): x is string => !!x);
  const rgText = (x: PersonRechnung) => `${x.rgnr} · ${RG_STATUS[x.status] ?? x.status} · ${eur(x.betrag)}`;

  async function lauf(art: string, fn: () => Promise<void>) {
    setBusy(art); setError(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  const hinzu = (t: Treffer[]) => setZeilen((alt) => {
    const da = new Set(alt.filter((z) => z.wahl !== 'NEU' && z.wahl !== 'AUS').map((z) => z.wahl));
    return [...alt, ...t.map(zeileAus).map((z) => (da.has(z.wahl) ? { ...z, wahl: 'AUS' } : z))];
  });
  const abgleichen = () => lauf('text', async () => { hinzu(await api.post<Treffer[]>(`${H}/sammel/namen`, { text })); setText(''); });
  const einfuegen = (e: ClipboardEvent) => {
    const bild = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'))?.getAsFile();
    if (!bild) return;
    e.preventDefault();
    lauf('bild', async () => {
      const daten = await dateiLesen(bild);
      const r = await api.post<{ text: string; docId: number; treffer: Treffer[] }>(`${H}/sammel/bild`, { bild: daten });
      verwerfen();
      setBeleg({ id: r.docId, eigen: true });
      setDokid(String(r.docId));
      setOcrText(r.text);
      if (!r.treffer.length) throw new Error('Im Bild wurden keine Namen erkannt.');
      hinzu(r.treffer);
    });
  };
  const dokidLesen = () => lauf('dokid', async () => {
    const r = await api.post<{ text: string; titel: string; docId: number; treffer: Treffer[] }>(`${H}/sammel/dokid`, { dokid });
    if (beleg?.id !== r.docId) verwerfen();
    setBeleg({ id: r.docId, eigen: beleg?.id === r.docId ? beleg.eigen : false, titel: r.titel });
    setOcrText(r.text);
    if (!r.treffer.length) throw new Error('Im Beleg wurden keine Namen erkannt.');
    setZeilen([]);
    hinzu(r.treffer);
  });
  /** Spieler des Spieltags übernehmen (ersetzt zuvor übernommene) und Kosten anteilig der Einsätze aufteilen */
  const spieltagLaden = () => lauf('spieltag', async () => {
    const r = await api.post<{ ausgelassen?: string[]; titel: string; datum: string; positionstext: string; produkt?: string | null; treffer: (Treffer & { gewicht: number; spieler: string; spielerName: string })[] }>(`${H}/sammel/spieltag`, { id: spieltagId });
    setSbSpieltag(Number(spieltagId));
    setZeilen((alt) => {
      const rest = alt.filter((z) => z.quelle !== 'SB');
      const da = new Set(rest.filter((z) => z.wahl !== 'NEU' && z.wahl !== 'AUS').map((z) => z.wahl));
      return [...rest, ...r.treffer.map((t) => ({ ...zeileAus(t), quelle: 'SB' as const, spieler: t.spieler, spielerName: t.spielerName })).map((z) => (da.has(z.wahl) ? { ...z, wahl: 'AUS' } : z))];
    });
    setModus('SPLIT');
    // Winterhallenrunde: Produkt aus den Einstellungen (Vorgabe 400) vorbelegen, solange noch kein Produkt gewählt ist – sein Preis ist der Gesamtbetrag
    const vorgabe = !pos.prod_key ? produkte.find((p) => p.prod_key === r.produkt) : undefined;
    if (vorgabe) { if (!gesamt.trim() && vorgabe.preis) setGesamt(komma(vorgabe.preis)); }
    else if (!gesamt.trim() && Number.isFinite(einzel) && einzel > 0) setGesamt(komma(Math.round(einzel * (menge || 1) * 100) / 100));
    // Winterhallenrunde: Text des Spielberichts als Positionstext übernehmen
    setPos((p) => ({ ...p, ...(vorgabe ? { prod_key: vorgabe.prod_key, preis: komma(vorgabe.preis) } : {}), beschreibung: r.positionstext }));
    const n = r.treffer.reduce((x, t) => x + t.gewicht, 0);
    const weg = r.ausgelassen?.length ? ` Nicht übernommen (Meldeliste des Gegners): ${r.ausgelassen.join(', ')}.` : '';
    setSbText(`${r.titel} am ${datumKurz(r.datum)}: ${r.treffer.length} Spieler, ${n} Einsätze (Einzel und Doppel) – Kosten werden anteilig verteilt.${weg}`);
  });
  const setze = (id: string, x: Partial<Zeile>) => setZeilen((l) => l.map((z) => (z.id === id ? { ...z, ...x } : z)));

  return createPortal(
    <Dialog open headerText="Rechnungen ohne Hallenbuchung" onClose={schliessen} style={{ width: DIALOG_BREITE.XL }} resizable
            footer={<FussLeiste startContent={<Text>{aktiv.length} Person(en) · {aktiv.filter((z) => z.rgnr && z.rgnr !== 'NEU' && z.wahl !== 'NEU').length} an bestehende Rechnung{ueberZahler ? ` · ${ueberZahler} über Hauptzahler` : ''} · zusammen {eur(summe)}</Text>}
                         endContent={<>
                           <Button design="Emphasized" icon="create" disabled={!!busy || !posOk || sperren.length > 0}
                                   tooltip={sperren.length ? sperren.join(' ') : 'Positionen auf neue bzw. die gewählten bestehenden Rechnungen buchen'}
                                   onClick={() => lauf('anlegen', async () => {
                                     const r = await api.post<{ text: string }>(`${H}/sammel`, {
                                       position: { prod_key: pos.prod_key, beschreibung: pos.beschreibung || null, menge: modus === 'SPLIT' ? '1' : pos.menge, preis: preisFrei && modus === 'JE' ? pos.preis : null },
                                       anhaengen: false, belegDocId: beleg?.id ?? null,
                                       // Spieler aus dem Spielbericht dabei: Spieltag als verrechnet kennzeichnen
                                       spieltagId: aktiv.some((z) => z.quelle === 'SB') ? sbSpieltag : null,
                                       // ausgelassene Spieler des Spieltags erscheinen in der Kontrolle Winterhallenrunde mit Grund
                                       ausgelassen: zeilen.filter((z) => z.quelle === 'SB' && z.wahl === 'AUS' && z.spieler).map((z) => ({ spieler: z.spieler!, spielerName: z.spielerName ?? z.zeile, grund: z.grund || null })),
                                       empfaenger: aktiv.map((z) => ({
                                         ...(z.wahl === 'NEU' ? { neu: { firma: z.firma || null, vorname: z.vorname, nachname: z.nachname, email: z.email || null, telefon: z.telefon || null,
                                                   strasse: z.strasse || null, plz: z.plz || null, ort: z.ort || null } } : { key: z.wahl }),
                                         rgnr: z.wahl === 'NEU' ? 'NEU' : z.rgnr ?? 'NEU',
                                         zahler: zahlerVon(z),
                                         ...(z.quelle === 'SB' && z.spieler ? { spieler: z.spieler, spielerName: z.spielerName } : {}),
                                         // Splitbuchung bzw. abweichender Betrag: Preis je Person (Menge 1 bzw. Betrag ÷ Menge)
                                         preis: modus === 'SPLIT' ? anteile.get(z.id) : manuell(z) ? Math.round((zahl(z.betrag) / (menge || 1)) * 100) / 100 : undefined,
                                       })),
                                     });
                                     onDone(r.text);
                                   })}>{aktiv.length} Position(en) auf Rechnungen buchen</Button>
                           <Button onClick={schliessen}>Abbrechen</Button>
                         </>} />}>
      <div className="portal-sr" onPaste={einfuegen}>
        {error && <MessageStrip className="portal-sr__fehler" design="Negative" onClose={() => setError(null)} style={{ whiteSpace: 'pre-line' }}>{error}</MessageStrip>}

        <section>
          <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem 1rem' }}>
            <Label showColon>1 · Rechnungsposition</Label>
            <SegmentedButton onSelectionChange={(e) => {
              const m = (e.detail.selectedItems[0] as HTMLElement).dataset.m as 'JE' | 'SPLIT';
              setModus(m);
              // Splitbuchung mit sonstigem Produkt: Gesamtbetrag aus dem (ggf. angepassten) Preis vorbelegen
              if (m === 'SPLIT' && sonstiges && !gesamt.trim() && Number.isFinite(einzel) && einzel > 0) setGesamt(komma(Math.round(einzel * (menge || 1) * 100) / 100));
            }}>
              <SegmentedButtonItem data-m="JE" selected={modus === 'JE'}>Betrag je Person</SegmentedButtonItem>
              <SegmentedButtonItem data-m="SPLIT" selected={modus === 'SPLIT'}>Gesamtbetrag aufteilen</SegmentedButtonItem>
            </SegmentedButton>
            {modus === 'SPLIT' && <Input value={gesamt} placeholder="Gesamtbetrag €" style={{ width: '9rem' }} onInput={(e) => setGesamt(e.target.value)} valueState={gesamtCent > 0 ? 'None' : 'Critical'} accessibleName="Gesamtbetrag" />}
          </FlexBox>
          <div className="portal-sr__pos">
            <Select style={{ width: '100%' }} valueState={zeilen.length > 0 && !pos.prod_key ? 'Negative' : 'None'} accessibleName="Produkt" onChange={(e) => {
              const k = (e.detail.selectedOption as HTMLElement).dataset.k!;
              const p = produkte.find((x) => x.prod_key === k);
              // Spieler aus dem Spielbericht übernommen: Text des Spielberichts bleibt Positionstext
              const sb = zeilen.some((z) => z.quelle === 'SB') && !!pos.beschreibung.trim();
              setPos({ ...pos, prod_key: k, beschreibung: k === '093' || sb ? pos.beschreibung : p?.text ?? '', preis: komma(p?.preis) });
              // Sonstiges Produkt: Produktpreis als Gesamtbetrag vorbelegen – er wird anschließend auf die Personen aufgeteilt
              if (istSonstigesProdukt(k) && p?.preis) setGesamt(komma(p.preis));
            }}>
              <Option data-k="" selected={!pos.prod_key}>Produkt wählen …</Option>
              {produkte.map((p) => <Option key={p.prod_key} data-k={p.prod_key} selected={p.prod_key === pos.prod_key}>{p.prod_key} – {p.text} ({p.preis === null ? 'ohne Preis' : eur(p.preis)}){istSonstigesProdukt(p.prod_key) ? ' · Sonstige Produkte' : ''}</Option>)}
            </Select>
            <Input value={pos.beschreibung} maxlength={80} valueState={zeilen.length > 0 && frei && !pos.beschreibung.trim() ? 'Negative' : 'None'} placeholder="Text auf der Rechnung, z. B. Teilnahme Winterhallenrunde 2026/27" onInput={(e) => setPos({ ...pos, beschreibung: e.target.value })} />
            <Input value={modus === 'SPLIT' ? '1' : pos.menge} readonly={modus === 'SPLIT'} placeholder="Menge" onInput={(e) => setPos({ ...pos, menge: e.target.value })} />
            <Input value={modus === 'SPLIT' ? '' : pos.preis} readonly={!preisFrei || modus === 'SPLIT'} valueState={zeilen.length > 0 && preisFehlt ? 'Negative' : 'None'} placeholder={modus === 'SPLIT' ? 'Anteil' : 'Preis €'} onInput={(e) => setPos({ ...pos, preis: e.target.value })} />
          </div>
          <Text className="portal-muted portal-small">
            {modus === 'SPLIT'
              ? (zeilen.some((z) => z.gewicht !== 1) ? 'Splitbuchung anteilig der Einsätze: Der Gesamtbetrag wird im Verhältnis der Einsätze aus dem Spielbericht verteilt.' : 'Splitbuchung: Der Gesamtbetrag wird gleichmäßig auf die Personen verteilt (Cent-Rest auf die ersten).') + ' Einzelne Beträge lassen sich unten anpassen – der Rest verteilt sich auf die übrigen.'
              : sonstiges
                ? 'Sonstiges Produkt: Preis aus dem Produkt vorbelegt und änderbar. Mit „Gesamtbetrag aufteilen“ wird der Betrag auf die Personen verteilt.'
                : 'Für freie Texte und Beträge das Produkt „093 – Sonstiges“ wählen oder ein sonstiges Produkt (ab 400) – dessen Preis ist vorbelegt und änderbar. Abweichende Beträge je Person unten eintragen.'}
          </Text>
        </section>

        <section>
          <Label showColon>2 · Personen</Label>
          <FlexBox wrap="Wrap" style={{ gap: '0.5rem' }} alignItems="Center">
            <AuswahlBox eintraege={kand.map((k) => ({ key: k.key, text: k.name, zusatz: k.info }))} wert="" placeholder="Mitglied oder Kunde suchen …" style={{ width: '22rem' }}
                        onWaehle={(k) => { const c = kand.find((x) => x.key === k); if (c) hinzu([{ zeile: c.name, vorschlaege: [{ ...c, punkte: 100 }], vorname: '', nachname: '' }]); }} />
            <Button icon="add-employee" onClick={() => setZeilen((l) => [...l, { id: `z${++lfd}`, zeile: 'Neuer Kunde', wahl: 'NEU', vorschlaege: [], vorname: '', nachname: '', email: '', rgnr: 'NEU', betrag: '', gewicht: 1 }])}>Neuer Kunde</Button>
          </FlexBox>
          <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.5rem' }}>
            <Label>Aus Spielbericht (Winterhallenrunde)</Label>
            <Select style={{ width: '34rem', maxWidth: '100%' }} accessibleName="Spieltag" disabled={!spieltage.length}
                    onChange={(e) => setSpieltagId((e.detail.selectedOption as HTMLElement).dataset.k!)}>
              <Option data-k="" selected={!spieltagId}>{spieltage.length ? 'Spieltag wählen …' : 'kein offener Spieltag mit Spielbericht (1.10.–30.4.)'}</Option>
              {spieltage.map((s) => (
                <Option key={s.id} data-k={String(s.id)} selected={String(s.id) === spieltagId}>
                  {datumKurz(s.datum)} · {s.mannschaft} · {s.heim} – {s.gast} · {s.spieler} Spieler
                </Option>
              ))}
            </Select>
            <Button icon="group" disabled={!spieltagId || !!busy} onClick={spieltagLaden}
                    tooltip="Spieler der eigenen Mannschaft (TC Oberthal bzw. SG) übernehmen – Gesamtbetrag anteilig ihrer Einsätze aufteilen">Spieler übernehmen</Button>
          </FlexBox>
          {sbText && <Text className="portal-muted portal-small">{sbText}</Text>}
          <div className="portal-sr__einfuegen">
            <TextArea rows={3} value={text} placeholder={'Namen einfügen – eine Person je Zeile (auch „Nachname, Vorname“).\nOder ein Bild mit Namen hier mit Strg+V einfügen.'} onInput={(e) => setText(e.target.value)} />
            <Button icon="synchronize" disabled={!text.trim() || !!busy} onClick={abgleichen}>Abgleichen</Button>
          </div>
          <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.5rem' }}>
            <Label>Paperless-Beleg (DOKID)</Label>
            <Input value={dokid} style={{ width: '8rem' }} placeholder="z. B. 4711" onInput={(e) => setDokid(e.target.value.replace(/\D/g, ''))}
                   onKeyDown={(e) => e.key === 'Enter' && dokid && dokidLesen()} />
            <Button icon="refresh" disabled={!dokid || !!busy} onClick={dokidLesen}>Erneut lesen</Button>
            {beleg && <>
              <Button icon="show" design="Transparent" onClick={() => window.open(`${H}/paperless/${beleg.id}/pdf`, '_blank')}>Beleg ansehen</Button>
              <ObjectStatus state="Information">wird beim Sichern mit den Positionen verknüpft{beleg.titel ? ` · ${beleg.titel}` : ''}</ObjectStatus>
            </>}
          </FlexBox>
          {(busy === 'bild' || busy === 'dokid') && <BusyIndicator active size="S" text={busy === 'bild' ? 'Bild wird in Paperless abgelegt, Texterkennung läuft …' : 'Beleg wird gelesen …'} style={{ display: 'block', margin: '0.5rem 0' }} />}
          {ocrText !== null && <details className="portal-sr__ocr"><summary>Erkannter Text aus dem Bild</summary><pre>{ocrText}</pre></details>}
        </section>

        {zeilen.length > 0 && (
          <section>
            <Label showColon>3 · Zuordnung prüfen</Label>
            <div className="portal-sr__liste">
              {zeilen.map((z) => {
                const best = z.vorschlaege[0];
                const hz = zahlerVon(z);
                return (
                  <div key={z.id} className={`portal-sr__zeile${z.wahl === 'AUS' ? ' portal-sr__zeile--aus' : ''}`}>
                    <div className="portal-sr__quelle">
                      <span>{z.zeile}</span>
                      {best ? <ObjectStatus state={best.punkte >= 90 ? 'Positive' : 'Critical'}>{best.punkte >= 90 ? 'eindeutig' : 'bitte prüfen'}</ObjectStatus>
                        : z.wahl !== 'NEU' || z.zeile !== 'Neuer Kunde' ? <ObjectStatus state="Negative">nicht gefunden</ObjectStatus> : null}
                    </div>
                    <Select style={{ width: '100%' }} accessibleName="Zuordnung" onChange={(e) => {
                      // Eintrag = Person [+ Zahler]: „|S“ die Person selbst, „|Z“ ihr Hauptzahler laut Mitgliederstamm, „|A“ anderer Zahler (Suche)
                      const [k, wer] = (e.detail.selectedOption as HTMLElement).dataset.k!.split('|');
                      const stammZahler = kand.find((v) => v.key === k)?.zahler ?? null;
                      setze(z.id, wer === 'A' ? { rgnr: null, zahlerSuche: true, zahler: hz && hz !== stammZahler ? hz : null }
                        : { wahl: k, rgnr: null, zahlerSuche: false, zahler: wer === 'Z' ? undefined : wer === 'S' ? null : undefined });
                    }}>
                      {z.vorschlaege.flatMap((v) => {
                        const meine = z.wahl === v.key;
                        const st = kand.find((k) => k.key === v.key);
                        return [
                          <Option key={v.key} data-k={`${v.key}|S`} selected={meine && !hz && !z.zahlerSuche}>{v.name} – {v.info}</Option>,
                          ...(st?.zahler ? [<Option key={`${v.key}|Z`} data-k={`${v.key}|Z`} selected={meine && hz === st.zahler && !z.zahlerSuche}>{v.name} – Rechnung an {st.zahlerName} (Hauptzahler)</Option>] : []),
                          ...(meine ? [<Option key={`${v.key}|A`} data-k={`${v.key}|A`} selected={!!z.zahlerSuche}>{v.name} – Rechnung an anderen Zahler …</Option>] : []),
                        ];
                      })}
                      <Option data-k="NEU" selected={z.wahl === 'NEU'}>Neuen Kunden anlegen</Option>
                      <Option data-k="AUS" selected={z.wahl === 'AUS'}>Auslassen</Option>
                    </Select>
                    {z.wahl === 'NEU' ? (
                      <div className="portal-sr__neu">
                        <Input className="portal-sr__neu-breit" value={z.firma ?? ''} maxlength={80} placeholder="Verein / Firma (erscheint auf der Rechnung über dem Namen)"
                               accessibleName="Verein oder Firma" onInput={(e) => setze(z.id, { firma: e.target.value })} />
                        <Input value={z.vorname} placeholder="Vorname" onInput={(e) => setze(z.id, { vorname: e.target.value })} />
                        <Input value={z.nachname} placeholder={z.firma?.trim() ? 'Nachname (Ansprechpartner)' : 'Nachname *'}
                               valueState={z.nachname.trim() || z.firma?.trim() ? 'None' : 'Negative'} onInput={(e) => setze(z.id, { nachname: e.target.value })} />
                        <Input value={z.email} placeholder="E-Mail" onInput={(e) => setze(z.id, { email: e.target.value })} />
                        <Input value={z.strasse ?? ''} maxlength={80} placeholder="Straße und Hausnummer" accessibleName="Straße"
                               valueState={!z.strasse?.trim() && (z.plz?.trim() || z.ort?.trim()) ? 'Critical' : 'None'} onInput={(e) => setze(z.id, { strasse: e.target.value })} />
                        <Input value={z.plz ?? ''} maxlength={10} placeholder="PLZ" accessibleName="PLZ"
                               valueState={!z.plz?.trim() && (z.strasse?.trim() || z.ort?.trim()) ? 'Critical' : 'None'} onInput={(e) => setze(z.id, { plz: e.target.value })} />
                        <Input value={z.ort ?? ''} maxlength={60} placeholder="Ort" accessibleName="Ort"
                               valueState={!z.ort?.trim() && (z.strasse?.trim() || z.plz?.trim()) ? 'Critical' : 'None'} onInput={(e) => setze(z.id, { ort: e.target.value })} />
                        <Input value={z.telefon ?? ''} maxlength={40} placeholder="Telefon / Mobil" accessibleName="Telefon" onInput={(e) => setze(z.id, { telefon: e.target.value })} />
                      </div>
                    ) : z.zahlerSuche ? (
                      <AuswahlBox eintraege={kand.filter((k) => k.key !== z.wahl).map((k) => ({ key: k.key, text: k.name, zusatz: k.info }))} wert={hz ?? ''}
                                  placeholder="Zahler suchen (Mitglied oder Kunde) …" style={{ width: '100%' }}
                                  onWaehle={(k) => setze(z.id, { zahler: k || null, rgnr: null })} />
                    ) : z.wahl === 'AUS' && z.quelle === 'SB' ? (
                      <Input value={z.grund ?? ''} maxlength={120} placeholder="Grund (erscheint in der Kontrolle), z. B. zahlt Heimatverein" accessibleName="Grund für Auslassen"
                             onInput={(e) => setze(z.id, { grund: e.target.value })} />
                    ) : <span />}
                    <Button icon="delete" design="Transparent" tooltip="Zeile entfernen" onClick={() => setZeilen((l) => l.filter((x) => x.id !== z.id))} />
                    {z.wahl !== 'AUS' && (() => {
                      const an = ziel(z);
                      const stamm = kand.find((k) => k.key === z.wahl);
                      const liste = rgs[an] ?? [];
                      const offen = liste.filter((x) => x.aenderbar);
                      const gesperrt = liste.filter((x) => !x.aenderbar);
                      return (
                        <div className="portal-sr__ziel">
                          {z.wahl === 'NEU'
                            ? <Text className="portal-muted portal-small">Neuer Kunde → neue Rechnung</Text>
                            : !(an in rgs) ? <BusyIndicator active size="S" text="Rechnungen werden geprüft …" />
                              : (
                                <Select style={{ width: '100%' }} onChange={(e) => setze(z.id, { rgnr: (e.detail.selectedOption as HTMLElement).dataset.r! })}
                                        accessibleName="Rechnung für diese Position">
                                  <Option data-r="NEU" selected={z.rgnr === 'NEU'}>Neue Rechnung anlegen</Option>
                                  {offen.map((x) => <Option key={x.rgnr} data-r={x.rgnr} selected={z.rgnr === x.rgnr}>An {rgText(x)} anhängen</Option>)}
                                </Select>
                              )}
                          <Input value={z.betrag} placeholder={eur(anteile.get(z.id) ?? 0)} style={{ width: '100%' }} accessibleName="Betrag dieser Person"
                                 onInput={(e) => setze(z.id, { betrag: e.target.value })} valueState={z.betrag && !manuell(z) ? 'Negative' : 'None'} />
                          {an in rgs && (
                            <span className="portal-muted portal-small portal-sr__ziel-info">
                              {hz ? `Rechnung an ${kand.find((k) => k.key === hz)?.name ?? 'den Hauptzahler'}, Position „für ${stamm?.name ?? z.zeile} – …“ · ` : ''}
                              {offen.length ? `${offen.length} offene Rechnung(en) – Position kann angehängt werden` : 'keine offene Rechnung'}
                              {gesperrt.length ? ` · ${gesperrt.map((x) => rgText(x)).join(', ')} bereits versendet` : ''}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
            <FlexBox wrap="Wrap" alignItems="Center" style={{ gap: '0.5rem' }}>
              <Text className="portal-small">Alle Zeilen:</Text>
              <Button design="Transparent" onClick={() => setZeilen((l) => l.map((z) => ({ ...z, rgnr: ziel(z) in rgs ? rgs[ziel(z)].find((x) => x.aenderbar)?.rgnr ?? 'NEU' : z.rgnr })))}>an offene Rechnung anhängen</Button>
              <Button design="Transparent" onClick={() => setZeilen((l) => l.map((z) => ({ ...z, rgnr: 'NEU' })))}>neue Rechnungen</Button>
              <Button design="Transparent" disabled={!zeilen.some((z) => z.betrag)} onClick={() => setZeilen((l) => l.map((z) => ({ ...z, betrag: '' })))}>Beträge zurücksetzen</Button>
            </FlexBox>
          </section>
        )}
        {zeilen.length > 0 && sperren.length > 0 && !busy && (
          <MessageStrip className="portal-sr__sperre" design="Critical" hideCloseButton>
            Sichern ist noch nicht möglich: {sperren.join(' ')}
          </MessageStrip>
        )}
      </div>
    </Dialog>,
    document.body,
  );
}
