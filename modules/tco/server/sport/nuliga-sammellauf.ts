/**
 * nuLiga-Sammellauf: Browser-Skript (Tampermonkey o. ä.) für stb.liga.nu, das alle geprüften Spielberichte aus dem
 * Portal nacheinander in die nuLiga-Ergebniserfassung einträgt – halbautomatisch:
 *
 *   Ergebniserfassung (Liste) → Begegnung über Datum und Spiel-Nr. finden (notfalls Saison wählen und „Suchen“)
 *   → „erfassen“ → Spieler, Sätze, w.o. eintragen (`FUELLEN_JS`) → „Weiter“
 *   → Kontrollseite: ANHALTEN – der Sportwart prüft die nuLiga-Hinweise und klickt selbst „Speichern“
 *   → Druckbare Fassung: Rückmeldung „gespeichert“ an das Portal (Einmal-Schlüssel des Laufs) → nächste Begegnung.
 *
 * Gestartet wird direkt in nuLiga: Das Skript holt die geprüften Berichte selbst beim Portal (`POST …/nuliga/lauf` mit
 * der Portal-Anmeldung des Browsers, Auswertung in `HOLEN_JS`); die Zwischenablage bleibt als Ausweichweg.
 * Nicht gefundene Begegnungen werden übersprungen und gemeldet; die nuLiga-Anmeldung bleibt im Browser, das Portal
 * kennt kein nuLiga-Kennwort. Der Ablauf steht in `SAMMELLAUF_JS` (reiner JavaScript-Text, damit der Test genau den
 * ausgelieferten Code ausführt); `sammellaufSkript` setzt ihn mit Kopf und Bedienfeld zum Benutzerskript zusammen.
 */
import { FUELLEN_JS } from './nuliga-uebertragung.js';

/**
 * Ablauf als Fabrik: `env` = { doc, fuellen(daten, doc), speicher: { lesen(), schreiben(zustand | null) },
 * senden(url, body) → Promise<boolean>, zeigen({ text, knoepfe }) }. Gibt { starten, schritt, pausieren, fortsetzen,
 * ueberspringen, abbrechen, zustand } zurück. `schritt` läuft einmal je geladener nuLiga-Seite.
 */
export const SAMMELLAUF_JS = String.raw`function (env) {
  var doc = env.doc;
  var norm = function (s) {
    return String(s == null ? '' : s).toLowerCase().replace(/ß/g, 'ss').normalize('NFD')
      .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  };
  var alle = function (sel, wurzel) { return Array.prototype.slice.call((wurzel || doc).querySelectorAll(sel)); };
  var text = function (e) { return String((e && (e.textContent != null ? e.textContent : e.text)) || '').replace(/\s+/g, ' ').trim(); };
  var knopf = function (re) {
    return alle('input, button').filter(function (e) { return re.test(String(e.tagName === 'INPUT' ? e.value : text(e)).trim()); })[0] || null;
  };
  var link = function (re, wurzel) { return alle('a', wurzel).filter(function (a) { return re.test(text(a)); })[0] || null; };
  var opts = function (s) { return Array.prototype.slice.call(s.options || []); };
  var ausloesen = function (e) {
    var Ev = doc.defaultView && doc.defaultView.Event ? doc.defaultView.Event : Event;
    try { e.dispatchEvent(new Ev('change', { bubbles: true })); } catch (x) { /* ältere Seiten */ }
  };
  var datumDe = function (iso) { var p = String(iso).split('-'); return p[2] + '.' + p[1] + '.' + p[0]; };
  var wort = function (team) { return norm(team).split(' ').filter(function (w) { return w.length > 3; })[0] || norm(team); };
  var titel = function (b) { return datumDe(b.spieltag.datum) + ' ' + b.spieltag.heim + ' – ' + b.spieltag.gast; };

  var lesen = function () { return env.speicher.lesen(); };
  var sichern = function (st) { env.speicher.schreiben(st); };

  function seite() {
    if (alle('input').some(function (e) { return String(e.type).toLowerCase() === 'password'; })) return 'anmeldung';
    if (alle('select').some(function (e) { return /^singleHome/.test(e.name || ''); }) && knopf(/^Weiter/)) return 'erfassung';
    if (knopf(/^Speichern$/) && knopf(/Zur(ü|ue)ck/)) return 'kontrolle';
    var t = text(doc.body);
    if (/Druckbare Fassung/.test(t) && link(/Weitere Spielberichte erfassen/)) return 'fertig';
    if (/Spielberichte suchen/.test(t) && knopf(/^Suchen$/)) return 'liste';
    return 'andere';
  }
  /** gehört die geöffnete Erfassungs-/Kontrollseite zur Begegnung? (Datum und Vereinsnamen im Seitentext) */
  function passt(b) {
    var t = norm(text(doc.body));
    return t.indexOf(norm(datumDe(b.spieltag.datum))) >= 0 && t.indexOf(wort(b.spieltag.heim)) >= 0 && t.indexOf(wort(b.spieltag.gast)) >= 0;
  }
  function zeileSuchen(b) {
    var d = datumDe(b.spieltag.datum), nr = String(b.spieltag.nr || '').trim();
    return alle('tr').filter(function (tr) {
      var t = text(tr);
      if (t.indexOf(d) < 0) return false;
      if (nr) return alle('td', tr).some(function (td) { return text(td) === nr; });
      var n = norm(t);
      return n.indexOf(wort(b.spieltag.heim)) >= 0 && n.indexOf(wort(b.spieltag.gast)) >= 0;
    })[0] || null;
  }
  /** Suchformular: Mannschaft „alle“, Zeitraum = Saison der Begegnung (z. B. „Winter 2026/2027“) */
  function sucheEinstellen(b) {
    alle('select').forEach(function (s) {
      var o = opts(s);
      if (o.some(function (x) { return norm(x.text) === 'alle'; }) && o.some(function (x) { return /:/.test(x.text); })) {
        var a = o.filter(function (x) { return norm(x.text) === 'alle'; })[0];
        if (s.value !== a.value) { s.value = a.value; ausloesen(s); }
      }
      if (o.some(function (x) { return /Letzte 14 Tage/i.test(x.text); })) {
        var m = /^(winter|sommer)\s+(\d{4})/.exec(norm(b.spieltag.saison || ''));
        var z = m ? o.filter(function (x) { return norm(x.text).indexOf(m[1] + ' ' + m[2]) === 0; })[0] : null;
        if (z && s.value !== z.value) { s.value = z.value; ausloesen(s); }
      }
    });
    var radio = alle('input').filter(function (e) { return String(e.type).toLowerCase() === 'radio'; })[0];
    if (radio && !radio.checked) { radio.checked = true; ausloesen(radio); }
  }

  function melden(st, b, ergebnis, hinweis) {
    var eintrag = { id: b.id, titel: titel(b), ergebnis: ergebnis, hinweis: hinweis || '', gemeldet: null };
    st.protokoll.push(eintrag);
    var p = env.senden(st.rueckmeldung, { token: st.token, id: b.id, ergebnis: ergebnis, text: hinweis || '' });
    if (p && p.then) p.then(function (ok) {
      var s2 = lesen();
      // Ergebnis der Rückmeldung nachtragen (der Lauf ist dann oft schon eine Seite weiter)
      if (s2 && s2.token === st.token) {
        s2.protokoll.forEach(function (x) { if (x.id === b.id && x.ergebnis === ergebnis && x.gemeldet == null) x.gemeldet = !!ok; });
        sichern(s2);
      }
    });
  }
  function naechster(st) { st.i++; st.phase = 'suchen'; st.gesucht = false; }
  function zusammenfassung(st) {
    var n = function (e) { return st.protokoll.filter(function (x) { return x.ergebnis === e; }).length; };
    return 'Sammellauf beendet: ' + n('gespeichert') + ' gespeichert, ' + n('uebersprungen') + ' übersprungen, ' + n('nicht_gefunden') + ' nicht gefunden.'
      + st.protokoll.filter(function (x) { return x.ergebnis !== 'gespeichert'; }).map(function (x) { return '\n– ' + x.titel + ': ' + (x.hinweis || x.ergebnis); }).join('');
  }
  function ende(st) {
    var t = zusammenfassung(st);
    sichern(null);
    env.zeigen({ text: t, knoepfe: [] });
    return 'ende';
  }
  function zeigenLauf(st, text, knoepfe) {
    env.zeigen({ text: 'Sammellauf ' + Math.min(st.i + 1, st.berichte.length) + '/' + st.berichte.length + (st.berichte[st.i] ? ' · ' + titel(st.berichte[st.i]) : '') + '\n' + text, knoepfe: knoepfe });
  }
  function anhalten(st, text) { st.pausiert = true; sichern(st); zeigenLauf(st, text, ['fortsetzen', 'ueberspringen', 'abbrechen']); return 'pause'; }

  function schritt() {
    var st = lesen();
    if (!st) { env.zeigen({ text: 'Geprüfte Spielberichte aus dem Portal holen und hier eintragen.', knoepfe: ['starten'] }); return 'ruhe'; }
    if (st.pausiert) { zeigenLauf(st, st.meldung || 'Angehalten.', ['fortsetzen', 'ueberspringen', 'abbrechen']); return 'pause'; }
    for (var runde = 0; runde < 50; runde++) {
      var b = st.berichte[st.i];
      if (!b) return ende(st);
      st.schritte = (st.schritte || 0) + 1;
      if (st.schritte > 12 * st.berichte.length + 20) { st.meldung = 'Zu viele Schritte ohne Fortschritt – bitte die Seite prüfen.'; return anhalten(st, st.meldung); }
      var s = seite();
      if (s === 'anmeldung') { sichern(st); zeigenLauf(st, 'Bitte in nuLiga anmelden – danach geht es weiter.', ['pause', 'abbrechen']); return 'anmeldung'; }
      if (s === 'liste') {
        var tr = zeileSuchen(b);
        if (tr) {
          var a = link(/erfassen|bearbeiten|korrigieren|ändern/i, tr);
          if (!a) { melden(st, b, 'nicht_gefunden', 'kein „erfassen“ in der Ergebniserfassung (schon gespeichert?)'); naechster(st); continue; }
          st.phase = 'erfassen'; sichern(st); zeigenLauf(st, 'Öffne die Erfassung …', ['pause', 'abbrechen']); a.click(); return 'oeffnen';
        }
        if (!st.gesucht) {
          sucheEinstellen(b); st.gesucht = true; sichern(st); zeigenLauf(st, 'Suche die Begegnung …', ['pause', 'abbrechen']);
          var k = knopf(/^Suchen$/); if (k) k.click(); return 'suchen';
        }
        melden(st, b, 'nicht_gefunden', 'Datum ' + datumDe(b.spieltag.datum) + (b.spieltag.nr ? ', Spiel-Nr. ' + b.spieltag.nr : '') + ' nicht in der Liste');
        naechster(st); continue;
      }
      if (s === 'erfassung') {
        if (!passt(b)) { st.meldung = 'Die geöffnete Erfassung gehört nicht zu dieser Begegnung. Bitte zurück zur Ergebniserfassung und „Fortsetzen“ oder „Überspringen“.'; return anhalten(st, st.meldung); }
        if (st.phase === 'kontrolle') {
          st.meldung = 'nuLiga hat die Eingaben nicht angenommen – Meldung auf der Seite beachten, korrigieren, „Weiter“ klicken und dann „Fortsetzen“.';
          return anhalten(st, st.meldung);
        }
        var r = env.fuellen(b, doc);
        if (!r || !r.ok) { st.meldung = 'Eintragen nicht möglich: ' + ((r && r.hinweise) || []).join(' '); return anhalten(st, st.meldung); }
        st.hinweise = r.hinweise; st.phase = 'kontrolle'; sichern(st);
        zeigenLauf(st, 'Eingetragen: ' + r.gesetzt + ' Spieler, ' + r.saetze + ' Satzwerte – weiter zur Kontrolle …', ['pause', 'abbrechen']);
        var w = knopf(/^Weiter/); if (w) w.click(); return 'gefuellt';
      }
      if (s === 'kontrolle') {
        if (!passt(b)) { st.meldung = 'Die Kontrollseite gehört nicht zu dieser Begegnung – bitte nicht speichern, sondern „Überspringen“.'; return anhalten(st, st.meldung); }
        st.phase = 'speichern'; sichern(st);
        zeigenLauf(st, 'Bitte die nuLiga-Hinweise auf dieser Seite prüfen und selbst „Speichern“ klicken.'
          + (st.hinweise && st.hinweise.length ? '\nBeim Eintragen aufgefallen:\n– ' + st.hinweise.join('\n– ') : ''), ['ueberspringen', 'pause', 'abbrechen']);
        return 'warten';
      }
      if (s === 'fertig') {
        if (st.phase === 'speichern') { melden(st, b, 'gespeichert', ''); naechster(st); if (!st.berichte[st.i]) return ende(st); }
        sichern(st); zeigenLauf(st, 'Gespeichert – weiter mit der nächsten Begegnung …', ['pause', 'abbrechen']);
        var l = link(/Weitere Spielberichte erfassen/); if (l) l.click(); return 'weiter';
      }
      var e = link(/^Ergebniserfassung$/);
      if (e && st.phase !== 'speichern') { sichern(st); zeigenLauf(st, 'Wechsle zur Ergebniserfassung …', ['pause', 'abbrechen']); e.click(); return 'navigieren'; }
      sichern(st); zeigenLauf(st, 'Bitte in nuLiga die Ergebniserfassung öffnen.', ['pause', 'abbrechen']); return 'warten';
    }
    return anhalten(st, 'Zu viele Begegnungen ohne Treffer hintereinander.');
  }

  function starten(daten) {
    if (!daten || daten.typ !== 'tco-sammellauf' || !daten.berichte || !daten.berichte.length) {
      env.zeigen({ text: 'Vom Portal kam kein Sammellauf (keine geprüften Spielberichte?).', knoepfe: ['starten'] });
      return 'fehler';
    }
    sichern({ token: daten.token, rueckmeldung: daten.rueckmeldung, berichte: daten.berichte, i: 0, phase: 'suchen', gesucht: false, protokoll: [], schritte: 0, pausiert: false });
    return schritt();
  }
  function pausieren() { var st = lesen(); if (!st) return; st.meldung = 'Angehalten.'; return anhalten(st, st.meldung); }
  function fortsetzen() { var st = lesen(); if (!st) return; st.pausiert = false; st.meldung = ''; st.schritte = 0; if (st.phase === 'kontrolle' && seite() === 'kontrolle') st.phase = 'speichern'; sichern(st); return schritt(); }
  function ueberspringen() {
    var st = lesen(); if (!st) return;
    var b = st.berichte[st.i];
    if (b) melden(st, b, 'uebersprungen', 'im Sammellauf übersprungen');
    naechster(st); st.pausiert = false; st.meldung = ''; sichern(st);
    if (!st.berichte[st.i]) return ende(st);
    var e = link(/^Ergebniserfassung$/);
    if (e) { e.click(); return 'navigieren'; }
    return schritt();
  }
  function abbrechen() { var st = lesen(); if (st) { st.protokoll = st.protokoll || []; } sichern(null); env.zeigen({ text: st ? 'Sammellauf abgebrochen. ' + zusammenfassung(st).replace(/^Sammellauf beendet: /, '') : 'Kein Sammellauf.', knoepfe: ['starten'] }); return 'abgebrochen'; }
  return { starten: starten, schritt: schritt, pausieren: pausieren, fortsetzen: fortsetzen, ueberspringen: ueberspringen, abbrechen: abbrechen, zustand: lesen, seite: seite };
}`;

/**
 * Antwort des Portals auf „Sammellauf holen“ auswerten: `{ status, text }` → `{ art: 'lauf', daten }` |
 * `{ art: 'anmelden', text }` (nicht im Portal angemeldet) | `{ art: 'fehler', text }`. Status 0 = Portal nicht erreichbar.
 */
export const HOLEN_JS = String.raw`function (a) {
  var json = null;
  try { json = JSON.parse(a.text || ''); } catch (e) { json = null; }
  var meldung = json && typeof json.message === 'string' ? json.message : '';
  if (a.status >= 200 && a.status < 300 && json && json.typ === 'tco-sammellauf') return { art: 'lauf', daten: json };
  if (a.status === 401) return { art: 'anmelden', text: 'Bitte zuerst im Portal anmelden (im selben Browser) und dann erneut „Sammellauf starten“.' };
  if (a.status === 403) return { art: 'fehler', text: meldung && !/CSRF/.test(meldung) ? meldung : 'Für den Sammellauf fehlt im Portal das Recht „Spielberichte prüfen“.' };
  if (!a.status) return { art: 'fehler', text: 'Das Portal ist nicht erreichbar. Ausweichweg: im Portal „Geprüfte für nuLiga kopieren“, dann hier „Aus Zwischenablage“.' };
  return { art: 'fehler', text: meldung || ('Das Portal hat den Sammellauf abgelehnt (HTTP ' + a.status + ').') };
}`;

/** Benutzerskript für Tampermonkey/Violentmonkey: Kopf, Speicher, Rückmeldung per GM_xmlhttpRequest, Bedienfeld */
export function sammellaufSkript(portal: string | null): string {
  let host = '*';
  try { if (portal) host = new URL(portal).hostname; } catch { /* Portal-Adresse ungültig: Rückfrage beim Senden */ }
  return `// ==UserScript==
// @name         TCO Spielberichte → nuLiga (Sammellauf)
// @namespace    tco-vereinsportal
// @version      2
// @description  Holt die geprüften Spielberichte aus dem Vereinsportal, trägt geprüfte Spielberichte aus dem Vereinsportal nacheinander in die nuLiga-Ergebniserfassung ein und hält vor jedem Speichern an.
// @match        https://stb.liga.nu/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @connect      ${host}
// @run-at       document-idle
// ==/UserScript==
/* Erzeugt vom Vereinsportal${portal ? ` (${portal})` : ''}. Speichern in nuLiga macht immer der Mensch. */
(function () {
  'use strict';
  var fuellen = ${FUELLEN_JS};
  var fabrik = ${SAMMELLAUF_JS};
  var auswerten = ${HOLEN_JS};
  var PORTAL = ${JSON.stringify(portal ? portal.replace(/\/+$/, '') : null)};
  var KEY = 'tco-sammellauf';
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
  var feld = document.createElement('div');
  feld.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:380px;background:#fff;border:2px solid #E2701F;'
    + 'border-radius:8px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif;color:#1f1f1f;box-shadow:0 4px 16px rgba(0,0,0,.2);white-space:pre-line';
  document.body.appendChild(feld);
  var lauf;
  var TEXT = { starten: 'Sammellauf starten', zwischenablage: 'Aus Zwischenablage', fortsetzen: 'Fortsetzen', pause: 'Anhalten', ueberspringen: 'Überspringen', abbrechen: 'Abbrechen' };
  var zeigen = function (z) {
    feld.textContent = '';
    var k = document.createElement('div'); k.style.cssText = 'font-weight:600;color:#B9561A;margin-bottom:4px'; k.textContent = 'TC-Vereinsportal → nuLiga';
    var t = document.createElement('div'); t.textContent = z.text;
    feld.appendChild(k); feld.appendChild(t);
    if (z.link) {
      var a = document.createElement('a'); a.href = z.link; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Portal öffnen';
      a.style.cssText = 'display:inline-block;margin-top:6px;color:#B9561A;font-weight:600';
      feld.appendChild(a);
    }
    var leiste = document.createElement('div'); leiste.style.cssText = 'margin-top:8px;display:flex;gap:6px;flex-wrap:wrap';
    (z.knoepfe || []).forEach(function (n) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = TEXT[n] || n;
      b.style.cssText = 'padding:3px 9px;border-radius:4px;border:1px solid #B9561A;background:' + (n === 'starten' || n === 'fortsetzen' ? '#E2701F;color:#fff' : '#fff;color:#B9561A') + ';cursor:pointer';
      b.addEventListener('click', function () {
        if (n === 'starten') holen();
        else if (n === 'zwischenablage') {
          (navigator.clipboard && navigator.clipboard.readText ? navigator.clipboard.readText() : Promise.reject())
            .catch(function () { return ''; })
            .then(function (t2) {
              if (!/tco-sammellauf/.test(t2 || '')) t2 = prompt('Sammellauf aus dem Portal hier einfügen (Strg+V):') || '';
              if (!t2) return;
              try { lauf.starten(JSON.parse(t2)); } catch (e) { zeigen({ text: 'Der eingefügte Text ist kein Sammellauf aus dem Portal.', knoepfe: ['starten', 'zwischenablage'] }); }
            });
        } else if (n === 'pause') lauf.pausieren();
        else if (n === 'fortsetzen') lauf.fortsetzen();
        else if (n === 'ueberspringen') lauf.ueberspringen();
        else if (n === 'abbrechen' && confirm('Sammellauf abbrechen? Bereits gespeicherte Berichte bleiben gespeichert.')) lauf.abbrechen();
      });
      leiste.appendChild(b);
    });
    feld.appendChild(leiste);
  };
  /** geprüfte Berichte direkt beim Portal abholen (Portal-Anmeldung dieses Browsers, Einmal-Schlüssel erzeugt das Portal) */
  function holen() {
    if (!PORTAL) { zeigen({ text: 'Im Portal ist keine Portal-Adresse eingetragen – bitte „Aus Zwischenablage“ nutzen.', knoepfe: ['zwischenablage'] }); return; }
    zeigen({ text: 'Hole die geprüften Spielberichte aus dem Portal …', knoepfe: [] });
    var fertig = function (status, text) {
      var r = auswerten({ status: status, text: text });
      if (r.art === 'lauf') lauf.starten(r.daten);
      else zeigen({ text: r.text, knoepfe: ['starten', 'zwischenablage'], link: r.art === 'anmelden' ? PORTAL : null });
    };
    GM_xmlhttpRequest({ method: 'POST', url: PORTAL + '/api/m/tco/sport/spielberichte/nuliga/lauf', data: '{}', timeout: 20000,
      headers: { 'content-type': 'application/json', 'x-portal-request': '1' },
      onload: function (r) { fertig(r.status, r.responseText); }, onerror: function () { fertig(0, ''); }, ontimeout: function () { fertig(0, ''); } });
  }
  lauf = fabrik({ doc: document, fuellen: fuellen, speicher: speicher, senden: senden, zeigen: zeigen });
  setTimeout(function () { lauf.schritt(); }, 400);
})();
`;
}
