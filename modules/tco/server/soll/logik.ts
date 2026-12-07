import { BusinessError } from '../../../../server/src/errors.js';
import {
  bicGueltig, faelligkeitVorschlag, glaeubigerIdGueltig, ibanGueltig, normalisieren, pain008, referenzGueltig, sepaText,
  type Lastschrift, type Meldung,
} from '../../../../server/src/lib/sepa.js';
import type { Db, Verein } from '../verein.js';
import { dat, heute, runden } from '../format.js';

/**
 * Sollstellung – Port von ZCL_TCO_SOLLSTELLUNG.
 * Vorschlag je Sollmonat, Lastschriftlauf mit pain.008, Storno. Die Verbuchung erfolgt ausschließlich
 * in FI Belege: der Bankimport erkennt die Sammelgutschrift (Summe, Fälligkeit ±14 Tage) und bucht sie
 * als Splitbuchung je Position; ein Storno dort setzt den Lauf zurück.
 */

export const STATUS: Record<string, { text: string; state: 'None' | 'Information' | 'Critical' | 'Positive' | 'Negative' }> = {
  E: { text: 'Datei erzeugt', state: 'Information' },
  Z: { text: 'Zahlung eingegangen', state: 'Critical' },
  V: { text: 'Verbucht', state: 'Positive' },
  S: { text: 'Storniert', state: 'Negative' },
};
const ART = { mitglied: 'MB', jugend: 'JT', spende: 'SP', verzehr: 'VZ', forderung: 'FO' } as const;

/** Adressnummer vergleichbar machen: numerisch auf 10 Stellen, „0000000000“/leer = keine */
export function adrKey(a: unknown): string {
  const t = String(a ?? '').trim();
  if (!t) return '';
  if (/^\d+$/.test(t)) return Number(t) === 0 ? '' : t.padStart(10, '0');
  return t;
}
export const BEITRAGSART_TEXT: Record<string, string> = { MB: 'Mitgliedsbeitrag', JT: 'Jugendtraining', SP: 'Spende', VZ: 'Verzehr Clubhaus', FO: 'Sonstige Forderung' };

// ---------------------------------------------------------------- Gläubigerdaten
/**
 * IBAN und BIC gehören dem Verein (Einstellungen → Verein und Bank, #232 E3) und werden hier nur gelesen.
 * `abweichend`: Aus der Zeit der doppelten Pflege steht in den Gläubigerdaten noch eine andere IBAN – sie gilt weiter
 * für die Lastschrift, bis der Kassenwart entscheidet (vereinskontoVerwenden). `iban_verein` ist dann die des Vereins.
 */
export interface Konfig { gl_name: string; iban: string; bic: string; gl_id: string; bankkonto: string; vorlauf: number; abweichend: boolean; iban_verein: string }
/** was sich in den Gläubigerdaten pflegen lässt */
export type KonfigEingabe = Pick<Konfig, 'gl_name' | 'gl_id' | 'bankkonto' | 'vorlauf'>;

export async function konfigLesen(db: Db, v: Verein): Promise<Konfig> {
  const [c] = await db`select gl_name, iban, bic, gl_id, bankkonto, vorlauf from tco.soll_cfg where cfgid = 'TCO'`;
  const eigen = normalisieren(c?.iban ?? '');
  const verein = normalisieren(v.iban ?? '');
  const abweichend = !!eigen && eigen !== verein;
  return {
    gl_name: c?.gl_name ?? v.name ?? '', iban: abweichend ? eigen : verein, bic: normalisieren((abweichend ? c?.bic : v.bic) ?? ''), gl_id: c?.gl_id ?? '',
    bankkonto: c?.bankkonto ?? '1200', vorlauf: c?.vorlauf ?? 2, abweichend, iban_verein: verein,
  };
}

/** fehlende Pflichtangaben für die Datei */
export function konfigFehlt(c: Konfig): string[] {
  return [
    !c.gl_name && 'Name', !c.iban ? 'IBAN (Verein und Bank)' : !ibanGueltig(c.iban) && 'gültige IBAN (Verein und Bank)',
    !c.gl_id && 'Gläubiger-ID', !c.bankkonto && 'Bankkonto FI',
  ].filter(Boolean) as string[];
}

/** Entscheidung bei abweichender IBAN: Die Lastschrift zieht ab jetzt über das Konto des Vereins ein */
export async function vereinskontoVerwenden(tx: Db, benutzer: string): Promise<void> {
  await tx`update tco.soll_cfg set iban = null, bic = null, aenam = ${benutzer}, aedat = current_date where cfgid = 'TCO'`;
}

export async function konfigSpeichern(tx: Db, c: KonfigEingabe, benutzer: string) {
  const k = { ...c, gl_id: normalisieren(c.gl_id), gl_name: c.gl_name.trim() };
  const f: string[] = [];
  if (k.gl_id && !glaeubigerIdGueltig(k.gl_id)) f.push(`Gläubiger-ID ${k.gl_id} ist ungültig (Format/Prüfziffer).`);
  if (k.bankkonto) {
    const [da] = await tx`select 1 from tco.fikonten where konto = ${k.bankkonto}`;
    if (!da) f.push(`Konto ${k.bankkonto} ist im Kontenplan nicht vorhanden.`);
  }
  if (f.length) throw new BusinessError(f.join(' '));
  await tx`
    insert into tco.soll_cfg (cfgid, gl_name, gl_id, bankkonto, vorlauf, aenam, aedat)
    values ('TCO', ${k.gl_name}, ${k.gl_id}, ${k.bankkonto}, ${k.vorlauf}, ${benutzer}, current_date)
    on conflict (cfgid) do update set gl_name = excluded.gl_name, gl_id = excluded.gl_id,
      bankkonto = excluded.bankkonto, vorlauf = excluded.vorlauf, aenam = excluded.aenam, aedat = excluded.aedat`;
}

// ---------------------------------------------------------------- Regeln
const artNorm = (a: string | null | undefined) => String(a ?? '').trim().replace(/^0+(?=\d)/, '');
export function beitragsart(art: string | null): 'MB' | 'JT' | 'SP' {
  const n = Number(artNorm(art));
  if (n === 90) return ART.jugend;
  if (Number.isFinite(n) && n >= 100) return ART.spende;
  return ART.mitglied;
}
const kontoVorschlag = (b: string) => (b === ART.jugend ? '8006' : b === ART.spende ? '8100' : '8002');
export const istBeitragsmonat = (sollper: string) => ['01', '07'].includes(sollper.slice(4, 6));

/** Turnus aus dem Vertragstext: monatlich, halbjährlich (Jan/Jul), vierteljährlich, jährlich (Jan), sonst nie */
export function turnusFaellig(turnus: string | null, monat: string): boolean {
  const t = (turnus ?? '').toLowerCase();
  if (t.includes('monat')) return true;
  if (t.includes('halb')) return monat === '01' || monat === '07';
  if (t.includes('viertel')) return ['01', '04', '07', '10'].includes(monat);
  if (t.includes('jähr') || t.includes('jaehr') || t.includes('jahr')) return monat === '01';
  return false;
}
const inLaufzeit = (d: string, beginn: string | null, ende: string | null) => !!beginn && d >= beginn && (!ende || d <= ende);

/** „Herr Max Meier“ → „Meier, Max“ (Sortierung nach Zahler) */
function sortName(inhaber: string, nachname: string, vorname: string): string {
  const inh = inhaber.trim();
  if (!inh) return `${nachname}, ${vorname}`.trim();
  if (inh.includes(',')) return inh;
  const t = inh.split(/\s+/);
  if (t.length < 2) return inh;
  let idx = t.length - 1;
  const nn = nachname.trim();
  if (nn) { const i = t.findIndex((x, j) => j >= 1 && x.includes(nn)); if (i >= 1) idx = i; }
  return `${t.slice(idx).join(' ')}, ${t.slice(0, idx).join(' ')}`;
}

/** Familienbeitrag: deckt die Mitgliedschaft der ganzen Familie ab (wie im Mitgliedsantrag am Namen der Beitragsart erkannt) */
export const istFamilienbeitrag = (name: string | null | undefined) => /famil/i.test(String(name ?? ''));

/**
 * Familien als zusammenhängende Gruppen – dieselbe Regel wie mitglieder/familie.ts: verbunden über den abweichenden
 * Zahler und über die Familienverknüpfung, auch über mehrere Schritte. Liefert je Adressnummer einen Schlüssel der Familie.
 */
export function familienGruppen(kanten: [unknown, unknown][]): (adrnr: unknown) => string {
  const eltern = new Map<string, string>();
  const wurzel = (a: string): string => {
    let w = a;
    while (eltern.has(w) && eltern.get(w) !== w) w = eltern.get(w)!;
    for (let x = a; x !== w;) { const n = eltern.get(x)!; eltern.set(x, w); x = n; }
    return w;
  };
  for (const [a0, b0] of kanten) {
    const a = adrKey(a0);
    const b = adrKey(b0);
    if (!a || !b || a === b) continue;
    const wa = wurzel(a);
    const wb = wurzel(b);
    if (wa !== wb) eltern.set(wa < wb ? wb : wa, wa < wb ? wa : wb);
  }
  return (adrnr) => { const a = adrKey(adrnr); return a ? wurzel(a) : ''; };
}

/** ein im Sollmonat fälliger Familienbeitrag (Betrag > 0) */
export interface FamilienVertrag {
  key: string; familie: string;
  /** individueller Betrag am Vertrag – bewusst gepflegte Ausnahme, wird immer eingezogen */
  indiv: boolean;
  /** Betrag, der am Vertrag steht (0 = „über den Familienbeitrag“, der Preis käme sonst aus dem Beitragsstamm) */
  vertragBetrag: number;
  /** das Mitglied zahlt selbst (kein abweichender Zahler) */
  selbstzahler: boolean; beginn: string;
  /** steht für diesen Sollmonat schon in einem Lauf */
  erledigt: boolean;
}

/**
 * Je Familie wird der Familienbeitrag nur einmal eingezogen. Haben mehrere Personen einer Familie einen Vertrag der
 * Familienart (so legen Mitgliedsantrag und Vertragsangebot die weiteren Personen an), trägt genau einer den Beitrag:
 * ein schon eingezogener oder individuell bepreister Vertrag, sonst der mit Betrag am Vertrag, sonst der des Selbstzahlers,
 * sonst der älteste. Rückgabe: Schlüssel der enthaltenen Verträge → Schlüssel des tragenden Vertrags.
 */
export function familienbeitragEnthalten(vertraege: FamilienVertrag[]): Map<string, string> {
  const out = new Map<string, string>();
  const gruppen = new Map<string, FamilienVertrag[]>();
  for (const v of vertraege) if (v.familie) gruppen.set(v.familie, [...(gruppen.get(v.familie) ?? []), v]);
  for (const g of gruppen.values()) {
    if (g.length < 2) continue;
    const rang = (v: FamilienVertrag) => [v.erledigt ? 0 : 1, v.indiv ? 0 : 1, v.vertragBetrag > 0 ? 0 : 1, v.selbstzahler ? 0 : 1];
    const sortiert = [...g].sort((a, b) => {
      const ra = rang(a);
      const rb = rang(b);
      for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
      return a.beginn.localeCompare(b.beginn) || a.key.localeCompare(b.key);
    });
    const traeger = sortiert[0];
    // schon eingezogene und individuell bepreiste Verträge bleiben, wie sie sind
    for (const v of sortiert.slice(1)) if (!v.erledigt && !v.indiv) out.set(v.key, traeger.key);
  }
  return out;
}

export interface SollPos {
  key: string; sollper: string; adrnr: string; vertragnr: string; art: string; artname: string; beitragsart: string;
  betrag: number; konto: string; mitglnr: string; mitglied_name: string; zahler_adrnr: string; zahler_name: string;
  zahler_sort: string; fi_name: string; iban: string; bic: string; mandatsref: string; mandatsdatum: string | null;
  laufid: string | null; meldung: string; state: 'Positive' | 'Critical' | 'Negative' | 'Information'; grund: string;
  /** Beitrag des Vormonats, der dort in keinem Lauf steht und jetzt mit eingezogen wird */
  nachholung?: boolean;
}

/** Vormonat eines Sollmonats (JJJJMM) */
export function vormonat(sollper: string): string {
  const j = Number(sollper.slice(0, 4));
  const m = Number(sollper.slice(4, 6));
  return m === 1 ? `${j - 1}12` : `${j}${String(m - 1).padStart(2, '0')}`;
}
const monatText = (sollper: string) => `${sollper.slice(4, 6)}/${sollper.slice(0, 4)}`;

/**
 * Vorschlag (VORSCHLAG_ERMITTELN).
 * Nachholung: Bei jeder Sollstellung wird zusätzlich der Vormonat geprüft – Beiträge, die dort fällig waren und in keinem Lauf
 * stehen (Vertrag nachträglich angelegt, Mandat oder IBAN fehlte, Position abgewählt), kommen als eigene Position
 * „<Vertragsart> MM/JJJJ“ mit dem Sollmonat des Vormonats dazu. Voraussetzung: Für den Vormonat gibt es einen nicht stornierten
 * Lauf derselben Beitragsart – sonst würde der erste Lauf nach der Übernahme oder nach einem ausgelassenen Monat alles doppelt einziehen.
 * Familienbeitrag: je Familie nur einmal (familienbeitragEnthalten) – die Verträge der weiteren Personen stehen unter
 * „Ausgeschlossen“ mit dem Grund „Im Familienbeitrag enthalten“ und werden auch nicht nachgeholt.
 */
export async function vorschlag(db: Db, sollper: string, mitMb: boolean, mitJt: boolean, faellig: string | null, mitVz = false, mitFo = false) {
  const stichtag = `${sollper.slice(0, 4)}-${sollper.slice(4, 6)}-01`;
  const vor = vormonat(sollper);
  const vorStichtag = `${vor.slice(0, 4)}-${vor.slice(4, 6)}-01`;
  const vorLaeufe = await db`select bool_or(mit_mb) as mb, bool_or(mit_jt) as jt from tco.soll_kopf
                              where sollper = ${vor} and typ = 'BEITRAG' and status <> 'S'`;
  const nachMb = mitMb && !!vorLaeufe[0]?.mb;
  const nachJt = mitJt && !!vorLaeufe[0]?.jt;
  const vtr = await db`
    select adrnr, vertragnr, art, coalesce(artname, '') as artname, coalesce(mitglnr, '') as mitglnr, sollstellung,
           vertragbegin::text as beginn, vertragende::text as ende, coalesce(betrag, 0)::float8 as betrag, zahler_adrnr, betrag_indiv
      from tco.vertraege
     where vertragbegin <= ${stichtag} and (vertragende is null or vertragende >= ${nachMb || nachJt ? vorStichtag : stichtag})`;
  const mg = new Map((await db`select * from tco.mitglieder`).map((m) => [adrKey(m.adrnr), m]));
  const sepa = new Map((await db`select adrnr, mandatsnr, status, angelegtam::text as angelegtam, gueltigbis::text as gueltigbis from tco.sepa`).map((s) => [adrKey(s.adrnr), s]));
  const familie = familienGruppen([
    ...[...mg.values()].map((m): [unknown, unknown] => [m.adrnr, m.adrnrkih]),
    ...(await db`select adrnr_a, adrnr_b from tco.familienverknuepfungen`).map((f): [unknown, unknown] => [f.adrnr_a, f.adrnr_b]),
  ]);
  const erledigt = async (per: string) => new Map((await db`select adrnr, vertragnr, laufid from tco.soll_pos where sollper = ${per}`).map((d) => [`${d.adrnr}|${d.vertragnr}`, d.laufid as string]));
  const done = await erledigt(sollper);
  const doneVor = nachMb || nachJt ? await erledigt(vor) : new Map<string, string>();
  const beitraege = new Map((await db`select art, erloeskonto from tco.beitrag`).map((b) => [artNorm(b.art), b.erloeskonto as string | null]));
  const preise = await db`select art, gueltig_ab::text as ab, gueltig_bis::text as bis, betrag::float8 as betrag from tco.beitrag_pr`;
  const preis = (art: string, d: string) => preise.find((p) => artNorm(p.art) === artNorm(art) && p.ab <= d && (!p.bis || p.bis >= d));

  const pos: SollPos[] = [];
  const excl: SollPos[] = [];
  /** Verträge eines Sollmonats prüfen; `nach` = Nachholung des Vormonats */
  const sammeln = (per: string, tag: string, nach: boolean) => {
    const monat = per.slice(4, 6);
    const p0: SollPos[] = [];
    const e0: SollPos[] = [];
    const erl = nach ? doneVor : done;
    /** im Sollmonat fällige Verträge mit ihrem Betrag (Beitragsstamm maßgeblich, individueller Betrag nur als Ausnahme) */
    const faellige = vtr.flatMap((v) => {
      if (!inLaufzeit(tag, v.beginn, v.ende)) return [];
      const bart = beitragsart(v.art);
      if (nach ? (bart === ART.jugend ? !nachJt : !nachMb) : (bart === ART.jugend ? !mitJt : !mitMb)) return [];
      const betrag = runden(v.betrag_indiv ? v.betrag : preis(v.art, tag)?.betrag ?? v.betrag);
      if (betrag <= 0 || !turnusFaellig(v.sollstellung, monat)) return [];
      return [{ v, bart, betrag, schluessel: `${v.adrnr}|${v.vertragnr}` }];
    });
    // Familienbeitrag nur einmal je Familie
    const enthalten = familienbeitragEnthalten(faellige.filter((f) => f.bart === ART.mitglied && istFamilienbeitrag(f.v.artname)).map((f) => {
      const m = mg.get(adrKey(f.v.adrnr));
      const selbst = adrKey(f.v.adrnr);
      return {
        key: f.schluessel, familie: familie(f.v.adrnr), indiv: !!f.v.betrag_indiv, vertragBetrag: Number(f.v.betrag) || 0, beginn: f.v.beginn ?? '',
        selbstzahler: !!m && [adrKey(f.v.zahler_adrnr), adrKey(m.adrnrkih)].every((z) => !z || z === selbst), erledigt: erl.has(f.schluessel),
      };
    }));
    const nameVon = new Map(faellige.map((f) => { const m = mg.get(adrKey(f.v.adrnr)); return [f.schluessel, m ? `${m.vorname ?? ''} ${m.nachname ?? ''}`.trim() : '']; }));
    for (const { v, bart, betrag, schluessel } of faellige) {
      if (nach && doneVor.has(schluessel)) continue; // im Vormonat abgerechnet
      const p: SollPos = {
        key: nach ? `${schluessel}|${per}` : schluessel, sollper: per, adrnr: v.adrnr, vertragnr: v.vertragnr, art: artNorm(v.art),
        artname: nach ? `${v.artname.trim()} ${monatText(per)}` : v.artname.trim(),
        beitragsart: bart, betrag, konto: beitraege.get(artNorm(v.art)) || kontoVorschlag(bart), mitglnr: String(v.mitglnr).replace(/^0+/, ''),
        mitglied_name: '', zahler_adrnr: '', zahler_name: '', zahler_sort: '', fi_name: '', iban: '', bic: '', mandatsref: '',
        mandatsdatum: null, laufid: null, meldung: '', state: 'Positive', grund: '', ...(nach ? { nachholung: true } : {}),
      };
      const m = mg.get(adrKey(v.adrnr));
      if (!m) { e0.push({ ...p, meldung: 'Mitglied nicht gefunden', state: 'Negative', grund: 'Mitglied nicht gefunden' }); continue; }
      p.mitglied_name = `${m.nachname ?? ''}, ${m.vorname ?? ''}`;
      const traeger = enthalten.get(schluessel);
      if (traeger) {
        // nichts geschuldet – bei der Nachholung deshalb auch kein Eintrag
        if (!nach) e0.push({ ...p, state: 'Information', grund: 'Im Familienbeitrag enthalten', meldung: `Im Familienbeitrag von ${nameVon.get(traeger) || 'der Familie'} enthalten` });
        continue;
      }
      // Nachholung: Der Beitrag ist im Vormonat entstanden – ein inzwischen beendeter Vertrag schließt ihn nicht aus
      if (!nach && faellig && !inLaufzeit(faellig, v.beginn, v.ende)) {
        e0.push({ ...p, state: 'Negative', grund: 'Einzugsdatum außerhalb der Vertragslaufzeit',
          meldung: `Einzugsdatum ${dat(faellig)} außerhalb der Vertragslaufzeit (${dat(v.beginn)} - ${v.ende ? dat(v.ende) : 'unbefristet'})` });
        continue;
      }
      // Austritt zählt zum Monat des Beitrags, das Mandat muss zum Einzug gelten
      const erg = zahlerPruefen(p, m, v.zahler_adrnr, bart, { mg, sepa, done: nach ? doneVor : done, stichtag: tag, mandatStichtag: stichtag });
      if ('excl' in erg) e0.push(erg.excl);
      else {
        if (nach && !erg.pos.meldung) { erg.pos.meldung = `Nachholung ${monatText(per)} – im Vormonat nicht abgerechnet`; erg.pos.state = 'Information'; }
        p0.push(erg.pos);
      }
    }
    return { p0, e0 };
  };
  const akt = sammeln(sollper, stichtag, false);
  pos.push(...akt.p0);
  excl.push(...akt.e0);
  if (nachMb || nachJt) {
    const nach = sammeln(vor, vorStichtag, true);
    pos.push(...nach.p0);
    // Nicht einziehbare Nachholungen nur zeigen, wenn der Vertrag im Sollmonat selbst nicht mehr vorkommt –
    // sonst stünde jeder Barzahler doppelt in der Liste (der Grund steht dort schon)
    const bekannt = new Set([...akt.p0, ...akt.e0].map((x) => `${x.adrnr}|${x.vertragnr}`));
    for (const e of nach.e0) {
      if (bekannt.has(`${e.adrnr}|${e.vertragnr}`)) continue;
      excl.push({ ...e, meldung: `Nachholung ${monatText(vor)}: ${e.meldung}` });
    }
  }

  // Verzehrabrechnungen Clubhaus (Sammelabrechnungen mit Zahlart Lastschrift, noch in keinem Lauf)
  if (mitVz) {
    const belege = await db`select b.rgnr, b.adrnr, b.monat, b.betrag::float8 as betrag, coalesce(nullif(c.erloeskonto, ''), '8400') as konto
                              from tco.vz_belege b left join tco.vz_cfg c on c.id = 1
                             where b.art = 'SAMMEL' and b.status = 'GESTELLT' and b.zahlart = 'LASTSCHRIFT' and b.laufid is null and b.datum <= ${stichtag}::date + interval '1 month'
                             order by b.rgnr`;
    for (const b of belege) {
      const p: SollPos = {
        key: `${b.adrnr}|${b.rgnr}`, sollper, adrnr: b.adrnr, vertragnr: b.rgnr, art: 'VZ', artname: `Verzehr Clubhaus ${b.monat.slice(4, 6)}/${b.monat.slice(0, 4)}`,
        beitragsart: ART.verzehr, betrag: runden(Number(b.betrag)), konto: b.konto, mitglnr: '',
        mitglied_name: '', zahler_adrnr: '', zahler_name: '', zahler_sort: '', fi_name: '', iban: '', bic: '', mandatsref: '',
        mandatsdatum: null, laufid: null, meldung: '', state: 'Positive', grund: '',
      };
      const m = mg.get(adrKey(b.adrnr));
      if (!m) { excl.push({ ...p, meldung: 'Mitglied nicht gefunden', state: 'Negative', grund: 'Mitglied nicht gefunden' }); continue; }
      p.mitglied_name = `${m.nachname ?? ''}, ${m.vorname ?? ''}`;
      p.mitglnr = String(m.mitglnrn ?? '').replace(/^0+/, '');
      const erg = zahlerPruefen(p, m, null, ART.verzehr, { mg, sepa, done, stichtag });
      if ('excl' in erg) excl.push(erg.excl); else pos.push(erg.pos);
    }
  }
  // Sonstige Forderungen (z. B. nicht geleistete Arbeitsstunden): offen und in keinem Lauf. Vertragsnummer „FO<id>“.
  if (mitFo) {
    const offene = await db`select id, adrnr, text, betrag::float8 as betrag, konto from tco.soll_forderungen where status = 'OFFEN' and laufid is null order by id`;
    for (const f of offene) {
      const nr = `FO${f.id}`;
      const p: SollPos = {
        key: `${f.adrnr}|${nr}`, sollper, adrnr: f.adrnr, vertragnr: nr, art: 'FO', artname: f.text, beitragsart: ART.forderung, betrag: runden(Number(f.betrag)),
        konto: f.konto, mitglnr: '', mitglied_name: '', zahler_adrnr: '', zahler_name: '', zahler_sort: '', fi_name: '', iban: '', bic: '', mandatsref: '',
        mandatsdatum: null, laufid: null, meldung: '', state: 'Positive', grund: '',
      };
      const m = mg.get(adrKey(f.adrnr));
      if (!m) { excl.push({ ...p, meldung: 'Mitglied nicht gefunden', state: 'Negative', grund: 'Mitglied nicht gefunden' }); continue; }
      p.mitglied_name = `${m.nachname ?? ''}, ${m.vorname ?? ''}`;
      p.mitglnr = String(m.mitglnrn ?? '').replace(/^0+/, '');
      const erg = zahlerPruefen(p, m, null, ART.forderung, { mg, sepa, done, stichtag });
      if ('excl' in erg) excl.push(erg.excl); else pos.push(erg.pos);
    }
  }
  pos.sort((a, b) => a.zahler_sort.localeCompare(b.zahler_sort, 'de') || a.zahler_adrnr.localeCompare(b.zahler_adrnr)
    || a.mitglied_name.localeCompare(b.mitglied_name, 'de') || a.beitragsart.localeCompare(b.beitragsart) || a.vertragnr.localeCompare(b.vertragnr));
  excl.sort((a, b) => a.grund.localeCompare(b.grund) || a.mitglied_name.localeCompare(b.mitglied_name, 'de'));
  return { pos, excl };
}


/** Zahler, Bankverbindung und SEPA-Mandat prüfen (gemeinsam für Verträge und Verzehrabrechnungen) */
function zahlerPruefen(p: SollPos, m: Record<string, any>, zahlerAdrnr: unknown, bart: string,
  k: { mg: Map<string, Record<string, any>>; sepa: Map<string, Record<string, any>>; done: Map<string, string>; stichtag: string; mandatStichtag?: string }): { pos: SollPos } | { excl: SollPos } {
    // Zahler: explizit am Vertrag (≠ Mitglied), sonst abweichender Zahler des Mitglieds, sonst das Mitglied.
    // Ein Vertrag, der das Mitglied selbst als Zahler nennt, gilt als „ohne abweichenden Zahler“.
    let z = m;
    const mAdr = adrKey(m.adrnr);
    const vAdr = adrKey(zahlerAdrnr);
    const vtrZahler = !!vAdr && vAdr !== mAdr;
    const kih = adrKey(m.adrnrkih);
    if (vtrZahler) {
      const zz = k.mg.get(vAdr);
      if (!zz) {
        return { excl: ({ ...p, state: 'Negative', grund: 'Zahler am Vertrag nicht gefunden', meldung: `Zahler ${vAdr.replace(/^0+/, '')} am Vertrag nicht gefunden` }) };
      }
      z = zz;
    } else if (kih && kih !== mAdr) {
      const zz = k.mg.get(kih);
      if (!zz) {
        return { excl: ({ ...p, state: 'Negative', grund: 'Abweichender Zahler nicht gefunden', meldung: `Abweichender Zahler ${kih.replace(/^0+/, '')} des Mitglieds nicht gefunden` }) };
      }
      z = zz;
    }
    p.zahler_adrnr = z.adrnr;
    let inhaber = String((vtrZahler ? z.abwkontoinh : m.abwkontoinh) ?? '').trim();
    if (!inhaber && !vtrZahler && z.adrnr !== m.adrnr) inhaber = String(z.abwkontoinh ?? '').trim();
    inhaber = inhaber.replace(/^(Herr|Frau)\s+/, '');
    p.zahler_name = inhaber || `${z.vorname ?? ''} ${z.nachname ?? ''}`.trim();
    p.zahler_sort = sortName(p.zahler_name, z.nachname ?? '', z.vorname ?? '');
    p.fi_name = sepaText(`${z.nachname ?? ''} ${z.vorname ?? ''}`, 40).toUpperCase();
    p.iban = normalisieren(z.iban1);
    p.bic = normalisieren(z.bic1);
    let s = k.sepa.get(adrKey(z.adrnr));
    if (!s && !vtrZahler) s = k.sepa.get(mAdr);
    if (s) { p.mandatsref = String(s.mandatsnr ?? '').trim(); p.mandatsdatum = s.angelegtam; }
    const zahlart = vtrZahler && z.zahlungsart ? z.zahlungsart : m.zahlungsart || z.zahlungsart;

    const lauf = k.done.get(`${p.adrnr}|${p.vertragnr}`);
    let meldung = '';
    let state: SollPos['state'] = 'Negative';
    let grund = '';
    if (lauf) { meldung = `Bereits eingezogen (Lauf ${Number(lauf)})`; state = 'Information'; grund = 'Bereits eingezogen'; p.laufid = lauf; }
    else if (bart !== ART.jugend && m.austritt && m.austritt < k.stichtag) { meldung = `Ausgetreten zum ${dat(String(m.austritt).slice(0, 10))}`; state = 'Critical'; grund = 'Mitglied ausgetreten'; }
    else if (zahlart !== 'L') { meldung = `Keine Lastschrift (Zahlungsart "${zahlart ?? ''}")`; state = 'Critical'; }
    else if (!p.iban) meldung = 'IBAN fehlt';
    else if (!ibanGueltig(p.iban)) meldung = `IBAN ${p.iban} ungültig`;
    else if (!p.mandatsref) meldung = 'Mandatsreferenz fehlt';
    else if (!referenzGueltig(p.mandatsref)) meldung = `Mandatsreferenz ${p.mandatsref} ungültig`;
    else if (!s || !p.mandatsdatum) meldung = 'Kein SEPA-Mandat / Mandatsdatum fehlt';
    else if (!s.status) meldung = 'SEPA-Mandat ist nicht aktiv';
    else if (s.gueltigbis && s.gueltigbis < (k.mandatStichtag ?? k.stichtag)) meldung = `SEPA-Mandat gültig bis ${dat(s.gueltigbis)}`;
    else if (p.mandatsdatum > heute()) meldung = `Mandatsdatum ${dat(p.mandatsdatum)} liegt in der Zukunft`;
    else if (!['DE', 'AT', 'BE', 'BG', 'CY', 'CZ', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IS', 'IT', 'LI', 'LT', 'LU', 'LV', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'].includes(p.iban.slice(0, 2)) && !p.bic) {
      meldung = `BIC für Konto in ${p.iban.slice(0, 2)} (außerhalb EWR) fehlt`;
    }
    if (meldung) return { excl: { ...p, meldung, state, grund: grund || meldung } };
    if (z.einzuglastmandliegtvor !== 'J' && (vtrZahler || m.einzuglastmandliegtvor !== 'J')) {
      p.meldung = 'Kennzeichen "Mandat liegt vor" nicht gesetzt';
      p.state = 'Critical';
    }
    return { pos: p };
}

export interface Tx { zahler_adrnr: string; zahler_name: string; fi_name: string; iban: string; bic: string; mandatsref: string; mandatsdatum: string; betrag: number; anzahl: number; e2e_id: string; zweck: string; positionen: string }

/** Je Zahler, Mandat und IBAN eine Lastschrift; Verwendungszweck wie in SAP */
export function lastschriften(pos: Pick<SollPos, 'zahler_adrnr' | 'zahler_name' | 'fi_name' | 'iban' | 'bic' | 'mandatsref' | 'mandatsdatum' | 'betrag' | 'mitglied_name' | 'artname'>[], laufid: string | null): Tx[] {
  const lauf = laufid ? String(Number(laufid)) : '';
  const sortiert = [...pos].sort((a, b) => a.zahler_adrnr.localeCompare(b.zahler_adrnr) || a.mandatsref.localeCompare(b.mandatsref) || a.iban.localeCompare(b.iban));
  const gruppen: (Tx & { nachname: string; vornamen: string[]; arten: string[] })[] = [];
  for (const p of sortiert) {
    let g = gruppen.find((x) => x.zahler_adrnr === p.zahler_adrnr && x.mandatsref === p.mandatsref && x.iban === p.iban);
    if (!g) {
      const nr = p.zahler_adrnr.replace(/^0+/, '');
      let e2e = lauf ? `TCO${lauf}-${nr}` : '';
      for (let n = 2; lauf && gruppen.some((x) => x.e2e_id === e2e); n++) e2e = `TCO${lauf}-${nr}-${n}`;
      g = { zahler_adrnr: p.zahler_adrnr, zahler_name: p.zahler_name, fi_name: p.fi_name, iban: p.iban, bic: p.bic, mandatsref: p.mandatsref,
        mandatsdatum: p.mandatsdatum ?? '', betrag: 0, anzahl: 0, e2e_id: e2e, zweck: '', positionen: '', nachname: '', vornamen: [], arten: [] };
      gruppen.push(g);
    }
    g.betrag = runden(g.betrag + p.betrag);
    g.anzahl++;
    const [nn, vn] = p.mitglied_name.split(', ');
    if (!g.nachname) g.nachname = (nn ?? '').trim();
    if (vn && !g.vornamen.includes(vn.trim())) g.vornamen.push(vn.trim());
    g.arten.push(p.artname);
  }
  return gruppen.map(({ nachname, vornamen, arten, ...g }) => {
    const namen = sepaText(`${nachname} ${vornamen.join('/')}`, 27).toUpperCase().replace(/[/ ]+$/, '');
    const art = sepaText(arten.join('/'), 27).toUpperCase().replace(/[/ ]+$/, '');
    return { ...g, zweck: `TC OBERTHAL ${namen} ${art} VIELEN DANK`, positionen: arten.join(', ') };
  });
}

/**
 * Lauf erzeugen (LAUF_ERZEUGEN): Vorschlag wird hier neu ermittelt (aktuelle Mandate/IBAN, E10);
 * `ohne`: abgewählte Positionen (E7). Fehler der Dateiprüfung verhindern den Lauf.
 */
export async function laufErzeugen(tx: Db, cfg: Konfig, p: { sollper: string; mitMb: boolean; mitJt: boolean; mitVz?: boolean; mitFo?: boolean; faellig: string; ohne: string[] }, benutzer: string) {
  const fehlt = konfigFehlt(cfg);
  if (fehlt.length) throw new BusinessError(`Gläubigerdaten unvollständig: ${fehlt.join(', ')}. Ohne diese Angaben kann keine Lastschriftdatei erzeugt werden.`);
  await tx`select pg_advisory_xact_lock(hashtext('tco.soll_kopf'))`;
  const v = await vorschlag(tx, p.sollper, p.mitMb, p.mitJt, p.faellig, p.mitVz ?? false, p.mitFo ?? false);
  const pos = v.pos.filter((x) => !p.ohne.includes(x.key));
  if (!pos.length) return { laufid: null, meldungen: [{ zeile: 0, zahlerNr: '', schwere: 'E', feld: 'Positionen', text: 'Keine Positionen für den Einzug vorhanden.' }] as Meldung[] };

  const [mx] = await tx`select coalesce(max(laufid::bigint), 0) + 1 as n from tco.soll_kopf where laufid ~ '^[0-9]+$'`;
  const laufid = String(mx.n).padStart(10, '0');
  const txs = lastschriften(pos, laufid);
  const jetzt = new Date();
  const d = heute();
  const zeit = `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}:${String(jetzt.getSeconds()).padStart(2, '0')}`;
  const msgid = `${dat(d)}-${zeit}`;
  const posten: Lastschrift[] = txs.map((t) => ({
    zahlerNr: t.zahler_adrnr.replace(/^0+/, ''), name: t.fi_name, iban: t.iban, bic: t.bic, mandat: t.mandatsref,
    mandatsdatum: t.mandatsdatum, betrag: t.betrag, zweck: t.zweck, endToEndId: 'NOTPROVIDED', sequenz: 'RCUR',
  }));
  const r = pain008({
    glaeubiger: { name: cfg.gl_name.toUpperCase(), iban: cfg.iban, bic: cfg.bic, glaeubigerId: cfg.gl_id },
    faellig: p.faellig, posten, heute: d, zeit, variante: 'TCO02', nachrichtenId: msgid, pmtInfPrefix: 'TCO',
  });
  if (r.fehler || !r.xml) return { laufid: null, meldungen: r.meldungen };

  const summe = runden(pos.reduce((s, x) => s + x.betrag, 0));
  await tx`
    insert into tco.soll_kopf (laufid, sollper, mit_mb, mit_jt, faellig, msgid, anz_pos, anz_tx, summe, status, ernam, erdat, erzeit, xml)
    values (${laufid}, ${p.sollper}, ${p.mitMb}, ${p.mitJt}, ${p.faellig}, ${msgid}, ${pos.length}, ${txs.length}, ${summe}, 'E',
            ${benutzer}, current_date, localtime(0), ${r.xml})`;
  const e2e = (x: SollPos) => txs.find((t) => t.zahler_adrnr === x.zahler_adrnr && t.mandatsref === x.mandatsref && t.iban === x.iban)!.e2e_id;
  const zeilen = pos.map((x) => ({
    sollper: x.sollper, adrnr: x.adrnr, vertragnr: x.vertragnr, laufid, art: x.art, artname: x.artname, beitragsart: x.beitragsart,
    betrag: x.betrag, konto: x.konto, mitglnr: x.mitglnr, mitglied_name: x.mitglied_name, zahler_adrnr: x.zahler_adrnr,
    zahler_name: x.zahler_name, fi_name: x.fi_name, iban: x.iban, bic: x.bic || null, mandatsref: x.mandatsref,
    mandatsdatum: x.mandatsdatum, e2e_id: e2e(x), status: '',
  }));
  try {
    await tx`insert into tco.soll_pos ${tx(zeilen as never)}`;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new BusinessError('Lauf konnte nicht gesichert werden (Positionen bereits eingezogen?).');
    throw e;
  }
  const vz = pos.filter((x) => x.beitragsart === ART.verzehr).map((x) => x.vertragnr);
  if (vz.length) await tx`update tco.vz_belege set laufid = ${laufid} where rgnr = any(${vz})`;
  const fo = pos.filter((x) => x.beitragsart === ART.forderung).map((x) => Number(x.vertragnr.slice(2)));
  if (fo.length) await tx`update tco.soll_forderungen set laufid = ${laufid}, geaendert_am = now() where id = any(${fo}::bigint[]) and status = 'OFFEN' and laufid is null`;
  return { laufid, meldungen: r.meldungen, anzahl: pos.length, summe };
}

export async function laeufeLesen(db: Db) {
  return db`
    select laufid, sollper, mit_mb, mit_jt, faellig::text as faellig, anz_pos, anz_tx, summe::float8 as summe, status,
           zahl_datum::text as zahl_datum, fi_datum::text as fi_datum, ernam, erdat::text as erdat, pl_doc_id,
           (select max(internenr) from tco.soll_pos p where p.laufid = k.laufid) as internenr
      from tco.soll_kopf k where typ = 'BEITRAG' order by laufid desc`;
}

export async function laufLesen(db: Db, laufid: string) {
  const [k] = await db`
    select laufid, sollper, mit_mb, mit_jt, faellig::text as faellig, msgid, anz_pos, anz_tx, summe::float8 as summe, status,
           zahl_datum::text as zahl_datum, fi_datum::text as fi_datum, ernam, erdat::text as erdat, erzeit::text as erzeit, pl_doc_id,
           xml is not null as hat_xml
      from tco.soll_kopf where laufid = ${laufid}`;
  if (!k) throw new BusinessError('Lauf nicht gefunden.');
  const pos = await db`
    select adrnr || '|' || vertragnr as key, sollper, adrnr, vertragnr, art, artname, beitragsart, betrag::float8 as betrag, konto, mitglnr,
           mitglied_name, zahler_adrnr, zahler_name, fi_name, iban, bic, mandatsref, mandatsdatum::text as mandatsdatum, e2e_id,
           status, internenr, fi_posnr
      from tco.soll_pos where laufid = ${laufid}
     order by zahler_name, zahler_adrnr, mitglied_name, beitragsart, vertragnr`;
  // Nachholungen des Vormonats: eigener Schlüssel, damit Vertrag und Nachholung im selben Lauf unterscheidbar bleiben
  for (const p of pos) if (p.sollper !== k.sollper) { p.key = `${p.key}|${p.sollper}`; p.nachholung = true; }
  return { kopf: k, pos, tx: lastschriften(pos as never, laufid) };
}

/** Storno (nur Datei erzeugt): Positionen löschen, Kopf bleibt mit Status S */
export async function laufStornieren(tx: Db, laufid: string) {
  const [k] = await tx`select status from tco.soll_kopf where laufid = ${laufid} for update`;
  if (!k) throw new BusinessError('Lauf nicht gefunden.');
  if (k.status !== 'E') throw new BusinessError(k.status === 'V' ? 'Der Lauf ist bereits in FI verbucht – bitte zuerst dort die Buchung stornieren.' : 'Stornieren ist nur vor der Verbuchung möglich.');
  await tx`delete from tco.soll_pos where laufid = ${laufid}`;
  await tx`update tco.soll_kopf set status = 'S' where laufid = ${laufid}`;
  await tx`update tco.vz_belege set laufid = null where laufid = ${laufid} and status <> 'BEZAHLT'`;
  // sonstige Forderungen (Arbeitsstunden): wieder offen für den nächsten Lauf
  await tx`update tco.soll_forderungen set laufid = null, geaendert_am = now() where laufid = ${laufid} and status = 'OFFEN'`;
  // Hallenrechnungen (Lauf der Hallen-Lastschrift): wieder für den nächsten Lauf frei
  await tx`update tco.rgkopf set laufid = null where laufid = ${laufid}`;
}

// ---------------------------------------------------------------- Zusammenspiel mit FI Belege
export interface OffenerLauf { laufid: string; typ: string; sollper: string; faellig: string | null; summe: number; anzahl: number; konto: string; text: string }

/** Offene Läufe (erzeugt, noch nicht verbucht) mit Summe der offenen Positionen und Hauptkonto */
export async function offeneLaeufe(db: Db): Promise<OffenerLauf[]> {
  const rows = await db`
    select k.laufid, k.typ, k.sollper, k.faellig::text as faellig, p.konto, sum(p.betrag)::float8 as summe, count(*)::int as n
      from tco.soll_kopf k join tco.soll_pos p on p.laufid = k.laufid and coalesce(p.status, '') = ''
     where k.status in ('E', 'Z')
     group by k.laufid, k.typ, k.sollper, k.faellig, p.konto`;
  const m = new Map<string, OffenerLauf & { max: number }>();
  for (const r of rows) {
    const l = m.get(r.laufid) ?? { laufid: r.laufid, typ: r.typ, sollper: r.sollper, faellig: r.faellig, summe: 0, anzahl: 0, konto: r.konto, max: 0, text: '' };
    l.summe = runden(l.summe + r.summe);
    l.anzahl += r.n;
    if (r.summe > l.max) { l.max = r.summe; l.konto = r.konto; }
    m.set(r.laufid, l);
  }
  return [...m.values()].map(({ max: _m, ...l }) => ({
    ...l, text: l.typ === 'HALLE'
      ? `Hallen-Lastschrift Lauf ${Number(l.laufid)} (${l.anzahl} Rechnung${l.anzahl === 1 ? '' : 'en'})`
      : `Sollstellung Lauf ${Number(l.laufid)} (${l.sollper.slice(4, 6)}/${l.sollper.slice(0, 4)}, ${l.anzahl} Positionen)`,
  })).sort((a, b) => b.laufid.localeCompare(a.laufid));
}

/** Lauf zu einer Gutschrift (LAUF_ZU_ZAHLUNG): gleiche Summe, Fälligkeit höchstens 14 Tage entfernt, nächster gewinnt */
export function laufZuZahlung(laeufe: OffenerLauf[], betrag: number, datum: string): OffenerLauf | null {
  const tage = (a: string, b: string) => Math.abs((Date.parse(a) - Date.parse(b)) / 86_400_000);
  return laeufe.filter((l) => l.summe === runden(Math.abs(betrag)) && (!l.faellig || tage(l.faellig, datum) <= 14))
    .sort((a, b) => tage(a.faellig ?? datum, datum) - tage(b.faellig ?? datum, datum))[0] ?? null;
}

/**
 * Positionen der Splitbuchung eines Laufs (Erlöskonto je Position, Text „Vertragsart/Name des Zahlers“).
 * Hallen-Lastschrift: je Rechnung eine Position auf 8003 mit Rechnungsnummer – das Buchen teilt sie nach den Erlöskonten
 * der Rechnung auf und markiert die Rechnung als bezahlt.
 */
export async function laufPositionen(db: Db, laufid: string) {
  const [k] = await db`select status, typ from tco.soll_kopf where laufid = ${laufid}`;
  if (!k) throw new BusinessError(`Sollstellung Lauf ${Number(laufid)} nicht gefunden`);
  if (!['E', 'Z'].includes(k.status)) throw new BusinessError(`Sollstellung Lauf ${Number(laufid)} ist bereits verbucht oder storniert`);
  const pos = await db`
    select sollper, adrnr, vertragnr, konto, betrag::float8 as betrag, artname, fi_name, rgnr_txt from tco.soll_pos
     where laufid = ${laufid} and coalesce(status, '') = ''
     order by zahler_name, zahler_adrnr, mitglied_name, beitragsart, vertragnr`;
  if (!pos.length) throw new BusinessError(`Sollstellung Lauf ${Number(laufid)} hat keine offenen Positionen`);
  return pos.map((p) => ({
    sollper: p.sollper as string, adrnr: p.adrnr as string, vertragnr: p.vertragnr as string, gkonto: p.konto as string, betrag: p.betrag as number,
    text: `${String(p.artname ?? '').trim()}/${p.fi_name ?? ''}`.slice(0, 60), rgnr: k.typ === 'HALLE' ? (p.rgnr_txt as string | null) : null,
  }));
}

/** Nach dem Buchen in FI: Positionen mit interner Nummer und Position der Erlöszeile versehen, Lauf verbucht */
export async function laufVerbucht(tx: Db, laufid: string, internenr: string, datum: string) {
  const pos = await laufPositionen(tx, laufid);
  const zaehler = new Map<string, number>();
  for (const p of pos) {
    const n = zaehler.get(p.gkonto) ?? 0;
    zaehler.set(p.gkonto, n + 1);
    // Hallenrechnungen werden nach Erlöskonten aufgeteilt – die Zeile der Position ist dann nicht eindeutig
    await tx`update tco.soll_pos set status = 'V', internenr = ${internenr}, fi_posnr = ${p.rgnr ? null : n}
              where laufid = ${laufid} and sollper = ${p.sollper} and adrnr = ${p.adrnr} and vertragnr = ${p.vertragnr}`;
  }
  await tx`update tco.soll_kopf set status = 'V', zahl_datum = ${datum}, fi_datum = current_date where laufid = ${laufid}`;
  // Verzehrabrechnungen des Laufs gelten mit der Verbuchung als bezahlt
  await tx`update tco.vz_belege set status = 'BEZAHLT', bezahlt_am = ${datum} where laufid = ${laufid} and status = 'GESTELLT'`;
  // sonstige Forderungen des Laufs ebenso
  await tx`update tco.soll_forderungen set status = 'BEZAHLT', bezahlt_am = ${datum}, zahlweg = 'LASTSCHRIFT', geaendert_am = now() where laufid = ${laufid} and status = 'OFFEN'`;
}

/** Storno in FI: Lauf wieder offen (FI_ZUORDNUNG_AUFHEBEN) */
export async function laufZuruecksetzen(tx: Db, internenr: string): Promise<string | null> {
  const [p] = await tx`select laufid from tco.soll_pos where internenr = ${internenr} and status = 'V' limit 1`;
  if (!p) return null;
  const [r] = await tx`select rgnr_txt from tco.soll_pos where laufid = ${p.laufid} and rueck_internenr is not null limit 1`;
  if (r) throw new BusinessError(`Zum Lauf ${Number(p.laufid)} ist eine Rücklastschrift gebucht (Hallenrechnung ${r.rgnr_txt}) – bitte zuerst diese Buchung stornieren.`);
  await tx`update tco.soll_pos set status = '', internenr = null, fi_posnr = null where laufid = ${p.laufid} and internenr = ${internenr}`;
  await tx`update tco.soll_kopf set status = 'E', zahl_datum = null, fi_datum = null where laufid = ${p.laufid} and status = 'V'`;
  await tx`update tco.vz_belege set status = 'GESTELLT', bezahlt_am = null where laufid = ${p.laufid} and status = 'BEZAHLT'`;
  await tx`update tco.soll_forderungen set status = 'OFFEN', bezahlt_am = null, zahlweg = null, geaendert_am = now() where laufid = ${p.laufid} and status = 'BEZAHLT' and zahlweg = 'LASTSCHRIFT'`;
  return p.laufid;
}

export const vorschlagFaelligkeit = faelligkeitVorschlag;
