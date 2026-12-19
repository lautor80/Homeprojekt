import { useMemo, useState } from 'react';
import { Button, FlexBox, Link, MessageStrip, ObjectStatus, Text } from '@ui5/webcomponents-react';
import { AuswahlBox } from '@core/components/AuswahlBox';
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
/** höchstens so viele Treffer in der Liste */
const TREFFER_MAX = 40;

/** Suchtext einer Veranstaltung: Titel, Termin (auch ohne führende Nullen, z. B. „7.3.“), Ort, Gruppen, Kategorie */
export function suchText(k: Pick<Karte, 'titel' | 'termin' | 'ort' | 'gruppen' | 'kategorie'>): string {
  const ohneNullen = k.termin.replace(/\b0(\d)/g, '$1');
  return [k.titel, k.termin, ohneNullen, k.ort ?? '', ...k.gruppen, KATEGORIE[k.kategorie] ?? ''].join(' ').toLowerCase();
}
/** passt, wenn jedes eingegebene Wort irgendwo vorkommt („sommerfest juni“, „training 12.1“, „halle“) */
export function veranstaltungPasst(k: Pick<Karte, 'titel' | 'termin' | 'ort' | 'gruppen' | 'kategorie'>, suche: string): boolean {
  // nur Wörter mit Buchstaben oder Ziffern (Trennzeichen wie „–“ oder „·“ aus dem angezeigten Text zählen nicht)
  const worte = suche.toLowerCase().split(/[\s,]+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (!worte.length) return true;
  const h = suchText(k);
  return worte.every((w) => h.includes(w));
}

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
  // nach jeder Auswahl ein frisches, leeres Suchfeld
  const [runde, setRunde] = useState(0);
  const info = new Map<number, Karte>([...(waehlbar ?? []), ...karten].map((k) => [k.id, k]));
  const gewaehlt = ids.map((id) => info.get(id)).filter((k): k is Karte => !!k);
  const frei = (waehlbar ?? []).filter((k) => !ids.includes(k.id));
  const voll = ids.length >= max;

  const hinzu = (id: number) => { if (id && !ids.includes(id) && !voll) onChange([...ids, id]); setSuche(''); setRunde((r) => r + 1); };
  // gesucht wird hier (alle Wörter in Titel, Termin, Ort oder Gruppe) – die ComboBox zeigt nur die Treffer
  const treffer = useMemo(() => frei.filter((k) => veranstaltungPasst(k, suche)).slice(0, TREFFER_MAX)
    .map((k) => ({ key: String(k.id), text: `${k.titel} – ${k.termin}${k.ort ? ` · ${k.ort}` : ''}`, zusatz: k.gruppen.length ? k.gruppen.join(', ') : KATEGORIE[k.kategorie] ?? '' })),
  [frei, suche]);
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
          {/* AuswahlBox: übernimmt erst beim Anklicken bzw. Enter – kein Autovervollständigen, das nach einem Buchstaben die erste Veranstaltung verlinkt */}
          <AuswahlBox key={runde} eintraege={treffer} wert="" filter="None" disabled={voll || !waehlbar}
                      style={{ flex: '1 1 22rem', maxWidth: '40rem' }}
                      placeholder={voll ? `Höchstens ${max} Veranstaltungen` : 'Veranstaltung suchen (Titel, Datum, Ort, Gruppe)'}
                      onSuche={setSuche} onWaehle={(key) => { if (key) hinzu(Number(key)); }} />
          {edit && !voll && waehlbar && suche.trim() && !treffer.length && <Text className="portal-muted portal-small">keine passende Veranstaltung</Text>}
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
