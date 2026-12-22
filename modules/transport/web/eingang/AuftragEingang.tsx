import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Button, FlexBox, Icon, Link, MessageStrip, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { PdfDialog } from '@core/components/PdfDialog';
import { useCan, useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { DocsDialog } from '../dialogs';
import { T, download } from '../util';
import { dateiLesenUnterordner, ordnerMoeglich, ordnerStatus, ordnerWaehlen, UNTERORDNER_EINGANG } from '../ordner';
import { eingangName } from '../ordner-schluessel';
import { OrdnerDialog } from '../Ablageordner';
import { eingangInOrdner } from './uebernahme';
import { EingangDialog } from './EingangDialog';
import { STATUS_TEXT, dateiUrl, groesse, inPaperless, istPdf, liste, zeitText, type AuftragEingangDokument } from './typen';

/**
 * Auftrag → Dokumente, Abschnitt „Aus dem Posteingang“ (nur mit Funktion „Posteingang“): Dateien, die der Posteingang an
 * diesem Auftrag abgelegt hat. Mit Ablageziel „lokal“ warten sie im Portal (Status „wartet“), bis jemand den Auftrag mit
 * verbundenem Ablageordner öffnet: Dann schreibt der Browser sie nach <Auftragsordner>/Eingang/ und meldet jede mit
 * POST /eingang/dokumente/:id/uebernommen (mit dem Dateinamen im Ordner); der Inhalt bleibt (Standard: dauerhaft) zum Herunterladen.
 * Übernommene Dateien öffnen sich per Klick direkt aus dem Ablageordner, „Ordner öffnen“ zeigt den Unterordner „Eingang“.
 * Laden des Inhalts verlangt transport.eingang:edit, das Melden transport.auftraege:edit; ohne diese Rechte nur ein Hinweis.
 */
type OrdnerZustand = 'pruefen' | 'kein' | 'zugriff' | 'bereit';

export function AuftragEingang({ nr, onUebernommen }: { nr: string; onUebernommen?: () => void }) {
  const funktion = useFunktion();
  const can = useCan();
  const aktiv = funktion('transport.eingang');
  const darfLaden = can('transport.eingang:edit');
  const darfMelden = can('transport.auftraege:edit');
  // zugeordnete Dateien aus dem Portal öffnen/herunterladen: Posteingang bearbeiten oder Aufträge ansehen
  const darfOeffnen = darfLaden || can('transport.auftraege:display');
  const [doks, setDoks] = useState<AuftragEingangDokument[] | null>(null);
  const [ordner, setOrdner] = useState<OrdnerZustand>('pruefen');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdf, setPdf] = useState<AuftragEingangDokument | null>(null);
  // aus dem Ablageordner geöffnete Datei (Blob-Adresse) und der Ordner-Dialog
  const [lokal, setLokal] = useState<{ url: string; name: string } | null>(null);
  const [ordnerDialog, setOrdnerDialog] = useState(false);
  // „Auftrag ändern“ je E-Mail: die Detailansicht des Posteingangs als Dialog
  const [mail, setMail] = useState<AuftragEingangDokument | null>(null);
  const darfAendern = darfLaden && can('transport.auftraege:display');
  // je Auftrag nur einmal automatisch übernehmen (auch bei doppelt laufenden Effekten)
  const automatisch = useRef<string | null>(null);

  const laden = useCallback(async () => {
    if (!aktiv) return;
    try { setDoks(liste<AuftragEingangDokument>(await api.get<unknown>(`${T}/auftraege/${nr}/eingang`), 'dokumente')); }
    catch { setDoks([]); } // ohne Recht oder ohne Server-Teil: Abschnitt bleibt weg
  }, [aktiv, nr]);
  const ordnerPruefen = useCallback(async () => {
    const st = ordnerMoeglich ? await ordnerStatus().catch(() => null) : null;
    setOrdner(!st ? 'kein' : st.zugriff ? 'bereit' : 'zugriff');
  }, []);
  useEffect(() => { laden(); ordnerPruefen(); }, [laden, ordnerPruefen]);

  const wartend = (doks ?? []).filter((d) => d.status === 'wartet' && d.ziel === 'lokal');

  const uebernehmen = useCallback(async (anfordern: boolean) => {
    const offen = (doks ?? []).filter((d) => d.status === 'wartet' && d.ziel === 'lokal');
    if (!offen.length || !darfLaden || !darfMelden) return;
    setBusy(true); setError(null);
    try {
      const e = await eingangInOrdner(nr, offen, { anfordern });
      if (e.uebernommen) { toast(`${e.uebernommen} ${e.uebernommen === 1 ? 'Datei' : 'Dateien'} aus dem Posteingang übernommen`, 5000); onUebernommen?.(); }
      if (e.fehler.length) setError(`Übernahme in den Ablageordner unvollständig – ${e.fehler.join('; ')}`);
    } catch (e) { setError((e as Error).message); } finally {
      setBusy(false);
      await ordnerPruefen();
      await laden();
    }
  }, [doks, darfLaden, darfMelden, nr, onUebernommen, laden, ordnerPruefen]);

  // automatisch beim Öffnen: Ordner verbunden und Zugriff erteilt
  useEffect(() => {
    if (ordner !== 'bereit' || !wartend.length || !darfLaden || !darfMelden || automatisch.current === nr) return;
    automatisch.current = nr;
    uebernehmen(false);
  }, [ordner, wartend.length, darfLaden, darfMelden, nr, uebernehmen]);

  /** Inhalt liegt im Portal und darf geladen werden (zugeordnete Dateien standardmäßig dauerhaft) */
  const portal = (d: AuftragEingangDokument) => !!d.vorhanden && darfOeffnen;
  /** nicht (mehr) im Portal, aber in Paperless abgelegt: die Portal-Route lädt das Original von dort */
  const ausPaperless = (d: AuftragEingangDokument) => !d.vorhanden && inPaperless(d) && darfOeffnen;
  const ausPortal = (d: AuftragEingangDokument) => (istPdf(d) ? setPdf(d) : window.open(dateiUrl(d.id), '_blank', 'noopener'));
  const herunterladen = (d: AuftragEingangDokument) => download(dateiUrl(d.id), d.datei || `Dokument_${d.id}`).catch((e) => setError((e as Error).message));

  /** Übernommene Datei direkt aus dem Ablageordner öffnen (Klick darf nach dem Zugriff fragen); fehlt sie dort, aus dem Portal */
  async function lokalOeffnen(d: AuftragEingangDokument) {
    setError(null);
    try {
      const name = eingangName(d);
      const f = await dateiLesenUnterordner(nr, UNTERORDNER_EINGANG, name, true);
      if (!f && portal(d)) return ausPortal(d);
      if (!f) {
        const st = ordnerMoeglich ? await ordnerStatus().catch(() => null) : null;
        setError(!st ? 'Kein Ablageordner verbunden – die Datei liegt im Ablageordner des PCs, von dem sie übernommen wurde (Aufträge → „Ablageordner“).'
          : `„${name}“ liegt nicht (mehr) im Unterordner „${UNTERORDNER_EINGANG}“ deines Ablageordners – sie wurde umbenannt, verschoben oder an einem anderen PC übernommen.`);
        return;
      }
      const url = URL.createObjectURL(f);
      if (/\.pdf$/i.test(name)) setLokal({ url, name });
      else { window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 60_000); }
    } catch (e) { setError((e as Error).message); }
  }

  async function verbinden() {
    setError(null);
    try { await ordnerWaehlen(); await ordnerPruefen(); await uebernehmen(true); } catch (e) {
      if ((e as DOMException).name !== 'AbortError') setError((e as Error).message);
    }
  }

  if (!aktiv || !doks || !doks.length) return null;

  const anzahl = `${wartend.length} ${wartend.length === 1 ? 'Datei wartet' : 'Dateien warten'} auf Übernahme`;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      <FlexBox alignItems="Center" style={{ gap: '0.75rem', paddingLeft: 'calc(0.75rem + 1px)' }}>
        <Icon name="inbox" />
        <Text><b>Aus dem Posteingang</b> <span className="portal-muted">{wartend.length ? `· ${anzahl}` : ''}</span></Text>
        <Button design="Transparent" icon="refresh" tooltip="Neu laden" disabled={busy} onClick={() => { laden(); ordnerPruefen(); }} />
        {ordner !== 'kein' && ordner !== 'pruefen' && doks.some((d) => d.status === 'uebernommen') && (
          <Button design="Transparent" icon="open-folder" tooltip={`Unterordner „${UNTERORDNER_EINGANG}“ des Auftrags anzeigen`} onClick={() => setOrdnerDialog(true)}>Ordner öffnen</Button>
        )}
      </FlexBox>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
      {wartend.length > 0 && !busy && (
        !darfLaden || !darfMelden ? (
          <MessageStrip hideCloseButton design="Information">
            {anzahl} – zum Übernehmen in den Ablageordner fehlt das Recht „{!darfLaden ? 'Posteingang bearbeiten' : 'Aufträge ändern'}“.
          </MessageStrip>
        ) : ordner === 'kein' ? (
          <MessageStrip hideCloseButton design="Critical">
            {anzahl} –{' '}
            {ordnerMoeglich ? <Link onClick={verbinden}>Ablageordner verbinden</Link> : 'dieser Browser kann keinen Ablageordner verbinden (bitte Microsoft Edge oder Google Chrome verwenden)'}
          </MessageStrip>
        ) : ordner === 'zugriff' ? (
          <MessageStrip hideCloseButton design="Critical">
            {anzahl} – <Link onClick={() => uebernehmen(true)}>Zugriff auf den Ablageordner erlauben und übernehmen</Link>
          </MessageStrip>
        ) : null
      )}
      {busy && <Text className="portal-muted">Dateien werden in den Ablageordner (Unterordner „{UNTERORDNER_EINGANG}“) übernommen …</Text>}
      <div className="portal-ad">
        {doks.map((d, i) => (
          <Fragment key={d.id}>
          {/* je E-Mail eine Kopfzeile mit „Auftrag ändern“ – eine E-Mail gehört immer zu genau einem Auftrag */}
          {d.vorgang_id != null && doks.findIndex((x) => x.vorgang_id === d.vorgang_id) === i && (
            <div className="portal-ad__zeile" style={{ background: 'var(--sapList_HeaderBackground)' }}>
              <Icon name="email" />
              <div style={{ minWidth: 0 }}>
                <Text style={{ fontWeight: 'bold', overflowWrap: 'anywhere' }}>{d.betreff || '(ohne Betreff)'}</Text>
                <div className="portal-muted portal-small" style={{ overflowWrap: 'anywhere' }}>{[d.von ?? '', zeitText(d.datum)].filter(Boolean).join(' · ')}</div>
              </div>
              {darfAendern
                ? <Button design="Transparent" icon="edit" onClick={() => setMail(d)} tooltip="Diese E-Mail mit allen ihren Dateien an einen anderen Auftrag hängen">Auftrag ändern</Button>
                : <span />}
              <span />
            </div>
          )}
          <div className="portal-ad__zeile">
            <Icon name={istPdf(d) ? 'pdf-attachment' : /^image\//.test(d.mime ?? '') ? 'picture' : 'document'} />
            <div style={{ minWidth: 0 }}>
              {d.status === 'uebernommen' && ordnerMoeglich
                ? <Link onClick={() => lokalOeffnen(d)} title="Aus dem Ablageordner öffnen">{eingangName(d)}</Link>
                : portal(d)
                  ? <Link onClick={() => ausPortal(d)} title="Aus dem Portal öffnen">{d.datei}</Link>
                  : d.status === 'abgelegt' && d.paperless_id && istPdf(d)
                    ? <Link onClick={() => setPdf(d)} title="Aus Paperless öffnen">{d.datei}</Link>
                    : ausPaperless(d)
                      ? <Link onClick={() => herunterladen(d)} title="Aus Paperless herunterladen">{d.datei}</Link>
                      : <Text>{d.datei}</Text>}
              <div className="portal-muted portal-small" style={{ overflowWrap: 'anywhere' }}>
                {[STATUS_TEXT[d.status] ?? d.status, d.status === 'uebernommen' ? `Unterordner „${UNTERORDNER_EINGANG}“` : '', groesse(d.groesse),
                  ...(d.vorgang_id != null ? [] : [zeitText(d.datum), d.von ?? '', d.betreff ? `„${d.betreff}“` : ''])].filter(Boolean).join(' · ')}
              </div>
            </div>
            {portal(d) || ausPaperless(d)
              ? <Button design="Transparent" icon="download" tooltip="Herunterladen" accessibleName={`${d.datei} herunterladen`} onClick={() => herunterladen(d)} />
              : <span />}
          </div>
          </Fragment>
        ))}
      </div>
      <EingangDialog id={mail?.vorgang_id ?? null} titel={`E-Mail „${mail?.betreff || '(ohne Betreff)'}“ · Auftrag ${nr}`}
                     onClose={() => setMail(null)} onGeaendert={() => { void laden(); onUebernommen?.(); }} />
      {pdf && <PdfDialog url={!portal(pdf) && pdf.status === 'abgelegt' && pdf.paperless_id ? `${T}/auftraege/${nr}/dokumente/${pdf.paperless_id}/datei` : dateiUrl(pdf.id)}
                         title={pdf.datei} filename={pdf.datei || 'dokument.pdf'} onClose={() => setPdf(null)} />}
      {lokal && <DocsDialog docs={[{ url: lokal.url, filename: lokal.name, lokal: true }]} onClose={() => { URL.revokeObjectURL(lokal.url); setLokal(null); }} />}
      {ordnerDialog && <OrdnerDialog nr={nr} unterordner={UNTERORDNER_EINGANG} onClose={() => setOrdnerDialog(false)} />}
    </div>
  );
}
