import { useEffect, useRef, useState } from 'react';
import { BusyIndicator, Button, CheckBox, Icon, Input, Link, MessageStrip } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { PdfDialog } from '@core/components/PdfDialog';
import { dat } from '../util';
import { DS, MIN_ZEICHEN, WARTEN_MS, dokumentPfad, type Treffer } from './api';
import './dokumentsuche.css';

/**
 * Livesuche in Paperless (Volltext): sucht, sobald das Tippen kurz pausiert (WARTEN_MS) und mindestens MIN_ZEICHEN
 * Zeichen da sind. Veraltete Antworten zählen nicht. Treffer mit Fundstelle (Suchwort markiert), Korrespondent, Typ, Datum.
 *
 * Ohne `waehlen` öffnet ein Klick das Dokument im Portal (PDF-Ansicht). Mit `waehlen` (Linkdialog der Anlagen) hat jeder
 * Treffer den Knopf „Verknüpfen“; Ansehen geht trotzdem über den Titel. Mit `auswahl` (Mehrfachauswahl, z. B. Schadensmeldung)
 * hat jeder Treffer ein Kästchen.
 *
 * `quelle`: eine andere Such-Route mit derselben Antwort ({ treffer, hinweis }) und eigenem Bereich, z. B. die der Instandhaltung.
 * `leerZeigen`: ohne Begriff die neuesten Dokumente der Quelle zeigen. `ansehen`: Adresse der Vorschau (Standard: Dokumentensuche).
 */
export function PaperlessSuche({ waehlen, autoFocus, kompakt, quelle = DS, leerZeigen, ansehen = dokumentPfad, auswahl }: {
  waehlen?: (t: Treffer) => Promise<void> | void;
  autoFocus?: boolean;
  /** schmale Darstellung (im Anlagen-Rahmen) */
  kompakt?: boolean;
  quelle?: string;
  leerZeigen?: boolean;
  ansehen?: (id: number) => string;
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
    <div className={`tco-ds${kompakt ? ' tco-ds--kompakt' : ''}`}>
      <Input ref={feld as never} value={begriff} icon={<Icon name="search" />} showClearIcon
             placeholder={`In Paperless suchen (ab ${MIN_ZEICHEN} Zeichen, Volltext oder Dokumentnummer)`} accessibleName="Suchbegriff für Paperless"
             onInput={(e) => setBegriff(e.target.value)} style={{ width: '100%' }} />
      {fehler && <MessageStrip design="Negative" hideCloseButton>{fehler}</MessageStrip>}
      {erg?.hinweis && <MessageStrip design="Information" hideCloseButton>{erg.hinweis}</MessageStrip>}
      {laedt && <BusyIndicator active size="S" text="Paperless wird durchsucht …" style={{ alignSelf: 'flex-start' }} />}
      {!laedt && erg && !erg.hinweis && !fehler && !erg.treffer.length && <span className="portal-muted">{erg.fuer ? `Keine Dokumente zu „${erg.fuer}“ gefunden.` : 'Keine Dokumente gefunden.'}</span>}
      {!laedt && !!erg?.treffer.length && (
        <ul className="tco-ds__liste" aria-label="Treffer in Paperless">
          {erg.treffer.map((t) => (
            <li key={t.id} className="tco-ds__treffer">
              <div className="tco-ds__kopf">
                {auswahl ? <CheckBox checked={auswahl.gewaehlt(t.id) || !!auswahl.gesperrt?.(t.id)} disabled={auswahl.gesperrt?.(t.id)}
                                     accessibleName={`Dokument ${t.id} wählen`} onChange={() => auswahl.umschalten(t)} /> : <Icon name="document-text" />}
                <Link onClick={() => setOffen(t)} tooltip="Dokument ansehen">{t.titel || `Dokument ${t.id}`}</Link>
                {waehlen && <Button design="Transparent" icon="chain-link" disabled={busy != null} onClick={() => nehmen(t)}>Verknüpfen</Button>}
              </div>
              <div className="portal-muted portal-small">
                {[t.korrespondent, t.typ, t.datum ? dat(t.datum) : null, `Nr. ${t.id}`, t.bereich ? `Bereich ${t.bereich}` : null].filter(Boolean).join(' · ')}
              </div>
              {!!t.auszug.length && (
                <div className="tco-ds__auszug portal-small">
                  … {t.auszug.map((a, i) => (a.treffer ? <mark key={i}>{a.text}</mark> : <span key={i}>{a.text}</span>))} …
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {offen && <PdfDialog url={ansehen(offen.id)} title={offen.titel || `Dokument ${offen.id}`} filename={`${offen.titel || offen.id}.pdf`}
                           actions={waehlen ? <Button icon="chain-link" disabled={busy != null} onClick={async () => { await nehmen(offen); setOffen(null); }}>Verknüpfen</Button> : undefined}
                           onClose={() => setOffen(null)} />}
    </div>
  );
}
