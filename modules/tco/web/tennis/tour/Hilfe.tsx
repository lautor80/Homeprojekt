import { Button, Dialog, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '@core/components/DialogFuss';
import { DIALOG_BREITE } from '@core/geraet';
import { TOUR_ABLAUF, TOUR_STAERKE } from '../anleitung';
import { Erklaerungen } from '../Anleitung';

/** Club-Tour – Hilfe „So funktioniert die Club-Tour“ (Knopf oben rechts): dieselbe Kurzerklärung wie am Ende der Anleitung des Trainings */
export function TourHilfe({ onClose }: { onClose: () => void }) {
  return (
    <Dialog open headerText="So funktioniert die Club-Tour" onClose={onClose} style={{ width: DIALOG_BREITE.M }}
            footer={<FussLeiste endContent={<Button design="Emphasized" onClick={onClose}>Schließen</Button>} />}>
      <div className="tco-tennis-anleitung">
        <Title level="H5">So läuft die Tour</Title>
        <Erklaerungen liste={TOUR_ABLAUF} />
        <Title level="H5">So wird dein Spieler stärker</Title>
        <Erklaerungen liste={TOUR_STAERKE} />
        <p className="portal-muted">Wie du im Training spielst, zeigt die Anleitung im Reiter „Training“ (Knopf „Anleitung“).</p>
      </div>
    </Dialog>
  );
}
