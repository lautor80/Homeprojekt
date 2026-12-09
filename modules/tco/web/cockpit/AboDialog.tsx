import { useCallback, useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Input, Label, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { Section } from '@core/components/Section';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';

/**
 * Abos und Alarme (BI-Stufe B3): Cockpit abonnieren (wöchentlich/monatlich) und Alarme auf Kennzahlen (über/unter einer
 * Schwelle). Gemeldet wird nur im Portal, als persönliche Meldung unter der Glocke „Was ist neu“ – keine Mail.
 * Der Server prüft täglich morgens (Job „Cockpit-Abos und Alarme prüfen“) mit den Rechten des Benutzers.
 */
const CK = '/api/m/tco/cockpits';

type Rhythmus = 'WOCHE' | 'MONAT';
type Bedingung = 'UEBER' | 'UNTER';
export interface Abo {
  id: number; art: 'ABO' | 'ALARM'; cockpit_id: number; cockpit: string; rhythmus: Rhythmus | null; schluessel: string | null; titel: string;
  bedingung: Bedingung | null; schwelle: number | null; aktiv: boolean; letzte_meldung: string | null; letzter_wert: string | null;
}
export interface KpiWahl { schluessel: string; titel: string; wert: string; einheit: string }

const RHYTHMUS: Record<Rhythmus, string> = { WOCHE: 'wöchentlich (montags)', MONAT: 'monatlich (am 1.)' };
const BEDINGUNG: Record<Bedingung, string> = { UEBER: 'über', UNTER: 'unter' };
const datum = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');

export function aboBeschreibung(a: Abo): string {
  if (a.art === 'ABO') return `Cockpit „${a.cockpit}“ ${RHYTHMUS[a.rhythmus ?? 'WOCHE']}`;
  return `${a.titel || a.schluessel} ${BEDINGUNG[a.bedingung ?? 'UEBER']} ${(a.schwelle ?? 0).toLocaleString('de-DE')} · Cockpit „${a.cockpit}“`;
}

export function AboDialog({ cockpit, kpis, onClose }: { cockpit: { id: number; name: string }; kpis: KpiWahl[]; onClose: () => void }) {
  const [abos, setAbos] = useState<Abo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kpi, setKpi] = useState(kpis[0]?.schluessel ?? '');
  const [bedingung, setBedingung] = useState<Bedingung>('UEBER');
  const [schwelle, setSchwelle] = useState('');

  const laden = useCallback(async () => {
    try { setAbos((await api.get<{ abos: Abo[] }>(`${CK}/abos`)).abos); } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => { void laden(); }, [laden]);

  const tun = async (f: () => Promise<{ text: string }>) => {
    setError(null);
    try { toast((await f()).text); await laden(); } catch (e) { setError((e as Error).message); }
  };
  const abo = abos?.find((a) => a.art === 'ABO' && a.cockpit_id === cockpit.id);
  const aboSetzen = (r: Rhythmus | '') => void tun(() => (r ? api.post(`${CK}/abos`, { art: 'ABO', cockpit_id: cockpit.id, rhythmus: r }) : api.del(`${CK}/abos/${abo!.id}`)));
  const gewaehlt = kpis.find((k) => k.schluessel === kpi);
  const z = zahlLesen(schwelle);
  const zahl = z === null || Number.isNaN(z) ? null : z;
  const alarmDazu = () => void tun(async () => {
    const r = await api.post<{ text: string }>(`${CK}/abos`, { art: 'ALARM', cockpit_id: cockpit.id, schluessel: kpi, titel: gewaehlt?.titel ?? '', bedingung, schwelle: zahl });
    setSchwelle('');
    return r;
  });

  return (
    <Dialog open headerText={`Abos und Alarme · ${cockpit.name}`} onClose={onClose} resizable style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      {error && <MessageStrip design="Negative" onClose={() => setError(null)} style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Meldungen kommen nur hier im Portal unter der Glocke „Was ist neu“, keine E-Mail. Geprüft wird täglich morgens, mit deinen Rechten.
      </Text>
      {!abos ? <BusyIndicator active /> : (
        <>
          <Section title="Cockpit abonnieren">
            <div className="portal-ck__abo-zeile">
              <Label for="ck-abo-rhythmus">Kennzahlen dieses Cockpits</Label>
              <Select id="ck-abo-rhythmus" accessibleName="Abo" style={{ width: '16rem', maxWidth: '100%' }}
                      onChange={(e) => aboSetzen(((e.detail.selectedOption as HTMLElement).dataset.r ?? '') as Rhythmus | '')}>
                <Option data-r="" selected={!abo}>nicht abonniert</Option>
                {(Object.keys(RHYTHMUS) as Rhythmus[]).map((r) => <Option key={r} data-r={r} selected={abo?.rhythmus === r}>{RHYTHMUS[r]}</Option>)}
              </Select>
            </div>
          </Section>
          <Section title="Alarm auf eine Kennzahl">
            {!kpis.length ? <Text className="portal-muted">Dieses Cockpit hat keine Kennzahlen, die du sehen darfst.</Text> : (
              <div className="portal-ck__abo-zeile">
                <Select accessibleName="Kennzahl" style={{ width: '16rem', maxWidth: '100%' }} onChange={(e) => setKpi((e.detail.selectedOption as HTMLElement).dataset.k ?? '')}>
                  {kpis.map((k) => <Option key={k.schluessel} data-k={k.schluessel} selected={k.schluessel === kpi}>{k.titel}</Option>)}
                </Select>
                <Select accessibleName="Bedingung" style={{ width: '6rem' }} onChange={(e) => setBedingung((e.detail.selectedOption as HTMLElement).dataset.b as Bedingung)}>
                  {(Object.keys(BEDINGUNG) as Bedingung[]).map((b) => <Option key={b} data-b={b} selected={b === bedingung}>{BEDINGUNG[b]}</Option>)}
                </Select>
                <Input accessibleName="Schwelle" placeholder="Schwelle" value={schwelle} style={{ width: '8rem' }}
                       valueState={schwelle && zahl === null ? 'Negative' : 'None'} onInput={(e) => setSchwelle(e.target.value ?? '')} />
                <Button icon="add" disabled={!kpi || zahl === null} onClick={alarmDazu}>Alarm setzen</Button>
              </div>
            )}
            {gewaehlt && <Text className="portal-muted portal-small">Aktuell: {gewaehlt.wert}{gewaehlt.einheit ? ` ${gewaehlt.einheit}` : ''}. Gemeldet wird beim Überschreiten der Schwelle, nicht jeden Tag erneut.</Text>}
          </Section>
          <Section title="Meine Abos und Alarme">
            {!abos.length ? <Text className="portal-muted">Noch keine.</Text> : (
              <ul className="portal-ck__abos">
                {abos.map((a) => (
                  <li key={a.id} className={a.aktiv ? undefined : 'portal-ck__abo--aus'}>
                    <span>
                      <b>{a.art === 'ABO' ? 'Abo' : 'Alarm'}</b> · {aboBeschreibung(a)}
                      {a.letzte_meldung && <span className="portal-muted"> · zuletzt gemeldet {datum(a.letzte_meldung)}</span>}
                      {!a.aktiv && <span className="portal-muted"> · pausiert</span>}
                    </span>
                    <span>
                      <Button design="Transparent" icon={a.aktiv ? 'media-pause' : 'media-play'} tooltip={a.aktiv ? 'Pausieren' : 'Einschalten'}
                              onClick={() => void tun(() => api.put(`${CK}/abos/${a.id}`, { aktiv: !a.aktiv }))} />
                      <Button design="Transparent" icon="delete" tooltip="Löschen" onClick={() => void tun(() => api.del(`${CK}/abos/${a.id}`))} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </>
      )}
    </Dialog>
  );
}
