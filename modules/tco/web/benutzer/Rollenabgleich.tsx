import { useEffect, useState } from 'react';
import { BusyIndicator, Button, Dialog, Label, MessageStrip, MultiComboBox, MultiComboBoxItem, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { useFunktion } from '@core/session';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';

/**
 * Rollenabgleich der Vereinsbenutzer (modules/tco/server/mitglieder/rollen.ts): Mitglieder haben „Mitglied“ und
 * „Hallennutzer“, Nichtmitglieder nur „Hallennutzer“; wer in einer Mitgliedergruppe als
 * Mannschaftsführer(in) eingetragen ist, hat die Rolle „Mannschaftsführer“, alle anderen verlieren sie. Zeigt zuerst, was sich ändern würde, und passt erst auf Knopfdruck an.
 * Derselbe Abgleich läuft regelmäßig im Hintergrund (alle 6 Stunden).
 */
interface Aenderung { username: string; name: string; mitglied: boolean; aemter: string[]; gruppen: string[]; ergaenzt: string[]; entzogen: string[] }
const R = '/api/m/tco/benutzer/rollenabgleich';
const zelle = { padding: '0.35rem 0.6rem', textAlign: 'left' as const, verticalAlign: 'top' as const };

/** Knopf in der Benutzerverwaltung (WebModule.benutzerAktionen) – abschaltbar über den Funktionsschalter */
export function RollenabgleichKnopf({ onGeaendert }: { onGeaendert: () => void }) {
  const an = useFunktion()('tco.benutzer.rollenabgleich');
  const [offen, setOffen] = useState(false);
  if (!an) return null;
  return (
    <>
      <Button icon="role" tooltip="Mitglieder: Rollen „Mitglied“ und „Hallennutzer“ – Nichtmitglieder: nur „Hallennutzer“ – Mannschaftsführer laut Gruppenzuordnung: „Mannschaftsführer“" onClick={() => setOffen(true)}>Rollen prüfen</Button>
      {offen && <RollenabgleichDialog onClose={() => setOffen(false)} onGeaendert={onGeaendert} />}
    </>
  );
}

function RollenabgleichDialog({ onClose, onGeaendert }: { onClose: () => void; onGeaendert: () => void }) {
  const [v, setV] = useState<{ aenderungen: Aenderung[]; text: string } | null>(null);
  const [fertig, setFertig] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aemter, setAemter] = useState(false);
  const laden = () => { setFertig(false); api.get<{ aenderungen: Aenderung[]; text: string }>(R).then(setV).catch((e) => setError((e as Error).message)); };
  useEffect(laden, []);
  async function anpassen() {
    setBusy(true); setError(null);
    try {
      const r = await api.post<{ aenderungen: Aenderung[]; text: string }>(R);
      setV(r); setFertig(true); toast(r.text, 6000); onGeaendert();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open headerText="Rollen prüfen" style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste startContent={<Button icon="role" design="Transparent" onClick={() => setAemter(true)}>Ämter und Gruppen</Button>} endContent={<>
              {v && v.aenderungen.length > 0 && !fertig && <Button design="Emphasized" icon="accept" loading={busy} onClick={anpassen}>Jetzt anpassen</Button>}
              <Button onClick={onClose}>{fertig || !v?.aenderungen.length ? 'Schließen' : 'Abbrechen'}</Button>
            </>} />}>
      <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
        Mitglieder haben die Rollen „Mitglied“ und „Hallennutzer“, Nichtmitglieder (Hallenkunden, ausgetretene Mitglieder) nur „Hallennutzer“.
        Wer in einer Mitgliedergruppe die Rolle „Mannschaftsführer(in)“ hat, erhält die Rolle „Mannschaftsführer“; ohne solche Gruppenzuordnung wird sie entzogen.
        Wer im Vorstand ein Amt hat oder in einer Gruppe mit eigenen Portalrollen steht (z. B. Kassenprüfer), erhält die Rollen, die du unter „Ämter und Gruppen“ hinterlegst.
        Weitere Rollen bleiben unverändert. Der Abgleich läuft zusätzlich alle 6 Stunden von selbst.
      </Text>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!v && !error && <BusyIndicator active style={{ display: 'block', padding: '1.5rem 0' }} />}
      {v && <MessageStrip design={fertig ? 'Positive' : v.aenderungen.length ? 'Information' : 'Positive'} hideCloseButton style={{ marginBottom: '0.5rem' }}>{v.text}</MessageStrip>}
      {v && v.aenderungen.length > 0 && <Tabelle aenderungen={v.aenderungen} fertig={fertig} />}
      {aemter && <AemterDialog onClose={() => { setAemter(false); laden(); }} onGeaendert={onGeaendert} />}
    </Dialog>
  );
}

function Tabelle({ aenderungen, fertig }: { aenderungen: Aenderung[]; fertig: boolean }) {
  return (
    <div className="portal-tabrahmen" style={{ maxHeight: '50vh' }}>
      <table style={{ borderCollapse: 'collapse', width: '100%' }}>
        <thead><tr style={{ borderBottom: '1px solid var(--sapList_BorderColor)' }}>
          <th style={zelle}>Benutzer</th><th style={zelle}>Status</th><th style={zelle}>{fertig ? 'Ergänzt' : 'Erhält'}</th><th style={zelle}>{fertig ? 'Entzogen' : 'Verliert'}</th>
        </tr></thead>
        <tbody>
          {aenderungen.map((a) => (
            <tr key={a.username} style={{ borderBottom: '1px solid var(--sapList_BorderColor)' }}>
              <td style={zelle}>{a.name}<br /><span className="portal-muted">{a.username}</span></td>
              <td style={zelle}>{[...a.aemter, ...a.gruppen].join(', ') || (a.mitglied ? 'Mitglied' : 'Nichtmitglied')}</td>
              <td style={zelle}>{a.ergaenzt.join(', ') || '–'}</td>
              <td style={zelle}>{a.entzogen.join(', ') || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Vorstandsämter → Portalrollen (23.12.2026): Wer in der Vorstandsgruppe ein Amt bekommt, erhält dessen Rollen sofort; ohne das Amt
 * entfallen sie, „Mitglied“ und „Hallennutzer“ bleiben. Ebenso geschützte Gruppen außerhalb des Vorstands (25.12.2026, z. B. Kassenprüfer). Vor dem Sichern zeigt „Vorschau“, wen das betrifft.
 */
interface Aemter { gruppe: string | null; geschuetzt: boolean; aemter: { amt: string; rollen: string[]; personen: string[] }[]; gruppen: { id: number; name: string; geschuetzt: boolean; rollen: string[]; personen: string[] }[]; rollen: { id: string; name: string }[] }
const V = '/api/m/tco/benutzer/vorstandsrollen';
function AemterDialog({ onClose, onGeaendert }: { onClose: () => void; onGeaendert: () => void }) {
  const [d, setD] = useState<Aemter | null>(null);
  const [vorschau, setVorschau] = useState<Aenderung[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<Aemter>(V).then(setD).catch((e) => setError((e as Error).message)); }, []);
  const setzen = (amt: string, rollen: string[]) => { setVorschau(null); setD((x) => x && { ...x, aemter: x.aemter.map((a) => (a.amt === amt ? { ...a, rollen } : a)) }); };
  const setzenGruppe = (id: number, rollen: string[]) => { setVorschau(null); setD((x) => x && { ...x, gruppen: x.gruppen.map((g) => (g.id === id ? { ...g, rollen } : g)) }); };
  async function senden(nurVorschau: boolean) {
    if (!d) return;
    setBusy(true); setError(null);
    try {
      const r = await api.put<{ aenderungen: Aenderung[]; text?: string }>(V, { vorschau: nurVorschau, zuordnung: d.aemter.flatMap((a) => a.rollen.map((role_id) => ({ amt: a.amt, role_id }))),
        gruppen: d.gruppen.flatMap((g) => g.rollen.map((role_id) => ({ gruppe_id: g.id, role_id }))) });
      if (nurVorschau) setVorschau(r.aenderungen); else { toast(r.text!, 6000); onGeaendert(); onClose(); }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return (
    <Dialog open headerText="Ämter, Gruppen und Portalrollen" style={{ width: DIALOG_BREITE.L }} onClose={onClose}
            footer={<FussLeiste endContent={<>
              {vorschau ? <Button design="Emphasized" icon="save" loading={busy} onClick={() => senden(false)}>Sichern</Button>
                : <Button design="Emphasized" loading={busy} disabled={!d || (!d.geschuetzt && !d.gruppen.length)} onClick={() => senden(true)}>Vorschau</Button>}
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      {error && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.5rem' }}>{error}</MessageStrip>}
      {!d ? !error && <BusyIndicator active style={{ display: 'block', padding: '1.5rem 0' }} /> : (
        <>
          <Text style={{ display: 'block', marginBottom: '0.75rem' }}>
            Wer in der Gruppe „{d.gruppe ?? 'Vorstand'}“ ein Amt hat, bekommt die hier gewählten Rollen. Endet das Amt, entfallen sie sofort; „Mitglied“ und „Hallennutzer“ bleiben.
            Dasselbe gilt für die Gruppen darunter: Wer in der Gruppe steht, bekommt ihre Rollen zusätzlich zu seinen Mitgliedsrechten. Bei „{d.gruppe ?? 'Vorstand'}“ gilt das für alle Vorstandsmitglieder, auch ohne Amt.
            Eine hier gewählte Rolle verliert auch, wer sie bisher ohne Amt oder Gruppe hatte. Administratorrechte vergibst du weiter von Hand.
          </Text>
          {!d.geschuetzt && <MessageStrip design="Critical" hideCloseButton style={{ marginBottom: '0.75rem' }}>Lege zuerst in den Mitgliedergruppen fest, wer die Gruppe „{d.gruppe ?? 'Vorstand'}“ pflegen darf (Zuordnung nur durch Berechtigungsgruppen). Sonst könnte sich jeder, der Gruppen pflegt, Rechte geben.</MessageStrip>}
          {vorschau && (vorschau.length ? <><MessageStrip design="Information" hideCloseButton style={{ marginBottom: '0.5rem' }}>Beim Sichern ändert sich:</MessageStrip><Tabelle aenderungen={vorschau} fertig={false} /></>
            : <MessageStrip design="Positive" hideCloseButton>Bei den Benutzern ändert sich nichts.</MessageStrip>)}
          <div style={{ display: 'grid', gap: '0.75rem', marginTop: vorschau ? '1rem' : 0 }}>
            <Title level="H5">Ämter im Vorstand</Title>
            {d.aemter.map((a) => <RollenWahl key={a.amt} name={a.amt} personen={a.personen} rollen={a.rollen} auswahl={d.rollen} gesperrt={!d.geschuetzt} onChange={(r) => setzen(a.amt, r)} />)}
            <Title level="H5" style={{ marginTop: '0.5rem' }}>Ganze Gruppen</Title>
            {d.gruppen.map((g) => <RollenWahl key={g.id} name={g.name} personen={g.personen} rollen={g.rollen} auswahl={d.rollen} gesperrt={!g.geschuetzt} onChange={(r) => setzenGruppe(g.id, r)} />)}
            <Text className="portal-muted portal-small">
              Hier erscheinen Mitgliedergruppen, die geschützt sind (Mitgliedergruppen → Gruppe ändern → „Zuordnung nur durch Berechtigungsgruppen“).
            </Text>
          </div>
        </>
      )}
    </Dialog>
  );
}

function RollenWahl({ name, personen, rollen, auswahl, gesperrt, onChange }: { name: string; personen: string[]; rollen: string[]; auswahl: Aemter['rollen']; gesperrt: boolean; onChange: (rollen: string[]) => void }) {
  return (
    <div style={{ display: 'grid', gap: '0.2rem' }}>
      <Label>{name}{personen.length ? ` – ${personen.join(', ')}` : ''}</Label>
      <MultiComboBox accessibleName={`Rollen für ${name}`} data-kein-autofill placeholder="keine Rolle" style={{ width: '100%' }} disabled={gesperrt}
                     onSelectionChange={(e) => onChange(e.detail.items.map((i) => (i as HTMLElement).dataset.r!))}>
        {auswahl.map((r) => <MultiComboBoxItem key={r.id} data-r={r.id} text={r.name} selected={rollen.includes(r.id)} />)}
      </MultiComboBox>
    </div>
  );
}
