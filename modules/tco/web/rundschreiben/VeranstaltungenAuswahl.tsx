import { useState } from 'react';
import { Button, ComboBox, ComboBoxItem, FlexBox, Link, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { Empty } from '@core/components/Section';

/**
 * Veranstaltungen aus dem Vereinskalender im Rundschreiben verlinken (eigener Abschnitt wie die Empfänger): Die Mail
 * zeigt je Veranstaltung Titel, Termin, Ort und einen Knopf, der das Mitglied direkt zur Veranstaltung im Kalender führt
 * (/tco/kalender?veranstaltung=<id> – wie der Einladungslink aus dem Kalender). Reihenfolge = Reihenfolge in der Mail.
 */
export interface Karte {
  id: number; titel: string; termin: string; ort: string | null; kategorie: string; abgesagt: boolean; vorbei?: boolean; anmeldung: boolean;
  gruppen: string[]; link?: string | null;
}

const KATEGORIE: Record<string, string> = {
  VERANSTALTUNG: 'Veranstaltung', MANNSCHAFT: 'Mannschaft', TRAINING: 'Training', TURNIER: 'Turnier', ARBEITSEINSATZ: 'Arbeitseinsatz', SITZUNG: 'Sitzung',
};
/** Adresse im eigenen Portal (neuer Tab) – wie veranstaltungLink() im Server und VERANSTALTUNG_PARAM im Kalender */
const imKalender = (id: number) => `/tco/kalender?veranstaltung=${id}`;

export function VeranstaltungenAuswahl({ ids, karten, waehlbar, max, portal, edit, onChange }: {
  /** gewählte Veranstaltungen in Mail-Reihenfolge */
  ids: number[];
  /** Angaben zu den gespeicherten Veranstaltungen (auch vergangene oder abgesagte) */
  karten: Karte[];
  /** wählbare Veranstaltungen (ab heute, nicht abgesagt); null = lädt noch bzw. nur ansehen */
  waehlbar: Karte[] | null;
  max: number; portal: boolean; edit: boolean;
  onChange: (ids: number[]) => void;
}) {
  const [suche, setSuche] = useState('');
  const info = new Map<number, Karte>([...(waehlbar ?? []), ...karten].map((k) => [k.id, k]));
  const gewaehlt = ids.map((id) => info.get(id)).filter((k): k is Karte => !!k);
  const frei = (waehlbar ?? []).filter((k) => !ids.includes(k.id));
  const voll = ids.length >= max;

  const hinzu = (id: number) => { if (id && !ids.includes(id) && !voll) onChange([...ids, id]); setSuche(''); };
  const schieben = (i: number, n: number) => {
    const neu = [...ids];
    const [x] = neu.splice(i, 1);
    neu.splice(i + n, 0, x);
    onChange(neu);
  };

  return (
    <>
      {edit && (
        <FlexBox alignItems="Center" wrap="Wrap" style={{ gap: '0.5rem', marginBottom: '0.5rem' }}>
          <ComboBox style={{ flex: '1 1 22rem', maxWidth: '40rem' }} value={suche} disabled={voll || !waehlbar}
                    placeholder={voll ? `Höchstens ${max} Veranstaltungen` : 'Veranstaltung suchen (Titel, Datum, Ort)'}
                    accessibleName="Veranstaltung hinzufügen" filter="Contains"
                    onInput={(e) => setSuche(e.target.value)}
                    onSelectionChange={(e) => hinzu(Number((e.detail.item as HTMLElement | null)?.dataset.id ?? 0))}>
            {frei.map((k) => (
              <ComboBoxItem key={k.id} data-id={k.id} text={`${k.titel} – ${k.termin}`} additionalText={k.gruppen.length ? k.gruppen.join(', ') : KATEGORIE[k.kategorie] ?? ''} />
            ))}
          </ComboBox>
          <Text className="portal-muted portal-small">{ids.length} von {max}</Text>
        </FlexBox>
      )}
      {!gewaehlt.length && <Empty>{edit ? 'Keine Veranstaltung verlinkt. Oben suchen und wählen – die Mail zeigt sie dann mit einem Knopf direkt in den Vereinskalender.' : 'Keine Veranstaltung verlinkt.'}</Empty>}
      {gewaehlt.map((k, i) => (
        <FlexBox key={k.id} alignItems="Center" wrap="Wrap" className="portal-rs-veranstaltung"
                 style={{ gap: '0.25rem 0.75rem', padding: '0.5rem 0.75rem', marginBottom: '0.4rem', borderLeft: '4px solid var(--sapBrandColor, #E2701F)', background: 'var(--sapList_Background, #fff)' }}>
          <div style={{ flex: '1 1 16rem', minWidth: 0 }}>
            <Text style={{ fontWeight: 'bold', display: 'block' }}>{k.titel}</Text>
            <Text className="portal-muted portal-small" style={{ display: 'block' }}>{[k.termin, k.ort].filter(Boolean).join(' · ')}</Text>
            <FlexBox wrap="Wrap" style={{ gap: '0.25rem 0.75rem', marginTop: '0.15rem' }}>
              {k.abgesagt && <ObjectStatus state="Negative">abgesagt – ohne Knopf in der Mail</ObjectStatus>}
              {!k.abgesagt && k.vorbei && <ObjectStatus state="Critical">schon vorbei</ObjectStatus>}
              {k.gruppen.length > 0 && <ObjectStatus state="Information" title="Im Kalender sehen sie nur Mitglieder dieser Gruppen (und deren Eltern)">nur für {k.gruppen.join(', ')}</ObjectStatus>}
              {k.anmeldung && !k.abgesagt && !k.vorbei && <ObjectStatus state="None">mit An-/Abmeldung</ObjectStatus>}
              <Link href={imKalender(k.id)} target="_blank">im Kalender ansehen</Link>
            </FlexBox>
          </div>
          {edit && (
            <FlexBox style={{ gap: '0.25rem' }}>
              <Button icon="navigation-up-arrow" design="Transparent" disabled={i === 0} tooltip="Nach oben" onClick={() => schieben(i, -1)} />
              <Button icon="navigation-down-arrow" design="Transparent" disabled={i === gewaehlt.length - 1} tooltip="Nach unten" onClick={() => schieben(i, 1)} />
              <Button icon="decline" design="Transparent" tooltip="Verlinkung entfernen" onClick={() => onChange(ids.filter((x) => x !== k.id))} />
            </FlexBox>
          )}
        </FlexBox>
      ))}
      {gewaehlt.length > 0 && !portal && (
        <MessageStrip design="Critical" hideCloseButton style={{ marginTop: '0.5rem' }}>
          Die Portal-Adresse ist nicht eingerichtet (Administration → Einstellungen) – die Mail zeigt die Veranstaltungen dann ohne Link.
        </MessageStrip>
      )}
      {edit && <Text className="portal-muted portal-small" style={{ display: 'block', marginTop: '0.5rem' }}>
        Die Veranstaltungen erscheinen in der Mail unter dem Text, je mit einem Knopf „Im Vereinskalender ansehen“ (bei An-/Abmeldung „… und anmelden“).
        Der Knopf führt direkt zur Veranstaltung; wer nicht angemeldet ist, kommt nach der Anmeldung dorthin. Termin und Ort werden beim Senden
        frisch aus dem Kalender gelesen. Gilt eine Veranstaltung nur für bestimmte Gruppen, sehen andere Empfänger sie im Kalender nicht.
      </Text>}
    </>
  );
}
