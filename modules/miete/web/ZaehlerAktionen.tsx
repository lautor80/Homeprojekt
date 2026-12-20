import { useState } from 'react';
import { Button } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { ConfirmDialog } from '@core/components/ConfirmDialog';
import { toast } from '@core/toast';
import { M } from './util';

/**
 * Gemeinsame Zähler-Aktionen für die Seiten „Zähler“ und „Versorgungsverträge“ (20.12.2026):
 * Löschen (mit Ablesungen und Verträgen), Aus-/Einblenden und der Schalter „Ausgeblendete anzeigen“.
 */

interface ZaehlerKurz { id: number; bezeichnung: string; aktiv: boolean }

/** Ausblenden = „Aktiv“ aus: Zähler verschwindet aus den Listen, Stände und Verträge bleiben für Abrechnung und Vergleich. */
export async function zaehlerSichtbar(z: ZaehlerKurz, aktiv: boolean, onFertig: () => void) {
  try {
    await api.post(`${M}/zaehler/${z.id}/aktiv`, { aktiv });
    toast(aktiv ? `„${z.bezeichnung}“ wieder eingeblendet` : `„${z.bezeichnung}“ ausgeblendet – über „Ausgeblendete anzeigen“ wieder erreichbar`, 5000);
    onFertig();
  } catch (e) { toast((e as Error).message); }
}

/** Buttons „Ausblenden“/„Einblenden“ und „Löschen“ für Kartenkopf oder Dialogfuß */
export function ZaehlerAktionen({ z, ablesungen, vertraege, unter, onGeaendert, nurSymbol }: {
  z: ZaehlerKurz; ablesungen: number; vertraege: number; unter: string[]; onGeaendert: () => void; nurSymbol?: boolean;
}) {
  const [loeschen, setLoeschen] = useState(false);
  return (
    <>
      <Button design="Transparent" icon={z.aktiv ? 'hide' : 'show'} tooltip={z.aktiv ? 'Zähler ausblenden – Stände und Verträge bleiben' : 'Zähler wieder einblenden'}
        onClick={() => zaehlerSichtbar(z, !z.aktiv, onGeaendert)}>{nurSymbol ? undefined : z.aktiv ? 'Ausblenden' : 'Einblenden'}</Button>
      <Button design="Transparent" icon="delete" disabled={unter.length > 0}
        tooltip={unter.length ? `Zuerst die Zähler dahinter löschen oder umhängen: ${unter.join(', ')}` : 'Zähler mit Ablesungen und Verträgen löschen'}
        onClick={() => setLoeschen(true)}>{nurSymbol ? undefined : 'Löschen'}</Button>
      <ZaehlerLoeschen z={z} ablesungen={ablesungen} vertraege={vertraege} open={loeschen} onCancel={() => setLoeschen(false)}
        onGeloescht={() => { setLoeschen(false); onGeaendert(); }} />
    </>
  );
}

/** Sicherheitsabfrage mit Begründung; nennt, was mitgelöscht wird, und empfiehlt bei Zählertausch das Ausblenden. */
export function ZaehlerLoeschen({ z, ablesungen, vertraege, open, onGeloescht, onCancel, onFehler }: {
  z: Pick<ZaehlerKurz, 'id' | 'bezeichnung'>; ablesungen: number; vertraege: number; open: boolean;
  onGeloescht: () => void; onCancel: () => void; onFehler?: (text: string) => void;
}) {
  async function entfernen(reason: string) {
    try {
      const r = await api.del<{ ablesungen: number; vertraege: number }>(`${M}/zaehler/${z.id}`, { reason });
      toast(`Zähler gelöscht${r.ablesungen ? ` mit ${r.ablesungen} Ablesungen` : ''}${r.vertraege ? ` und ${r.vertraege} Versorgungsvertrag/-verträgen` : ''}`, 6000);
      onGeloescht();
    } catch (e) { onCancel(); (onFehler ?? toast)((e as Error).message); }
  }
  return (
    <ConfirmDialog open={open} danger askReason title={`Zähler „${z.bezeichnung}“ löschen`} confirmText="Löschen" onConfirm={entfernen} onCancel={onCancel}
      text={`Mit dem Zähler werden ${ablesungen} Ablesung${ablesungen === 1 ? '' : 'en'}${vertraege ? ` und ${vertraege} Versorgungsvertrag/-verträge (mit Preisen; Dokumente bleiben in Paperless)` : ''} gelöscht. `
        + 'Festgeschriebene Nebenkostenabrechnungen bleiben unverändert, offene Jahre rechnen danach ohne diesen Zähler. '
        + 'Wurde der Zähler nur ausgetauscht, besser „Ausblenden“ – dann bleiben die alten Stände für Abrechnung und Verbrauchsvergleich erhalten.'} />
  );
}

/** Schalter in der Kopfzeile der Seite; erscheint nur, wenn es ausgeblendete Zähler gibt. */
export function AusgeblendeteSchalter({ anzahl, an, onChange }: { anzahl: number; an: boolean; onChange: (an: boolean) => void }) {
  if (!anzahl && !an) return null;
  return (
    <Button design="Transparent" icon={an ? 'hide' : 'show'} onClick={() => onChange(!an)}>
      {an ? 'Ausgeblendete verbergen' : `Ausgeblendete anzeigen (${anzahl})`}
    </Button>
  );
}
