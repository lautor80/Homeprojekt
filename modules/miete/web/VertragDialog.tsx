import { useState } from 'react';
import { Button, Dialog, MessageStrip } from '@ui5/webcomponents-react';
import { useNavigate } from 'react-router-dom';
import { FussLeiste } from '@core/components/DialogFuss';
import { api } from '@core/api';
import { ChangeHistoryButton } from '@core/components/ChangeHistory';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { CheckField, FormGrid, TextField } from '@core/components/FormFields';
import { DIALOG_BREITE } from '@core/geraet';
import { toast } from '@core/toast';
import { AuswahlFeld, DatumFeld, heute, M, zahl, ZahlFeld, zahlText, type Einheit, type Vertrag } from './util';

/** Mietverhältnis anlegen oder ändern (Haus und Mieter, Nachmieter im Mieterwechsel) */
export function VertragDialog({ v, einheiten, miete, onClose }: {
  v: Partial<Vertrag>; einheiten: Einheit[]; /** Vorschlag für ein neues Mietverhältnis (Nachmieter) */ miete?: { kaltmiete: number; nk_abschlag: number }; onClose: (neu: boolean) => void;
}) {
  const [f, setF] = useState({
    einheit_id: v.einheit_id ?? einheiten.find((e) => !e.eigennutzung)?.id ?? null as number | null, name: v.name ?? '', email: v.email ?? '', telefon: v.telefon ?? '',
    anschrift: v.anschrift ?? '', beginn: v.beginn ?? heute(), ende: v.ende ?? '', personen: zahlText(v.personen ?? 1), notiz: v.notiz ?? '', kaltmiete: zahlText(miete?.kaltmiete), nk: zahlText(miete?.nk_abschlag), kaution: '', auto: v.id ? !!v.auto_ab : true,
  });
  const navigate = useNavigate();
  const [fehler, setFehler] = useState<string | null>(null);
  const [loeschen, setLoeschen] = useState(false);
  async function sichern() {
    try {
      const body = { einheit_id: f.einheit_id, name: f.name, email: f.email, telefon: f.telefon, anschrift: f.anschrift, beginn: f.beginn, ende: f.ende || null, personen: zahl(f.personen), notiz: f.notiz,
        // unverändert weglassen; neu eingeschaltet gilt ab dem laufenden Monat
        ...(v.id && f.auto === !!v.auto_ab ? {} : { auto_ab: f.auto ? [`${heute().slice(0, 7)}-01`, f.beginn].sort()[1] : null }) };
      if (v.id) await api.put(`${M}/vertraege/${v.id}`, body);
      else await api.post(`${M}/vertraege`, { ...body, kaution: f.kaution.trim() ? zahl(f.kaution) : null, kondition: { kaltmiete: zahl(f.kaltmiete), nk_abschlag: zahl(f.nk) } });
      toast('Mietverhältnis gesichert'); onClose(true);
    } catch (e) { setFehler((e as Error).message); }
  }
  async function entfernen(reason: string) {
    setLoeschen(false);
    try { await api.del(`${M}/vertraege/${v.id}`, { reason }); toast('Mietverhältnis gelöscht'); onClose(true); } catch (e) { setFehler((e as Error).message); }
  }
  return (
    <Dialog open headerText={v.id ? `Mietverhältnis ${v.nummer}` : 'Mietverhältnis anlegen'} style={{ width: DIALOG_BREITE.L }} onClose={() => onClose(false)}
      footer={<FussLeiste startContent={v.id ? <><Button design="Transparent" icon="delete" onClick={() => setLoeschen(true)}>Löschen</Button>
        <Button design="Transparent" icon="show" tooltip="So sieht der Mieter seine Wohnung im Portal" onClick={() => navigate(`/miete/meine-wohnung?vertrag=${v.id}`)}>Ansicht Mieter</Button></> : undefined}
        endContent={<><Button design="Emphasized" disabled={!f.name.trim() || !f.einheit_id || !f.beginn} onClick={sichern}>Sichern</Button><Button onClick={() => onClose(false)}>Abbrechen</Button></>} />}>
      {fehler && <MessageStrip design="Negative" hideCloseButton style={{ marginBottom: '0.75rem' }}>{fehler}</MessageStrip>}
      <FormGrid>
        <TextField label="Mieter (Name)" required value={f.name} onChange={(x) => setF({ ...f, name: x })} />
        <AuswahlFeld label="Wohnung" required value={f.einheit_id} onChange={(x) => setF({ ...f, einheit_id: x })}
          optionen={einheiten.map((e) => ({ key: e.id, text: `${e.kuerzel} – ${e.bezeichnung}${e.eigennutzung ? ' (Eigennutzung)' : ''}` }))} />
        <DatumFeld label="Mietbeginn" required value={f.beginn} onChange={(x) => setF({ ...f, beginn: x })} />
        <DatumFeld label="Mietende (leer = unbefristet)" value={f.ende} onChange={(x) => setF({ ...f, ende: x })} />
        <ZahlFeld label="Personen" einheit="" value={f.personen} onChange={(x) => setF({ ...f, personen: x })} />
        <TextField label="E-Mail" type="Email" value={f.email} onChange={(x) => setF({ ...f, email: x })} />
        <TextField label="Telefon" type="Tel" value={f.telefon} onChange={(x) => setF({ ...f, telefon: x })} />
        {!v.id && <ZahlFeld label="Kaltmiete monatlich" required value={f.kaltmiete} onChange={(x) => setF({ ...f, kaltmiete: x })} />}
        {!v.id && <ZahlFeld label="Nebenkosten-Abschlag monatlich" required value={f.nk} onChange={(x) => setF({ ...f, nk: x })} />}
        {!v.id && <ZahlFeld label="Kaution (vereinbart)" value={f.kaution} onChange={(x) => setF({ ...f, kaution: x })} />}
        <CheckField label="Miete automatisch buchen (ab dem 3. des Monats, bis zur Bestätigung als angenommen)" checked={f.auto} onChange={(x) => setF({ ...f, auto: x })} />
        <TextField label="Postanschrift (falls abweichend, z. B. nach Auszug)" wide multiline value={f.anschrift} onChange={(x) => setF({ ...f, anschrift: x })} />
        <TextField label="Notiz" wide value={f.notiz} onChange={(x) => setF({ ...f, notiz: x })} />
      </FormGrid>
      {v.id && <div style={{ marginTop: '0.75rem' }}><ChangeHistoryButton objectType="MIETVERTRAG" objectKey={String(v.id)} /></div>}
      <ConfirmDialog open={loeschen} danger askReason title="Mietverhältnis löschen" confirmText="Löschen"
        text="Nur möglich, solange es keine Mieteingänge und Abrechnungen gibt – sonst ein Mietende eintragen." onConfirm={entfernen} onCancel={() => setLoeschen(false)} />
    </Dialog>
  );
}
