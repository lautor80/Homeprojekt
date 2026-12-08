import { useEffect, useState } from 'react';
import { Button, Input, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { toast } from '@core/toast';
import { VS, wahljahr, type Uebersicht } from './typen';

type Daten = Pick<Uebersicht, 'cfg' | 'vorstand' | 'gruppen'>;

/**
 * Kapitel „Vorstandssitzungen“ der Einstellungen (Administration → Einstellungen → TC Oberthal, #232 E1): Vorstandsgruppe
 * (Teilnehmer neuer Sitzungen) und Generalversammlung (Wahljahr, Einladungsfrist). Die App Vorstandssitzungen springt per
 * Zahnrad hierher.
 */
export function VorstandKapitel() {
  const [d, setD] = useState<Daten | null>(null);
  const [g, setG] = useState<number | null>(null);
  const [gv, setGv] = useState({ wahl_letzte: '', wahl_turnus: '', gv_frist_tage: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  const laden = () => api.get<Daten>(`${VS}/einstellungen`).then((r) => {
    setD(r);
    setG(r.cfg.automatisch ? null : r.cfg.gruppe_id);
    setGv({ wahl_letzte: String(r.cfg.wahl_letzte), wahl_turnus: String(r.cfg.wahl_turnus), gv_frist_tage: String(r.cfg.gv_frist_tage) });
  }).catch((e) => setFehler((e as Error).message));
  useEffect(() => { laden(); }, []);

  async function sichern() {
    setFehler(null);
    try {
      await api.put(`${VS}/einstellungen`, { gruppe_id: g, wahl_letzte: Number(gv.wahl_letzte), wahl_turnus: Number(gv.wahl_turnus), gv_frist_tage: Number(gv.gv_frist_tage) });
      toast('Einstellungen gesichert');
      await laden();
    } catch (e) { setFehler((e as Error).message); }
  }

  const pfad = (id: number): string => {
    const x = d?.gruppen.find((y) => y.id === id);
    return !x ? '' : x.parent_id ? `${pfad(x.parent_id)} › ${x.name}` : x.name;
  };
  const liste = (d?.gruppen ?? []).map((x) => ({ id: x.id, text: pfad(x.id) })).sort((a, b) => a.text.localeCompare(b.text, 'de'));
  return (
    <div style={{ maxWidth: '48rem' }}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {d && !d.cfg.gruppe_id && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.5rem' }}>
          Es gibt keine Mitgliedergruppe „Vorstand“ – bitte unter Mitgliedergruppen anlegen oder unten eine andere Gruppe wählen.
        </MessageStrip>
      )}
      {d && (<>
        <FormGrid>
          <FieldBox label="Vorstandsgruppe" wide>
            <Select onChange={(e) => setG(Number((e.detail.selectedOption as HTMLElement).dataset.g) || null)} style={{ width: '100%' }}>
              <Option data-g="" selected={g === null}>automatisch: Gruppe „Vorstand“</Option>
              {liste.map((x) => <Option key={x.id} data-g={x.id} selected={g === x.id}>{x.text}</Option>)}
            </Select>
            <Text className="portal-muted">
              Teilnehmer neuer Sitzungen sind die Mitglieder dieser Gruppe samt Untergruppen; die Rolle (z. B. Kassenwart) ist die Rolle in der Gruppe oder der Name der Untergruppe.
              Derzeit {d.vorstand.length ? d.vorstand.map((m) => m.name).join('; ') : 'niemand'}.
            </Text>
          </FieldBox>
          <FieldBox label="Generalversammlung: zuletzt gewählt (Jahr)"><Input type="Number" value={gv.wahl_letzte} onInput={(e) => setGv({ ...gv, wahl_letzte: e.target.value })} /></FieldBox>
          <FieldBox label="Neuwahlen alle … Jahre"><Input type="Number" value={gv.wahl_turnus} onInput={(e) => setGv({ ...gv, wahl_turnus: e.target.value })} /></FieldBox>
          <FieldBox label="Einladungsfrist (Tage)"><Input type="Number" value={gv.gv_frist_tage} onInput={(e) => setGv({ ...gv, gv_frist_tage: e.target.value })} /></FieldBox>
        </FormGrid>
        <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
          Der Punkt „Neuwahlen“ kommt nur im Wahljahr in die Tagesordnung (nächstes: {wahljahr.naechstes(new Date().getFullYear(), { wahl_letzte: Number(gv.wahl_letzte) || d.cfg.wahl_letzte, wahl_turnus: Number(gv.wahl_turnus) || d.cfg.wahl_turnus })}).
          Die Einladungsfrist laut Satzung prüft der Einladungsdialog. Checkliste: „Generalversammlung vorbereiten“ in der App Checklisten.
        </Text>
      </>)}
      <FussLeiste style={{ marginTop: '1rem' }} endContent={<Button design="Emphasized" icon="save" disabled={!d} onClick={sichern}>Sichern</Button>} />
    </div>
  );
}
