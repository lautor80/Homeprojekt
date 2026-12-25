import { useEffect, useRef, useState } from 'react';
import { BusyIndicator, Button, CheckBox, Dialog, Input, Label, Link, MessageStrip, ObjectStatus, Switch, Text, Title } from '@ui5/webcomponents-react';
import type { AnalyticalTableColumnDefinition, AnalyticalTableCellInstance as Cell } from '@ui5/webcomponents-react';
import { api } from '../api';
import { ResponsiveTable } from '../components/ResponsiveTable';
import { FussLeiste } from '../components/DialogFuss';
import { Section } from '../components/Section';
import { download } from '../components/PdfDialog';
import { druckFenster } from '../dateiAnsicht';
import { useCan } from '../session';
import { schnittstelleLink } from '../schnittstellen';
import { toast } from '../toast';
import { fehlerMelden } from '../fehler';
import { DIALOG_BREITE } from '../geraet';
import { ART_TEXT, behaltenText, deltaAnteil, mbText, notfallblattHtml, passwortVorschlag, verbindungsStatus, zeitText } from './kopiaLogik';

/**
 * Sicherung mit Delta-Load (Kopia) – oberster Abschnitt unter Administration → System → Sicherung.
 * Kennzahlen (letzte Sicherung, übertragene Menge, belegter Platz, letzte Prüfung), Liste der Stände mit Herunterladen,
 * Rücksicherungstest und Zurücksichern, Einrichtung mit Sicherungs-Passwort und Notfallblatt. Läufe starten im Hintergrund;
 * solange etwas läuft, wird alle drei Sekunden nachgefragt. Server: server/src/routes/kopia.ts.
 */
interface Stand { id: string; start: string; ende: string; groesse: number; tags: Record<string, string>; gruende: string[] }
interface Lauf {
  id: number; art: 'SICHERUNG' | 'PRUEFUNG' | 'TEST' | 'RUECKSICHERUNG' | 'VERBINDUNG'; ausloeser: string; von: string | null; gestartet_am: string; beendet_am: string | null;
  ok: boolean | null; snapshot_id: string | null; gesamt: number | null; neu: number | null; dauer_s: number | null; meldung: string | null; belegt: number | null;
}
interface Einrichtung {
  aktiv: boolean; ordner: string; passwortGesetzt: boolean; hinterlegtVon: string | null; hinterlegtAm: string | null;
  behalten_tage: number; behalten_wochen: number; behalten_monate: number; pruef_prozent: number; mit_aenderungsbelegen: boolean; angelegt: boolean;
}
interface Daten {
  einrichtung: Einrichtung; nextcloud: { url: string; benutzer: string; eingerichtet: boolean }; fehlt: string[]; staende: Stand[]; staendeFehler: string | null;
  laeufe: Lauf[]; laufend: string | null; wartung: string | null; job: { eingeplant: boolean; plan: { art: string; uhrzeit?: string } } | null;
}

/** mit ?schnell=1 fehlen die Stände, solange sie noch nie gelesen wurden */
type Antwort = Omit<Daten, 'staende'> & { staende: Stand[] | null };

const BESTAETIGUNG = 'WIEDERHERSTELLEN';

export function KopiaSicherung({ onError }: { onError: (t: string | null) => void }) {
  const can = useCan();
  const darfZurueck = can('core.backup:restore');
  const [d, setD] = useState<Daten | null>(null);
  const [busy, setBusy] = useState(false);
  const [einrichten, setEinrichten] = useState(false);
  const [zurueck, setZurueck] = useState<Stand | null>(null);
  const [wartet, setWartet] = useState<string | null>(null);
  const letzterLauf = useRef<number | null>(null);

  const [staendeLaden, setStaendeLaden] = useState(true);
  const laden = (frisch = false) => api.get<Daten>(`/api/backup/kopia${frisch ? '?frisch=1' : ''}`).then((r) => { setD(r); return r; }).catch((e) => { onError(e.message); return null; }).finally(() => setStaendeLaden(false));
  // erst alles aus der Datenbank (sofort), dann die Stände aus der Nextcloud (dauert einige Sekunden)
  useEffect(() => {
    api.get<Antwort>('/api/backup/kopia?schnell=1').then((r) => setD((alt) => alt ?? { ...r, staende: r.staende ?? [] })).catch(fehlerMelden('Sicherung'));
    void laden();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // solange etwas läuft: nachfragen; ist es fertig, Ergebnis des jüngsten Laufs melden und Stände frisch lesen
  useEffect(() => {
    if (!d?.laufend) return undefined;
    const t = setInterval(async () => {
      const r = await laden();
      if (r && !r.laufend) {
        const l = r.laeufe[0];
        if (l && l.id !== letzterLauf.current && l.ok !== null && l.art !== 'VERBINDUNG') {
          letzterLauf.current = l.id;
          if (l.ok) toast(l.meldung ?? 'Fertig.', 8000); else onError(l.meldung ?? 'Der Lauf ist gescheitert.');
        }
        laden(true);
      }
    }, 3000);
    return () => clearInterval(t);
  }, [d?.laufend]); // eslint-disable-line react-hooks/exhaustive-deps

  // während einer Rücksicherung ist das Portal im Wartungsmodus und startet danach neu: warten, bis es wieder antwortet
  useEffect(() => {
    if (!wartet) return undefined;
    let gesehen = false;
    const t = setInterval(async () => {
      try {
        const s = await fetch('/api/backup/kopia/status').then((r) => (r.ok ? r.json() : Promise.reject(new Error('weg'))));
        if (s.laufend || s.wartung) { gesehen = true; return; }
        // nichts läuft mehr: gescheitert (Portal lief durch) oder fertig und neu gestartet – beides zeigt die neu geladene Seite
        if (gesehen || s) window.location.reload();
      } catch { gesehen = true; /* Server startet gerade neu */ }
    }, 3000);
    return () => clearInterval(t);
  }, [wartet]);

  if (!d) {
    return (
      <Section title="Sicherung in die Nextcloud">
        <div className="portal-kennzahlen" style={{ marginBottom: '1rem' }} aria-busy="true">
          {['Verbindung zur Nextcloud', 'Letzte Sicherung', 'Zuletzt übertragen (nur Änderungen)', 'Belegt in der Nextcloud', 'Letzte Prüfung'].map((t) => <Kennzahl key={t} titel={t} wert="…" />)}
        </div>
      </Section>
    );
  }
  const e = d.einrichtung;
  const sicherungen = d.laeufe.filter((l) => l.art === 'SICHERUNG');
  const letzte = sicherungen.find((l) => l.ok);
  const letzterFehler = sicherungen[0] && sicherungen[0].ok === false ? sicherungen[0] : null;
  const pruefung = d.laeufe.find((l) => (l.art === 'TEST' || l.art === 'PRUEFUNG') && l.ok !== null);
  const verbindung = verbindungsStatus({ eingerichtet: d.nextcloud.eingerichtet, angelegt: e.angelegt, staendeFehler: d.staendeFehler, laeufe: d.laeufe });
  const jeStand = new Map(sicherungen.filter((l) => l.snapshot_id).map((l) => [l.snapshot_id!, l]));

  async function starten(pfad: string, text: string, body: unknown = {}) {
    setBusy(true); onError(null);
    try {
      letzterLauf.current = d?.laeufe[0]?.id ?? null;
      await api.post(pfad, body);
      toast(text, 4000);
      await laden();
    } catch (err) { onError((err as Error).message); } finally { setBusy(false); }
  }

  const gesperrt = busy || !!d.laufend || !!d.fehlt.length;
  const columns: AnalyticalTableColumnDefinition[] = [
    { Header: 'Stand', id: 'stand', width: 170, Cell: ({ row }: Cell) => <b>{zeitText(row.original.start)}</b> },
    { Header: 'Art', id: 'art', width: 170, Cell: ({ row }: Cell) => <ObjectStatus state={row.original.tags.art === 'taeglich' ? 'Positive' : 'Information'}>{ART_TEXT[row.original.tags.art] ?? row.original.tags.art ?? '–'}</ObjectStatus> },
    { Header: 'Gesamt', id: 'gesamt', width: 110, hAlign: 'End', Cell: ({ row }: Cell) => mbText(row.original.groesse) },
    { Header: 'Neu übertragen', id: 'neu', width: 140, hAlign: 'End', Cell: ({ row }: Cell) => { const l = jeStand.get(row.original.id); return l?.neu != null ? mbText(l.neu) : '–'; } },
    { Header: 'Dauer', id: 'dauer', width: 90, hAlign: 'End', Cell: ({ row }: Cell) => { const l = jeStand.get(row.original.id); return l?.dauer_s != null ? `${Math.floor(l.dauer_s / 60)}:${String(l.dauer_s % 60).padStart(2, '0')}` : '–'; } },
    { Header: 'Behalten als', id: 'behalten', minWidth: 160, Cell: ({ row }: Cell) => <Text className="portal-muted">{behaltenText(row.original.gruende)}</Text> },
    {
      Header: '', id: 'aktion', width: 300,
      Cell: ({ row }: Cell) => (
        <div className="portal-row" style={{ flexWrap: 'nowrap' }}>
          <Button design="Transparent" icon="download" tooltip="Datenbankabzug dieses Stands herunterladen"
                  onClick={() => download(`/api/backup/kopia/stand/${row.original.id}/datei`, `portal_${row.original.start.slice(0, 10)}.dump`).catch((err) => onError(err.message))} />
          <Button design="Transparent" icon="validate" disabled={gesperrt} tooltip="Diesen Stand probeweise in eine Prüf-Datenbank einspielen – die echten Daten bleiben unberührt"
                  onClick={() => starten('/api/backup/kopia/test', 'Rücksicherungstest läuft …', { standId: row.original.id })}>Testen</Button>
          {darfZurueck && <Button design="Transparent" icon="undo" disabled={gesperrt} onClick={() => setZurueck(row.original)}>Zurücksichern</Button>}
        </div>
      ),
    },
  ];

  const status = !e.aktiv ? <ObjectStatus state="None">ausgeschaltet</ObjectStatus>
    : d.laufend ? <ObjectStatus state="Information" showDefaultIcon>{d.laufend} läuft …</ObjectStatus>
      : letzterFehler ? <ObjectStatus state="Negative" showDefaultIcon>letzter Lauf gescheitert</ObjectStatus>
        : letzte ? <ObjectStatus state="Positive" showDefaultIcon>OK · {zeitText(letzte.beendet_am ?? letzte.gestartet_am)}</ObjectStatus>
          : <ObjectStatus state="Critical">noch kein Stand</ObjectStatus>;

  return (
    <Section title="Sicherung in die Nextcloud" status={status}
             actions={<>
               <Button icon="action-settings" disabled={busy} onClick={() => setEinrichten(true)}>Einrichten</Button>
               <Button icon="validate" disabled={gesperrt || !d.staende.length} tooltip="Stichprobe der gesicherten Blöcke prüfen und den jüngsten Stand probeweise einspielen"
                       onClick={() => starten('/api/backup/kopia/pruefen', 'Prüfung läuft …')}>Jetzt prüfen</Button>
               <Button icon="synchronize" design="Emphasized" disabled={gesperrt} onClick={() => starten('/api/backup/kopia/jetzt', 'Sicherung läuft …')}>Jetzt sichern</Button>
             </>}>
      {d.fehlt.length > 0 && (
        <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          Noch einzurichten: {d.fehlt.join(' · ')}. <Link onClick={() => setEinrichten(true)}>Jetzt einrichten</Link>
        </MessageStrip>
      )}
      {e.aktiv && d.job && !d.job.eingeplant && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>
          Der Job „Sicherung (Kopia)“ ist nicht eingeplant – es läuft keine tägliche Sicherung. <Link href="/admin/jobs">Unter Jobs einplanen</Link>
        </MessageStrip>
      )}
      {letzterFehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>Letzter Lauf {zeitText(letzterFehler.gestartet_am)}: {letzterFehler.meldung}</MessageStrip>}

      <div className="portal-kennzahlen" style={{ marginBottom: '1rem' }}>
        <Kennzahl titel="Verbindung zur Nextcloud" wert={verbindung.wert} state={verbindung.state === 'None' ? undefined : verbindung.state} text={verbindung.text} />
        <Kennzahl titel="Letzte Sicherung" wert={letzte ? zeitText(letzte.beendet_am ?? letzte.gestartet_am) : '–'} state={letzte && !letzterFehler ? 'Positive' : letzterFehler ? 'Negative' : undefined}
                  text={letzte ? `Dauer ${letzte.dauer_s ?? 0} s${d.job?.eingeplant && d.job.plan.uhrzeit ? ` · täglich ${d.job.plan.uhrzeit}` : ''}` : 'noch kein Stand gesichert'} />
        <Kennzahl titel="Zuletzt übertragen (nur Änderungen)" wert={letzte?.neu != null ? mbText(letzte.neu) : '–'}
                  text={letzte?.gesamt ? `von ${mbText(letzte.gesamt)} Abzug · ${deltaAnteil(letzte.neu, letzte.gesamt)}` : ''} />
        <Kennzahl titel="Belegt in der Nextcloud" wert={letzte?.belegt != null ? mbText(letzte.belegt) : '–'} text={staendeLaden && !d.staende.length ? 'gepackt und verschlüsselt' : `für ${d.staende.length} Stand/Stände · gepackt und verschlüsselt`} />
        <Kennzahl titel="Letzte Prüfung" wert={pruefung ? zeitText(pruefung.beendet_am ?? pruefung.gestartet_am) : '–'} state={pruefung ? (pruefung.ok ? 'Positive' : 'Negative') : undefined}
                  text={pruefung ? (pruefung.ok ? (pruefung.art === 'TEST' ? 'Rücksicherungstest bestanden' : 'Stichprobe ohne Fehler') : pruefung.meldung ?? 'gescheitert') : 'noch nicht geprüft · sonntags automatisch'} />
      </div>

      <ResponsiveTable columns={columns} data={d.staende} visibleRows={Math.min(Math.max(d.staende.length, 1), 10)} minRows={1}
                       noDataText={staendeLaden ? 'Stände werden aus der Nextcloud gelesen …' : e.angelegt ? 'Noch kein Stand – „Jetzt sichern“ legt den ersten an' : 'Noch nicht eingerichtet'} />
      <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
        Jeder Stand ist für sich vollständig, übertragen werden aber nur die Änderungen; alles ist mit dem Sicherungs-Passwort verschlüsselt. Aufbewahrt werden {e.behalten_tage} Tagesstände, {e.behalten_wochen} Wochenstände und {e.behalten_monate} Monatsstände in
        {' '}{e.ordner} – dort liegen nur verschlüsselte Pakete. Dokumente in Paperless sind nicht enthalten.
      </Text>

      {einrichten && <EinrichtenDialog d={d} darfPasswort={darfZurueck} onClose={() => setEinrichten(false)} onDone={() => { setEinrichten(false); laden(true); }} onSaved={() => { void laden(); }} />}
      {zurueck && <ZurueckDialog stand={zurueck} onClose={() => setZurueck(null)}
                                 onStart={async () => { const s = zurueck; setZurueck(null); await starten('/api/backup/kopia/ruecksichern', 'Rücksicherung läuft …', { standId: s.id, bestaetigung: BESTAETIGUNG }); setWartet(s.start); }} />}
      {wartet && (
        <Dialog open headerText="Rücksicherung läuft" style={{ width: DIALOG_BREITE.S }}>
          <div className="portal-bk__form">
            <Text>Das Portal wird auf den Stand vom <b>{zeitText(wartet)}</b> zurückgesetzt: erst ein Sicherheitsstand von jetzt, dann Wartungsmodus und Neustart.</Text>
            <Text className="portal-muted">Diese Seite lädt sich neu, sobald das Portal wieder antwortet. Bitte nicht schließen.</Text>
          </div>
        </Dialog>
      )}
    </Section>
  );
}

function Kennzahl({ titel, wert, text, state }: { titel: string; wert: string; text?: string; state?: 'Positive' | 'Negative' }) {
  return (
    <div className="portal-kopia__kennzahl">
      <Label>{titel}</Label>
      <span className={`portal-kpi__value${state ? ` portal-kpi__value--${state}` : ''}`}>{wert}</span>
      {text && <Text className="portal-muted portal-small">{text}</Text>}
    </div>
  );
}

function EinrichtenDialog({ d, darfPasswort, onClose, onDone, onSaved }: { d: Daten; darfPasswort: boolean; onClose: () => void; onDone: () => void; onSaved: () => void }) {
  const [c, setC] = useState({ ...d.einrichtung });
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [zeigen, setZeigen] = useState(false);
  const [hinterlegt, setHinterlegt] = useState(false);
  // was gerade läuft (als Text sichtbar, nicht nur gesperrte Knöpfe) und das letzte Ergebnis (bleibt stehen, bis etwas Neues passiert)
  const [aktion, setAktion] = useState<string | null>(null);
  const busy = aktion !== null;
  const [ergebnis, setErgebnis] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gespeichert, setGespeichert] = useState(false);
  const set = (x: Partial<Einrichtung>) => setC({ ...c, ...x });
  const pwFehler = pw && pw.length < 12 ? 'mindestens 12 Zeichen' : pw && pw !== pw2 ? 'Wiederholung stimmt nicht überein' : null;
  const brauchtHaken = !!pw || !d.einrichtung.hinterlegtAm;
  const e0 = d.einrichtung;
  const verbindung = verbindungsStatus({ eingerichtet: d.nextcloud.eingerichtet, angelegt: d.einrichtung.angelegt, staendeFehler: d.staendeFehler, laeufe: d.laeufe });
  const geaendert = !!pw || c.aktiv !== e0.aktiv || c.ordner !== e0.ordner || c.behalten_tage !== e0.behalten_tage || c.behalten_wochen !== e0.behalten_wochen
    || c.behalten_monate !== e0.behalten_monate || c.pruef_prozent !== e0.pruef_prozent || c.mit_aenderungsbelegen !== e0.mit_aenderungsbelegen;
  const zielGeaendert = !!pw || c.ordner !== e0.ordner;
  const speichernGesperrt = pwFehler ? `Passwort: ${pwFehler}` : !c.ordner.trim() ? 'Bitte einen Zielordner eintragen.'
    : brauchtHaken && c.aktiv && !hinterlegt ? 'Zum Einschalten bitte unten bestätigen, dass das Passwort außerhalb des Portals aufbewahrt ist.' : null;

  async function lauf(text: string, fn: () => Promise<void>) {
    setAktion(text); setError(null); setErgebnis(null);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setAktion(null); }
  }
  const speichern = () => lauf('Einstellungen werden gespeichert …', async () => {
    const r = await api.put<{ text: string }>('/api/backup/kopia', {
      aktiv: c.aktiv, ordner: c.ordner, passwort: pw, hinterlegt: brauchtHaken ? hinterlegt : true, behalten_tage: c.behalten_tage, behalten_wochen: c.behalten_wochen,
      behalten_monate: c.behalten_monate, pruef_prozent: c.pruef_prozent, mit_aenderungsbelegen: c.mit_aenderungsbelegen,
    });
    setErgebnis(`${r.text} Die tägliche Sicherung ist jetzt ${c.aktiv ? 'eingeschaltet' : 'ausgeschaltet'}.`);
    setGespeichert(true);
    setPw(''); setPw2(''); setHinterlegt(false);
    onSaved(); // Seite dahinter und dieser Dialog zeigen sofort den gespeicherten Stand
  });
  const testen = () => lauf('Verbindung zur Nextcloud wird getestet – das dauert etwa 20 Sekunden …', async () => {
    try { setErgebnis((await api.post<{ text: string }>('/api/backup/kopia/testen', {})).text); } finally { onSaved(); } // Status oben und auf der Seite auffrischen
  });
  /** Notfallblatt in einem neuen Fenster zum Drucken: mit dem gerade eingegebenen oder dem gespeicherten Passwort */
  const drucken = () => lauf('Notfallblatt wird vorbereitet …', async () => {
    const passwort = pw && !pwFehler ? pw : darfPasswort ? (await api.get<{ passwort: string }>('/api/backup/kopia/passwort')).passwort : '';
    if (!passwort) throw new Error('Bitte zuerst ein Sicherungs-Passwort eingeben.');
    const w = druckFenster('width=860,height=1000');
    if (!w) throw new Error('Das Druckfenster wurde vom Browser blockiert – bitte Pop-ups für das Portal erlauben.');
    w.document.write(notfallblattHtml({ passwort, url: d.nextcloud.url, benutzer: d.nextcloud.benutzer, ordner: c.ordner, tage: c.behalten_tage, wochen: c.behalten_wochen, monate: c.behalten_monate, portal: window.location.origin }));
    w.document.close();
    w.focus();
    w.print();
  });

  return (
    <Dialog open headerText="Sicherung einrichten" style={{ width: DIALOG_BREITE.L }} onClose={gespeichert ? onDone : onClose}
            footer={<FussLeiste
              startContent={<Button icon="print" disabled={busy || (!pw && !d.einrichtung.passwortGesetzt)} onClick={drucken}>Notfallblatt drucken</Button>}
              endContent={<>
                <Button icon="connected" disabled={busy || zielGeaendert} tooltip={zielGeaendert ? 'Ordner oder Passwort sind geändert: erst speichern, dann testen' : 'Prüft Nextcloud, Zielordner und Passwort'}
                        onClick={testen}>Verbindung testen</Button>
                <Button design="Emphasized" icon="save" disabled={busy || !!speichernGesperrt} onClick={speichern}>Speichern</Button>
                <Button onClick={gespeichert ? onDone : onClose}>Schließen</Button>
              </>} />}>
      <div className="portal-kopia__meldung" aria-live="polite">
        {aktion && <MessageStrip design="Information" hideCloseButton><span className="portal-row" style={{ flexWrap: 'nowrap' }}><BusyIndicator active size="S" delay={0} /><span>{aktion}</span></span></MessageStrip>}
        {error && <MessageStrip design="Negative" onClose={() => setError(null)}>{error}</MessageStrip>}
        {!aktion && ergebnis && <MessageStrip design="Positive" onClose={() => setErgebnis(null)}>{ergebnis}</MessageStrip>}
        {!aktion && geaendert && <MessageStrip design="Critical" hideCloseButton>
          Es gibt ungespeicherte Änderungen.{speichernGesperrt ? ` ${speichernGesperrt}` : ' Sie gelten erst nach „Speichern“.'}
          {zielGeaendert ? ' „Verbindung testen“ geht erst danach.' : ''}
        </MessageStrip>}
      </div>
      <div className="portal-bk">
        <div className="portal-bk__form">
          <Title level="H6">Ziel</Title>
          <div className="portal-row">
            {/* eigene Zeile: in der Spalte würde der Schalter auf volle Breite gezogen und nur sein linker Rand reagierte */}
            <Switch checked={c.aktiv} textOn="An" textOff="Aus" onChange={(e) => set({ aktiv: e.target.checked })} />
            <Text>{c.aktiv === e0.aktiv
              ? (c.aktiv ? 'Tägliche Sicherung ist eingeschaltet' : 'Tägliche Sicherung ist ausgeschaltet')
              : (c.aktiv ? 'Tägliche Sicherung wird eingeschaltet – gilt erst nach „Speichern“' : 'Tägliche Sicherung wird ausgeschaltet – gilt erst nach „Speichern“')}</Text>
          </div>
          <Label showColon>Zugang zur Nextcloud</Label>
          <div>
            <Text>{d.nextcloud.eingerichtet ? `${d.nextcloud.benutzer} @ ${d.nextcloud.url}` : 'noch nicht eingerichtet'}</Text>{' '}
            <Link href={schnittstelleLink('Nextcloud')}>Unter Schnittstellen → Nextcloud ändern</Link>
          </div>
          <div className="portal-row">
            <ObjectStatus state={verbindung.state} showDefaultIcon={verbindung.state !== 'None'} large={verbindung.state !== 'None'}>{verbindung.wert}</ObjectStatus>
            <Text className="portal-muted portal-small">{zielGeaendert ? 'Ordner oder Passwort geändert – nach „Speichern“ erneut testen' : verbindung.text}</Text>
          </div>
          <Label showColon required>Zielordner (eigener Ordner nur für diese Sicherung)</Label>
          <Input value={c.ordner} style={{ width: '100%' }} placeholder="/Vorstand/Portal-Sicherungen/kopia" onInput={(e) => set({ ordner: e.target.value })} />
          <Text className="portal-muted portal-small">
            Im Ordner liegen nur verschlüsselte Pakete. Weder andere Nutzer der Nextcloud noch deren Administrator können darin Mitgliederdaten lesen.
          </Text>
          <Title level="H6">Aufbewahrung</Title>
          <div className="portal-row" style={{ flexWrap: 'wrap' }}>
            <Zahl wert={c.behalten_tage} onChange={(n) => set({ behalten_tage: n })} text="Tagesstände" />
            <Zahl wert={c.behalten_wochen} onChange={(n) => set({ behalten_wochen: n })} text="Wochenstände" />
            <Zahl wert={c.behalten_monate} onChange={(n) => set({ behalten_monate: n })} text="Monatsstände" />
          </div>
          <div className="portal-row" style={{ flexWrap: 'wrap' }}>
            <Zahl wert={c.pruef_prozent} onChange={(n) => set({ pruef_prozent: n })} text="% der Blöcke bei der wöchentlichen Prüfung zurückladen" />
          </div>
          <CheckBox text="Änderungsbelege mitsichern" checked={c.mit_aenderungsbelegen} onChange={(e) => set({ mit_aenderungsbelegen: e.target.checked })} />
          <Text className="portal-muted portal-small">
            Uhrzeit der täglichen Sicherung und der wöchentlichen Prüfung: <Link href="/admin/jobs">Administration → System → Jobs</Link> („Sicherung (Kopia)“).
          </Text>
        </div>
        <div className="portal-bk__form">
          <Title level="H6">Sicherungs-Passwort</Title>
          <Text className="portal-muted portal-small">
            Damit wird jeder Stand verschlüsselt. Ohne dieses Passwort lässt sich nichts zurücksichern – auch nicht durch uns.
            {d.einrichtung.passwortGesetzt ? ' Ein Passwort ist gespeichert; leer lassen = unverändert.' : ''}
          </Text>
          <Label showColon required={!d.einrichtung.passwortGesetzt}>Passwort</Label>
          <div className="portal-row" style={{ flexWrap: 'nowrap' }}>
            <Input type={zeigen ? 'Text' : 'Password'} data-kein-autofill value={pw} style={{ flex: 1 }} placeholder={d.einrichtung.passwortGesetzt ? 'unverändert' : 'mindestens 12 Zeichen'}
                   onInput={(e) => setPw(e.target.value)} valueState={pwFehler && pw.length < 12 ? 'Negative' : 'None'} />
            <Button icon={zeigen ? 'hide' : 'show'} tooltip={zeigen ? 'Verbergen' : 'Anzeigen'} onClick={() => setZeigen(!zeigen)} />
            <Button onClick={() => { const v = passwortVorschlag(); setPw(v); setPw2(v); setZeigen(true); }}>Vorschlagen</Button>
          </div>
          {pw && <Input type={zeigen ? 'Text' : 'Password'} data-kein-autofill value={pw2} placeholder="Passwort wiederholen" onInput={(e) => setPw2(e.target.value)} valueState={pw !== pw2 ? 'Negative' : 'None'} />}
          {pwFehler && <Text style={{ color: 'var(--sapNegativeTextColor)' }} className="portal-small">Passwort: {pwFehler}</Text>}
          {d.einrichtung.angelegt && pw && (
            <MessageStrip design="Critical" hideCloseButton>Die vorhandenen Stände behalten ihr bisheriges Passwort. Ein neues Passwort braucht einen neuen, leeren Zielordner.</MessageStrip>
          )}
          <MessageStrip design="Critical" hideCloseButton>
            Das Passwort steht im Portal – also in genau der Datenbank, die bei einem Totalausfall fehlt. Bewahre es zusätzlich außerhalb des Servers auf:
            im Passwort-Manager und als ausgedrucktes Notfallblatt im Vereinsordner.
          </MessageStrip>
          {brauchtHaken
            ? <CheckBox text="Ich habe das Passwort außerhalb des Portals aufbewahrt (Name und Datum werden gespeichert)" wrappingType="Normal" checked={hinterlegt} onChange={(e) => setHinterlegt(e.target.checked)} />
            : <Text className="portal-muted portal-small">Außerhalb aufbewahrt: bestätigt von {d.einrichtung.hinterlegtVon ?? '–'} am {zeitText(d.einrichtung.hinterlegtAm!)}.</Text>}
        </div>
      </div>
    </Dialog>
  );
}

function Zahl({ wert, onChange, text }: { wert: number; onChange: (n: number) => void; text: string }) {
  return (
    <span className="portal-row" style={{ flexWrap: 'nowrap', gap: '0.375rem' }}>
      <Input type="Number" value={String(wert)} style={{ width: '5rem' }} onInput={(e) => onChange(Number(e.target.value) || 0)} />
      <Text>{text}</Text>
    </span>
  );
}

function ZurueckDialog({ stand, onClose, onStart }: { stand: Stand; onClose: () => void; onStart: () => void }) {
  const [best, setBest] = useState('');
  return (
    <Dialog open headerText={`Zurücksichern – Stand ${zeitText(stand.start)}`} style={{ width: DIALOG_BREITE.M }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              <Button design="Negative" icon="undo" disabled={best.trim().toUpperCase() !== BESTAETIGUNG} onClick={onStart}>Jetzt zurücksichern</Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <div className="portal-bk__form">
        <Text>Das <b>ganze Portal</b> (alle Bereiche, Benutzer und Einstellungen) wird auf den Stand vom <b>{zeitText(stand.start)}</b> zurückgesetzt.</Text>
        <ol className="portal-kopia__schritte">
          <li>Vorher sichert das Portal automatisch einen <b>Sicherheitsstand von jetzt</b> – über ihn kommst du zurück.</li>
          <li>Das Portal geht für einige Minuten in den Wartungsmodus. Alle Benutzer werden abgemeldet.</li>
          <li>Der Stand wird aus der Nextcloud geholt und in einem Schritt eingespielt. Scheitert etwas, bleibt alles wie vorher.</li>
          <li>Das Portal startet neu. Das Ergebnis steht danach hier unter „Sicherung“.</li>
        </ol>
        <MessageStrip design="Critical" hideCloseButton>
          Alles, was nach dem {zeitText(stand.start)} eingegeben wurde (Buchungen, Rechnungen, Zahlungen …), ist danach nicht mehr im Portal.
          Zum Ausprobieren ohne Risiko gibt es „Testen“ – das spielt den Stand nur in eine Prüf-Datenbank ein.
        </MessageStrip>
        <Label showColon required>Zur Bestätigung {BESTAETIGUNG} eingeben</Label>
        <Input value={best} onInput={(e) => setBest(e.target.value)} placeholder={BESTAETIGUNG} />
      </div>
    </Dialog>
  );
}
