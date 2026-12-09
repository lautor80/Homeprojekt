import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MutableRefObject, type ReactNode } from 'react';
import { Button, Input, Label } from '@ui5/webcomponents-react';
import {
  BILD_ANTEIL, BILD_GROESSE_TEXT, BILD_GROESSEN, bildGroesse, bildTeile, EDITOR_BILD_ATTR, EDITOR_BILD_GROESSE_ATTR,
  EDITOR_EINZUG_ATTR, EDITOR_EINZUG_EM, EDITOR_FARBE, EDITOR_MARKIERT, EDITOR_OHNE_FARBE, EINZUG_MAX, FARBE_TEXT, FARBEN, farbeAusHex, hexWert,
  knotenZuText, linkPruefen, listenBaum, textLesen, textZuKnoten, type BildGroesse, type DomKnoten, type Farbe, type Knoten, type Liste, type Stueck,
} from '../../server/vorstand/format';

/**
 * Formatierte Protokolltexte der Vorstandssitzungen: Anzeige (FormatText) und Editor (FormatEditor), in dem Fett, Kursiv,
 * Farben, Markierung, Aufzählungen und Verknüpfungen direkt beim Schreiben sichtbar sind (Enter in einer Aufzählung setzt sie fort).
 * Gespeichert wird Text mit wenigen Markdown-Zeichen (server/vorstand/format.ts) – **fett**, *kursiv*, ~~durchgestrichen~~,
 * Aufzählungen, nummerierte Listen (auch eingerückt) und Verknüpfungen [Bezeichnung](https://…) bzw. freie Adressen. Die Anzeige baut
 * daraus React-Elemente (kein HTML aus dem Text); Verknüpfungen öffnen in einem neuen Tab.
 */
function Stuecke({ z }: { z: Stueck[] }) {
  return (
    <>
      {z.map((s, i) => {
        let el: ReactNode = s.text;
        if (s.durch) el = <s>{el}</s>;
        if (s.kursiv) el = <em>{el}</em>;
        if (s.fett) el = <strong>{el}</strong>;
        if (s.farbe) el = <span className={`portal-vs__f-${s.farbe}`}>{el}</span>;
        if (s.markiert) el = <mark className="portal-vs__mark">{el}</mark>;
        if (s.href) el = <a href={s.href} target="_blank" rel="noopener noreferrer">{el}</a>;
        return <span key={i}>{el}</span>;
      })}
    </>
  );
}

function ListeAnzeige({ l }: { l: Liste }) {
  const punkte = l.punkte.map((p, k) => <li key={k}><Stuecke z={p.z} />{p.unter.map((u, j) => <ListeAnzeige key={j} l={u} />)}</li>);
  return l.nummeriert ? <ol start={l.start}>{punkte}</ol> : <ul>{punkte}</ul>;
}

/** Adresse eines Bildes im Text (Anhang-Id → Bildadresse); null = Bild gibt es nicht (mehr) */
export type BildQuelle = (id: number) => string | null;

/**
 * formatierten Text anzeigen; kompakt = ohne Absatzabstände (Tabellenzellen, Einträge);
 * bilder = Bilder im Text ({Bild:<id>}) an ihrer Stelle zeigen (Rundschreiben)
 */
export function FormatText({ text, kompakt, className, bilder }: { text: string | null | undefined; kompakt?: boolean; className?: string; bilder?: BildQuelle }) {
  if (bilder) {
    return (
      <div className={className}>
        {bildTeile(text).map((t, i) => {
          if (t.art === 'text') return <FormatText key={i} text={t.text} kompakt={kompakt} />;
          const src = bilder(t.bild.id);
          return src ? <img key={i} className="portal-vs__bild" src={src} alt="" style={{ width: `${BILD_ANTEIL[t.bild.groesse] * 100}%` }} /> : null;
        })}
      </div>
    );
  }
  const bloecke = textLesen(text);
  if (!bloecke.length) return null;
  return (
    <div className={`portal-vs__fmt${kompakt ? ' portal-vs__fmt--kompakt' : ''}${className ? ` ${className}` : ''}`}>
      {bloecke.map((b, i) => (b.art === 'absatz'
        ? <p key={i}>{b.zeilen.map((z, k) => {
          // eingerückte Zeile als eigener Block (dann ohne br davor und danach)
          const e = b.einzug?.[k] ?? 0, vorher = k > 0 ? b.einzug?.[k - 1] ?? 0 : 0;
          return e
            ? <span key={k} className="portal-vs__einzug" style={{ paddingLeft: `${e * EDITOR_EINZUG_EM}em` }}><Stuecke z={z} /></span>
            : <span key={k}>{k > 0 && !vorher && <br />}<Stuecke z={z} /></span>;
        })}</p>
        : <ListeAnzeige key={i} l={listenBaum(b)} />))}
    </div>
  );
}

/** Bild im Editor: Merkmale für das Speichern, Breite nach der gewählten Größe */
function bildSetzen(img: HTMLElement, groesse: BildGroesse) {
  img.setAttribute(EDITOR_BILD_GROESSE_ATTR, groesse);
  img.style.width = `${BILD_ANTEIL[groesse] * 100}%`;
}
/** Editor-Baum → DOM (nur erzeugte Elemente, Text als Textknoten – kein HTML aus dem Protokoll) */
function dom(k: Knoten, quelle?: BildQuelle): Node {
  if (typeof k === 'string') return document.createTextNode(k);
  if (k.tag === 'img') {
    const img = document.createElement('img');
    img.className = 'portal-vs__bild';
    img.setAttribute(EDITOR_BILD_ATTR, String(k.bild?.id ?? 0));
    img.setAttribute('alt', 'Bild');
    img.draggable = false;
    const src = k.bild && quelle ? quelle(k.bild.id) : null;
    if (src) img.setAttribute('src', src); else img.classList.add('portal-vs__bild--fehlt');
    bildSetzen(img, k.bild?.groesse ?? 'gross');
    return img;
  }
  const el = document.createElement(k.tag);
  if (k.tag === 'a' && k.href) { el.setAttribute('href', k.href); el.setAttribute('title', k.href); }
  if (k.tag === 'font' && k.farbe) el.setAttribute('color', EDITOR_FARBE[k.farbe]);
  if (k.tag === 'span' && k.markiert) el.style.backgroundColor = EDITOR_MARKIERT;
  if (k.start) el.setAttribute('start', String(k.start));
  if (k.einzug) einzugSetzen(el, k.einzug);
  for (const x of k.kinder) el.appendChild(dom(x, quelle));
  return el;
}
/** Einrückung einer Textzeile im Editor setzen (0 = keine) */
function einzugSetzen(div: HTMLElement, n: number) {
  if (n > 0) { div.setAttribute(EDITOR_EINZUG_ATTR, String(n)); div.style.marginLeft = `${n * EDITOR_EINZUG_EM}em`; }
  else { div.removeAttribute(EDITOR_EINZUG_ATTR); div.style.removeProperty('margin-left'); if (!div.getAttribute('style')) div.removeAttribute('style'); }
}
const einzugVon = (div: HTMLElement) => Number(div.getAttribute(EDITOR_EINZUG_ATTR)) || 0;
const imEditor = (el: HTMLElement | null) => {
  const sel = window.getSelection();
  return !!(el && sel && sel.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer));
};
/** nächstes umschließendes Element mit diesem Tag innerhalb des Editors */
function umschliessend(el: HTMLElement, tag: string): HTMLElement | null {
  let n: Node | null = window.getSelection()?.anchorNode ?? null;
  while (n && n !== el) { if (n.nodeType === 1 && (n as HTMLElement).tagName === tag) return n as HTMLElement; n = n.parentNode; }
  return null;
}
const befehl = (cmd: string, wert?: string) => {
  // Markieren (hiliteColor) geht nur mit Inline-Stil; alles andere mit Tags (<b>, <font color> …)
  document.execCommand('styleWithCSS', false, cmd === 'hiliteColor' ? 'true' : 'false');
  document.execCommand(cmd, false, wert);
  document.execCommand('styleWithCSS', false, 'false');
};

type Zustand = { fett: boolean; kursiv: boolean; durch: boolean; liste: boolean; nummer: boolean; link: boolean; farbe: Farbe | null; markiert: boolean };
const AUS: Zustand = { fett: false, kursiv: false, durch: false, liste: false, nummer: false, link: false, farbe: null, markiert: false };

/**
 * Editor mit Werkzeugleiste: Fett (Strg+B), Kursiv (Strg+I), Durchgestrichen, Aufzählung, nummerierte Liste und
 * Verknüpfung (Strg+K) wirken sofort im Text. Enter in einer Aufzählung beginnt den nächsten Punkt, Enter in einem leeren
 * Punkt beendet die Liste. Eingefügt wird nur Text (keine fremde Formatierung). Gespeichert wird das schlichte Format.
 */
/** Steuerung des Editors von außen (z. B. Platzhalter und Bilder einfügen im Rundschreiben) */
export interface EditorSteuerung {
  /** Text an der Schreibmarke einfügen */
  einfuegen: (text: string) => void;
  /** Bild (Anhang-Id) als eigene Zeile nach der aktuellen Zeile einfügen; src = Adresse, falls die Bildquelle das Bild noch nicht kennt */
  bildEinfuegen: (id: number, src?: string) => void;
}

export function FormatEditor({ value, onChange, rows = 8, placeholder, label, bilder, steuerung }: {
  value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; label: string;
  /** Bilder im Text zeigen und bearbeiten (Größe, entfernen) – ohne bleibt {Bild:…} gewöhnlicher Text */
  bilder?: BildQuelle;
  steuerung?: MutableRefObject<EditorSteuerung | null>;
}) {
  const feld = useRef<HTMLDivElement>(null);
  const zuletzt = useRef<string | null>(null);
  const bereich = useRef<Range | null>(null);
  /** letzte Markierung im Editor – Knöpfe und das Link-Feld nehmen den Fokus, danach wird sie wiederhergestellt */
  const markierung = useRef<Range | null>(null);
  const [aktiv, setAktiv] = useState<Zustand>(AUS);
  const [link, setLink] = useState<{ url: string; fehler: string | null } | null>(null);
  /** angeklicktes Bild (Größe wählen, entfernen) */
  const [bild, setBild] = useState<HTMLElement | null>(null);
  const quelle = useRef(bilder);
  quelle.current = bilder;

  // Inhalt nur neu aufbauen, wenn der Wert von außen kommt (sonst springt die Schreibmarke)
  useLayoutEffect(() => {
    const el = feld.current;
    if (!el || value === zuletzt.current) return;
    el.replaceChildren(...textZuKnoten(value, { bilder: !!quelle.current }).map((k) => dom(k, quelle.current)));
    setBild(null);
    zuletzt.current = value;
  }, [value]);

  const melden = () => {
    const el = feld.current;
    if (!el) return;
    const t = knotenZuText(el.childNodes as unknown as ArrayLike<DomKnoten>);
    zuletzt.current = t;
    onChange(t);
  };
  const zustand = () => {
    const el = feld.current;
    if (!imEditor(el)) return;
    markierung.current = window.getSelection()!.getRangeAt(0).cloneRange();
    setAktiv({
      fett: document.queryCommandState('bold'), kursiv: document.queryCommandState('italic'), durch: document.queryCommandState('strikeThrough'),
      liste: document.queryCommandState('insertUnorderedList'), nummer: document.queryCommandState('insertOrderedList'), link: !!umschliessend(el!, 'A'),
      farbe: farbeAusHex(document.queryCommandValue('foreColor')) ?? null,
      markiert: hexWert(document.queryCommandValue('hiliteColor') || document.queryCommandValue('backColor')) === EDITOR_MARKIERT,
    });
  };
  useEffect(() => {
    document.execCommand('defaultParagraphSeparator', false, 'div');
    document.addEventListener('selectionchange', zustand);
    return () => document.removeEventListener('selectionchange', zustand);
  }, []);

  /** Fokus zurück in den Editor, mit der zuletzt dort gesetzten Markierung */
  const zurueck = () => {
    const el = feld.current;
    if (!el) return;
    const war = imEditor(el);
    el.focus();
    const sel = window.getSelection();
    if (!war && markierung.current && sel) { sel.removeAllRanges(); sel.addRange(markierung.current); }
  };
  const ausfuehren = (cmd: string, wert?: string) => { zurueck(); befehl(cmd, wert); melden(); zustand(); };

  // Steuerung von außen
  if (steuerung) {
    steuerung.current = {
      einfuegen: (text) => { zurueck(); befehl('insertText', text); melden(); zustand(); },
      bildEinfuegen: (id, src) => {
        const el = feld.current;
        if (!el) return;
        zurueck();
        // Zeile der Schreibmarke (direktes Kind des Editors); das Bild kommt dahinter, danach eine leere Zeile zum Weiterschreiben
        let n: Node | null = window.getSelection()?.anchorNode ?? null;
        while (n && n.parentNode !== el) n = n.parentNode;
        const zeile = document.createElement('div');
        zeile.appendChild(dom({ tag: 'img', bild: { id, groesse: 'gross' }, kinder: [] }, (x) => (x === id && src ? src : quelle.current?.(x) ?? null)));
        const weiter = document.createElement('div');
        weiter.appendChild(document.createElement('br'));
        el.insertBefore(zeile, n && n !== el ? n.nextSibling : null);
        el.insertBefore(weiter, zeile.nextSibling);
        const sel = window.getSelection();
        if (sel) { const r = document.createRange(); r.setStart(weiter, 0); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
        melden(); zustand();
      },
    };
  }
  function bildGroesseSetzen(g: BildGroesse) {
    if (!bild) return;
    bildSetzen(bild, g);
    melden();
    setBild(bild);
  }
  function bildWeg() {
    if (!bild) return;
    const zeile = bild.parentElement && bild.parentElement !== feld.current && bild.parentElement.childNodes.length === 1 ? bild.parentElement : bild;
    zeile.remove();
    setBild(null);
    melden();
  }

  function linkOeffnen() {
    const el = feld.current;
    if (!el) return;
    zurueck();
    const sel = window.getSelection();
    bereich.current = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const a = umschliessend(el, 'A');
    const markiert = sel?.toString().trim() ?? '';
    setLink({ url: a?.getAttribute('href') ?? (/^(https?:\/\/|www\.)\S+$/i.test(markiert) ? markiert : ''), fehler: null });
  }
  function linkSetzen() {
    const el = feld.current;
    if (!el || !link) return;
    const url = /^mailto:\S+@\S+$/i.test(link.url.trim()) ? link.url.trim() : linkPruefen(link.url);
    if (!url) { setLink({ ...link, fehler: 'Bitte eine vollständige Adresse angeben, z. B. https://www.tc-oberthal.de' }); return; }
    el.focus();
    const sel = window.getSelection();
    if (bereich.current && sel) { sel.removeAllRanges(); sel.addRange(bereich.current); }
    const a = umschliessend(el, 'A');
    if (a) { a.setAttribute('href', url); a.setAttribute('title', url); }
    else if (sel && sel.rangeCount && !sel.isCollapsed) befehl('createLink', url);
    else if (sel && sel.rangeCount) {
      // ohne Markierung: Adresse als Verknüpfung einfügen
      const r = sel.getRangeAt(0);
      const neu = document.createElement('a');
      neu.setAttribute('href', url); neu.setAttribute('title', url); neu.textContent = url.replace(/^mailto:/i, '');
      r.insertNode(neu); r.setStartAfter(neu); r.collapse(true); sel.removeAllRanges(); sel.addRange(r);
    }
    setLink(null); melden(); zustand();
  }
  function linkEntfernen() {
    const el = feld.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (bereich.current && sel) { sel.removeAllRanges(); sel.addRange(bereich.current); }
    const a = umschliessend(el, 'A');
    if (a) { const r = document.createRange(); r.selectNodeContents(a); sel?.removeAllRanges(); sel?.addRange(r); }
    befehl('unlink');
    setLink(null); melden(); zustand();
  }
  /** Textzeilen (div direkt im Editor), die die Markierung berührt; freier Text wird vorher zur Zeile */
  function zeilenImBereich(el: HTMLElement, umwandeln = true): HTMLElement[] {
    const sel = window.getSelection();
    if (!sel?.rangeCount) return [];
    let n: Node | null = sel.anchorNode === el ? el.childNodes[sel.anchorOffset] ?? el.lastChild : sel.anchorNode;
    while (n && n.parentNode !== el) n = n.parentNode;
    if (umwandeln && n && (n.nodeType === 3 || (n.nodeType === 1 && (n as HTMLElement).tagName === 'BR'))) befehl('formatBlock', 'div');
    const r = sel.getRangeAt(0);
    return Array.from(el.children).filter((c): c is HTMLElement => c.tagName === 'DIV' && r.intersectsNode(c));
  }
  /**
   * Tab / Umschalt+Tab: in einer Aufzählung wird der Punkt zum Unterpunkt bzw. wieder zum Punkt darüber (Browser-Befehl),
   * sonst rücken die markierten Zeilen um eine Stufe ein bzw. aus. Ergebnis: ob etwas geändert wurde.
   */
  function einruecken(tiefer: boolean): boolean {
    const el = feld.current;
    if (!el || !imEditor(el)) return false;
    const li = umschliessend(el, 'LI');
    if (li) {
      const sel = window.getSelection()!;
      // der erste Punkt einer Liste hat keinen Punkt, unter den er rutschen könnte
      if (tiefer && sel.isCollapsed && !li.previousElementSibling) return false;
      befehl(tiefer ? 'indent' : 'outdent');
      // ganz nach links ausgerückt wird der Punkt zur Textzeile – als div, damit sie sich wieder einrücken lässt
      if (!tiefer && !umschliessend(el, 'LI')) zeilenImBereich(el);
      melden(); zustand();
      return true;
    }
    let geaendert = false;
    for (const div of zeilenImBereich(el)) {
      const n = Math.max(0, Math.min(EINZUG_MAX, einzugVon(div) + (tiefer ? 1 : -1)));
      if (n !== einzugVon(div)) { einzugSetzen(div, n); geaendert = true; }
    }
    if (geaendert) { melden(); zustand(); }
    return geaendert;
  }
  /** Schreibmarke am Anfang einer eingerückten Zeile? (Rücktaste rückt dann aus, wie in Word) */
  function amZeilenanfangEingerueckt(el: HTMLElement): boolean {
    const sel = window.getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed || umschliessend(el, 'LI')) return false;
    const div = zeilenImBereich(el, false)[0];
    if (!div || !einzugVon(div)) return false;
    const r = document.createRange();
    r.setStart(div, 0);
    r.setEnd(sel.anchorNode!, sel.anchorOffset);
    return r.toString() === '';
  }
  function taste(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Tab bleibt im Editor; Umschalt+Tab ohne etwas zum Ausrücken verlässt das Feld wie gewohnt
      if (einruecken(!e.shiftKey) || !e.shiftKey) e.preventDefault();
      return;
    }
    if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && feld.current && amZeilenanfangEingerueckt(feld.current)) {
      e.preventDefault(); einruecken(false); return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'k') { e.preventDefault(); linkOeffnen(); }
    else if (k === 'u') e.preventDefault();             // Unterstreichen gibt es nicht
    else if (k === 'b' || k === 'i') { e.preventDefault(); ausfuehren(k === 'b' ? 'bold' : 'italic'); }
  }
  const knopf = (an: boolean, icon: string, tip: string, tun: () => void) => (
    <Button design={an ? 'Emphasized' : 'Transparent'} icon={icon} tooltip={tip} accessibleName={tip} aria-pressed={an}
            onMouseDown={(e) => e.preventDefault()} onClick={tun} />
  );
  const leer = !value.trim();

  return (
    <div className="portal-vs__editor">
      <div className="portal-vs__werkzeuge" role="toolbar" aria-label={`${label}: Formatierung`}>
        {knopf(aktiv.fett, 'bold-text', 'Fett (Strg+B)', () => ausfuehren('bold'))}
        {knopf(aktiv.kursiv, 'italic-text', 'Kursiv (Strg+I)', () => ausfuehren('italic'))}
        {knopf(aktiv.durch, 'strikethrough', 'Durchgestrichen', () => ausfuehren('strikeThrough'))}
        <span className="portal-vs__trenner" />
        {FARBEN.map((f) => (
          <button key={f} type="button" className={`portal-vs__farbknopf portal-vs__farbknopf--${f}${aktiv.farbe === f ? ' portal-vs__farbknopf--an' : ''}`}
                  title={`Textfarbe ${FARBE_TEXT[f]}`} aria-label={`Textfarbe ${FARBE_TEXT[f]}`} aria-pressed={aktiv.farbe === f}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => ausfuehren('foreColor', aktiv.farbe === f ? EDITOR_OHNE_FARBE : EDITOR_FARBE[f])}>A</button>
        ))}
        <button type="button" className="portal-vs__farbknopf portal-vs__farbknopf--ohne" title="Farbe entfernen" aria-label="Farbe entfernen"
                onMouseDown={(e) => e.preventDefault()} onClick={() => ausfuehren('foreColor', EDITOR_OHNE_FARBE)}>A</button>
        {knopf(aktiv.markiert, 'color-fill', 'Markieren (gelb hinterlegt)', () => ausfuehren('hiliteColor', aktiv.markiert ? 'transparent' : EDITOR_MARKIERT))}
        <span className="portal-vs__trenner" />
        {knopf(aktiv.liste, 'list', 'Aufzählung', () => ausfuehren('insertUnorderedList'))}
        {knopf(aktiv.nummer, 'numbered-text', 'Nummerierte Liste', () => ausfuehren('insertOrderedList'))}
        {knopf(false, 'outdent', 'Einzug verkleinern (Umschalt+Tab)', () => { zurueck(); einruecken(false); })}
        {knopf(false, 'indent', 'Einzug vergrößern (Tab)', () => { zurueck(); einruecken(true); })}
        {knopf(aktiv.link, 'chain-link', 'Verknüpfung (Strg+K)', linkOeffnen)}
      </div>
      {link && (
        <div className="portal-vs__linkfeld">
          <Input value={link.url} placeholder="https://…" accessibleName="Adresse der Verknüpfung" style={{ flex: 1 }}
                 valueState={link.fehler ? 'Negative' : 'None'} valueStateMessage={link.fehler ? <div>{link.fehler}</div> : undefined}
                 onInput={(e) => setLink({ url: e.target.value, fehler: null })}
                 onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); linkSetzen(); } if (e.key === 'Escape') setLink(null); }} />
          <Button design="Emphasized" onClick={linkSetzen}>Übernehmen</Button>
          {aktiv.link && <Button design="Transparent" onClick={linkEntfernen}>Entfernen</Button>}
          <Button design="Transparent" onClick={() => setLink(null)}>Abbrechen</Button>
        </div>
      )}
      {bild && feld.current?.contains(bild) && (
        <div className="portal-vs__linkfeld" role="toolbar" aria-label="Bild">
          <Label>Bildgröße:</Label>
          {BILD_GROESSEN.map((g) => (
            <Button key={g} design={bildGroesse(bild.getAttribute(EDITOR_BILD_GROESSE_ATTR)) === g ? 'Emphasized' : 'Transparent'} onClick={() => bildGroesseSetzen(g)}>
              {BILD_GROESSE_TEXT[g]}
            </Button>
          ))}
          <Button design="Transparent" icon="delete" onClick={bildWeg}>Bild aus dem Text nehmen</Button>
          <Button design="Transparent" icon="decline" tooltip="Schließen" accessibleName="Schließen" onClick={() => setBild(null)} />
        </div>
      )}
      <div className="portal-vs__schreibflaeche">
        {leer && placeholder && <div className="portal-vs__platzhalter" aria-hidden="true">{placeholder}</div>}
        <div ref={feld} className="portal-vs__fmt portal-vs__eingabe" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true"
             aria-label={label} style={{ minHeight: `${rows * 1.5}em` }}
             onInput={melden} onKeyDown={taste} onKeyUp={zustand} onMouseUp={zustand} onBlur={melden}
             onClick={(e) => { const t = e.target as HTMLElement; setBild(t.tagName === 'IMG' && t.hasAttribute(EDITOR_BILD_ATTR) ? t : null); }}
             onPaste={(e) => { e.preventDefault(); befehl('insertText', e.clipboardData.getData('text/plain')); melden(); }}
             onDrop={(e) => e.preventDefault()} />
      </div>
      <div className="portal-muted portal-vs__hilfe">{bilder ? 'Bild anklicken = Größe wählen oder entfernen · ' : ''}Strg+B fett · Strg+I kursiv · Strg+K Verknüpfung · farbiges A = Textfarbe (nochmals = entfernen) · Farbeimer = gelb markieren · Tab rückt ein (in Aufzählungen: Unterpunkt), Umschalt+Tab rückt aus · Enter in einer Aufzählung setzt sie fort, Enter im leeren Punkt beendet sie</div>
    </div>
  );
}
