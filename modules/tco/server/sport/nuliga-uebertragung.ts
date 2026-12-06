/**
 * Spielbericht → nuLiga (STB.LIGA.NU, Ergebniserfassung „erfassen“) ohne KI und ohne nuLiga-Kennwort im Portal:
 *
 *  1. Im Spielbericht „Für nuLiga kopieren“ legt die Daten (`nuligaDaten`) als JSON in die Zwischenablage.
 *  2. In nuLiga die Begegnung unter Ergebniserfassung → erfassen öffnen und das Lesezeichen „Spielbericht in nuLiga
 *     einfügen“ anklicken (`lesezeichen()`): Es liest die Zwischenablage (sonst Eingabefeld zum Einfügen) und füllt
 *     Spieler, Sätze und w.o.-Markierungen (`nuligaFuellen`).
 *  3. Kontrolle und Speichern macht der Mensch in nuLiga (Weiter → Kontrolle → Speichern).
 *
 * nuLiga vergibt Adressen und viele Feldnamen je Sitzung neu. Das Lesezeichen geht deshalb nach der Reihenfolge der
 * Felder vor: Ein Spiel beginnt mit einer Spielerauswahl („Bitte Spieler auswählen…“); Auswahlfelder vor dem ersten
 * w.o.-Kästchen gehören zum Heim, danach zum Gast; dann folgen sechs Satzfelder (Satz 1–3, je Heim | Gast).
 * Spieler werden über den Rang „(5)“ am Ende des Eintrags gewählt und am Namen gegengeprüft, sonst über den Namen.
 */
import { type SbDaten, type SbMatch } from './spielbericht-logik.js';

export interface NuSpieler { rang: number | null; name: string }
export interface NuMatch {
  a: (NuSpieler | null)[];
  b: (NuSpieler | null)[];
  /** Satz 1, Satz 2, Match-Tiebreak (3. Satz): [Heim, Gast] */
  saetze: [number | null, number | null][];
  /** w.o. (kampflos oder Aufgabe): Seite, die die Markierung bekommt (= unterlegene Seite) */
  wo: 'a' | 'b' | null;
}
export interface NuDaten {
  typ: 'tco-spielbericht';
  v: 1;
  spieltag: { datum: string; nr: string; heim: string; gast: string; liga: string; saison?: string };
  einzel: NuMatch[];
  doppel: NuMatch[];
}

const unterlegen = (m: SbMatch): 'a' | 'b' | null => (m.wertung !== 'gespielt' && m.sieger ? (m.sieger === 'a' ? 'b' : 'a') : null);
const spieler = (l: (SbMatch['a'][number])[]) => l.map((p) => (p ? { rang: p.rang, name: p.name } : null));
const match = (m: SbMatch): NuMatch => ({
  a: spieler(m.a), b: spieler(m.b),
  // kampflos: nuLiga will nur die Markierung, keine Sätze; Aufgabe: Spielstand zum Zeitpunkt des Abbruchs
  saetze: m.wertung === 'wo' ? [[null, null], [null, null], [null, null]] : m.saetze.map((s) => [s[0], s[1]] as [number | null, number | null]),
  wo: unterlegen(m),
});

/** Daten für die Zwischenablage */
export function nuligaDaten(st: { datum: string; nr: string; heim: string; gast: string; liga: string; saison?: string }, d: SbDaten): NuDaten {
  return {
    typ: 'tco-spielbericht', v: 1,
    spieltag: { datum: st.datum, nr: st.nr, heim: st.heim, gast: st.gast, liga: st.liga, saison: st.saison ?? '' },
    einzel: d.einzel.map(match), doppel: d.doppel.map(match),
  };
}

/**
 * Füllt die nuLiga-Erfassungsseite. Reines JavaScript als Text (keine Importe, keine Hilfen des Übersetzers), weil
 * genau dieser Text ins Lesezeichen kommt; der Test führt denselben Text aus. Schreibt nur Formularfelder und gibt
 * eine Zusammenfassung zurück: { ok, gesetzt (Spieler), saetze (Satzwerte), hinweise }.
 */
export const FUELLEN_JS = String.raw`function (daten, doc) {
  var hinweise = [];
  var norm = function (s) {
    return String(s == null ? '' : s).toLowerCase().replace(/ß/g, 'ss').normalize('NFD')
      .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  };
  var Ev = doc.defaultView && doc.defaultView.Event ? doc.defaultView.Event : Event;
  var ausloesen = function (e) {
    ['input', 'change'].forEach(function (t) { try { e.dispatchEvent(new Ev(t, { bubbles: true })); } catch (x) { /* ältere Seiten */ } });
  };
  if (!daten || daten.typ !== 'tco-spielbericht') {
    return { ok: false, gesetzt: 0, saetze: 0, hinweise: ['In der Zwischenablage ist kein Spielbericht aus dem Portal („Für nuLiga kopieren“).'] };
  }
  var alle = Array.prototype.slice.call(doc.querySelectorAll('select, input'));
  var istWahl = function (e) {
    return e.tagName === 'SELECT' && Array.prototype.some.call(e.options, function (o) { return /spieler ausw/i.test(o.text); });
  };
  var bloecke = [], b = null;
  alle.forEach(function (e) {
    var typ = String(e.type || '').toLowerCase();
    if (istWahl(e)) {
      if (!b || b.felder.length) { b = { sel: [], heim: 0, box: [], felder: [] }; bloecke.push(b); }
      b.sel.push(e);
      if (!b.box.length) b.heim++;
    } else if (!b) {
      return;
    } else if (e.tagName === 'INPUT' && typ === 'checkbox' && !b.felder.length) {
      b.box.push(e);
    } else if (e.tagName === 'INPUT' && (typ === 'text' || typ === '') && b.felder.length < 6) {
      b.felder.push(e);
    }
  });
  if (!bloecke.length) {
    return { ok: false, gesetzt: 0, saetze: 0, hinweise: ['Auf dieser Seite gibt es keine Spielerauswahl – bitte in nuLiga die Ergebniserfassung („erfassen“) der Begegnung öffnen.'] };
  }
  // passt die Seite zur Begegnung? (erstes längeres Wort der Vereinsnamen im Seitentext)
  var seite = norm(doc.body ? doc.body.textContent : '');
  var fremd = [daten.spieltag.heim, daten.spieltag.gast].some(function (t) {
    var w = norm(t).split(' ').filter(function (x) { return x.length > 3; })[0] || norm(t);
    return w && seite.indexOf(w) < 0;
  });
  if (fremd) hinweise.push('Die Seite scheint nicht zu ' + daten.spieltag.heim + ' – ' + daten.spieltag.gast + ' zu gehören – bitte genau prüfen.');

  var gesetzt = 0, saetze = 0;
  var waehlen = function (sel, p, wo) {
    if (!p) return;
    var opts = Array.prototype.slice.call(sel.options);
    var teile = norm(p.name).split(' ').filter(function (w) { return w.length > 1; });
    var passt = function (o) { var t = norm(o.text).split(' '); return teile.every(function (w) { return t.indexOf(w) >= 0; }); };
    var nachName = opts.filter(passt);
    var o = p.rang != null ? opts.filter(function (x) { return new RegExp('\\(' + p.rang + '\\)\\s*$').test(String(x.text).trim()); })[0] : null;
    if (o && !passt(o)) {
      if (nachName.length === 1) { hinweise.push(wo + ': ' + p.name + ' steht in nuLiga nicht auf Rang ' + p.rang + ', sondern als „' + nachName[0].text + '“ – so übernommen.'); o = nachName[0]; }
      else { hinweise.push(wo + ': Rang ' + p.rang + ' ist in nuLiga „' + o.text + '“, nicht ' + p.name + ' – bitte von Hand wählen.'); return; }
    }
    if (!o) {
      if (nachName.length !== 1) { hinweise.push(wo + ': ' + p.name + ' nicht eindeutig in der nuLiga-Liste gefunden – bitte von Hand wählen.'); return; }
      o = nachName[0];
    }
    sel.value = o.value;
    ausloesen(sel);
    gesetzt++;
  };
  var fuellen = function (bl, m, wo) {
    bl.sel.forEach(function (s, i) {
      if (i < bl.heim) waehlen(s, m.a[i], wo + ', Heim'); else waehlen(s, m.b[i - bl.heim], wo + ', Gast');
    });
    bl.felder.forEach(function (f, i) {
      var satz = m.saetze[Math.floor(i / 2)];
      var v = satz ? satz[i % 2] : null;
      f.value = v == null ? '' : String(v);
      ausloesen(f);
      if (v != null) saetze++;
    });
    bl.box.forEach(function (c, i) {
      var soll = m.wo === (i === 0 ? 'a' : 'b');
      if (!!c.checked !== soll) { c.checked = soll; ausloesen(c); }
    });
  };
  var zuordnen = function (bl, ms, titel) {
    if (bl.length < ms.length) hinweise.push('nuLiga zeigt ' + bl.length + ' ' + titel + ', der Spielbericht hat ' + ms.length + ' – überzählige bitte von Hand eintragen.');
    ms.forEach(function (m, i) { if (bl[i]) fuellen(bl[i], m, titel + ' ' + (i + 1)); });
  };
  zuordnen(bloecke.filter(function (x) { return x.sel.length === 2; }), daten.einzel, 'Einzel');
  zuordnen(bloecke.filter(function (x) { return x.sel.length === 4; }), daten.doppel, 'Doppel');
  return { ok: true, gesetzt: gesetzt, saetze: saetze, hinweise: hinweise };
}`;

export interface FuellErgebnis { ok: boolean; gesetzt: number; saetze: number; hinweise: string[] }
/** dieselbe Funktion zum Aufrufen (Test) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any, no-new-func
export const nuligaFuellen = new Function(`return ${FUELLEN_JS}`)() as (daten: unknown, doc: unknown) => FuellErgebnis;

/**
 * Quelltext des Lesezeichens (javascript:-Adresse): Zwischenablage lesen – geht das nicht (Berechtigung, Firefox),
 * fragt ein Eingabefeld nach dem kopierten Text –, dann `nuligaFuellen` und eine Meldung mit dem Ergebnis.
 */
export function lesezeichen(): string {
  const code = `(async()=>{const f=${FUELLEN_JS};let t='';try{t=await navigator.clipboard.readText();}catch(e){}`
    + `if(!/tco-spielbericht/.test(t||''))t=prompt('Spielbericht aus dem Portal hier einfügen (Strg+V):')||'';if(!t)return;`
    + `let d;try{d=JSON.parse(t);}catch(e){alert('Der eingefügte Text ist kein Spielbericht aus dem Portal.');return;}`
    + `const r=f(d,document);alert(r.ok?('Eingetragen: '+r.gesetzt+' Spieler, '+r.saetze+' Satzwerte.'`
    + `+(r.hinweise.length?'\\n\\nBitte prüfen:\\n- '+r.hinweise.join('\\n- '):'')+'\\n\\nJetzt kontrollieren und in nuLiga auf „Weiter“ klicken.'):r.hinweise.join('\\n'));})();`;
  return `javascript:${encodeURIComponent(code)}`;
}
