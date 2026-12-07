import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { BusyIndicator, Button, IllustratedMessage } from '@ui5/webcomponents-react';

/**
 * Rahmen um jede Seite (Prüfung 07.12.2026):
 *  - Ladeanzeige, solange eine nachgeladene Seite geholt wird (nachladen.ts),
 *  - fängt Fehler der Seite ab. Bisher ließ ein Fehler in einer einzigen App das ganze Portal weiß werden (kein Menü mehr,
 *    nur „Neu laden“ half); jetzt bleiben Kopfzeile und Menü stehen, die Seite zeigt eine Meldung mit „Neu laden“.
 * Jede Route hat ihren eigenen Rahmen – der Wechsel zu einer anderen Seite setzt die Meldung zurück.
 */
interface Zustand { fehler: Error | null }

export class SeitenRahmen extends Component<{ children: ReactNode }, Zustand> {
  state: Zustand = { fehler: null };

  static getDerivedStateFromError(fehler: Error): Zustand {
    return { fehler };
  }

  componentDidCatch(fehler: Error, info: ErrorInfo) {
    // bleibt in der Konsole sichtbar (Fehlersuche, Browser-Tests)
    console.error('Seite konnte nicht angezeigt werden:', fehler, info.componentStack);
  }

  render() {
    if (this.state.fehler) {
      return (
        <div className="portal-seitenfehler" data-fehler={this.state.fehler.message}>
          <IllustratedMessage name="UnableToLoad" titleText="Diese Seite konnte nicht angezeigt werden"
                              subtitleText={`Bitte neu laden. Bleibt es dabei, hilft diese Meldung bei der Fehlersuche: ${this.state.fehler.message}`}>
            <Button design="Emphasized" onClick={() => window.location.reload()}>Neu laden</Button>
          </IllustratedMessage>
        </div>
      );
    }
    return (
      <Suspense fallback={<BusyIndicator active delay={300} className="portal-seite-laedt" style={{ display: 'block', margin: '4rem auto' }} />}>
        {this.props.children}
      </Suspense>
    );
  }
}
