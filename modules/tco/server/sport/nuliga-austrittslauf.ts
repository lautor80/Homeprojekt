/**
 * nuLiga-Austrittslauf: Browser-Skript (Tampermonkey o. ä.) für stb.liga.nu, das die im Portal freigegebenen ausgetretenen
 * Mitglieder nacheinander in nuLiga entfernt – je Person:
 *
 *   Mitglieder → Nachname suchen → Person (über ID-Nr., sonst Name + Geburtsdatum) öffnen → „gemeldet bei“ muss leer sein
 *   → Spiellizenzverwaltung → Lizenzlöschung → Person ankreuzen → „Spiellizenzen löschen“
 *   → Mitglieder → Person öffnen → „Mitgliedschaft beenden“ → Ergebnis (gelöscht / nur vorgemerkt) ans Portal melden.
 *
 * Gelernt beim Bereinigen im Dezember 2026:
 *  - Alles läuft in einem unsichtbaren Rahmen (iframe, sandbox „allow-forms allow-same-origin“, ohne Skripte): nuLigas
 *    Rückfragen (confirm) und Meldungen (alert) würden sonst den Browser blockieren. Formulare werden mit requestSubmit abgeschickt.
 *  - nuLiga verwirft Seiten nach 30 Aufrufen („backtracked too far“): Links immer von der zuletzt geladenen Seite nehmen.
 *  - nuLiga merkt sich die zuletzt geöffnete Person: Der Reiter „Mitglieder“ zeigt dann deren Seite statt der Liste (Januar 2027,
 *    nach einer nur vorgemerkten Löschung). Das Skript verlässt sie über den Knopf „Abbrechen“ (ändert nichts).
 *  - Eine Person, die in einer Mannschaftsmeldung steht, wird nicht angefasst – auch die Lizenz nicht.
 *
 * Die Freigabe erteilt der Sportwart im Portal; das Portal kennt kein nuLiga-Kennwort, die Anmeldung bleibt im Browser.
 * Der Ablauf steht in `AUSTRITTSLAUF_JS` (reiner JavaScript-Text, damit der Test genau den ausgelieferten Code ausführt).
 */

/**
 * Ablauf als Fabrik: `env` = { doc, laden(aktion) → Promise<Document>, speicher: { lesen(), schreiben(zustand | null) },
 * senden(url, body) → Promise<boolean>, zeigen({ text, knoepfe }) }. `laden` führt die Aktion im Rahmen aus (Link öffnen,
 * Formular abschicken) und liefert das geladene Dokument. Gibt { starten, fortsetzen, pausieren, abbrechen, zustand, hilfen } zurück.
 */
export const AUSTRITTSLAUF_JS = String.raw`function (env) {
  var norm = function (s) {
    return String(s == null ? '' : s).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/-/g, ' ').replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  };
  var text = function (e) { return String((e && (e.textContent != null ? e.textContent : e.text)) || '').replace(/\s+/g, ' ').trim(); };
  var alle = function (d, sel, w) { return Array.prototype.slice.call((w || d).querySelectorAll(sel)); };
  var link = function (d, t) { return alle(d, 'a').filter(function (a) { return text(a) === t; })[0] || null; };
  var knopf = function (d, v) { return alle(d, 'input, button').filter(function (e) { return String(e.tagName === 'INPUT' ? e.value : text(e)).trim() === v; })[0] || null; };
  var gebDe = function (iso) { if (!iso) return ''; var p = String(iso).split('-'); return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : String(iso); };

  /** Tabellenzeilen: Mitgliederliste (Name | Geburtsdatum | ID-Nummer …) bzw. Lizenzlöschung (Name | Geburtsdatum | Spieler-Nr. | ID-Nummer | ☐) */
  function zeilen(d) {
    return alle(d, 'tr').map(function (tr) {
      var z = alle(d, 'td', tr).map(text);
      if (z.length < 3 || !/^\d{2}\.\d{2}\.\d{4}$/.test(z[1])) return null;
      return { name: z[0], geb: z[1], ids: z.filter(function (c) { return /^\d{7,8}$/.test(c); }), link: alle(d, 'a', tr)[0] || null, kreuz: alle(d, 'input', tr).filter(function (e) { return String(e.type).toLowerCase() === 'checkbox'; })[0] || null };
    }).filter(Boolean);
  }
  /** Person in den Zeilen finden: ID-Nr. – sonst Nachname, erster Vorname und Geburtsdatum; mehrdeutig = kein Treffer */
  function zeileFinden(liste, p) {
    var t;
    if (p.id_nr) {
      t = liste.filter(function (z) { return z.ids.indexOf(p.id_nr) >= 0; });
      if (t.length === 1) return { zeile: t[0], mehrdeutig: false };
    }
    var nn = norm(p.nachname), vn = norm(p.vorname).split(' ')[0], geb = gebDe(p.geburtsdatum);
    t = liste.filter(function (z) {
      var teile = z.name.split(',');
      var n = norm(teile[0]), v = norm(teile.slice(1).join(' ')).replace(/^dr /, '').split(' ')[0];
      return n === nn && v === vn && (!geb || z.geb === geb) && !(p.id_nr && z.ids.length && z.ids.indexOf(p.id_nr) < 0);
    });
    return t.length === 1 ? { zeile: t[0], mehrdeutig: false } : { zeile: null, mehrdeutig: t.length > 1 };
  }
  /** Feld „gemeldet bei“ der Personenseite: leer = in keiner Mannschaftsmeldung */
  function gemeldet(d) {
    var f = alle(d, 'fieldset').filter(function (x) { return /gemeldet bei/.test(text(x)); })[0];
    if (!f) return null;
    var t = text(f).replace(/^gemeldet bei\s*/, '');
    return t || '';
  }
  /** Ergebnis nach „Mitgliedschaft beenden“ */
  function auswerten(html, t) {
    if (/Folgende Mitglieder wurden gel/.test(html)) return { ergebnis: 'geloescht', text: '' };
    if (/noch aktiv gemeldet/.test(t)) return { ergebnis: 'gemeldet', text: 'nuLiga: das Mitglied ist noch aktiv gemeldet' };
    if (/f(ü|ue)r die L(ö|oe)schung vorgemerkt/.test(t)) {
      var g = /nicht m(ö|oe)glich:\s*([^.]{0,200})/.exec(t);
      return { ergebnis: 'vorgemerkt', text: g ? g[2].trim() : '' };
    }
    return null;
  }
  function seiteKaputt(d) { return /backtracked too far|Backtracking/i.test(text(d.body)); }

  var lauf = { aktiv: false, pause: false };
  var lesen = function () { return env.speicher.lesen(); };
  var sichern = function (st) { env.speicher.schreiben(st); };

  async function gehe(d, t) {
    var a = link(d, t);
    if (!a) throw new Error('Link „' + t + '“ nicht gefunden – bitte in nuLiga im Vereinsbereich anmelden.');
    var n = await env.laden(function (f) { f.src = a.href; });
    if (seiteKaputt(n)) throw new Error('nuLiga hat die Sitzung verworfen – bitte die Seite neu laden und „Fortsetzen“.');
    return n;
  }
  async function absenden(d, b) {
    var n = await env.laden(function () { b.form.requestSubmit(b); });
    if (seiteKaputt(n)) throw new Error('nuLiga hat die Sitzung verworfen – bitte die Seite neu laden und „Fortsetzen“.');
    return n;
  }
  /** Mitgliederliste öffnen; zeigt nuLiga noch die zuletzt geöffnete Person, deren Seite über „Abbrechen“ verlassen (ändert nichts) */
  async function zurListe(d) {
    d = await gehe(d, 'Mitglieder');
    for (var i = 0; i < 2 && !knopf(d, 'Mitglieder anzeigen'); i++) {
      var b = knopf(d, 'Abbrechen');
      if (!b || !b.form || gemeldet(d) === null) break;
      b.formNoValidate = true;
      d = await absenden(d, b);
      if (!knopf(d, 'Mitglieder anzeigen')) d = await gehe(d, 'Mitglieder');
    }
    if (!knopf(d, 'Mitglieder anzeigen')) throw new Error('nuLiga zeigt die Mitgliederliste nicht. Bitte in nuLiga „Mitglieder“ öffnen, auf der Seite der Person unten „Abbrechen“ klicken, bis die Liste erscheint, und dann hier „Fortsetzen“.');
    return d;
  }
  /** Suchformular: Textfeld im Formular mit dem Knopf (Mitglieder: Personen „alle“) */
  async function suchen(d, name, knopfText) {
    var b = knopf(d, knopfText);
    if (!b) throw new Error('Knopf „' + knopfText + '“ nicht gefunden.');
    var feld = alle(d, 'input', b.form).filter(function (e) { return String(e.type).toLowerCase() === 'text'; })[0];
    if (!feld) throw new Error('Suchfeld nicht gefunden.');
    feld.value = name;
    var wahl = alle(d, 'select', b.form)[0];
    if (wahl && knopfText === 'Mitglieder anzeigen') wahl.selectedIndex = 0;
    return absenden(d, b);
  }
  /** Personenseite öffnen und prüfen: Überschrift „TC Oberthal - Nachname, Vorname“ und Feld „gemeldet bei“ vorhanden */
  async function oeffnen(z, p) {
    var n = await env.laden(function (f) { f.src = z.link.href; });
    if (seiteKaputt(n)) throw new Error('nuLiga hat die Sitzung verworfen – bitte die Seite neu laden und „Fortsetzen“.');
    var h = alle(n, 'h1').map(text).join(' ');
    if (norm(h).indexOf(norm(p.nachname)) < 0) throw new Error('Die geöffnete Seite gehört nicht zu ' + titel(p) + ' – Abbruch zur Sicherheit.');
    if (gemeldet(n) === null) throw new Error('Auf der Personenseite fehlt das Feld „gemeldet bei“ – Abbruch zur Sicherheit.');
    return n;
  }

  async function bearbeiten(d, p) {
    // 1. Person suchen und Meldung prüfen
    d = await zurListe(d);
    d = await suchen(d, p.nachname, 'Mitglieder anzeigen');
    var f = zeileFinden(zeilen(d), p);
    if (!f.zeile || !f.zeile.link) return { d: d, r: { ergebnis: 'nicht_gefunden', lizenz: null, text: f.mehrdeutig ? 'mehrere passende Einträge – bitte von Hand' : 'kein Eintrag „' + p.nachname + '“ mit passender ID-Nr. bzw. passendem Geburtsdatum' } };
    d = await oeffnen(f.zeile, p);
    var gm = gemeldet(d);
    if (gm) return { d: d, r: { ergebnis: 'gemeldet', lizenz: null, text: gm } };
    // 2. Spiellizenz löschen
    var lizenz = 'keine';
    d = await gehe(d, 'Spiellizenzverwaltung');
    d = await gehe(d, 'Lizenzlöschung');
    d = await suchen(d, p.nachname, 'Lizenzspieler suchen');
    var fl = zeileFinden(zeilen(d), p);
    if (fl.zeile && fl.zeile.kreuz) {
      fl.zeile.kreuz.checked = true;
      var del = knopf(d, 'Spiellizenzen löschen');
      if (!del) throw new Error('Knopf „Spiellizenzen löschen“ nicht gefunden.');
      d = await absenden(d, del);
      d = await suchen(d, p.nachname, 'Lizenzspieler suchen');
      lizenz = zeileFinden(zeilen(d), p).zeile ? 'offen' : 'geloescht';
    }
    // 3. Mitgliedschaft beenden
    d = await zurListe(d);
    d = await suchen(d, p.nachname, 'Mitglieder anzeigen');
    f = zeileFinden(zeilen(d), p);
    if (!f.zeile || !f.zeile.link) return { d: d, r: { ergebnis: 'fehler', lizenz: lizenz, text: 'nach der Lizenzlöschung nicht mehr in der Mitgliederliste gefunden' } };
    d = await oeffnen(f.zeile, p);
    gm = gemeldet(d);
    if (gm) return { d: d, r: { ergebnis: 'gemeldet', lizenz: lizenz, text: gm } };
    var b = knopf(d, 'Mitgliedschaft beenden');
    if (!b) return { d: d, r: { ergebnis: 'fehler', lizenz: lizenz, text: 'kein Knopf „Mitgliedschaft beenden“' } };
    d = await absenden(d, b);
    var e = auswerten(d.documentElement ? d.documentElement.innerHTML : '', text(d.body));
    return { d: d, r: e ? { ergebnis: e.ergebnis, lizenz: lizenz, text: e.text } : { ergebnis: 'fehler', lizenz: lizenz, text: 'Ergebnis in nuLiga nicht erkennbar – bitte von Hand prüfen' } };
  }

  function titel(p) { return p.nachname + ', ' + p.vorname; }
  function zusammenfassung(st) {
    var n = function (e) { return st.protokoll.filter(function (x) { return x.ergebnis === e; }).length; };
    return n('geloescht') + ' gelöscht, ' + n('vorgemerkt') + ' nur vorgemerkt, ' + n('gemeldet') + ' gemeldet, ' + n('nicht_gefunden') + ' nicht gefunden, ' + n('fehler') + ' Fehler'
      + st.protokoll.filter(function (x) { return x.ergebnis !== 'geloescht'; }).map(function (x) { return '\n– ' + x.titel + ': ' + (x.text || x.ergebnis); }).join('');
  }
  function melden(st, p, r) {
    st.protokoll.push({ adrnr: p.adrnr, titel: titel(p), ergebnis: r.ergebnis, text: r.text || '' });
    return env.senden(st.rueckmeldung, { token: st.token, adrnr: p.adrnr, ergebnis: r.ergebnis, lizenz: r.lizenz || null, text: r.text || '' });
  }
  function zeigenLauf(st, t, knoepfe) {
    env.zeigen({ text: 'Austrittslauf ' + Math.min(st.i + 1, st.personen.length) + '/' + st.personen.length + (st.personen[st.i] ? ' · ' + titel(st.personen[st.i]) : '') + '\n' + t, knoepfe: knoepfe });
  }

  async function laufen() {
    var st = lesen();
    if (!st || lauf.aktiv) return;
    lauf.aktiv = true; lauf.pause = false;
    var d = env.doc;
    try {
      while (st.i < st.personen.length) {
        if (lauf.pause) { zeigenLauf(st, 'Angehalten.', ['fortsetzen', 'abbrechen']); return 'pause'; }
        var p = st.personen[st.i];
        zeigenLauf(st, 'Bearbeite …', ['pause', 'abbrechen']);
        var x = await bearbeiten(d, p);
        d = x.d;
        var ok = await melden(st, p, x.r);
        if (!ok) st.protokoll[st.protokoll.length - 1].text += ' (Rückmeldung ans Portal fehlgeschlagen)';
        st.i++; sichern(st);
      }
      var t = 'Austrittslauf beendet: ' + zusammenfassung(st);
      sichern(null);
      env.zeigen({ text: t, knoepfe: [] });
      return 'ende';
    } catch (e) {
      sichern(st);
      zeigenLauf(st, 'Angehalten: ' + (e && e.message ? e.message : e), ['fortsetzen', 'abbrechen']);
      return 'fehler';
    } finally { lauf.aktiv = false; }
  }

  function starten(daten) {
    if (!daten || daten.typ !== 'tco-austrittslauf' || !daten.personen || !daten.personen.length) {
      env.zeigen({ text: 'In der Zwischenablage ist kein Austrittslauf aus dem Portal („Freigegebene für nuLiga kopieren“).', knoepfe: ['starten'] });
      return Promise.resolve('fehler');
    }
    if (!link(env.doc, 'Mitglieder') || !link(env.doc, 'Spiellizenzverwaltung')) {
      env.zeigen({ text: 'Bitte in nuLiga im Vereinsbereich anmelden (Reiter „Mitglieder“ und „Spiellizenzverwaltung“ sichtbar) und dann starten.', knoepfe: ['starten'] });
      return Promise.resolve('fehler');
    }
    sichern({ token: daten.token, rueckmeldung: daten.rueckmeldung, personen: daten.personen, i: 0, protokoll: [] });
    return laufen();
  }
  function ruhe() {
    var st = lesen();
    if (st) zeigenLauf(st, 'Unterbrochen – „Fortsetzen“ macht mit dieser Person weiter.', ['fortsetzen', 'abbrechen']);
    else env.zeigen({ text: 'Mitgliederliste: im Portal unter Spielerdaten → Importieren „Aus nuLiga holen“, dann hier senden.\nAusgetretene: im Portal „Freigegebene für nuLiga kopieren“, dann hier den Austrittslauf starten.', knoepfe: ['starten'] });
  }
  function pausieren() { lauf.pause = true; }
  function fortsetzen() { return laufen(); }
  function abbrechen() {
    var st = lesen(); sichern(null); lauf.pause = true;
    env.zeigen({ text: st ? 'Austrittslauf abgebrochen. ' + zusammenfassung(st) : 'Kein Austrittslauf.', knoepfe: ['starten'] });
  }
  return { starten: starten, fortsetzen: fortsetzen, pausieren: pausieren, abbrechen: abbrechen, ruhe: ruhe, zustand: lesen,
    hilfen: { zeilen: zeilen, zeileFinden: zeileFinden, gemeldet: gemeldet, auswerten: auswerten, norm: norm } };
}`;

/**
 * Mitgliederliste ans Portal senden (Spielerdaten, Sicht „ID-Nr. und LK“): die HTML-Seiten von nuLiga zeigen keine LK, nur der
 * Export „Download Mitgliederdaten (Excel, csv)“ enthält sie. Ablauf, wie im Dezember 2026 an stb.liga.nu erprobt:
 *
 *   Reiter „Mitglieder“ (Link von der aktuellen Seite) → Link „Download Mitgliederdaten“ → Seite „Export wird vorbereitet“
 *   mit Refresh-Header (WOMetaRefresh, ~3 s) → … → Seite „Export ist abgeschlossen“ mit Link auf die CSV (nur kurz gültig) → CSV laden.
 *
 * Jeder nuLiga-Link gilt nur einmal (danach „backtracked too far“) – deshalb jedes Mal frisch über „Mitglieder“ und sofort laden.
 * `env` = { doc, holen(url, binaer) → Promise<{ status, typ, refresh, text, base64 }>, senden(url, body) → Promise<{ ok, text }>,
 *          warten(ms), zeigen({ text, knoepfe }) }. Rein textbasiert (kein DOMParser), damit der Test ohne Browser läuft.
 */
export const LISTE_JS = String.raw`function (env) {
  var ent = function (s) { return String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'"); };
  var txt = function (s) { return String(s).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(); };
  /** href des ersten Links, dessen Text passt */
  function linkIn(html, muster) {
    var re = /<a\b[^>]*href\s*=\s*"([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, m;
    while ((m = re.exec(html))) { if (muster.test(txt(m[2]))) return ent(m[1]); }
    return null;
  }
  function absolut(u) { try { return new URL(u, env.basis || 'https://stb.liga.nu/').href; } catch (e) { return u; } }
  function refreshZiel(r) {
    var h = r.refresh || '';
    if (!h && r.text) { var m = /<meta[^>]+http-equiv\s*=\s*"?refresh"?[^>]+content\s*=\s*"([^"]*)"/i.exec(r.text); if (m) h = ent(m[1]); }
    var u = /url\s*=\s*(.+)$/i.exec(h);
    return u ? u[1].trim().replace(/^['"]|['"]$/g, '') : null;
  }
  function kaputt(r) { return /backtracked too far|Missing Page/i.test(r.text || ''); }

  async function holen(auftrag) {
    var a = Array.prototype.slice.call(env.doc.querySelectorAll('a')).filter(function (x) { return String(x.textContent || '').replace(/\s+/g, ' ').trim() === 'Mitglieder'; })[0];
    if (!a) throw new Error('Reiter „Mitglieder“ nicht gefunden – bitte in nuLiga im Vereinsbereich anmelden.');
    var r = await env.holen(a.href, false);
    if (kaputt(r)) throw new Error('nuLiga hat die Seite verworfen – bitte die Seite neu laden und noch einmal senden.');
    var dl = linkIn(r.text, /Download Mitgliederdaten/i);
    if (!dl && /Mitgliedschaft beenden/.test(r.text)) throw new Error('nuLiga zeigt noch eine geöffnete Person. Bitte in nuLiga „Mitglieder“ öffnen, dort unten „Abbrechen“ klicken und noch einmal senden.');
    if (!dl) throw new Error('Link „Download Mitgliederdaten“ nicht gefunden – fehlt das Recht in nuLiga?');
    env.zeigen({ text: 'nuLiga bereitet den Export vor …', knoepfe: [] });
    r = await env.holen(absolut(dl), false);
    for (var i = 0; i < 20; i++) {
      if (kaputt(r)) throw new Error('nuLiga hat die Seite verworfen – bitte die Seite neu laden und noch einmal senden.');
      var weiter = refreshZiel(r);
      if (!weiter) break;
      await env.warten(3000);
      r = await env.holen(absolut(weiter), false);
    }
    var csv = linkIn(r.text || '', /\.csv\s*$/i);
    if (!csv) throw new Error('Der Export aus nuLiga ist nicht fertig geworden (' + (txt(r.text || '').slice(0, 120) || 'leere Seite') + ').');
    var name = (/([\w.\-]+\.csv)/i.exec(txt(r.text)) || [])[1] || 'Mitgliederdaten.csv';
    var d = await env.holen(absolut(csv), true);
    if (d.status !== 200 || !d.base64) throw new Error('Die CSV-Datei ließ sich nicht laden (Status ' + d.status + ').');
    return { name: name, datei: d.base64 };
  }

  async function senden(auftrag) {
    if (!auftrag || auftrag.typ !== 'tco-mitgliederliste' || !auftrag.token || !auftrag.ziel) {
      env.zeigen({ text: 'In der Zwischenablage ist kein Abruf aus dem Portal (Spielerdaten → Importieren → „Aus nuLiga holen“).', knoepfe: [] });
      return 'fehler';
    }
    try {
      env.zeigen({ text: 'Mitgliederliste wird aus nuLiga geholt …', knoepfe: [] });
      var f = await holen(auftrag);
      env.zeigen({ text: 'Sende ' + f.name + ' ans Portal …', knoepfe: [] });
      var r = await env.senden(auftrag.ziel, { token: auftrag.token, name: f.name, datei: f.datei });
      if (!r.ok) throw new Error('Das Portal hat die Liste nicht angenommen: ' + (r.text || 'keine Antwort'));
      env.zeigen({ text: 'Mitgliederliste ans Portal gesendet (' + f.name + '). Im Portal erscheint jetzt die Vorschau – dort prüfen und übernehmen.', knoepfe: [] });
      return 'ende';
    } catch (e) {
      env.zeigen({ text: 'Mitgliederliste nicht gesendet: ' + (e && e.message ? e.message : e), knoepfe: [] });
      return 'fehler';
    }
  }
  return { senden: senden, hilfen: { linkIn: linkIn, refreshZiel: refreshZiel } };
}`;

/** Grobe Prüfung, dass es die Mitgliederdaten aus nuLiga sind (Kopfzeile mit Nachname und ID-Nr) – kein beliebiger Upload */
export function istMitgliederliste(datei: Buffer): boolean {
  const kopf = datei.subarray(0, 2000).toString('latin1').split(/\r?\n/)[0] ?? '';
  return /nachname/i.test(kopf) && /id-?nr/i.test(kopf);
}

/** Benutzerskript für Tampermonkey/Violentmonkey: Kopf, Speicher, Rahmen, Rückmeldung per GM_xmlhttpRequest, Bedienfeld */
export function austrittslaufSkript(portal: string | null): string {
  let host = '*';
  try { if (portal) host = new URL(portal).hostname; } catch { /* Portal-Adresse ungültig */ }
  return `// ==UserScript==
// @name         TCO Vereinsportal → nuLiga (Mitgliederliste, Austrittslauf)
// @namespace    tco-vereinsportal
// @version      3
// @description  Schickt die nuLiga-Mitgliederliste (mit LK) ans Vereinsportal und entfernt die dort freigegebenen ausgetretenen Mitglieder in nuLiga.
// @match        https://stb.liga.nu/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @connect      ${host}
// @run-at       document-idle
// ==/UserScript==
/* Erzeugt vom Vereinsportal${portal ? ` (${portal})` : ''}. Freigabe erteilt der Sportwart im Portal. */
(function () {
  'use strict';
  if (window.top !== window.self) return;
  var fabrik = ${AUSTRITTSLAUF_JS};
  var listeFabrik = ${LISTE_JS};
  var KEY = 'tco-austrittslauf';
  var speicher = {
    lesen: function () { try { return JSON.parse(GM_getValue(KEY, 'null')); } catch (e) { return null; } },
    schreiben: function (s) { if (s == null) GM_deleteValue(KEY); else GM_setValue(KEY, JSON.stringify(s)); },
  };
  var senden = function (url, body) {
    return new Promise(function (ok) {
      GM_xmlhttpRequest({ method: 'POST', url: url, data: JSON.stringify(body), timeout: 15000,
        headers: { 'content-type': 'application/json', 'x-portal-request': '1' },
        onload: function (r) { ok(r.status >= 200 && r.status < 300); }, onerror: function () { ok(false); }, ontimeout: function () { ok(false); } });
    });
  };
  // unsichtbarer Rahmen ohne Skripte: keine nuLiga-Rückfragen und -Meldungen, die den Browser blockieren
  var rahmen = document.createElement('iframe');
  rahmen.setAttribute('sandbox', 'allow-forms allow-same-origin');
  rahmen.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;border:0;left:-10px;top:-10px';
  document.body.appendChild(rahmen);
  var laden = function (aktion) {
    return new Promise(function (ok, fehler) {
      var t = setTimeout(function () { fehler(new Error('nuLiga antwortet nicht (Zeitüberschreitung).')); }, 30000);
      rahmen.onload = function () { clearTimeout(t); setTimeout(function () { ok(rahmen.contentDocument); }, 150); };
      try { aktion(rahmen); } catch (e) { clearTimeout(t); fehler(e); }
    });
  };
  // Mitgliederliste: nuLiga-Seiten in derselben Sitzung abrufen (kein Rahmen nötig – es wird nur gelesen)
  var holen = function (url, binaer) {
    return fetch(url, { credentials: 'include' }).then(function (r) {
      var kopf = { status: r.status, typ: (r.headers.get('content-type') || '').split(';')[0], refresh: r.headers.get('refresh') || '' };
      if (!binaer) return r.text().then(function (t) { kopf.text = t; return kopf; });
      return r.arrayBuffer().then(function (b) {
        var u = new Uint8Array(b), s = '';
        for (var i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
        kopf.base64 = btoa(s); return kopf;
      });
    });
  };
  var sendenAntwort = function (url, body) {
    return new Promise(function (ok) {
      GM_xmlhttpRequest({ method: 'POST', url: url, data: JSON.stringify(body), timeout: 60000,
        headers: { 'content-type': 'application/json', 'x-portal-request': '1' },
        onload: function (r) { var t = ''; try { t = JSON.parse(r.responseText).message || ''; } catch (e) { t = String(r.responseText || '').slice(0, 200); } ok({ ok: r.status >= 200 && r.status < 300, text: t }); },
        onerror: function () { ok({ ok: false, text: 'Portal nicht erreichbar' }); }, ontimeout: function () { ok({ ok: false, text: 'Zeitüberschreitung' }); } });
    });
  };
  var feld = document.createElement('div');
  feld.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:400px;max-height:60vh;overflow:auto;background:#fff;border:2px solid #E2701F;'
    + 'border-radius:8px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif;color:#1f1f1f;box-shadow:0 4px 16px rgba(0,0,0,.2);white-space:pre-line';
  document.body.appendChild(feld);
  var lauf;
  var TEXT = { starten: 'Austrittslauf starten', liste: 'Mitgliederliste ans Portal senden', fortsetzen: 'Fortsetzen', pause: 'Anhalten', abbrechen: 'Abbrechen' };
  var listeAktiv = false;
  var zeigen = function (z) {
    feld.textContent = '';
    var kn = (z.knoepfe || []).slice();
    // „Mitgliederliste senden“ steht immer bereit, solange kein Austrittslauf und keine Übertragung läuft
    if (!listeAktiv && (!kn.length || kn.indexOf('starten') >= 0)) kn.unshift('liste');
    z = { text: z.text, knoepfe: kn };
    var k = document.createElement('div'); k.style.cssText = 'font-weight:600;color:#B9561A;margin-bottom:4px'; k.textContent = 'TC-Vereinsportal → nuLiga';
    var t = document.createElement('div'); t.textContent = z.text; feld.lastText = z.text;
    feld.appendChild(k); feld.appendChild(t);
    var leiste = document.createElement('div'); leiste.style.cssText = 'margin-top:8px;display:flex;gap:6px;flex-wrap:wrap';
    (z.knoepfe || []).forEach(function (n) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = TEXT[n] || n;
      b.style.cssText = 'padding:3px 9px;border-radius:4px;border:1px solid #B9561A;background:' + (n === 'starten' || n === 'fortsetzen' || n === 'liste' ? '#E2701F;color:#fff' : '#fff;color:#B9561A') + ';cursor:pointer';
      b.addEventListener('click', function () {
        if (n === 'liste') {
          (navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject())
            .catch(function () { return ''; })
            .then(function (t2) {
              if (!/tco-mitgliederliste/.test(t2 || '')) t2 = prompt('Abruf aus dem Portal hier einfügen (Spielerdaten → Importieren → „Aus nuLiga holen“, dann Strg+V):') || '';
              if (!t2) return;
              var auftrag; try { auftrag = JSON.parse(t2); } catch (e) { auftrag = null; }
              listeAktiv = true;
              liste.senden(auftrag).then(function () { listeAktiv = false; zeigen({ text: feld.lastText || '', knoepfe: lauf.zustand() ? ['fortsetzen', 'abbrechen'] : ['starten'] }); });
            });
          return;
        }
        if (n === 'starten') {
          (navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject())
            .catch(function () { return ''; })
            .then(function (t2) {
              if (!/tco-austrittslauf/.test(t2 || '')) t2 = prompt('Austrittslauf aus dem Portal hier einfügen (Strg+V):') || '';
              if (!t2) return;
              var daten; try { daten = JSON.parse(t2); } catch (e) { zeigen({ text: 'Der eingefügte Text ist kein Austrittslauf aus dem Portal.', knoepfe: ['starten'] }); return; }
              if (!confirm(daten.personen ? daten.personen.length + ' Personen in nuLiga entfernen (Spiellizenz löschen, Mitgliedschaft beenden)?' : 'Starten?')) return;
              lauf.starten(daten);
            });
        } else if (n === 'pause') lauf.pausieren();
        else if (n === 'fortsetzen') lauf.fortsetzen();
        else if (n === 'abbrechen' && confirm('Austrittslauf abbrechen? Bereits Erledigte bleiben erledigt.')) lauf.abbrechen();
      });
      leiste.appendChild(b);
    });
    feld.appendChild(leiste);
  };
  lauf = fabrik({ doc: document, laden: laden, speicher: speicher, senden: senden, zeigen: zeigen });
  var liste = listeFabrik({ doc: document, basis: location.href, holen: holen, senden: sendenAntwort, zeigen: zeigen,
    warten: function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); } });
  setTimeout(function () { lauf.ruhe(); }, 400);
})();
`;
}
