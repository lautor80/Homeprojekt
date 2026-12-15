/*
 * Bildschirmfotos für das Anwenderhandbuch (14.12.2026): ersetzt im echten Portal – nur in der Anzeige des Browsers – alle
 * Personen durch erfundene, bevor ein Bild aufgenommen wird. Das Repository ist öffentlich; echte Namen, Adressen, E-Mails,
 * Telefonnummern und Bankverbindungen dürfen nicht in die Bilder. Gespeichert wird nichts; neu laden stellt die Seite wieder her.
 *
 * Aufruf in der Konsole der Portalseite (angemeldet, mit Recht auf Mitglieder): Inhalt dieser Datei einfügen, dann
 *   await anonymisieren();          // Namen, E-Mail, Telefon, Anschrift, IBAN, Mitgliedsnummern
 *   geburtsdatenVerfremden();        // Listen mit Geburtsdaten (Jugend, Spielerdaten, Jubiläen)
 *   betraegeVerfremden();            // Finanzseiten: Kontostände, Zahlungen, Vergütungen, Kontonummern
 * Die Namen kommen aus dem Portal selbst (Mitglieder aller Status, Adressen, Benutzer, Hallenkunden); jede echte Silbe eines
 * Namens wird immer auf dieselbe erfundene abgebildet (Vorname → Vorname, Nachname → Nachname), auch in GROSSSCHRIFT.
 * Ortsnamen bleiben (sonst stünde „TC Oberthal“ nicht mehr da); Straßen, PLZ + Ort, E-Mail, Telefon, IBAN werden ersetzt.
 * Nach dem Ersetzen jedes Bild ansehen – Namen, die das Portal nicht kennt (Freitext), fängt das Skript nicht.
 */
/* eslint-disable */
(() => {
  const VOR = ['Anna', 'Bernd', 'Clara', 'Dirk', 'Emil', 'Frieda', 'Gustav', 'Hanna', 'Ingo', 'Jana', 'Karl', 'Lena', 'Max', 'Nina',
    'Otto', 'Paula', 'Rudi', 'Sophie', 'Tim', 'Ute', 'Vera', 'Willi', 'Yvonne', 'Zoe', 'Arne', 'Britta', 'Carsten', 'Doris', 'Erik',
    'Fiona', 'Gregor', 'Heike', 'Ivo', 'Julia', 'Kai', 'Lotte', 'Malte', 'Nora', 'Oskar', 'Pia', 'Ralf', 'Svenja', 'Tobias', 'Ulla'];
  const NACH = ['Acker', 'Baum', 'Christ', 'Dorn', 'Eber', 'Fink', 'Gold', 'Hain', 'Igel', 'Jäger', 'Kern', 'Linde', 'Moos', 'Nagel',
    'Ofen', 'Pilz', 'Quell', 'Rabe', 'Stein', 'Tanne', 'Ufer', 'Vogel', 'Wald', 'Zeder', 'Ahorn', 'Birke', 'Dachs', 'Erle', 'Falke',
    'Hecht', 'Kranich', 'Lerche', 'Marder', 'Otter', 'Reh', 'Specht', 'Taube', 'Ulme', 'Wiese', 'Zaun', 'Brunnen', 'Feld', 'Hügel', 'Kiesel'];
  /* Wörter der Oberfläche, die zufällig auch Namen sind – bleiben stehen */
  const STOPP = new Set(['Winter', 'Sommer', 'Halle', 'Platz', 'Haus', 'Klein', 'Lange', 'Neu', 'Jung', 'Alt', 'Herr', 'Frau', 'Mai',
    'Junior', 'Senior', 'Damen', 'Herren', 'Kasse', 'Bank', 'Post', 'Mitglied', 'Gast', 'Vorstand', 'Trainer', 'Oberthal', 'Tennis',
    'Club', 'Verein', 'Sport', 'Jugend', 'Mixed', 'Team', 'Online', 'Offen', 'Bezahlt', 'Gross', 'Groß', 'Frei', 'Ost', 'West', 'Nord', 'Süd',
    'Berg', 'Tal', 'Wald', 'Feld', 'Hof', 'Mann', 'Kind', 'Eltern', 'Sonne', 'Licht', 'Strom', 'Wasser', 'Vogel', 'Fuchs', 'Graf',
    'Und', 'Von', 'Van', 'Der', 'Die', 'Das', 'Den', 'Dem', 'Des', 'Zum', 'Zur', 'Bei', 'Mit', 'Für', 'Aus', 'Auf', 'Ein', 'Eine',
    // Monatskürzel (Kalender: „Jan“, per Stil in Großbuchstaben) – ein Vorname „Jan“ bleibt dann stehen, der Nachname nicht
    'Jan', 'Feb', 'Mär', 'Apr', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']);
  const hash = (s) => { let h = 2166136261; for (const c of s.toLowerCase()) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const fall = (orig, neu) => (orig === orig.toUpperCase() && orig.length > 1 ? neu.toUpperCase() : neu);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  async function holen(url, feld) {
    try { const r = await fetch(url); if (!r.ok) return []; const j = await r.json(); return Array.isArray(j) ? j : (j[feld] ?? Object.values(j).find(Array.isArray) ?? []); }
    catch { return []; }
  }

  async function namenLaden() {
    const quellen = await Promise.all([
      holen('/api/m/tco/mitglieder/liste?status=ALLE', 'liste'), holen('/api/m/tco/sponsoren/adressen', 'adressen'),
      holen('/api/admin/users', 'users'), holen('/api/m/tco/halle/personen', 'personen'), holen('/api/m/tco/vorstand/personen', 'personen'),
    ]);
    const vor = new Set(), nach = new Set();
    const nimm = (name) => {
      if (!name || typeof name !== 'string') return;
      const n = name.replace(/\(.*?\)/g, '').trim();
      if (/\b(GmbH|AG|KG|e\.\s?V\.|Verein|Bank|Sparkasse|Stadt|Gemeinde|GbR|UG|Ltd)\b/i.test(n)) return; // Firmen bleiben
      let v = [], l = [];
      if (n.includes(',')) { const [a, b] = n.split(','); l = a.split(/[\s-]+/); v = (b ?? '').split(/[\s-]+/); }
      else { const t = n.split(/\s+/); v = t.slice(0, -1); l = t.slice(-1); }
      for (const x of v) if (x.length >= 3) vor.add(x[0].toUpperCase() + x.slice(1).toLowerCase());
      for (const x of l) if (x.length >= 3) nach.add(x[0].toUpperCase() + x.slice(1).toLowerCase());
    };
    for (const liste of quellen) for (const p of liste) {
      nimm(p.name); nimm(p.displayName); nimm(p.kunde);
      if (p.vorname && p.nachname) { nimm(`${p.nachname}, ${p.vorname}`); }
    }
    // ein Wort, das als Vor- und Nachname vorkommt, gilt als Nachname (häufiger in Listen „Nachname, Vorname“)
    for (const x of nach) vor.delete(x);
    const tausch = new Map();
    for (const x of vor) if (!STOPP.has(x)) tausch.set(x, VOR[hash(x) % VOR.length]);
    for (const x of nach) if (!STOPP.has(x)) tausch.set(x, NACH[hash(x) % NACH.length]);
    // nur „Name“ und „NAME“ – kleingeschriebene Wörter („und“) sind nie gemeint
    const woerter = [...tausch.keys()].flatMap((x) => [x, x.toUpperCase()]).sort((a, b) => b.length - a.length).map(esc);
    const re = woerter.length ? new RegExp(`(?<![\\p{L}])(${woerter.join('|')})(?![\\p{L}])`, 'gu') : null;
    return { tausch, re };
  }

  const MUSTER = [
    [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, () => 'person@beispiel.example'],
    [/\bDE\d{2}(\s?\d{4}){4}\s?\d{2}\b/g, () => 'DE00 0000 0000 0000 0000 00'],
    [/(?<![\d.,])(\+49\s?|0)(1\d{2,3}|[2-9]\d{1,4})[\s/-]?\d{3,}([\s/-]?\d{2,})*(?![\d.,])/g, () => '0151 0000000'],
    [/(?<![\p{L}])[A-ZÄÖÜ][\p{L}-]*(straße|strasse|str\.|weg|gasse|allee|(?<!o)ring|pfad|steig)\s+\d+\s?[a-z]?\b/giu, () => 'Ahornweg 12'],
    [/(?<![\p{L}])[A-ZÄÖÜ][\p{L}-]*er\s(Straße|Strasse|Str\.|Ring|Weg|Allee|Gasse|Platz|Berg)\s+\d+\s?[a-z]?\b/gu, () => 'Ahornweg 12'],
    [/Mitgliedsnummer\s+\d+/g, () => 'Mitgliedsnummer 4711'],
    [/Mitgl\.-Nr\.\s*\d+/g, () => `Mitgl.-Nr. ${4700 + Math.floor(Math.random() * 99)}`],
    [/\b\d{5}\s+(?!Euro\b)[A-ZÄÖÜ][\p{L}-]+(\s[A-ZÄÖÜ][\p{L}-]+)?/gu, () => '12345 Musterhausen'],
  ];

  function ersetzeText(s, d) {
    if (!s || !/[\p{L}@\d]/u.test(s)) return s;
    let t = s;
    for (const [re, f] of MUSTER) t = t.replace(re, f);
    if (d.re) t = t.replace(d.re, (m) => { const k = m[0].toUpperCase() + m.slice(1).toLowerCase(); return fall(m, d.tausch.get(k) ?? m); });
    // geschützte Wörter („Alt“, „Klein“, „Lange“) als Nachname in „Nachname, Vorname“ trotzdem ersetzen
    t = t.replace(new RegExp(`(?<![\\p{L}])([A-ZÄÖÜ][\\p{Ll}]+)(?=, (${VOR.join('|')})(?![\\p{L}]))`, 'gu'), (m) => (STOPP.has(m) ? NACH[hash(m) % NACH.length] : m));
    // geschütztes Wort direkt nach einem (schon erfundenen) Vornamen ist ein Nachname („Willi Klein“)
    t = t.replace(new RegExp(`(?<![\\p{L}])(${VOR.join('|')}) (${[...STOPP].join('|')})(?![\\p{L}])`, 'gu'), (m, v, n) => `${v} ${NACH[hash(n) % NACH.length]}`);
    // Vorname „Jan“ (steht in STOPP wegen des Monats) – ersetzen, wenn ein Nachname folgt
    t = t.replace(/(?<![\p{L}])[Jj]an(?=\s+[A-ZÄÖÜ][\p{Ll}])/gu, 'Jonas').replace(/(?<![\p{L}])JAN(?=\s+[A-ZÄÖÜ]{2})/gu, 'JONAS');
    return t;
  }

  /* Felder mit Bezeichnung (Detailseiten wie „Meine Daten“): Wert neben der Bezeichnung, auch wenn PLZ und Ort getrennt stehen */
  const FELDER = {
    Anschrift: ['Ahornweg 12', '12345 Musterhausen'], Adresse: ['Ahornweg 12', '12345 Musterhausen'], 'Straße': ['Ahornweg 12'],
    'PLZ Ort': ['12345 Musterhausen'], PLZ: ['12345'], Ort: ['Musterhausen'], Wohnort: ['Musterhausen'],
    Geburtsdatum: ['14.03.1985'], Geburtstag: ['14.03.'], Telefon: ['0681 000000'], Mobil: ['0151 0000000'], Handy: ['0151 0000000'],
    IBAN: ['DE00 0000 0000 0000 0000 00'], BIC: ['XXXXDEXXXXX'], 'SEPA-Mandat': ['1234567'], Mandatsreferenz: ['1234567'],
    'ID-Nr. (nuLiga)': ['12345678'], 'ID-Nr.': ['12345678'], Mitgliedsnummer: ['4711'],
  };
  function felder(wurzel) {
    for (const e of wurzel.querySelectorAll('*')) {
      // nur Bezeichnungen in Detailansichten – keine Spaltenüberschriften von Tabellen
      if (e.children.length || e.closest('th, thead, [role=columnheader], [role=row], table')) continue;
      const label = (e.textContent ?? '').trim().replace(/:$/, '');
      const werte = FELDER[label];
      const wert = werte && (e.nextElementSibling ?? e.parentElement?.nextElementSibling);
      if (!wert) continue;
      const tw = document.createTreeWalker(wert, NodeFilter.SHOW_TEXT);
      let n, i = 0;
      const adresse = label === 'Anschrift' || label === 'Adresse';
      while ((n = tw.nextNode())) {
        const v = n.nodeValue.trim();
        if (!v || /^[–-]$/.test(v)) continue;
        // Anschrift: Teile einzeln (Straße, PLZ, Ort stehen mal zusammen, mal getrennt)
        n.nodeValue = !adresse ? werte[Math.min(i++, werte.length - 1)]
          : /^\d{5}$/.test(v) ? '12345' : /^\d{5}\s/.test(v) ? '12345 Musterhausen' : /\d/.test(v) ? 'Ahornweg 12' : 'Musterhausen';
      }
    }
    for (const e of wurzel.querySelectorAll('*')) if (e.shadowRoot) felder(e.shadowRoot);
  }

  const ATTRIBUTE = ['text', 'title', 'header-text', 'additional-text', 'description', 'placeholder', 'tooltip', 'accessible-name', 'initials', 'alt', 'value', 'name-text', 'subtitle-text', 'title-text'];

  function laufe(wurzel, d) {
    const tw = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) { const neu = ersetzeText(n.nodeValue, d); if (neu !== n.nodeValue) n.nodeValue = neu; }
    for (const e of wurzel.querySelectorAll('*')) {
      for (const a of ATTRIBUTE) {
        if (!e.hasAttribute(a)) continue;
        const v = e.getAttribute(a);
        if (a === 'initials') { e.setAttribute(a, 'AB'); continue; }
        const neu = ersetzeText(v, d);
        if (neu !== v) e.setAttribute(a, neu);
      }
      if ((e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') && e.value) { const neu = ersetzeText(e.value, d); if (neu !== e.value) e.value = neu; }
      if (e.shadowRoot) laufe(e.shadowRoot, d);
    }
  }

  function texte(wurzel, f) {
    const tw = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) { const neu = f(n.nodeValue); if (neu !== n.nodeValue) n.nodeValue = neu; }
    for (const e of wurzel.querySelectorAll('*')) if (e.shadowRoot) texte(e.shadowRoot, f);
  }

  /** Geburtsdaten (Jahre 1920–2022) auf einen anderen Tag und Monat desselben Jahres – Termine ab 2023 bleiben */
  window.geburtsdatenVerfremden = function geburtsdatenVerfremden() {
    texte(document.body, (v) => v.replace(/(?<!\d)(\d{2})\.(\d{2})\.(19[2-9]\d|20[01]\d|202[0-2])(?!\d)/g, (m, _d, _mo, j) => {
      const x = hash(m);
      return `${String(1 + (x % 28)).padStart(2, '0')}.${String(1 + ((x >>> 5) % 12)).padStart(2, '0')}.${j}`;
    }));
  };

  /** Beträge (mit und ohne Cent) um 60–140 % verändern, Kontonummern („KTO 123456“) und lange Kunden-/Vertragsnummern nullen –
   *  für Finanzseiten (Kontostände, Zahlungen, Vergütungen). Nicht für Preise und Beiträge, die erklärt werden sollen. */
  window.betraegeVerfremden = function betraegeVerfremden() {
    const f = (m) => 0.6 + (hash(m) % 80) / 100;
    texte(document.body, (v) => v
      .replace(/(?<![\d.,])\d{1,3}(?:\.\d{3})*,\d{2}(?!\d)/g, (m) => {
        const z = Number(m.replace(/\./g, '').replace(',', '.'));
        return z ? (Math.round(z * f(m) * 100) / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : m;
      })
      .replace(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{2,3})(?=\s?€)/g, (m) => Math.round(Number(m.replace(/\./g, '')) * f(m)).toLocaleString('de-DE'))
      .replace(/KTO \d+/g, 'KTO 000000')
      .replace(/(?<![\d.,-])([A-Z])\d{6,}(?![\d,])/g, (_m, p) => `${p}0000000`)
      .replace(/\b\d{3}\.\d{3}\.\d{3}-\d\b/g, '000.000.000-0'));
    // Auswahlfelder (Konto) zeigen ihren Wert im Attribut
    for (const e of document.querySelectorAll('ui5-combobox, ui5-cb-item, ui5-option')) {
      for (const a of ['value', 'text']) { const v = e.getAttribute(a); if (v && /KTO \d+/.test(v)) e.setAttribute(a, v.replace(/KTO \d+/g, 'KTO 000000')); }
    }
  };

  window.anonymisieren = async function anonymisieren() {
    window.__anonDaten = window.__anonDaten ?? (await namenLaden());
    const d = window.__anonDaten;
    // zweimal: UI5 zeichnet geänderte Attribute nach, dabei entstehen neue Textknoten
    laufe(document.body, d);
    await new Promise((r) => setTimeout(r, 250));
    laufe(document.body, d);
    felder(document.body);
    initialen();
    eingabenOrt();
    return { namen: d.tausch.size };
  };

  // Initialen-Kreise (z. B. Teilnehmer der Vorstandssitzung) sind normaler Text: aus dem Namen daneben neu bilden
  function initialen() {
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const knoten = [];
    let n;
    while ((n = tw.nextNode())) knoten.push(n);
    for (const k of knoten) {
      if (!/^\s*[A-ZÄÖÜ]{2,3}\s*$/.test(k.nodeValue)) continue;
      const e = k.parentElement;
      if (!/ini|avatar|initial/i.test(`${e.className} ${e.tagName}`)) continue;
      const t = (e.parentElement?.textContent ?? '').replace(k.nodeValue, '').trim();
      const m = t.match(/([A-ZÄÖÜ][\p{Ll}]+),\s*([A-ZÄÖÜ])/u);
      const m2 = t.match(/([A-ZÄÖÜ])[\p{Ll}]+\s+([A-ZÄÖÜ])/u);
      k.nodeValue = m ? m[2] + m[1][0] : m2 ? m2[1] + m2[2] : 'AB';
    }
  }

  // Eingabefelder PLZ und Ort (Dialog „Kontaktdaten ändern“) stehen getrennt und passen auf kein Muster
  function eingabenOrt() {
    // das Feld direkt nach einer PLZ ist der Ort
    const felder = [...document.querySelectorAll('ui5-input')];
    felder.forEach((e, i) => {
      if (!/^\d{5}$/.test(e.value ?? '')) return;
      e.value = '12345';
      const ort = felder[i + 1];
      if (ort?.value && /^[A-ZÄÖÜ][\p{L}\s.-]+$/u.test(ort.value)) ort.value = 'Musterhausen';
    });
  }
})();
