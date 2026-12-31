import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, MessageStrip, SegmentedButton, SegmentedButtonItem, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { AppPage, Eingebettet } from '@core/components/AppPage';
import { einstellungSetzen } from '@core/benutzerEinstellungen';
import { einstellungLink } from '@core/einstellungen';
import { PdfDialog } from '@core/components/PdfDialog';
import { useCan } from '@core/session';
import { toast } from '@core/toast';
import { eur } from '../../util';
import { Verzehrbuch } from '../../verzehr/Verzehrbuch';
import { Einkauf } from './Einkauf';
import { Geldeingang } from './Geldeingang';
import { MonatSicht } from './Monat';
import { CHN, MONATE, type EinkaufFilter, type Monat, type Reiter } from './typen';
import './clubhaus-neu.css';

/** Umschalter zwischen bisheriger Clubhausabrechnung und neuer Ansicht – je Benutzer gemerkt, gilt auf allen Geräten */
export function ClubhausAnsichtKnopf({ nach }: { nach: 'neu' | 'bisher' }) {
  return (
    <Button icon="switch-views" tooltip={nach === 'neu' ? 'Zur neuen Ansicht „Clubhaus“ mit Monat, Geldeingang und Einkauf wechseln – zurück geht es jederzeit' : 'Zur bisherigen Clubhausabrechnung wechseln'}
            onClick={() => { einstellungSetzen('clubhaus.ansicht', nach).catch((e) => toast(`Ansicht nicht gespeichert: ${(e as Error).message}`, 7000)); }}>
      {nach === 'neu' ? 'Neue Ansicht' : 'Bisherige Ansicht'}
    </Button>
  );
}

const REITER: [Reiter, string][] = [['monat', 'Monat'], ['geldeingang', 'Geldeingang'], ['einkauf', 'Einkauf'], ['verzehr', 'Verzehr der Mitglieder'], ['auswertung', 'Auswertung']];
/** Monat bleibt beim Seitenwechsel erhalten */
const merk = { jahr: new Date().getFullYear(), monat: new Date().getMonth() + 1 };

/**
 * Clubhaus, neue Ansicht (Torsten, 24.12.2026, docs/tco/clubhaus-neue-ansicht-konzept.md): Abrechnung mit der Wirtin je Monat,
 * Geldeingang mit SumUp, Einkauf (Rechnungen der Lieferanten), dazu Verzehrbuch und Auswertung als Reiter. Ergänzt die
 * bisherige Clubhausabrechnung, ersetzt sie nicht; gerechnet wird mit denselben Funktionen auf dem Server.
 */
export function ClubhausNeu({ auswertung }: { auswertung: ReactNode }) {
  const can = useCan();
  const edit = can('tco.clubhaus:edit');
  const [params, setParams] = useSearchParams();
  const reiter = (REITER.find(([k]) => k === params.get('reiter'))?.[0] ?? 'monat') as Reiter;
  const [einkaufStart, setEinkaufStart] = useState<EinkaufFilter>('alle');
  const gehe = useCallback((r: Reiter, f?: EinkaufFilter) => { if (f) setEinkaufStart(f); setParams(r === 'monat' ? {} : { reiter: r }); }, [setParams]);
  const [jahr, setJahr] = useState(merk.jahr);
  const [monat, setMonat] = useState(merk.monat);
  Object.assign(merk, { jahr, monat });
  const [m, setM] = useState<Monat | null>(null);
  const [stand, setStand] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pdf, setPdf] = useState(false);
  /** Paperless-Dokument in der Vorschau */
  const [beleg, setBeleg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let weg = false;
    api.get<Monat>(`${CHN}/monat?jahr=${jahr}&monat=${monat}`).then((r) => { if (!weg) { setM(r); setError(null); } }).catch((e) => { if (!weg) setError((e as Error).message); });
    return () => { weg = true; };
  }, [jahr, monat, stand]);
  const neu = useCallback(() => setStand((s) => s + 1), []);
  const blaettern = (d: number) => {
    const n = jahr * 12 + (monat - 1) + d;
    setJahr(Math.floor(n / 12)); setMonat((n % 12) + 1);
  };
  /** Drucken: vorher die gespeicherte Forderungsliste ab Januar fortschreiben, damit das PDF den Stand der Seite zeigt */
  async function drucken() {
    setBusy(true); setError(null);
    try { if (edit) await api.post(`${CHN}/berechnen`, { jahr, monat: 1 }); setPdf(true); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  /** Forderungsliste der Jahre ab Januar neu schreiben, ältestes zuerst: der Vortrag der Folgejahre zieht mit */
  async function berechnen(jahre: number[]) {
    setBusy(true); setError(null);
    try {
      for (const j of jahre) await api.post(`${CHN}/berechnen`, { jahr: j, monat: 1 });
      toast(`Forderungsliste ${jahre.join(' und ')} neu berechnet.`, 5000);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); neu(); }
  }
  async function ablegen() {
    setBusy(true);
    try {
      const r = await api.post<{ text: string; warnungen: string[] }>(`${CHN}/paperless`, { jahr, monat });
      toast(r.text, 5000);
      if (r.warnungen.length) setError(r.warnungen.join('\n'));
      setPdf(false); neu();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const a = m?.aufgaben;
  const aufgabe = (key: string, n: number | null | undefined, eins: string, mehr: string, klein: string, los: () => void) => (n === null || n === undefined ? null : (
    <button key={key} type="button" className={`portal-chn__karte portal-chn__aufgabe${n ? '' : ' portal-chn__aufgabe--leer'}`} onClick={los}>
      <span>{n}</span><span><b>{n === 1 ? eins : mehr}</b><small className="portal-chn__leise">{klein}</small></span>
    </button>
  ));
  const mitMonat = reiter === 'monat' || reiter === 'geldeingang';

  return (
    <AppPage title="Clubhaus" subtitle="Abrechnung mit der Wirtin, Geldeingang, Einkauf und Verzehr"
             actions={<>
               {mitMonat && <Button icon="print" disabled={busy} onClick={drucken}>Drucken</Button>}
               {mitMonat && edit && <Button icon="simulate" disabled={busy} tooltip={`Forderungsliste ${jahr} ab Januar mit den heutigen Buchungen in FI neu berechnen`} onClick={() => berechnen([jahr])}>Neu berechnen</Button>}
               {edit && <Button design="Transparent" icon="action-settings" tooltip="Einstellungen (Administration → Einstellungen → TC Oberthal → Clubhaus und Verzehr → Clubhaus)"
                                onClick={() => { window.location.assign(einstellungLink('tco', 'clubhaus')); }} />}
               <ClubhausAnsichtKnopf nach="bisher" />
             </>}>
      <div className="portal-chn">
        {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ whiteSpace: 'pre-line' }}>{error}</MessageStrip>}
        {a && (
          <section className="portal-chn__aufgaben" aria-label="Zu tun">
            {aufgabe('klaeren', a.klaeren, 'Kartenzahlung zu klären', 'Kartenzahlungen zu klären', a.klaeren ? 'letzte 60 Tage, SumUp und Theke passen nicht' : 'SumUp und Theke passen', () => gehe('geldeingang'))}
            {aufgabe('pruefen', a.pruefen, 'Getränkerechnung prüfen', 'Getränkerechnungen prüfen', a.pruefen ? 'aus Belegen angelegt' : 'alles geprüft', () => gehe('einkauf', 'pruefen'))}
            {aufgabe('abgaben', a.abgaben, 'Kassenabgabe bestätigen', 'Kassenabgaben bestätigen', a.abgaben ? 'Abschluss an der Theke' : 'nichts offen', () => gehe('geldeingang'))}
          </section>
        )}
        <div className="portal-chn__leiste">
          <SegmentedButton accessibleName="Bereich" onSelectionChange={(e) => gehe((e.detail.selectedItems[0] as HTMLElement).dataset.key as Reiter)}>
            {REITER.filter(([k]) => k !== 'verzehr' || can('tco.verzehr:display')).map(([k, t]) => <SegmentedButtonItem key={k} data-key={k} selected={k === reiter}>{t}</SegmentedButtonItem>)}
          </SegmentedButton>
          {mitMonat ? <>
            <Button icon="navigation-left-arrow" design="Transparent" tooltip="Monat zurück" accessibleName="Monat zurück" onClick={() => blaettern(-1)} />
            <b>{MONATE[monat - 1]} {jahr}</b>
            <Button icon="navigation-right-arrow" design="Transparent" tooltip="Monat vor" accessibleName="Monat vor" onClick={() => blaettern(1)} />
          </> : reiter === 'einkauf' ? <>
            <Button icon="navigation-left-arrow" design="Transparent" tooltip="Jahr zurück" accessibleName="Jahr zurück" onClick={() => setJahr(jahr - 1)} />
            <b>{jahr}</b>
            <Button icon="navigation-right-arrow" design="Transparent" tooltip="Jahr vor" accessibleName="Jahr vor" onClick={() => setJahr(jahr + 1)} />
          </> : null}
          {m && mitMonat && <span className="portal-chn__stand"><span className="portal-chn__leise portal-chn__klein">{m.offen < -0.004 ? `Offen zugunsten ${m.wirt}` : 'Offen zugunsten Verein'}</span>
            <b className="portal-chn__zahl">{eur(Math.abs(m.offen))}</b></span>}
        </div>
        {reiter === 'monat' && (m ? <MonatSicht m={m} gehe={gehe} busy={busy} oeffnen={setBeleg} berechnen={edit ? berechnen : undefined} /> : !error && <Text>Lädt …</Text>)}
        {reiter === 'geldeingang' && <Geldeingang jahr={jahr} monat={monat} stand={stand} oeffnen={setBeleg} onGeaendert={neu} />}
        {reiter === 'einkauf' && <Einkauf key={`${jahr}-${einkaufStart}`} jahr={jahr} edit={edit} start={einkaufStart} oeffnen={setBeleg} onGeaendert={neu} />}
        {reiter === 'verzehr' && <Eingebettet><Verzehrbuch /></Eingebettet>}
        {reiter === 'auswertung' && auswertung}
      </div>
      <PdfDialog url={beleg ? `${CHN}/belege/${beleg}/pdf` : null} title={`Paperless-Dokument ${beleg ?? ''}`} filename={`Beleg_${beleg ?? ''}.pdf`} onClose={() => setBeleg(null)} />
      <PdfDialog url={pdf ? `${CHN}/pdf?jahr=${jahr}&monat=${monat}` : null} title={`Clubhausabrechnung bis ${MONATE[monat - 1]} ${jahr}`}
                 filename={`Clubhausabrechnung_${jahr}_${String(monat).padStart(2, '0')}.pdf`} onClose={() => setPdf(false)}
                 actions={edit && <Button design="Emphasized" icon="upload-to-cloud" loading={busy} onClick={ablegen}>In Paperless ablegen</Button>} />
    </AppPage>
  );
}
