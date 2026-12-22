import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, CheckBox, Dialog, Input, MessageStrip, Text } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { AuswahlBox } from '@core/components/AuswahlBox';
import { PdfDialog } from '@core/components/PdfDialog';
import { api } from '@core/api';
import { toast } from '@core/toast';
import { DIALOG_BREITE } from '@core/geraet';
import { TCO } from '../util';

const K = `${TCO}/kalender`;
const dateiname = (titel: string) => `Anmeldeliste_${titel.replace(/[^\wäöüÄÖÜß-]+/g, '_').slice(0, 60)}.pdf`;

/** Anmeldeliste zum Aushängen drucken – dieselbe Seite wie hinter dem Rundschreiben-Aushang */
export function AnmeldelisteDialog({ id, titel, onClose }: { id: number; titel: string; onClose: () => void }) {
  const [angemeldete, setAngemeldete] = useState(false);
  return (
    <PdfDialog url={`${K}/${id}/anmeldeliste${angemeldete ? '?angemeldete=1' : ''}`} title={`Anmeldeliste – ${titel}`} filename={dateiname(titel)} onClose={onClose}
               actions={<CheckBox text="Online Angemeldete vordrucken" checked={angemeldete} onChange={(e) => setAngemeldete(e.target.checked)} />} />
  );
}

interface Zeile { adrnr: string; name: string; personen: string; kommentar: string }

/**
 * Papierliste übertragen: Die Namen von der ausgehängten Anmeldeliste nacheinander suchen und wählen, Personenzahl und
 * Bemerkung ergänzen und alle auf einmal als Zusage eintragen.
 */
export function PapierlisteDialog({ id, titel, begleitung, mitglieder, angemeldet, onClose, onGespeichert }: {
  id: number; titel: string; begleitung: boolean; mitglieder: { adrnr: string; name: string }[];
  /** schon zugesagte Mitglieder (adrnr) – werden markiert, ihr Eintrag wird aktualisiert */
  angemeldet: Set<string>;
  onClose: () => void; onGespeichert: () => void;
}) {
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const setze = (i: number, z: Partial<Zeile>) => setZeilen((a) => a.map((x, k) => (k === i ? { ...x, ...z } : x)));
  const dazu = (adrnr: string | null) => {
    const m = mitglieder.find((x) => x.adrnr === adrnr);
    // die Auswahl kann zweimal melden (Auswahl und Bestätigen): nur einmal übernehmen
    if (m) setZeilen((a) => (a.some((z) => z.adrnr === m.adrnr) ? a : [...a, { adrnr: m.adrnr, name: m.name, personen: '1', kommentar: '' }]));
  };
  const ungueltig = zeilen.some((z) => !/^\d+$/.test(z.personen) || Number(z.personen) < 1 || Number(z.personen) > 21);
  async function speichern() {
    setBusy(true); setFehler(null);
    try {
      const r = await api.post<{ text: string }>(`${K}/${id}/teilnehmer/liste`, {
        eintraege: zeilen.map((z) => ({ adrnr: z.adrnr, personen: begleitung ? Number(z.personen) : 1, kommentar: z.kommentar.trim() || null })),
      });
      toast(r.text, 5000);
      onGespeichert();
      onClose();
    } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }
  return createPortal(
    <Dialog open headerText={`Papierliste übertragen – ${titel}`} onClose={onClose} style={{ width: DIALOG_BREITE.L }}
            footer={<FussLeiste endContent={<>
              <Button design="Emphasized" icon="save" disabled={busy || !zeilen.length || ungueltig} onClick={speichern}>
                {zeilen.length ? `${zeilen.length} ${zeilen.length === 1 ? 'Anmeldung' : 'Anmeldungen'} eintragen` : 'Eintragen'}
              </Button>
              <Button onClick={onClose}>Abbrechen</Button>
            </>} />}>
      <Text className="portal-muted portal-small" style={{ display: 'block', marginBottom: '0.5rem' }}>
        Namen von der Liste nacheinander suchen und wählen. Gäste ohne Mitgliedschaft zählst du bei „Personen“ des Mitglieds mit, das sie mitbringt.
      </Text>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      {/* key: nach jeder Wahl ein leeres Suchfeld für den nächsten Namen */}
      <AuswahlBox key={zeilen.length} max={60} eintraege={mitglieder.filter((m) => !zeilen.some((z) => z.adrnr === m.adrnr)).map((m) => ({ key: m.adrnr, text: m.name }))} wert=""
                  placeholder="Name von der Liste suchen …" style={{ width: '100%' }} onWaehle={dazu} />
      <div className="portal-kal__papier">
        {zeilen.map((z, i) => (
          <div key={z.adrnr} className="portal-kal__papier-zeile">
            <span className="portal-kal__papier-nr">{i + 1}</span>
            <span className="portal-kal__papier-name">{z.name}{angemeldet.has(z.adrnr) && <span className="portal-muted portal-small"> · schon angemeldet, wird aktualisiert</span>}</span>
            <Input type="Number" accessibleName={`Personen ${z.name}`} value={z.personen} disabled={!begleitung} style={{ width: '5rem' }}
                   valueState={/^\d+$/.test(z.personen) && Number(z.personen) >= 1 && Number(z.personen) <= 21 ? 'None' : 'Negative'}
                   onInput={(e) => setze(i, { personen: e.target.value })} />
            <Input placeholder="Bemerkung" accessibleName={`Bemerkung ${z.name}`} value={z.kommentar} maxlength={300} style={{ flex: 1, minWidth: '8rem' }}
                   onInput={(e) => setze(i, { kommentar: e.target.value })} />
            <Button icon="decline" design="Transparent" tooltip="Zeile entfernen" accessibleName={`${z.name} entfernen`} onClick={() => setZeilen((a) => a.filter((_, k) => k !== i))} />
          </div>
        ))}
        {!zeilen.length && <Text className="portal-muted" style={{ display: 'block', padding: '1rem 0' }}>Noch keine Namen übernommen.</Text>}
      </div>
      {!begleitung && zeilen.length > 0 && <Text className="portal-muted portal-small">Bei dieser Veranstaltung sind keine Begleitpersonen vorgesehen – je Zeile eine Person.</Text>}
    </Dialog>,
    document.body,
  );
}
