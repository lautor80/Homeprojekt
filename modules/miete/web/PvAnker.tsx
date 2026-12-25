import { useState } from 'react';
import { Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { CheckField, FormGrid, TextField } from '@core/components/FormFields';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { AuswahlFeld, dat, M } from './util';
import { hausText, useHaus } from './haus';

/**
 * Balkonkraftwerk: Abruf aus der Anker-Cloud einrichten (20.12.2026, Torsten) – Zugang je Haus, Verbindung testen (zeigt die
 * Werte von gestern zum Vergleich mit der App), jetzt abrufen. Der nächtliche Job „Balkonkraftwerk: Tageswerte aus der
 * Anker-Cloud“ holt danach täglich die Werte bis gestern. Inoffizielle Schnittstelle – der CSV-Import bleibt.
 */
const A = `${M}/pv/anker`;
export interface AnkerZugang { email: string; server: 'eu' | 'com'; land: string; site_id: string | null; site_name: string | null; aktiv: boolean; letzter_abruf: string | null; letzter_fehler: string | null }
export interface AnkerStand { zugang: AnkerZugang | null; abgerufen: { tage: number; von: string | null; bis: string | null } }
interface Test { sites: { site_id: string; site_name: string; haus: string | null }[]; site: { site_id: string; site_name: string } | null; gestern: string;
  tag: { erzeugung?: number; genutzt?: number; eigenverbrauch?: number; netzimport?: number; einspeisung?: number; speicher_laden?: number; speicher_entladen?: number } | null }

const kwh = (v: number | undefined) => (v === undefined ? '–' : `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} kWh`);

export function PvAnkerDialog({ stand, onClose }: { stand: AnkerStand | null; onClose: (geaendert: boolean) => void }) {
  const { haus, haeuser } = useHaus();
  const zugang = stand?.zugang ?? null, abgerufen = stand?.abgerufen.tage ?? 0;
  const [f, setF] = useState({ email: zugang?.email ?? '', passwort: '', server: zugang?.server ?? 'eu' as 'eu' | 'com', land: zugang?.land ?? 'DE', site_id: zugang?.site_id ?? null, aktiv: zugang?.aktiv ?? true });
  const [vorhanden, setVorhanden] = useState(!!zugang);
  const [test, setTest] = useState<Test | null>(null);
  const [fehler, setFehler] = useState<string | null>(zugang?.letzter_fehler ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [geaendert, setGeaendert] = useState(false);
  const [umzug, setUmzug] = useState(false);
  // Anlagen zur Auswahl: nach dem Test alle im Konto, davor nur die zugeordnete
  const anlagen = test?.sites ?? (zugang?.site_id ? [{ site_id: zugang.site_id, site_name: zugang.site_name ?? zugang.site_id, haus: null }] : []);
  const gewaehlt = anlagen.find((s) => s.site_id === f.site_id) ?? null;

  async function lauf<T>(was: string, fn: () => Promise<T>): Promise<T | null> {
    setBusy(was); setFehler(null);
    try { return await fn(); } catch (e) { setFehler((e as Error).message); return null; } finally { setBusy(null); }
  }
  const sichern = () => lauf('sichern', async () => {
    await api.put(A, { ...f, site_name: gewaehlt?.site_name ?? null, passwort: f.passwort || undefined });
    setVorhanden(true); setGeaendert(true); setF((x) => ({ ...x, passwort: '' }));
    return true;
  });
  async function testen() {
    if (!(await sichern())) return;
    const r = await lauf('test', () => api.post<Test>(`${A}/test`, {}));
    if (r) setTest(r);
  }
  async function abrufen() {
    if (!(await sichern())) return;
    const r = await lauf('abruf', () => api.post<{ von: string | null; bis: string | null; tage: number; gespeichert: number }>(`${A}/abruf`, {}));
    if (r) { toast(r.von ? `${r.gespeichert} Tage aus der Anker-Cloud gespeichert (${dat(r.von)} – ${dat(r.bis)})` : 'Schon aktuell – nichts abzurufen', 6000); onClose(true); }
  }
  async function loeschen() {
    if (await lauf('loeschen', () => api.del(A, {}))) { toast('Anker-Zugang gelöscht'); onClose(true); }
  }
  const unvollstaendig = !f.email.trim() || (!vorhanden && !f.passwort);

  return (
    <Dialog open headerText="Abruf aus der Anker-Cloud" style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(geaendert)}
      footer={<FussLeiste startContent={<>{vorhanden && <Button design="Transparent" icon="delete" disabled={!!busy} onClick={loeschen}>Zugang löschen</Button>}
          {haeuser.length > 1 && (vorhanden || abgerufen > 0) && <Button design="Transparent" icon="journey-change" disabled={!!busy} onClick={() => setUmzug(true)}>Anderem Haus zuordnen</Button>}</>}
        endContent={<>
          <Button design="Emphasized" disabled={!!busy || unvollstaendig} onClick={async () => { if (await sichern()) { toast('Zugang gesichert'); onClose(true); } }}>Sichern</Button>
          <Button disabled={!!busy || unvollstaendig} onClick={testen}>{busy === 'test' ? 'Teste …' : 'Verbindung testen'}</Button>
          <Button disabled={!!busy || unvollstaendig || !f.site_id} onClick={abrufen}>{busy === 'abruf' ? 'Rufe ab …' : 'Jetzt abrufen'}</Button>
          <Button onClick={() => onClose(geaendert)}>Schließen</Button></>} />}>
      <MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.75rem' }}>
        {haus && <>Haus <b>{hausText(haus)}</b>. </>}Das Portal holt die Tageswerte jede Nacht aus der Anker-Cloud (Job „Balkonkraftwerk: Tageswerte aus der Anker-Cloud“).
        Am besten ein <b>zweites Anker-Konto</b> anlegen und ihm die Anlage in der Anker-App freigeben – eine Anmeldung mit dem Hauptkonto meldet dich in der App ab.
        Anker bietet keine offizielle Schnittstelle; ändert Anker etwas, meldet das Portal den Fehler und der CSV-Import bleibt als Weg.
      </MessageStrip>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="E-Mail des Anker-Kontos" required value={f.email} onChange={(email) => setF({ ...f, email })} />
        <TextField label={vorhanden ? 'Passwort (leer = unverändert)' : 'Passwort'} required={!vorhanden} type="Password" value={f.passwort} onChange={(passwort) => setF({ ...f, passwort })} />
        <AuswahlFeld label="Region" value={f.server} optionen={[{ key: 'eu', text: 'Europa' }, { key: 'com', text: 'außerhalb Europas' }]} onChange={(x) => setF({ ...f, server: x ?? 'eu' })} />
        <TextField label="Land (zwei Buchstaben)" value={f.land} onChange={(land) => setF({ ...f, land })} />
        {anlagen.length > 0 && <AuswahlFeld label={`Anlage für Haus ${haus?.bezeichnung ?? ''}`} value={f.site_id} leer="(keine zugeordnet)" optionen={anlagen.map((s) => ({ key: s.site_id, text: s.haus ? `${s.site_name} (zugeordnet: ${s.haus})` : s.site_name }))} onChange={(site_id) => setF({ ...f, site_id })} />}
        <CheckField label="Nächtlicher Abruf aktiv" checked={f.aktiv} onChange={(aktiv) => setF({ ...f, aktiv })} />
      </FormGrid>
      {zugang?.letzter_abruf && <div className="portal-muted" style={{ fontSize: '0.85rem', marginTop: '0.5rem' }}>
        Letzter Abruf: {new Date(zugang.letzter_abruf).toLocaleString('de-DE')}{zugang.site_name ? ` · Anlage ${zugang.site_name}` : ''}</div>}
      {test && <MessageStrip design={test.tag ? 'Positive' : 'Critical'} hideCloseButton style={{ marginTop: '0.75rem' }}>
        Anmeldung in Ordnung. {test.sites.length === 0 ? 'Im Konto ist keine Anlage sichtbar – Anlage in der Anker-App für dieses Konto freigeben.'
          : !test.site ? `${test.sites.length === 1 ? 'Eine Anlage' : `${test.sites.length} Anlagen`} gefunden – oben die Anlage wählen, die zu diesem Haus gehört, dann erneut testen.`
            : !test.tag ? `Anlage „${test.site.site_name}“ gefunden, aber für ${dat(test.gestern)} liefert Anker keine Werte.`
              : <>Anlage „{test.site.site_name}“, Werte vom {dat(test.gestern)} – bitte mit der Anker-App vergleichen: Erzeugung <b>{kwh(test.tag.erzeugung)}</b>,
                Hausverbrauch {kwh(test.tag.eigenverbrauch)}, Netzbezug {kwh(test.tag.netzimport)}, selbst genutzt {kwh(test.tag.genutzt)},
                Einspeisung {kwh(test.tag.einspeisung)}, Speicher geladen {kwh(test.tag.speicher_laden)} / entladen {kwh(test.tag.speicher_entladen)}.</>}
      </MessageStrip>}
      {umzug && <UmzugDialog abgerufen={abgerufen} onClose={(fertig) => { setUmzug(false); if (fertig) onClose(true); }} />}
    </Dialog>
  );
}

/** Anlage einem anderen Haus zuordnen: Zugang und abgerufene Tage ziehen um, importierte CSV-Tage bleiben */
function UmzugDialog({ abgerufen, onClose }: { abgerufen: number; onClose: (fertig: boolean) => void }) {
  const { haus, haeuser } = useHaus();
  const andere = haeuser.filter((h) => h.id !== haus?.id);
  const [ziel, setZiel] = useState<number | null>(andere.length === 1 ? andere[0].id : null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function umziehen() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ haus: string; umgezogen: number; vorhanden: number }>(`${A}/umziehen`, { ziel });
      toast(`Anlage dem Haus ${r.haus} zugeordnet: ${r.umgezogen} Tage übernommen${r.vorhanden ? `, ${r.vorhanden} waren dort schon vorhanden` : ''}`, 6000);
      onClose(true);
    } catch (e) { setFehler((e as Error).message); setBusy(false); }
  }
  return (
    <Dialog open headerText="Anlage einem anderen Haus zuordnen" style={{ width: DIALOG_BREITE.S }} onClose={(e) => { e.stopPropagation(); onClose(false); }}
      footer={<FussLeiste endContent={<>
        <Button design="Emphasized" disabled={busy || !ziel} onClick={umziehen}>Zuordnen</Button>
        <Button disabled={busy} onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <AuswahlFeld label="Neues Haus" required value={ziel} leer="(bitte wählen)" optionen={andere.map((h) => ({ key: h.id, text: hausText(h) }))} onChange={setZiel} />
      </FormGrid>
      <p style={{ marginBottom: 0 }}>Der Anker-Zugang und {abgerufen === 1 ? 'ein abgerufener Tag ziehen' : `${abgerufen} abgerufene Tage ziehen`} von {haus?.bezeichnung} ins neue Haus um.
        Tage, die es dort schon gibt, bleiben dort unverändert und werden hier entfernt. Importierte CSV-Tage bleiben in {haus?.bezeichnung}.</p>
    </Dialog>
  );
}
