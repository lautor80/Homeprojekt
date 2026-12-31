import { useEffect, useRef, useState } from 'react';
import { BusyIndicator, Button, CheckBox, Icon, Input, Link, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { PdfDialog } from '@core/components/PdfDialog';
import './paperless-suche.css';

/** wie MIN_ZEICHEN in server/src/lib/paperless-volltext.ts */
export const MIN_ZEICHEN = 3;
/** Wartezeit nach dem letzten Tastendruck */
export const WARTEN_MS = 400;

export interface Auszug { text: string; treffer: boolean }
/** Treffer wie server/src/lib/paperless-volltext.ts */
export interface Treffer {
  id: number; titel: string; korrespondent: string; typ: string; pfad: string; datum: string | null; auszug: Auszug[]; bereich: string;
}

const dat = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}.${m}.${y}`; };

/**
 * Livesuche in Paperless (Volltext): sucht, sobald das Tippen kurz pausiert (WARTEN_MS) und mindestens MIN_ZEICHEN
 * Zeichen da sind. Veraltete Antworten zählen nicht. Treffer mit Fundstelle (Suchwort markiert), Korrespondent, Typ, Datum.
 *
 * Ohne `waehlen` öffnet ein Klick das Dokument im Portal (PDF-Ansicht). Mit `waehlen` (Linkdialog der Anlagen) hat jeder
 * Treffer den Knopf „Verknüpfen“; Ansehen geht trotzdem über den Titel. Mit `auswahl` (Mehrfachauswahl, z. B. Schadensmeldung)
 * hat jeder Treffer ein Kästchen.
 *
 * `quelle`: die Such-Route der Anwendung ({ treffer, hinweis }) – sie bestimmt, welches Paperless durchsucht wird (TCO,
 * Vermietung, …) und welche Bereiche gelten. `leerZeigen`: ohne Begriff die neuesten Dokumente der Quelle zeigen.
 * `ansehen`: Adresse der Vorschau im selben Paperless. Gemeinsam für alle Anwendungen (20.12.2026, vorher nur TCO).
 */
export function PaperlessSuche({ waehlen, autoFocus, kompakt, quelle, leerZeigen, ansehen, auswahl, platzhalter, waehlenText = 'Verknüpfen' }: {
  waehlen?: (t: Treffer) => Promise<void> | void;
  /** Beschriftung des Knopfs, wenn die Auswahl etwas anderes als eine Verknüpfung auslöst. */
  waehlenText?: string;
  autoFocus?: boolean;
  /** schmale Darstellung (im Anlagen-Rahmen) */
  kompakt?: boolean;
  quelle: string;
  leerZeigen?: boolean;
  ansehen: (id: number) => string;
  /** Text im leeren Suchfeld, z. B. „Im Paperless der Vermietung suchen …“ */
  platzhalter?: string;
  auswahl?: { gewaehlt: (id: number) => boolean; gesperrt?: (id: number) => boolean; umschalten: (t: Treffer) => void };
}) {
  const [begriff, setBegriff] = useState('');
  const [erg, setErg] = useState<{ fuer: string; treffer: Treffer[]; hinweis: string | null } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [offen, setOffen] = useState<Treffer | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const feld = useRef<{ focus?: () => void } | null>(null);
  const b = begriff.trim();
  // Dokumentnummer schon ab einer Ziffer
  const genug = b.length >= MIN_ZEICHEN || /^\d{1,8}$/.test(b) || (!!leerZeigen && !b);

  const lauf = useRef(0);
  useEffect(() => {
    if (!genug) { setErg(null); return; }
    const nr = ++lauf.current;
    const t = setTimeout(() => {
      api.get<{ treffer: Treffer[]; hinweis: string | null }>(`${quelle}?q=${encodeURIComponent(b)}`)
        .then((r) => { if (nr === lauf.current) { setErg({ fuer: b, ...r }); setFehler(null); } })
        .catch((e) => { if (nr === lauf.current) { setErg({ fuer: b, treffer: [], hinweis: null }); setFehler((e as Error).message); } });
    }, b ? WARTEN_MS : 0);
    return () => clearTimeout(t);
  }, [b, genug, quelle]);
  useEffect(() => { if (autoFocus) setTimeout(() => feld.current?.focus?.(), 50); }, [autoFocus]);

  const laedt = genug && erg?.fuer !== b;
  async function nehmen(t: Treffer) {
    if (!waehlen) return;
    setBusy(t.id);
    try { await waehlen(t); } finally { setBusy(null); }
  }

  return (
    <div className={`portal-pls${kompakt ? ' portal-pls--kompakt' : ''}`}>
      <Input ref={feld as never} value={begriff} icon={<Icon name="search" />} showClearIcon
             placeholder={platzhalter ?? `In Paperless suchen (ab ${MIN_ZEICHEN} Zeichen, Volltext oder Dokumentnummer)`} accessibleName="Suchbegriff für Paperless"
             onInput={(e) => setBegriff(e.target.value)} style={{ width: '100%' }} />
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {erg?.hinweis && <MessageStrip design="Information" hideCloseButton>{erg.hinweis}</MessageStrip>}
      {laedt && <BusyIndicator active size="S" text="Paperless wird durchsucht …" style={{ alignSelf: 'flex-start' }} />}
      {!laedt && erg && !erg.hinweis && !fehler && !erg.treffer.length && <span className="portal-muted">{erg.fuer ? `Keine Dokumente zu „${erg.fuer}“ gefunden.` : 'Keine Dokumente gefunden.'}</span>}
      {!laedt && !!erg?.treffer.length && (
        <ul className="portal-pls__liste" aria-label="Treffer in Paperless">
          {erg.treffer.map((t) => (
            <li key={t.id} className="portal-pls__treffer">
              <div className="portal-pls__kopf">
                {auswahl ? <CheckBox checked={auswahl.gewaehlt(t.id) || !!auswahl.gesperrt?.(t.id)} disabled={auswahl.gesperrt?.(t.id)}
                                     accessibleName={`Dokument ${t.id} wählen`} onChange={() => auswahl.umschalten(t)} /> : <Icon name="document-text" />}
                <Link onClick={() => setOffen(t)} tooltip="Dokument ansehen">{t.titel || `Dokument ${t.id}`}</Link>
                {waehlen && <Button design="Transparent" icon="chain-link" disabled={busy != null} onClick={() => nehmen(t)}>{waehlenText}</Button>}
              </div>
              <div className="portal-muted portal-small">
                {[t.korrespondent, t.typ, t.datum ? dat(t.datum) : null, `Nr. ${t.id}`, t.bereich ? `Bereich ${t.bereich}` : null].filter(Boolean).join(' · ')}
              </div>
              {!!t.auszug.length && (
                <div className="portal-pls__auszug portal-small">
                  … {t.auszug.map((a, i) => (a.treffer ? <mark key={i}>{a.text}</mark> : <span key={i}>{a.text}</span>))} …
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {offen && <PdfDialog url={ansehen(offen.id)} title={offen.titel || `Dokument ${offen.id}`} filename={`${offen.titel || offen.id}.pdf`}
                           actions={waehlen ? <Button icon="chain-link" disabled={busy != null} onClick={async () => { await nehmen(offen); setOffen(null); }}>{waehlenText}</Button> : undefined}
                           onClose={() => setOffen(null)} />}
    </div>
  );
}
