import { useEffect, useState } from 'react';
import { Button, CheckBox, MessageStrip, Option, Select, StepInput, Text } from '@ui5/webcomponents-react';
import { api } from '@core/api';
import { FussLeiste } from '@core/components/DialogFuss';
import { FieldBox, FormGrid } from '@core/components/FormFields';
import { toast } from '@core/toast';
import { TCO } from '../util';

/**
 * Kapitel „Platzbuchung: Benachrichtigungen“ der Einstellungen (Administration → Einstellungen → TC Oberthal):
 * je Anlass, ob und über welchen Weg die Buchenden benachrichtigt werden (server/platz/benachrichtigung.ts).
 * Jedes Mitglied schaltet Push-Arten zusätzlich für sich ab (Benutzermenü → Benachrichtigungen).
 */
type Kanal = 'aus' | 'mail' | 'push' | 'push_mail' | 'beide';
interface Cfg { bestaetigung: Kanal; aenderung: Kanal; erinnerung: Kanal; erinnerung_stunden: number; erinnerung_abo: boolean; absage: Kanal; frei: Kanal; warteliste_frist: number; warteliste_kurz: number; warteliste_alle_stunden: number; angebot: Kanal; vorkasse: Kanal }

const ANLAESSE: { k: 'bestaetigung' | 'aenderung' | 'erinnerung' | 'absage' | 'frei' | 'angebot' | 'vorkasse'; text: string; info: string }[] = [
  { k: 'bestaetigung', text: 'Bestätigung einer neuen Buchung', info: 'Sofort nach dem Buchen in „Platz buchen“. Die E-Mail enthält den Termin zum Übernehmen in den Kalender.' },
  { k: 'aenderung', text: 'Eigene Änderung oder Stornierung', info: 'Wenn das Mitglied seine Buchung ändert oder storniert – der Kalendereintrag in der E-Mail ersetzt bzw. entfernt den alten.' },
  { k: 'erinnerung', text: 'Erinnerung vor dem Termin', info: 'Einmal je Termin. Wer erst innerhalb dieser Zeit gebucht hat, bekommt keine Erinnerung.' },
  { k: 'absage', text: 'Absage oder Verlegung durch den Verein', info: 'Platzverwaltung storniert oder verlegt einen Termin, beendet ein Abo oder sperrt Plätze (z. B. Regen). Nur kommende Termine.' },
  { k: 'vorkasse', text: 'Vorkasse: reserviert, bezahlt, verfallen', info: 'Bei Buchungen mit Vorkasse (SumUp/PayPal): sofort „reserviert – bitte bis … bezahlen“, nach dem Zahlungseingang „bezahlt und gebucht“ mit Kalendereintrag und Rechnung (statt der Bestätigung oben), ohne Zahlung „Reservierung verfallen“, bei verspäteter Zahlung „wird erstattet“. Empfehlung: E-Mail.' },
  { k: 'frei', text: 'Warteliste: Zeit ist frei geworden', info: 'Mitglieder tippen eine belegte Zeit an (Halle oder Freiplatz) und setzen sich auf die Warteliste. Wird sie frei, bekommt sie der Erste angeboten, danach der Nächste. „aus“ = keine Warteliste.' },
  { k: 'angebot', text: 'Freie Hallenstunden für morgen anbieten', info: 'Täglich am Vorabend, nur in der Hallensaison und nur an Personen, die es in „Platz buchen“ selbst eingeschaltet und ihre Wunschzeiten gewählt haben. „aus“ = der Knopf „Freie Stunden anbieten lassen“ erscheint nicht.' },
];

export function PlatzBenachrichtigungKapitel() {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [kanaele, setKanaele] = useState<Record<Kanal, string>>({} as Record<Kanal, string>);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get<{ cfg: Cfg; kanaele: Record<Kanal, string> }>(`${TCO}/platz/admin/benachrichtigung`)
      .then((r) => { setCfg(r.cfg); setKanaele(r.kanaele); }).catch((e) => setFehler((e as Error).message));
  }, []);

  async function sichern() {
    if (!cfg) return;
    setBusy(true); setFehler(null);
    try { toast((await api.put<{ text: string }>(`${TCO}/platz/admin/benachrichtigung`, cfg)).text); } catch (e) { setFehler((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div style={{ maxWidth: '48rem' }}>
      {fehler && <MessageStrip design="Negative" onClose={() => setFehler(null)} style={{ marginBottom: '0.5rem' }}>{fehler}</MessageStrip>}
      <Text className="portal-muted" style={{ display: 'block', marginBottom: '0.75rem' }}>
        Wann die Mitglieder zu ihren Platzbuchungen eine Nachricht bekommen und auf welchem Weg. „Push“ geht nur an Mitglieder, die Push auf
        ihrem Handy eingeschaltet haben; bei „Push, ohne Push-Gerät E-Mail“ bekommen die anderen eine E-Mail. Jedes Mitglied kann einzelne
        Push-Arten zusätzlich für sich abschalten (Benutzermenü → Benachrichtigungen). Anrede und Gruß der E-Mails: E-Mail-Texte →
        „Platz buchen: Rahmen der Benachrichtigungen“.
      </Text>
      {cfg && (
        <FormGrid>
          {ANLAESSE.map((a) => (
            <FieldBox key={a.k} label={a.text} wide>
              <Select style={{ width: '100%', maxWidth: '22rem' }} onChange={(e) => setCfg({ ...cfg, [a.k]: (e.detail.selectedOption as HTMLElement).dataset.k as Kanal })}>
                {(Object.keys(kanaele) as Kanal[]).map((k) => <Option key={k} data-k={k} selected={cfg[a.k] === k}>{kanaele[k]}</Option>)}
              </Select>
              <Text className="portal-muted portal-small">{a.info}</Text>
              {a.k === 'frei' && cfg.frei !== 'aus' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <CheckBox text="der Reihe nach anbieten und so lange reservieren" checked={cfg.warteliste_frist > 0} onChange={(e) => setCfg({ ...cfg, warteliste_frist: e.target.checked ? 120 : 0 })} />
                  {cfg.warteliste_frist > 0 ? <>
                    {([
                      ['warteliste_frist', 15, 1440, 15, 'Minuten Zeit zum Buchen, bevor der Nächste an die Reihe kommt (nachts von 22 bis 7 Uhr läuft die Frist nicht)'],
                      ['warteliste_kurz', 15, 1440, 15, 'Minuten in den letzten 24 Stunden vor Buchungsschluss'],
                      ['warteliste_alle_stunden', 0, 48, 1, 'Stunden vor Buchungsschluss erfahren es alle gleichzeitig – wer zuerst bucht, bekommt den Platz'],
                    ] as const).map(([k, von, bis, schritt, text]) => (
                      <span key={k} className="portal-row" style={{ alignItems: 'center', flexWrap: 'nowrap', gap: '0.5rem' }}>
                        <StepInput min={von} max={bis} step={schritt} value={cfg[k]} accessibleName={text} style={{ width: '8rem', flexShrink: 0 }}
                                   onChange={(e) => setCfg({ ...cfg, [k]: Math.min(bis, Math.max(von, Math.round(Number(e.target.value)) || von)) })} />
                        <Text>{text}</Text>
                      </span>
                    ))}
                  </> : <Text className="portal-muted portal-small">Alle Wartenden bekommen die Nachricht gleichzeitig. Reserviert wird nichts, wer zuerst bucht, bekommt den Platz.</Text>}
                </div>
              )}
              {a.k === 'erinnerung' && cfg.erinnerung !== 'aus' && (
                <div className="portal-row" style={{ flexWrap: 'wrap', gap: '0.5rem 1rem', alignItems: 'center' }}>
                  <span className="portal-row" style={{ alignItems: 'center', gap: '0.5rem' }}>
                    <StepInput min={1} max={48} value={cfg.erinnerung_stunden} style={{ width: '8rem' }}
                               onChange={(e) => setCfg({ ...cfg, erinnerung_stunden: Math.round(Number(e.target.value)) || 1 })} />
                    <Text>Stunden vor Beginn</Text>
                  </span>
                  <CheckBox text="auch an Abo-Termine erinnern (jede Woche)" checked={cfg.erinnerung_abo} onChange={(e) => setCfg({ ...cfg, erinnerung_abo: e.target.checked })} />
                </div>
              )}
            </FieldBox>
          ))}
        </FormGrid>
      )}
      <FussLeiste style={{ marginTop: '1rem' }} endContent={<Button design="Emphasized" icon="save" disabled={!cfg || busy} onClick={sichern}>Sichern</Button>} />
    </div>
  );
}
