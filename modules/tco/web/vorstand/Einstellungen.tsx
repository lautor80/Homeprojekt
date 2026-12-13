import { useEffect, useState } from 'react';
import { Button, Input, MessageStrip, Option, Select, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { toast } from '@core/toast';
import { zahlLesen } from '@core/zahlen';
import { VS, wahljahr, type Uebersicht } from './typen';

type UmlaufCfg = { regel: 'EINSTIMMIG' | 'MEHRHEIT'; grundlage: string | null; betrag_max: number | null; frist_tage: number; gruppe_id: number | null; gruppe: string | null; ressort_betrag_max: number | null };
type Daten = Pick<Uebersicht, 'cfg' | 'vorstand' | 'gruppen'> & { umlauf: UmlaufCfg };

/**
 * Kapitel „Vorstandssitzungen“ der Einstellungen (Administration → Einstellungen → TC Oberthal, #232 E1): Vorstandsgruppe
 * (Teilnehmer neuer Sitzungen) und Generalversammlung (Wahljahr, Einladungsfrist). Die App Vorstandssitzungen springt per
 * Zahnrad hierher. Dazu die Regeln für Umlaufbeschlüsse (docs/tco/vorstand-umlaufbeschluss.md).
 */
export function VorstandKapitel() {
  const [d, setD] = useState<Daten | null>(null);
  const [g, setG] = useState<number | null>(null);
  const [gv, setGv] = useState({ wahl_letzte: '', wahl_turnus: '', gv_frist_tage: '' });
  const [ul, setUl] = useState({ regel: 'EINSTIMMIG' as UmlaufCfg['regel'], grundlage: '', betrag_max: '', frist_tage: '', gruppe_id: null as number | null, ressort_betrag_max: '' });
  const [fehler, setFehler] = useState<string | null>(null);
  const laden = () => api.get<Daten>(`${VS}/einstellungen`).then((r) => {
    setD(r);
    setG(r.cfg.automatisch ? null : r.cfg.gruppe_id);
    setGv({ wahl_letzte: String(r.cfg.wahl_letzte), wahl_turnus: String(r.cfg.wahl_turnus), gv_frist_tage: String(r.cfg.gv_frist_tage) });
    setUl({ regel: r.umlauf.regel, grundlage: r.umlauf.grundlage ?? '', betrag_max: r.umlauf.betrag_max == null ? '' : String(r.umlauf.betrag_max).replace('.', ','),
            frist_tage: String(r.umlauf.frist_tage), gruppe_id: r.umlauf.gruppe_id,
            ressort_betrag_max: r.umlauf.ressort_betrag_max == null ? '' : String(r.umlauf.ressort_betrag_max).replace('.', ',') });
  }).catch((e) => setFehler((e as Error).message));
  useEffect(() => { laden(); }, []);

  async function sichern() {
    setFehler(null);
    if (Number.isNaN(zahlLesen(ul.ressort_betrag_max))) { setFehler('Die Grenze „Ressort entscheidet allein bis“ ist keine Zahl (z. B. 200; leer = wie die Umlaufgrenze).'); return; }
    if (Number.isNaN(zahlLesen(ul.betrag_max))) { setFehler('Die Betragsgrenze ist keine Zahl (z. B. 500 oder 1.000,00; leer = keine Grenze).'); return; }
    try {
      await api.put(`${VS}/einstellungen`, { gruppe_id: g, wahl_letzte: Number(gv.wahl_letzte), wahl_turnus: Number(gv.wahl_turnus), gv_frist_tage: Number(gv.gv_frist_tage),
        umlauf: { regel: ul.regel, grundlage: ul.grundlage.trim() || null, betrag_max: zahlLesen(ul.betrag_max),
                  frist_tage: Number(ul.frist_tage), gruppe_id: ul.gruppe_id, ressort_betrag_max: zahlLesen(ul.ressort_betrag_max) } });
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
        <h3 className="portal-vs__zwischen">Umlaufbeschlüsse (online abstimmen zwischen den Sitzungen)</h3>
        <FormGrid>
          <FieldBox label="Angenommen, wenn">
            <Select onChange={(e) => setUl({ ...ul, regel: (e.detail.selectedOption as HTMLElement).dataset.r as UmlaufCfg['regel'] })} style={{ width: '100%' }}>
              <Option data-r="EINSTIMMIG" selected={ul.regel === 'EINSTIMMIG'}>alle zustimmen (gesetzliche Regel)</Option>
              <Option data-r="MEHRHEIT" selected={ul.regel === 'MEHRHEIT'}>Mehrheit der abgegebenen Stimmen</Option>
            </Select>
          </FieldBox>
          <FieldBox label={ul.regel === 'MEHRHEIT' ? 'Grundlage in Satzung/Geschäftsordnung (Pflicht)' : 'Grundlage in Satzung/Geschäftsordnung'}>
            <Input value={ul.grundlage} placeholder="z. B. § 12 Abs. 4 Satzung" valueState={ul.regel === 'MEHRHEIT' && !ul.grundlage.trim() ? 'Negative' : 'None'}
                   onInput={(e) => setUl({ ...ul, grundlage: e.target.value })} />
          </FieldBox>
          <FieldBox label="Betragsgrenze (€, leer = keine)"><Input value={ul.betrag_max} onInput={(e) => setUl({ ...ul, betrag_max: e.target.value })} /></FieldBox>
          <FieldBox label="Standardfrist (Tage)"><Input type="Number" value={ul.frist_tage} onInput={(e) => setUl({ ...ul, frist_tage: e.target.value })} /></FieldBox>
          <FieldBox label="Wer stimmt ab" wide>
            <Select onChange={(e) => setUl({ ...ul, gruppe_id: Number((e.detail.selectedOption as HTMLElement).dataset.g) || null })} style={{ width: '100%' }}>
              <Option data-g="" selected={ul.gruppe_id === null}>wie die Vorstandsgruppe oben</Option>
              {liste.map((x) => <Option key={x.id} data-g={x.id} selected={ul.gruppe_id === x.id}>{x.text}</Option>)}
            </Select>
          </FieldBox>
        </FormGrid>
        <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
          Ohne Sitzung braucht ein Vorstandsbeschluss nach § 32 Abs. 3 BGB die Zustimmung aller (Textform genügt). Mehrheit nur, wenn Satzung oder Geschäftsordnung es erlauben.
          Wer „In Sitzung besprechen“ wählt, beendet den Umlauf; das Thema kommt dann mit hoher Priorität in die nächste Sitzung. Die Betragsgrenze verhindert, dass größere Ausgaben am Vorstand vorbei per Umlauf laufen.
        </Text>
        <h3 className="portal-vs__zwischen">Zuständigkeiten (Ressorts)</h3>
        <FormGrid>
          <FieldBox label="Ein Ressort entscheidet allein bis (€, leer = wie die Umlaufgrenze)">
            <Input value={ul.ressort_betrag_max} placeholder={ul.betrag_max || 'keine Grenze'} onInput={(e) => setUl({ ...ul, ressort_betrag_max: e.target.value })} />
          </FieldBox>
        </FormGrid>
        <Text className="portal-muted" style={{ display: 'block', marginTop: '0.5rem' }}>
          Betragsgrenzen als Treppe: bis zu diesem Betrag entscheidet das zuständige Ressort allein, darüber bis zur Betragsgrenze der Umlaufbeschlüsse reicht die Online-Abstimmung,
          darüber beschließt der Vorstand in der Sitzung. Je Ressort kann ein eigener Betrag gelten – Ressorts, Zuständige und Vertretungen stehen in der App Vorstandssitzungen im Reiter „Zuständigkeiten“.
        </Text>
      </>)}
      <FussLeiste style={{ marginTop: '1rem' }} endContent={<Button design="Emphasized" icon="save" disabled={!d} onClick={sichern}>Sichern</Button>} />
    </div>
  );
}
