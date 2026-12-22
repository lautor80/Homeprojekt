/**
 * FinTS 3.0 – Dialog mit der Bank (PIN/TAN): Dialog eröffnen (HKIDN/HKVVB, ggf. HKSYN für eine neue Kundensystem-ID),
 * Aufträge senden – mit HKTAN Prozess 4, wenn die Bank für den Geschäftsvorfall eine TAN verlangt –, TAN nachreichen
 * (Prozess 2) bzw. die Freigabe in der App abfragen (Prozess S, „decoupled“, z. B. SecureGo plus) und Dialog beenden (HKEND).
 *
 * Ein Dialog lebt nur im Speicher. Für die Weboberfläche hält der Aufrufer ihn zwischen zwei Anfragen fest (TAN-Eingabe),
 * höchstens wenige Minuten – die Bank beendet offene Dialoge ohnehin nach kurzer Zeit.
 *
 * Abläufe nach „FinTS Sicherheitsverfahren PIN/TAN“ (Zwei-Schritt-Verfahren, Strong Customer Authentication nach PSD2),
 * abgeglichen mit python-fints (5.0) und gitlab.com/elixir7442752/finance (FinTS.Dialog).
 */
import { antwortLesen, fehlerText, hatCode, nachrichtBauen, type Antwort, type Auftrag } from './nachricht.js';
import { parameterLesen, tanNoetig, type Bankparameter, type TanVerfahren } from './parameter.js';
import { feld, istBinaer, segment, segmente, text, type Segment } from './wire.js';

/** Übertragung: Byte-String hin, Byte-String zurück (Tests setzen eine nachgebaute Bank ein) */
export type Transport = (url: string, nachricht: string) => Promise<string>;

/** HTTPS-Übertragung: Nachricht Base64-kodiert im Rumpf (FinTS-Standard für PIN/TAN) */
export const httpsTransport: Transport = async (url, nachricht) => {
  const res = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'text/plain; charset=ISO-8859-1' },
    body: Buffer.from(nachricht, 'latin1').toString('base64'), signal: AbortSignal.timeout(60_000),
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`Bankserver antwortet mit HTTP ${res.status}${t ? `: ${t.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`);
  return Buffer.from(t.replace(/\s/g, ''), 'base64').toString('latin1');
};

export interface Zugang {
  /** FinTS-Adresse der Bank (https://…) */
  url: string;
  blz: string;
  /** Anmeldename bzw. VR-NetKey/Alias */
  benutzer: string;
  /** Kunden-ID, falls abweichend vom Anmeldenamen */
  kundenId?: string | null;
  pin: string;
  /** registrierte Produktbezeichnung (fints.org) */
  produktId: string;
  produktVersion?: string;
}

export interface Zustand {
  systemId: string;
  parameter: Bankparameter;
  /** gewähltes TAN-Verfahren (Sicherheitsfunktion) */
  tanVerfahren: string | null;
  tanMedium: string | null;
}

export interface TanAnfrage {
  /** Freigabe in der App (keine TAN-Eingabe) */
  decoupled: boolean;
  text: string;
  /** Auftragsreferenz der Bank */
  referenz: string;
  /** Grafik (photoTAN/QR) als Data-URL, sonst null */
  bild: string | null;
  /** Flickercode/HHD-Daten (chipTAN) als Text, sonst null */
  hhd: string | null;
  verfahren: string;
}

export class FintsFehler extends Error {
  constructor(message: string, public codes: string[] = []) { super(message); }
}

/** Ergebnis eines Schritts: fertig (Antwort) oder TAN/Freigabe nötig */
export type Schritt = { art: 'ok'; antwort: Antwort } | { art: 'tan'; tan: TanAnfrage; antwort: Antwort };

const PIN_FALSCH = ['9340', '9931', '9942', '9910'];

export class Dialog {
  dialogId = '0';
  nachrichtNr = 1;
  /** letzte Antwort der Bank */
  letzte: Antwort | null = null;
  /** Geschäftsvorfall, für den die offene TAN-Anfrage gilt */
  private tanSegment: string | null = null;
  private offen = false;

  constructor(public zugang: Zugang, public zustand: Zustand, private transport: Transport = httpsTransport) {}

  get verfahren(): TanVerfahren | null {
    return this.zustand.parameter.tanVerfahren.find((v) => v.code === this.zustand.tanVerfahren) ?? null;
  }
  /** Sicherheitsfunktion für die Nachricht: gewähltes Verfahren, sonst Ein-Schritt (nur für die Synchronisierung) */
  private get funktion() { return this.zustand.tanVerfahren ?? '999'; }

  private hktan(prozess: '4', segTyp: string): Auftrag;
  private hktan(prozess: '2' | 'S', segTyp: string | null, referenz: string): Auftrag;
  private hktan(prozess: '4' | '2' | 'S', segTyp: string | null, referenz?: string): Auftrag {
    const v = this.zustand.parameter.tanVersion >= 7 ? 7 : 6;
    if (prozess === '4') {
      const medium = this.verfahren?.mediumNoetig ? this.zustand.tanMedium : null;
      return { typ: 'HKTAN', version: v, daten: ['4', segTyp, null, null, null, null, null, null, null, null, medium] };
    }
    return { typ: 'HKTAN', version: v, daten: [prozess, prozess === 'S' ? segTyp : null, null, null, referenz!, 'N'] };
  }

  private async austausch(auftraege: Auftrag[], tan: string | null = null): Promise<Antwort> {
    const nachricht = nachrichtBauen({
      dialogId: this.dialogId, nachrichtNr: this.nachrichtNr, auftraege,
      sicherung: { blz: this.zugang.blz, benutzer: this.zugang.benutzer, systemId: this.zustand.systemId, pin: this.zugang.pin, tan, funktion: this.funktion },
    });
    const a = antwortLesen(await this.transport(this.zugang.url, nachricht));
    this.letzte = a;
    if (a.dialogId && a.dialogId !== '0') this.dialogId = a.dialogId;
    this.nachrichtNr++;
    this.zustand.parameter = parameterLesen(a.segmente, this.zustand.parameter);
    const syn = segment(a.segmente, 'HISYN');
    if (syn && text(feld(syn, 0) as never)) this.zustand.systemId = text(feld(syn, 0) as never);
    const erlaubt = a.meldungen.find((m) => m.code === '3920');
    if (erlaubt) this.zustand.parameter.erlaubt = erlaubt.parameter.filter(Boolean);
    return a;
  }

  /** TAN-Anfrage aus der Antwort (HITAN mit Referenz), sonst null */
  private tanAnfrage(a: Antwort): TanAnfrage | null {
    if (!hatCode(a, '0030') && !hatCode(a, '3955') && !hatCode(a, '3956')) return null;
    const h = segmente(a.segmente, 'HITAN').at(-1);
    if (!h) return null;
    const ref = text(feld(h, 2) as never);
    if (!ref || ref === 'noref') return null;
    const challenge = text(feld(h, 3) as never);
    const hhd = feld(h, 4);
    let bild: string | null = null;
    let hhdText: string | null = null;
    if (istBinaer(hhd) && hhd.bin.length) {
      // photoTAN/QR: 2 Byte Länge MIME-Typ, MIME-Typ, 2 Byte Länge Bild, Bild
      const b = Buffer.from(hhd.bin, 'latin1');
      const lm = b.readUInt16BE(0);
      const mime = b.subarray(2, 2 + lm).toString('latin1');
      if (/^image\//.test(mime)) bild = `data:${mime};base64,${b.subarray(4 + lm).toString('base64')}`;
      else hhdText = hhd.bin;
    } else if (typeof hhd === 'string' && hhd) hhdText = hhd;
    const decoupled = hatCode(a, '3955') || hatCode(a, '3956') || !!this.verfahren?.decoupled;
    return {
      decoupled, referenz: ref, bild, hhd: hhdText, verfahren: this.verfahren?.name ?? this.funktion,
      text: challenge.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim()
        || (decoupled ? 'Bitte den Auftrag in der App der Bank freigeben.' : 'Bitte die TAN eingeben.'),
    };
  }

  private pruefen(a: Antwort) {
    const f = fehlerText(a);
    if (!f) return;
    const codes = a.meldungen.filter((m) => m.code.startsWith('9')).map((m) => m.code);
    if (codes.some((c) => PIN_FALSCH.includes(c))) throw new FintsFehler(`Die Bank lehnt die Anmeldung ab (PIN oder Anmeldename falsch, oder Zugang gesperrt): ${f}`, codes);
    if (codes.includes('9078')) throw new FintsFehler(`Die Produkt-ID wird nicht anerkannt (noch nicht freigeschaltet oder falsch): ${f}`, codes);
    throw new FintsFehler(`Die Bank lehnt ab: ${f}`, codes);
  }

  private schritt(a: Antwort, segTyp: string | null): Schritt {
    const t = this.tanAnfrage(a);
    if (t) { this.tanSegment = segTyp; return { art: 'tan', tan: t, antwort: a }; }
    this.pruefen(a);
    return { art: 'ok', antwort: a };
  }

  /**
   * Dialog eröffnen. `synchronisieren`: neue Kundensystem-ID holen (HKSYN) – beim Einrichten. Mit gewähltem TAN-Verfahren
   * geht HKTAN für HKIDN mit (Strong Customer Authentication, die Bank fragt sie etwa alle 90 bis 180 Tage ab).
   */
  async oeffnen(o: { synchronisieren?: boolean } = {}): Promise<Schritt> {
    this.dialogId = '0';
    this.nachrichtNr = 1;
    const p = this.zustand.parameter;
    const auftraege: Auftrag[] = [
      { typ: 'HKIDN', version: 2, daten: [['280', this.zugang.blz], this.zugang.kundenId || this.zugang.benutzer, this.zustand.systemId || '0', '1'] },
      { typ: 'HKVVB', version: 3, daten: [String(p.bpdVersion), String(p.updVersion), '0', this.zugang.produktId, this.zugang.produktVersion ?? '1.0'] },
    ];
    if (o.synchronisieren) auftraege.push({ typ: 'HKSYN', version: 3, daten: ['0'] });
    if (this.zustand.tanVerfahren) auftraege.push(this.hktan('4', 'HKIDN'));
    const a = await this.austausch(auftraege);
    this.offen = true;
    return this.schritt(a, 'HKIDN');
  }

  /** Aufträge senden; `tanFuer`: Geschäftsvorfall für HKTAN (nur wenn die Bank dafür eine TAN verlangt) */
  async senden(auftraege: Auftrag[], tanFuer: string | null = null): Promise<Schritt> {
    if (!this.offen) throw new FintsFehler('Der Dialog mit der Bank ist nicht eröffnet.');
    const mitTan = tanFuer && this.zustand.tanVerfahren && tanNoetig(this.zustand.parameter, tanFuer);
    const a = await this.austausch(mitTan ? [...auftraege, this.hktan('4', tanFuer)] : auftraege);
    return this.schritt(a, mitTan ? tanFuer : null);
  }

  /**
   * Offene TAN-Anfrage beantworten: mit TAN (Prozess 2) oder – bei Freigabe in der App – ohne (Prozess S, fragt den Stand ab;
   * solange nicht freigegeben, kommt wieder eine TAN-Anfrage zurück). `vorher`: Segmente, die mitgehen (z. B. HKVPA).
   */
  async tanSenden(anfrage: TanAnfrage, tan: string | null, vorher: Auftrag[] = []): Promise<Schritt> {
    const prozess = anfrage.decoupled && !tan ? 'S' : '2';
    const a = await this.austausch([...vorher, this.hktan(prozess, this.tanSegment, anfrage.referenz)], prozess === '2' ? tan : null);
    if (prozess === 'S' && hatCode(a, '3956')) return { art: 'tan', tan: { ...anfrage, text: anfrage.text }, antwort: a };
    const weitere = this.tanAnfrage(a);
    if (weitere && weitere.referenz !== anfrage.referenz) return { art: 'tan', tan: weitere, antwort: a };
    this.pruefen(a);
    return { art: 'ok', antwort: a };
  }

  /** Dialog beenden (Fehler beim Beenden sind egal) */
  async schliessen(): Promise<void> {
    if (!this.offen || this.dialogId === '0') return;
    this.offen = false;
    try { await this.austausch([{ typ: 'HKEND', version: 1, daten: [this.dialogId] }]); } catch { /* Bank hat den Dialog schon beendet */ }
  }
}

/**
 * TAN-Verfahren wählen: bevorzugt eine Freigabe in der App (decoupled), sonst das erste zugelassene Zwei-Schritt-Verfahren.
 * `wunsch` (Code) gewinnt, wenn die Bank ihn zulässt.
 */
export function verfahrenWaehlen(p: Bankparameter, wunsch?: string | null): string | null {
  const zugelassen = p.tanVerfahren.filter((v) => v.code !== '999' && (!p.erlaubt.length || p.erlaubt.includes(v.code)));
  if (wunsch && zugelassen.some((v) => v.code === wunsch)) return wunsch;
  return (zugelassen.find((v) => v.decoupled) ?? zugelassen[0])?.code ?? null;
}

/** Segment-Hilfe für Aufrufer */
export const alleSegmente = (a: Antwort, kennung: string): Segment[] => segmente(a.segmente, kennung);
