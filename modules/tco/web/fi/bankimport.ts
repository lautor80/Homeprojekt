import { useEffect, useMemo, useRef, useState } from 'react';
import { api, qs } from '@core/api';
import { useFunktion } from '@core/session';
import { dateiLesen, eur } from '../util';
import { F, betragParse, betragText, heute, type BankDatei, type BankUmsatz, type Entwurf, type Konto, type OffeneRechnung, type Position, type Rueck } from './typen';
import { aufteilen } from './positionen';
import { gebuehrZuHoch } from '../../server/fi/sumup-gebuehr';
import { useBankVorgang } from './BankVorgang';
import { useAuszuegeGespeichert, type AuszugWunsch } from './auszug';

/**
 * Bankimport und manuelle Buchung – Zustand und Abläufe ohne Darstellung. Genutzt vom Dialog der bisherigen Ansicht
 * (FiBankimport.tsx) und von der Seite „Bankumsätze buchen“ der neuen Ansicht (neu/Bankumsaetze.tsx).
 */
type Stand = Entwurf['stand'];
export interface AbrufKonto { konto: string | null; iban: string; ibanRoh: string | null; zugang: string }
const addTage = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export interface Row {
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
  /** auffällig hohe SumUp-Gebühr, die der Bucher bestätigt hat; gilt nur für genau diesen Betrag */
  gebuehrOk?: number | null;
  belege: number[];
  belegText: string;
  notiz: string;
  laufid: string | null;     // Sollstellung: Positionen kommen aus dem Lauf
  rueck: Rueck | null;       // Rücklastschrift einer Hallen-Lastschrift: Positionen kommen aus dem Lauf
  zahlerIban: string | null; // IBAN des Zahlungsbeteiligten (Bankdatei) – wird an der Buchung gespeichert
  sicher: boolean;           // eindeutiger Treffer (Server, fi/sicher.ts) – „Nur sichere Treffer buchen“
  sicherText: string;
  zahlerText: string;        // über die IBAN erkannter Zahler mit offenen Posten
  /** Schlüssel des Umsatzes für die angefangene Kontierung (nur Bankimport) */
  schluessel: string | null;
  /** Zeile eines abgelegten Kontoauszugs – die Buchung wird mit ihr verknüpft */
  auszug?: { id: number; pos: number } | null;
  /** neue Ansicht: von Hand bestätigt bzw. zurückgestellt */
  stand: Stand;
  /** ursprünglicher Vorschlag des Imports – beim Buchen für die Trefferqualität mitgeschickt */
  vorschlag: { quelle: string | null; konten: string[]; rechnungen: string[] } | null;
}

let uid = 1;
export const pos = (gkonto = '', betrag = 0, text = '', rgnr: string | null = null, abzug = false, oz: number | null = null) => ({ gkonto, betrag, text, rgnr, abzug, oz, eingabe: betrag ? betragText(abzug ? Math.abs(betrag) : betrag) : '' });

/** Positionen mit berechnetem Restbetrag (Position 1 = Rest) bzw. Kopfbetrag im Summenmodus; Abzüge (SumUp-Gebühren) siehe positionen.ts */
export function berechnet(r: Row): { betrag: number; positionen: Position[] } {
  return aufteilen(r.betrag, r.positionen.map((x) => ({ gkonto: x.gkonto, betrag: betragParse(x.eingabe) ?? 0, text: x.text || null, rgnr: x.rgnr ?? null, abzug: x.abzug, oz: x.oz })), r.summenmodus);
}

/** auffällig hohe SumUp-Gebühr (fi/sumup-gebuehr.ts) oder null */
export function gebuehrFrage(r: Row) {
  if (!r.neu || r.laufid || r.rueck) return null;
  const b = berechnet(r);
  return gebuehrZuHoch(b.betrag, r.text, b.positionen);
}
export const gebuehrOffen = (r: Row) => { const g = gebuehrFrage(r); return !!g && r.gebuehrOk !== g.gebuehr; };

/** was der Kassenwart an einem Umsatz eingetragen hat */
function entwurfAus(r: Row): Entwurf {
  return {
    text: r.text.slice(0, 60), notiz: r.notiz, belege: r.belege, laufid: r.laufid, rueckAus: !r.rueck, hand: r.art === 'hand', stand: r.stand,
    positionen: r.positionen.map((p) => ({ gkonto: p.gkonto, eingabe: p.eingabe, text: p.text ?? '', rgnr: p.rgnr ?? null, abzug: !!p.abzug, ...(p.oz ? { oz: p.oz } : {}) })),
  };
}
const stempel = (r: Row) => JSON.stringify(entwurfAus(r));

function entwurfAnwenden(r: Row, u: BankUmsatz, d: BankDatei): Row {
  const e = u.entwurf;
  if (!e || !r.neu) return r;
  const lauf = e.laufid && d.laeufe.some((l) => l.laufid === e.laufid) ? e.laufid : null;
  return {
    ...r, text: e.text, notiz: e.notiz ?? '', stand: e.stand, laufid: lauf, rueck: e.rueckAus ? null : r.rueck,
    belege: e.belege, belegText: e.belege.join() === r.belege.join() ? r.belegText : '',
    art: e.hand ? 'hand' : r.art, positionen: e.positionen.map((p) => ({ gkonto: p.gkonto, betrag: betragParse(p.eingabe) ?? 0, eingabe: p.eingabe, text: p.text ?? '', rgnr: p.rgnr ?? null, abzug: !!p.abzug, oz: p.oz ?? null })),
  };
}

export interface BankimportProps {
  open: boolean; modus: 'bank' | 'manuell'; start: string; konten: Konto[]; bankkonten: string[]; manuellKonten: string[]; rechnungen: OffeneRechnung[];
  /** manuell: erste Buchung vorbelegen (z. B. Kassendifferenz aus dem Kassensturz) – Gegenkonto wählt der Bucher */
  vorlage?: { datum: string; text: string; betrag: number; belege?: number[] } | null;
  onClose: () => void; onDone: (text: string, warnungen: string[]) => void;
  /** Konten mit Kontoauszügen: ihre offenen Zeilen sind hier auch ohne Bankdatei buchbar */
  auszugKonten?: string[];
  /** offene Zeilen der Kontoauszüge dieses Kontos zeigen (aus dem Dialog „Kontoauszüge“) */
  auszugWunsch?: AuszugWunsch | null;
  /** neue Ansicht: angefangene Kontierungen beim Einlesen übernehmen und laufend merken */
  entwuerfe?: boolean;
}

export function useBankimport({ open, modus, start, konten, bankkonten, manuellKonten, rechnungen, vorlage, onClose, onDone, entwuerfe = false, auszugKonten = [], auszugWunsch = null }: BankimportProps) {
  const hinterlegt = modus === 'bank' ? [...new Set([...bankkonten, ...auszugKonten])] : manuellKonten;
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

  // ---- offene Zeilen abgelegter Kontoauszüge: Konten ohne Bankdatei zeigen sie gleich, die anderen auf Wunsch
  const nurAuszug = !manuell && !!konto && !bankkonten.includes(konto);
  const [wunsch, setWunsch] = useState<AuszugWunsch | null>(auszugWunsch);
  const [auszugOffen, setAuszugOffen] = useState<Record<string, number>>({});
  const [ausAuszug, setAusAuszug] = useState(false);
  const kontoJetzt = useRef(konto);
  kontoJetzt.current = konto;
  const auszugZaehlen = () => api.get<{ konten: { konto: string; anzahl: number }[] }>(`${F}/auszuege/offen`)
    .then((r) => setAuszugOffen(Object.fromEntries(r.konten.map((k) => [k.konto, k.anzahl])))).catch((e) => setError((e as Error).message));
  async function auszugLaden() {
    const k = kontoJetzt.current;
    setBusy(true); setError(null);
    try {
      await merken.current();
      const d = await api.post<BankDatei & { leer?: boolean }>(`${F}/bank/auszug`, { konto: k });
      if (k !== kontoJetzt.current) return;
      if (d.leer) { setDatei(null); setRows([]); } else anzeigen(d);
      setAusAuszug(!d.leer);
    } catch (e) {
      if (k === kontoJetzt.current) setError((e as Error).message);
    } finally {
      if (k === kontoJetzt.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!open || manuell || !auszugWunsch) return;
    setWunsch(auszugWunsch); setKonto(auszugWunsch.konto);
  }, [open, auszugWunsch?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setAusAuszug(false); if (open && konto && (nurAuszug || (!manuell && wunsch?.konto === konto))) void auszugLaden(); }, [open, konto, modus, wunsch?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && !manuell) void auszugZaehlen(); }, [open, modus]); // eslint-disable-line react-hooks/exhaustive-deps
  // gerade abgelegte oder von Hand zugeordnete Auszüge
  useAuszuegeGespeichert(() => { if (!open || manuell) return; void auszugZaehlen(); if (nurAuszug || ausAuszug) void auszugLaden(); });

  // ---- angefangene Kontierungen (neue Ansicht): Vergleich mit dem Vorschlag des Imports, Änderungen gehen verzögert an den Server
  const grund = useRef(new Map<number, string>());
  const gemerkt = useRef(new Map<number, string>());
  const merken = useRef<() => Promise<unknown>>(async () => undefined);
  merken.current = () => {
    const p: Promise<unknown>[] = [];
    if (!entwuerfe || !datei) return Promise.resolve();
    for (const r of rows) {
      if (!r.neu || !r.schluessel) continue;
      const s = stempel(r);
      if (gemerkt.current.get(r.uid) === s) continue;
      const alt = gemerkt.current.get(r.uid);
      gemerkt.current.set(r.uid, s);
      p.push(api.put(`${F}/bank/entwurf`, { konto: datei.konto, schluessel: r.schluessel, daten: s === grund.current.get(r.uid) ? null : entwurfAus(r) })
        .catch((e) => { if (alt !== undefined) gemerkt.current.set(r.uid, alt); setError(`Angefangene Kontierung nicht gespeichert: ${(e as Error).message}`); }));
    }
    return Promise.all(p);
  };
  useEffect(() => {
    if (!entwuerfe) return;
    const t = setTimeout(() => { void merken.current(); }, 700);
    return () => clearTimeout(t);
  }, [rows, entwuerfe]);
  // beim Verlassen der Seite sofort sichern, nicht erst nach der Wartezeit
  useEffect(() => () => { void merken.current(); }, []);

  function anzeigen(d: BankDatei) {
    setDatei(d);
    // die Automatik hat beim Einlesen schon gebucht: Liste dahinter auffrischen, der Dialog bleibt für den Rest offen
    if (d.automatik?.gebucht) onDone(d.automatik.text, d.automatik.warnungen);
    const zeilen = d.umsaetze.map((u): Row => ({
      uid: uid++, sel: u.status === 'neu' && !u.auszug?.hinweis, neu: u.status === 'neu', datum: u.datum, text: u.buchungsText, name: u.name, zweck: u.zweck,
      betrag: u.betrag, betragEingabe: betragText(u.betrag), statusText: u.statusText, herkunft: u.herkunft, art: u.art,
      positionen: u.positionen.length ? u.positionen.map((p, i) => pos(p.gkonto, i === 0 ? 0 : p.betrag, p.text ?? '', p.rgnr ?? null, i > 0 && !!p.abzug, p.oz ?? null)) : [pos()],
      summenmodus: false, belege: u.belegVorschlag?.doks ?? [], belegText: u.belegVorschlag?.text ?? '', notiz: '', laufid: u.laufid,
      rueck: u.rueck ?? null, sicher: u.sicher,
      sicherText: u.sicherGrund ? `${u.sicher ? 'Sicherer Treffer' : 'Bitte prüfen'}: ${u.sicherGrund}` : '', zahlerIban: u.zahlerIban ?? null, zahlerText: u.zahlerText ?? '',
      vorschlag: { quelle: u.quelle ?? null, konten: u.positionen.map((p) => p.gkonto), rechnungen: u.positionen.map((p) => p.rgnr ?? '').filter(Boolean) },
      schluessel: u.schluessel ?? null, auszug: u.auszug ? { id: u.auszug.id, pos: u.auszug.pos } : null, stand: '',
    }));
    grund.current = new Map(zeilen.map((r) => [r.uid, stempel(r)]));
    const mit = entwuerfe ? zeilen.map((r, i) => entwurfAnwenden(r, d.umsaetze[i], d)) : zeilen;
    gemerkt.current = new Map(mit.map((r) => [r.uid, stempel(r)]));
    setRows(mit);
  }

  async function dateiLaden(f: File) {
    setBusy(true); setError(null);
    try {
      await merken.current();
      anzeigen(await api.post<BankDatei>(`${F}/bank/lesen`, { konto, data: await dateiLesen(f), automatik: true }));
      setAusAuszug(false);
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

  async function abgerufeneLaden(neuAbrufen: boolean, automatik = true) {
    if (!abrufZiel) return;
    setBusy(true); setError(null);
    try {
      await merken.current();
      const hinweise: string[] = [];
      if (neuAbrufen) {
        const r = await bank.starten({ art: 'abrufen', verbindung: abrufZiel.zugang });
        hinweise.push(r.text, ...r.hinweise);
      }
      const d = await api.post<BankDatei>(`${F}/bank/eingang`, { konto, iban: abrufPassend ? null : abrufZiel.ibanRoh, von: abrufVon, automatik });
      anzeigen({ ...d, hinweise: [...hinweise, ...d.hinweise] });
      setAusAuszug(false);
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
    herkunft: '', art: 'hand', positionen: [pos()], summenmodus: false, belege: [], belegText: '', notiz: '', laufid: null, rueck: null, zahlerIban: null, zahlerText: '', sicher: false, sicherText: '', schluessel: null, stand: '', vorschlag: null });
  const neueZeile = (vorlage?: Row) => setRows((l) => [...l, vorlage
    ? { ...vorlage, uid: uid++, belege: [], belegText: '', notiz: '', statusText: `Kopie von ${vorlage.text}`, laufid: null, rueck: null, zahlerIban: null, zahlerText: '', sicher: false, sicherText: '', schluessel: null, stand: '', vorschlag: null }
    : leer()]);

  // leere, unberührte Erfasszeilen zählen nicht
  const unberuehrt = (r: Row) => manuell && !r.text.trim() && !r.betrag && r.positionen.every((p) => !p.gkonto && !p.eingabe);
  const ausgewaehlt = rows.filter((r) => r.neu && r.sel && !unberuehrt(r));
  /** sichere, unveränderte und angehakte Treffer – auch ohne eingeschaltete Automatik mit einem Klick buchbar */
  const sichere = manuell ? [] : ausgewaehlt.filter((r) => r.sicher && r.art !== 'hand');
  const summeNeu = Math.round(ausgewaehlt.reduce((s, r) => s + berechnet(r).betrag, 0) * 100) / 100;
  const saldoNeu = datei ? Math.round((datei.saldoFi + summeNeu) * 100) / 100 : kontostand ? Math.round((kontostand.betrag + summeNeu) * 100) / 100 : null;
  const differenz = datei?.endsaldo !== null && datei && saldoNeu !== null ? Math.round((datei.endsaldo! - saldoNeu) * 100) / 100 : null;
  const sichtbar = rows.filter((r) => r.neu || gebuchtZeigen);

  const laeuft = useRef(false);
  async function buchen(auswahl: Row[]) {
    // ein zweiter Klick, bevor die Oberfläche den Knopf sperrt, tut nichts (der Server lehnt doppelte Umsätze zusätzlich ab)
    if (laeuft.current || !auswahl.length) return;
    laeuft.current = true;
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ text: string; warnungen: string[] }>(`${F}/buchen`, {
        konto, modus, iban: datei?.iban ?? null,
        umsaetze: auswahl.map((x) => {
          const b = berechnet(x);
          return { datum: x.datum, text: x.text, betrag: b.betrag, positionen: b.positionen, belege: x.belege, notiz: x.notiz || null, laufid: x.laufid,
            rueck: x.rueck ? { laufid: x.rueck.laufid, e2e: x.rueck.e2e } : null, zahlerIban: x.zahlerIban, vorschlag: x.vorschlag, schluessel: x.schluessel, auszug: x.auszug ?? null,
            gebuehrGeprueft: !!gebuehrFrage(x) && !gebuehrOffen(x) };
        }),
      });
      onDone(datei?.endsaldo !== null && datei ? `${r.text} · Endsaldo Bank ${eur(datei.endsaldo)}` : r.text, r.warnungen);
      if (!manuell) void auszugZaehlen();
      const fertig = new Set(auswahl.map((x) => x.uid));
      // Gebuchtes wandert immer nach „Schon gebucht“: die Seite der neuen Ansicht bleibt auch offen, wenn nichts mehr übrig ist
      const summe = auswahl.reduce((s, x) => s + berechnet(x).betrag, 0);
      setRows((l) => l.map((x) => (fertig.has(x.uid) ? { ...x, neu: false, statusText: 'gerade gebucht' } : x)));
      setDatei((f) => (f ? { ...f, saldoFi: Math.round((f.saldoFi + summe) * 100) / 100,
        // der Hinweis „Probelauf: … wäre gebucht worden“ ist mit dem Buchen überholt
        automatik: f.automatik?.modus === 'PROBE' ? null : f.automatik } : f));
      if (manuell || !rows.some((x) => x.neu && !fertig.has(x.uid))) onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      laeuft.current = false;
      setBusy(false);
    }
  }

  const rgOptionen = useMemo(() => rechnungen.map((r) => ({ key: r.rgnr_txt, text: `${r.rgnr_txt} – ${r.kunde} · offen ${eur(r.offen)} von ${eur(r.betrag)}` })), [rechnungen]);

  /** Konto wechseln, ohne die letzten Eingaben zu verlieren */
  const kontoWechseln = (k: string) => { void merken.current(); setWunsch(null); setBusy(false); setKonto(k); };

  return {
    nurAuszug, ausAuszug, auszugOffen: auszugOffen[konto] ?? 0, auszugLaden, auszugGewuenscht: wunsch?.konto === konto, kontoWechseln, geldkonten, ungueltig, konto, setKonto, datei, rows, setRows, gebuchtZeigen, setGebuchtZeigen, kontostand, error, setError, busy, belegFuer,
    setBelegFuer, manuell, dateiLaden, abrufAn, abrufKonten, abrufIban, setAbrufIban, abrufVon, setAbrufVon, zugang, setZugang, bank, ladeAbrufKonten, abrufPassend,
    abrufFrei, abrufZiel, abgerufeneLaden, upd, updPos, neueZeile, ausgewaehlt, sichere, summeNeu, saldoNeu, differenz, sichtbar, buchen, rgOptionen,
  };
}
