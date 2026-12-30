/**
 * Anfragen an die Anthropic-API (Claude) – eine Stelle für alle Fachbereiche: Spielberichtsbogen (sport/bogen-lesen.ts) und
 * Zettel in der manuellen Buchung (fi/zettel.ts). Ohne `ANTHROPIC_API_KEY` ist die KI aus; die Oberfläche fragt `kiVerfuegbar`.
 * Fehler kommen als verständliche Meldung (BusinessError) zurück, `ausweg` nennt, wie es ohne KI weitergeht.
 */
import { BusinessError } from '../../../server/src/errors.js';

export const kiVerfuegbar = () => !!process.env.ANTHROPIC_API_KEY?.trim();

export type KiInhalt = { type: 'text'; text: string } | { type: 'image' | 'document'; source: { type: 'base64'; media_type: string; data: string } };

export async function kiFragen({ modell, maxTokens, inhalt, schema, ausweg, timeoutMs = 90_000, effort = 'medium' }: {
  modell: string; maxTokens: number; inhalt: KiInhalt[];
  /** JSON-Schema der Antwort: die API liefert dann genau diese Form */
  schema?: Record<string, unknown>;
  ausweg: string; timeoutMs?: number;
  /** Gründlichkeit, nur mit Schema; eine Temperatur nehmen die aktuellen Modelle nicht mehr an */
  effort?: 'low' | 'medium' | 'high';
}): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new BusinessError(`Die KI-Erkennung ist nicht eingerichtet (ANTHROPIC_API_KEY fehlt) – bitte ${ausweg}.`);
  let r: Response;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: modell, max_tokens: maxTokens, messages: [{ role: 'user', content: inhalt }],
        ...(schema ? { output_config: { effort, format: { type: 'json_schema', schema } } } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
  } catch {
    throw new BusinessError(`Die KI ist nicht erreichbar – bitte später erneut versuchen oder ${ausweg}.`);
  }
  const j = await r.json().catch(() => null) as { content?: { type: string; text?: string }[]; stop_reason?: string; error?: { message?: string } } | null;
  if (!r.ok) throw new BusinessError(`Die KI hat die Anfrage abgelehnt (${r.status}${j?.error?.message ? `: ${j.error.message}` : ''}).`);
  if (j?.stop_reason === 'refusal') throw new BusinessError(`Die KI hat dieses Dokument nicht bearbeitet – bitte ${ausweg}.`);
  if (schema && j?.stop_reason === 'max_tokens') throw new BusinessError(`Das Dokument ist für einen Durchgang zu umfangreich – bitte weniger Seiten auf einmal lesen oder ${ausweg}.`);
  if (j?.stop_reason === 'schema_enforcement_failed') throw new BusinessError(`Die KI hat keine brauchbare Antwort geliefert – bitte noch einmal versuchen oder ${ausweg}.`);
  return (j?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
}
