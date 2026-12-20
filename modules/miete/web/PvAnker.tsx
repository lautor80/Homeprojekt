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
interface Test { sites: { site_id: string; site_name: string }[]; site: { site_id: string; site_name: string } | null; gestern: string;
  tag: { erzeugung?: number; genutzt?: number; eigenverbrauch?: number; netzimport?: number; einspeisung?: number; speicher_laden?: number; speicher_entladen?: number } | null }

const kwh = (v: number | undefined) => (v === undefined ? '–' : `${v.toLocaleString('de-DE', { maximumFractionDigits: 2 })} kWh`);

export function PvAnkerDialog({ zugang, onClose }: { zugang: AnkerZugang | null; onClose: (geaendert: boolean) => void }) {
  const { haus } = useHaus();
  const [f, setF] = useState({ email: zugang?.email ?? '', passwort: '', server: zugang?.server ?? 'eu' as 'eu' | 'com', land: zugang?.land ?? 'DE', site_id: zugang?.site_id ?? null, aktiv: zugang?.aktiv ?? true });
  const [vorhanden, setVorhanden] = useState(!!zugang);
  const [test, setTest] = useState<Test | null>(null);
  const [fehler, setFehler] = useState<string | null>(zugang?.letzter_fehler ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [geaendert, setGeaendert] = useState(false);

  async function lauf<T>(was: string, fn: () => Promise<T>): Promise<T | null> {
    setBusy(was); setFehler(null);
    try { return await fn(); } catch (e) { setFehler((e as Error).message); return null; } finally { setBusy(null); }
  }
  const sichern = () => lauf('sichern', async () => {
    await api.put(A, { ...f, passwort: f.passwort || undefined });
    setVorhanden(true); setGeaendert(true); setF((x) => ({ ...x, passwort: '' }));
    return true;
  });
  async function testen() {
    if (!(await sichern())) return;
    const r = await lauf('test', () => api.post<Test>(`${A}/test`, {}));
    if (r) { setTest(r); if (r.site) setF((x) => ({ ...x, site_id: r.site!.site_id })); }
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
      footer={<FussLeiste startContent={vorhanden ? <Button design="Transparent" icon="delete" disabled={!!busy} onClick={loeschen}>Zugang löschen</Button> : undefined}
        endContent={<>
          <Button design="Emphasized" disabled={!!busy || unvollstaendig} onClick={async () => { if (await sichern()) { toast('Zugang gesichert'); onClose(true); } }}>Sichern</Button>
          <Button disabled={!!busy || unvollstaendig} onClick={testen}>{busy === 'test' ? 'Teste …' : 'Verbindung testen'}</Button>
          <Button disabled={!!busy || unvollstaendig} onClick={abrufen}>{busy === 'abruf' ? 'Rufe ab …' : 'Jetzt abrufen'}</Button>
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
        {test && test.sites.length > 1 && <AuswahlFeld label="Anlage" value={f.site_id} leer="(bitte wählen)" optionen={test.sites.map((s) => ({ key: s.site_id, text: s.site_name }))} onChange={(site_id) => setF({ ...f, site_id })} />}
        <CheckField label="Nächtlicher Abruf aktiv" checked={f.aktiv} onChange={(aktiv) => setF({ ...f, aktiv })} />
      </FormGrid>
      {zugang?.letzter_abruf && <div className="portal-muted" style={{ fontSize: '0.85rem', marginTop: '0.5rem' }}>
        Letzter Abruf: {new Date(zugang.letzter_abruf).toLocaleString('de-DE')}{zugang.site_name ? ` · Anlage ${zugang.site_name}` : ''}</div>}
      {test && <MessageStrip design={test.tag ? 'Positive' : 'Critical'} hideCloseButton style={{ marginTop: '0.75rem' }}>
        Anmeldung in Ordnung. {test.sites.length === 0 ? 'Im Konto ist keine Anlage sichtbar – Anlage in der Anker-App für dieses Konto freigeben.'
          : !test.site ? `${test.sites.length} Anlagen gefunden – oben eine wählen, sichern und erneut testen.`
            : !test.tag ? `Anlage „${test.site.site_name}“ gefunden, aber für ${dat(test.gestern)} liefert Anker keine Werte.`
              : <>Anlage „{test.site.site_name}“, Werte vom {dat(test.gestern)} – bitte mit der Anker-App vergleichen: Erzeugung <b>{kwh(test.tag.erzeugung)}</b>,
                Hausverbrauch {kwh(test.tag.eigenverbrauch)}, Netzbezug {kwh(test.tag.netzimport)}, selbst genutzt {kwh(test.tag.genutzt)},
                Einspeisung {kwh(test.tag.einspeisung)}, Speicher geladen {kwh(test.tag.speicher_laden)} / entladen {kwh(test.tag.speicher_entladen)}.</>}
      </MessageStrip>}
    </Dialog>
  );
}
