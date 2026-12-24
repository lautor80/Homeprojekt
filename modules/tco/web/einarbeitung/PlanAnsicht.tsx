import { Button, CheckBox, Icon, ObjectStatus, ProgressIndicator, Text } from '@ui5/webcomponents-react';
import { dat } from '../util';
import { whatsappOeffnen } from '@core/whatsapp';

/**
 * Startplan (Issue #811): Schritte eines Plans mit Stand, Fälligkeit, Historie und Ansprechpartnern (E-Mail,
 * WhatsApp). Gemeinsam für „Dein Start im Verein“ (Mitglied, Eltern) und die Übersicht des Vorstands.
 */
export const EA = '/api/m/tco/einarbeitung';

export type Stand = 'ERLEDIGT' | 'UEBERFAELLIG' | 'BALD' | 'OFFEN';
export interface Ansprechpartner { adrnr: string | null; name: string; rolle: string; email: string | null; whatsapp: string | null }
export interface PlanSchritt {
  schritt_id: number; nr: string; titel: string; beschreibung: string | null; faellig: string | null; stand: Stand;
  erledigt: { am: string; von: string | null } | null; auto: string | null; auto_text: string | null; regel: string; regel_text: string;
  ansprechpartner: Ansprechpartner[];
}
export interface Fortschritt { gesamt: number; erledigt: number; ueberfaellig: number; bald: number }
export interface Plan {
  id: number; adrnr: string; name: string; start: string; jugend: boolean; ausgetreten: boolean; fortschritt: Fortschritt;
  hinweise: string[]; letzte: string | null; schritte?: PlanSchritt[];
}

export const STAND: Record<Stand, { text: string; state: 'Positive' | 'Negative' | 'Critical' | 'None' }> = {
  ERLEDIGT: { text: 'erledigt', state: 'Positive' }, UEBERFAELLIG: { text: 'überfällig', state: 'Negative' },
  BALD: { text: 'bald fällig', state: 'Critical' }, OFFEN: { text: 'offen', state: 'None' },
};

export const zeitpunkt = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function Fortschrittsbalken({ f }: { f: Fortschritt }) {
  const p = f.gesamt ? Math.round((f.erledigt / f.gesamt) * 100) : 0;
  return <ProgressIndicator value={p} displayValue={`${f.erledigt} von ${f.gesamt}`} valueState={f.ueberfaellig ? 'Critical' : p === 100 ? 'Positive' : 'None'}
                            style={{ minWidth: '8rem', maxWidth: '16rem' }} accessibleName="Fortschritt" />;
}

/** Ansprechpartner mit E-Mail- und WhatsApp-Knopf */
function Kontakt({ a }: { a: Ansprechpartner }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
      <Icon name="person-placeholder" style={{ width: '0.9rem', height: '0.9rem', color: 'var(--sapContent_IconColor)' }} />
      <span><strong>{a.name}</strong> <span className="portal-muted portal-small">({a.rolle})</span></span>
      {a.email && <Button design="Transparent" icon="email" tooltip={`E-Mail an ${a.name}`} accessibleName={`E-Mail an ${a.name}`}
                          onClick={() => window.open(`mailto:${a.email}`, '_self')} />}
      {a.whatsapp && <Button design="Transparent" icon="discussion" tooltip={`WhatsApp an ${a.name}`} accessibleName={`WhatsApp an ${a.name}`}
                             onClick={() => whatsappOeffnen(a.whatsapp!)} />}
    </div>
  );
}

export function PlanAnsicht({ plan, onHaken, busy }: { plan: Plan; onHaken?: (schritt: number, erledigt: boolean) => void; busy?: boolean }) {
  return (
    <div style={{ display: 'grid', gap: '0.6rem' }}>
      {(plan.schritte ?? []).map((s) => (
        <div key={s.schritt_id} style={{ border: '1px solid var(--sapList_BorderColor)', borderRadius: '0.5rem', padding: '0.6rem 0.75rem', display: 'grid', gap: '0.35rem',
                                          background: s.stand === 'ERLEDIGT' ? 'var(--sapSuccessBackground)' : undefined }}>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <CheckBox checked={s.stand === 'ERLEDIGT'} disabled={!onHaken || busy} accessibleName={`${s.titel} erledigt`}
                      onChange={(e) => onHaken?.(s.schritt_id, e.target.checked)} />
            <strong style={{ flex: 1, minWidth: '12rem' }}>{s.titel}</strong>
            <ObjectStatus state={STAND[s.stand].state}>{STAND[s.stand].text}{s.faellig && s.stand !== 'ERLEDIGT' ? ` · bis ${dat(s.faellig)}` : ''}</ObjectStatus>
          </div>
          {s.beschreibung && <Text style={{ whiteSpace: 'pre-wrap' }}>{s.beschreibung}</Text>}
          {s.erledigt
            ? <span className="portal-small portal-muted">Erledigt am {zeitpunkt(s.erledigt.am)}{s.erledigt.von ? ` von ${s.erledigt.von}` : ''}</span>
            : s.auto_text && <span className="portal-small portal-muted"><Icon name="synchronize" style={{ width: '0.8rem', height: '0.8rem' }} /> {s.auto_text[0].toUpperCase() + s.auto_text.slice(1)}.</span>}
          {s.ansprechpartner.length > 0
            ? <div style={{ display: 'grid', gap: '0.15rem' }}><span className="portal-small portal-muted">Ansprechpartner:</span>{s.ansprechpartner.map((a) => <Kontakt key={`${a.adrnr ?? a.name}-${a.rolle}`} a={a} />)}</div>
            : <span className="portal-small portal-muted">Ansprechpartner: noch niemand festgelegt – frag gern den Vorstand.</span>}
        </div>
      ))}
    </div>
  );
}
