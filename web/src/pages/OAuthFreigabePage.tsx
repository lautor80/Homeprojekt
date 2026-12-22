import { useEffect, useState } from 'react';
import { Button, MessageStrip, Text, Title } from '@ui5/webcomponents-react';
import { FussLeiste } from '../components/DialogFuss';
import { api } from '../api';
import { SeitenRahmen } from '../shell/SeitenRahmen';
import { anzahlFunktionen, ClaudeRechteAuswahl, rechteAus, wahlAus, type Funktion, type Rechte, type Wahl } from '../components/ClaudeRechteAuswahl';

/**
 * Freigabeseite für den Claude-Zugriff über OAuth (server/src/oauth.ts): Claude möchte auf das Portal zugreifen; der angemeldete
 * Benutzer hakt je Funktion Anzeigen / Anlegen / Ändern / Löschen an (ClaudeRechteAuswahl, dieselbe Auswahl wie bei „Rechte ändern“).
 * Vorbelegt mit der letzten Freigabe. Der Zugriff kann nie mehr als der Benutzer selbst. Danach geht es zurück zu Claude.
 * Konzept: docs/portal/konzept-sicherheit-und-claude-zugriff.md, Abschnitt 2.
 */
interface Anfrage { client: string; ruecksprung: string; funktionen: Funktion[]; vorher: Rechte | null }

export function OAuthFreigabePage() {
  const id = new URLSearchParams(window.location.search).get('anfrage') ?? '';
  const [a, setA] = useState<Anfrage | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [wahl, setWahl] = useState<Wahl>({});
  const [laeuft, setLaeuft] = useState(false);

  useEffect(() => {
    api.get<Anfrage>(`/api/oauth/anfrage/${encodeURIComponent(id)}`).then((r) => {
      setA(r);
      // Vorbelegung: was beim letzten Mal freigegeben war, sonst nichts
      setWahl(wahlAus(r.funktionen, r.vorher));
    }).catch((e) => setFehler((e as Error).message));
  }, [id]);

  async function senden(erlauben: boolean) {
    setLaeuft(true);
    try {
      const rechte = rechteAus(a?.funktionen ?? [], wahl);
      const r = await api.post<{ ruecksprung: string }>(`/api/oauth/anfrage/${encodeURIComponent(id)}`, { erlauben, rechte });
      window.location.assign(r.ruecksprung);
    } catch (e) {
      setFehler((e as Error).message);
      setLaeuft(false);
    }
  }

  const anzahl = anzahlFunktionen(wahl);
  return (
    <SeitenRahmen>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '1rem' }}>
        <Title level="H2">Claude-Zugriff freigeben</Title>
        {fehler && <MessageStrip design="Negative" hideCloseButton style={{ margin: '0.75rem 0' }}>{fehler}</MessageStrip>}
        {a && (
          <>
            <Text style={{ display: 'block', margin: '0.5rem 0 1rem' }}>
              <b>{a.client}</b> möchte in deinem Namen auf das Portal zugreifen (Rücksprung zu {a.ruecksprung}). Hake an, was erlaubt ist.
              Der Zugriff kann nie mehr als du selbst. Jede Änderung steht in den Änderungsbelegen als „über Claude“. Zahlungen gibt immer ein
              Mensch frei. Unter Administration → Schnittstellen → Claude-Zugriff kannst du die Rechte jederzeit ändern oder den Zugriff entziehen.
            </Text>
            <ClaudeRechteAuswahl funktionen={a.funktionen} wahl={wahl} onChange={setWahl} zuerst={a.vorher} />
            {!a.funktionen.length && <MessageStrip design="Critical" hideCloseButton>Du hast in keinem Modul Rechte, die du freigeben könntest.</MessageStrip>}
            <FussLeiste style={{ marginTop: '1rem' }} endContent={<>
              <Button design="Emphasized" disabled={laeuft || !anzahl} onClick={() => senden(true)}>{`Erlauben (${anzahl} Funktion${anzahl === 1 ? '' : 'en'})`}</Button>
              <Button design="Transparent" disabled={laeuft} onClick={() => senden(false)}>Ablehnen</Button>
            </>} />
          </>
        )}
      </div>
    </SeitenRahmen>
  );
}
