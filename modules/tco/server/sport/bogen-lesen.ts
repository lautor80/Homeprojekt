/**
 * Foto eines Spielberichts lesen – Gegenstück zur reinen Auswertung in `bogen-erkennung.ts`:
 *
 *  - Texterkennung (Standard, ohne KI, alles im Container): `formularLesen` vergrößert das Foto in mehreren Stufen und
 *    liest es mit tesseract; die Läufe werden je Zeile abgestimmt.
 *  - KI (optional): nur wenn `ANTHROPIC_API_KEY` gesetzt ist. Das Foto und die Namen der beiden Meldelisten gehen
 *    dann an die Anthropic-API (Claude); die Antwort wird genauso gegen die Meldelisten und die Satzregeln geprüft.
 *    Modell über `SPIELBERICHT_KI_MODELL` (Standard siehe unten).
 *
 * In beiden Fällen wird nichts gespeichert – die Oberfläche zeigt den Vorschlag zum Prüfen und Sichern.
 */
import { BusinessError } from '../../../../server/src/errors.js';
import { bildart, formularLesen, pdfErsteSeiteAlsBild } from '../../../../server/src/lib/texterkennung.js';
import type { SbDaten } from './spielbericht-logik.js';
import { vorschlagAusKi, vorschlagAusTexten, type KiAntwort, type ListenSpieler, type Vorschlag } from './bogen-erkennung.js';

export const KI_MODELL_STANDARD = 'claude-sonnet-5-5';
export const kiVerfuegbar = () => !!process.env.ANTHROPIC_API_KEY?.trim();

/** Datei aus der Anfrage: Data-URL oder reines Base64; JPEG, PNG oder PDF */
export function dateiAusText(t: string): { art: 'bild' | 'pdf'; inhalt: Buffer } {
  const b64 = t.replace(/^data:(image\/[a-z+.-]+|application\/pdf);base64,/i, '').replace(/\s+/g, '');
  const inhalt = Buffer.from(b64, 'base64');
  if (!inhalt.length) throw new BusinessError('Es wurde keine Datei übertragen.');
  if (inhalt.subarray(0, 5).toString('latin1') === '%PDF-') return { art: 'pdf', inhalt };
  if (!bildart(inhalt)) throw new BusinessError('Die Datei muss ein Foto (JPEG oder PNG) oder ein PDF sein.');
  return { art: 'bild', inhalt };
}

/** Bild aus der Anfrage: Data-URL oder reines Base64; nur JPEG und PNG */
export function bildAusText(t: string): Buffer {
  const d = dateiAusText(t);
  if (d.art !== 'bild') throw new BusinessError('Das Foto muss ein JPEG oder PNG sein.');
  return d.inhalt;
}

/** Foto oder PDF (erste Seite) als Bild zum Lesen */
export async function bogenBild(t: string): Promise<Buffer> {
  const d = dateiAusText(t);
  return d.art === 'pdf' ? pdfErsteSeiteAlsBild(d.inhalt) : d.inhalt;
}

export async function fotoTexterkennung(bild: Buffer, heim: ListenSpieler[], gast: ListenSpieler[], aktuell: SbDaten): Promise<Vorschlag> {
  const texte = await formularLesen(bild);
  return vorschlagAusTexten(texte, heim, gast, aktuell);
}

const liste = (l: ListenSpieler[]) => l.map((s) => `${s.rang}: ${s.vorname} ${s.nachname}`).join('\n') || '(keine Meldeliste)';

/** Anweisung an die KI: nur abschreiben, nichts ergänzen, Antwort als JSON */
export function kiAnweisung(heimTeam: string, gastTeam: string, heim: ListenSpieler[], gast: ListenSpieler[]): string {
  return [
    'Auf dem Foto ist ein ausgefüllter Tennis-Spielbericht (Mannschaftsspiel). Schreibe ab, was dort eingetragen ist – nichts ergänzen, nichts raten.',
    `Heim: ${heimTeam}. Gast: ${gastTeam}.`,
    'Für jedes Einzel und jedes Doppel in der Reihenfolge des Bogens: die Spieler von Heim und Gast so, wie sie geschrieben sind (Name; steht nur eine Positionsnummer da, die Zahl), und die Satzergebnisse als Paare [Heim, Gast]. Der dritte Satz ist ein Match-Tiebreak (z. B. [10, 8]).',
    'Leere Zeilen weglassen. Was nicht lesbar ist: null. Spielbeginn und -ende als "HH:MM", sonst null.',
    'Antworte nur mit JSON in dieser Form, ohne weiteren Text:',
    '{"einzel":[{"heim":["Name"],"gast":["Name"],"saetze":[[6,1],[6,2]]}],"doppel":[{"heim":["Name","Name"],"gast":["Name","Name"],"saetze":[[6,3],[4,6],[10,8]]}],"beginn":"17:00","ende":null}',
    'Zur Orientierung die Meldelisten (Position: Name) – trage trotzdem nur ein, was auf dem Bogen steht:',
    `Heim:\n${liste(heim)}`,
    `Gast:\n${liste(gast)}`,
  ].join('\n\n');
}

/** erstes JSON-Objekt aus der Antwort (auch in ```json … ```) */
export function kiJson(text: string): KiAntwort {
  const start = text.indexOf('{'), ende = text.lastIndexOf('}');
  if (start < 0 || ende <= start) throw new BusinessError('Die KI hat keinen lesbaren Spielbericht geliefert – bitte die Texterkennung verwenden.');
  try {
    const j = JSON.parse(text.slice(start, ende + 1));
    if (!j || typeof j !== 'object') throw new Error('kein Objekt');
    return j as KiAntwort;
  } catch {
    throw new BusinessError('Die Antwort der KI war kein gültiges JSON – bitte die Texterkennung verwenden.');
  }
}

export async function fotoKi(bild: Buffer, teams: { heim: string; gast: string }, heim: ListenSpieler[], gast: ListenSpieler[], aktuell: SbDaten): Promise<Vorschlag> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new BusinessError('Die KI-Erkennung ist nicht eingerichtet (ANTHROPIC_API_KEY fehlt) – bitte die Texterkennung verwenden.');
  if (bild.length > 5 * 1024 * 1024) throw new BusinessError('Das Foto ist für die KI zu groß (höchstens 5 MB).');
  const art = bildart(bild) === 'png' ? 'image/png' : 'image/jpeg';
  let r: Response;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: process.env.SPIELBERICHT_KI_MODELL?.trim() || KI_MODELL_STANDARD,
        max_tokens: 2000,
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: art, data: bild.toString('base64') } },
            { type: 'text', text: kiAnweisung(teams.heim, teams.gast, heim, gast) },
          ],
        }],
      }),
      signal: AbortSignal.timeout(90_000),
      redirect: 'error',
    });
  } catch {
    throw new BusinessError('Die KI ist nicht erreichbar – bitte später erneut oder mit der Texterkennung versuchen.');
  }
  const j = await r.json().catch(() => null) as { content?: { type: string; text?: string }[]; error?: { message?: string } } | null;
  if (!r.ok) throw new BusinessError(`Die KI hat die Anfrage abgelehnt (${r.status}${j?.error?.message ? `: ${j.error.message}` : ''}).`);
  const text = (j?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
  return vorschlagAusKi(kiJson(text), heim, gast, aktuell, text);
}
