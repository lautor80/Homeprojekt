import { Label, Option, Select } from '@ui5/webcomponents-react';
import { PLAN_IDS, type PlanId } from '../logik/spieler';
import { PLAENE } from './regeln';

/** Auswahl des Matchplans mit Erklärung darunter – bei Anmeldung, vor dem Spiel und bei Forderungen */
export function PlanWahl({ id, titel = 'Matchplan', plan, onPlan, gesperrt, zusatz }: { id: string; titel?: string; plan: PlanId; onPlan: (p: PlanId) => void; gesperrt: boolean; /** Satz nach der Erklärung */ zusatz?: string }) {
  return (
    <div className="tco-tour-feld">
      <Label for={id}>{titel}</Label>
      <Select id={id} disabled={gesperrt} onChange={(e) => onPlan(e.detail.selectedOption.dataset.id as PlanId)}>
        {PLAN_IDS.map((p) => <Option key={p} data-id={p} selected={plan === p}>{PLAENE[p].name}</Option>)}
      </Select>
      <span className="tco-tour-leise tco-tour-klein">{PLAENE[plan].text}{zusatz && ` ${zusatz}`}</span>
    </div>
  );
}
