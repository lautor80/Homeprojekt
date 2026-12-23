/**
 * Wo ein Vereinsfoto aus Immich schon verwendet ist (23.12.2026, docs/tco/veroeffentlichen.md): Anzeige in der Fotoauswahl und
 * Schlagwort „Veröffentlicht/<Kanal>“ in Immich. Ob alle Abgebildeten zugestimmt haben, prüft der Pressewart von Hand –
 * eine Gesichtserkennung nutzt das Portal bewusst nicht.
 */
import { tcoSchnittstelle } from '../hinweise.js';
import { IMMICH_NAME, immichLesen, V_IMMICH } from '../immich.js';
import { DB, type Db } from '../verein.js';
import { KANAL_TEXT, type Kanal } from './regeln.js';

const IN_ARBEIT = 'Beitrag in Arbeit';

/** Foto → Kanäle, auf denen es veröffentlicht ist; steht es nur in einem Entwurf: „Beitrag in Arbeit“ */
export async function verwendungen(ids: string[]): Promise<Map<string, string[]>> {
  const m = new Map<string, Set<string>>();
  for (const r of await DB`select i.immich_id, k.kanal from tco.pub_bilder i
                             left join tco.pub_kanaele k on k.beitrag_id = i.beitrag_id and k.status = 'OK' and k.extern_status = 'publish'
                            where i.immich_id = any(${ids}) order by k.kanal`) {
    const s = m.get(r.immich_id as string) ?? new Set<string>();
    s.add(r.kanal ? KANAL_TEXT[r.kanal as Kanal] : IN_ARBEIT);
    m.set(r.immich_id as string, s);
  }
  return new Map([...m].map(([k, s]) => [k, s.size > 1 ? [...s].filter((x) => x !== IN_ARBEIT) : [...s]]));
}
/** Bild ersetzt oder gelöscht: die Kennung gibt es nicht mehr */
export async function bildVergessen(tx: Db, immichId: string): Promise<void> {
  await tx`delete from tco.bild_schlagwort where immich_id = ${immichId}`;
  await tx`update tco.pub_bilder set immich_id = null where immich_id = ${immichId}`;
}

/** Schlagwörter in Immich an den Stand der Beiträge angleichen (Job tco.bilder.verwendung) */
export async function schlagwoerterAbgleichen(): Promise<{ geaendert: number; text: string }> {
  const z = await immichLesen();
  if (!z) return { geaendert: 0, text: 'Immich ist nicht eingerichtet.' };
  const ids = (await DB`select distinct immich_id from tco.pub_bilder where immich_id is not null`).map((r) => r.immich_id as string);
  const soll = new Set([...await verwendungen(ids)].flatMap(([id, l]) => l.filter((k) => k !== IN_ARBEIT).map((k) => `${id}|Veröffentlicht/${k}`)));
  const ist = new Set((await DB`select immich_id, schlagwort from tco.bild_schlagwort`).map((r) => `${r.immich_id}|${r.schlagwort}`));
  const jeWort = (l: string[]) => {
    const m = new Map<string, string[]>();
    for (const x of l) { const [id, wort] = x.split('|'); m.set(wort, [...(m.get(wort) ?? []), id]); }
    return [...m];
  };
  const dazu = jeWort([...soll].filter((x) => !ist.has(x))), weg = jeWort([...ist].filter((x) => !soll.has(x)));
  if (!dazu.length && !weg.length) return { geaendert: 0, text: 'Alle Schlagwörter sind aktuell.' };
  return tcoSchnittstelle(V_IMMICH, IMMICH_NAME, async () => {
    let n = 0;
    for (const [wort, l] of dazu) {
      await z.immich.schlagwortBilder(await z.immich.schlagwort(wort), l, true);
      await DB`insert into tco.bild_schlagwort (immich_id, schlagwort) select x, ${wort} from unnest(${l}::text[]) x on conflict do nothing`;
      n += l.length;
    }
    for (const [wort, l] of weg) {
      await z.immich.schlagwortBilder(await z.immich.schlagwort(wort), l, false);
      await DB`delete from tco.bild_schlagwort where schlagwort = ${wort} and immich_id = any(${l})`;
      n += l.length;
    }
    return { geaendert: n, text: `${n} ${n === 1 ? 'Schlagwort' : 'Schlagwörter'} in Immich aktualisiert.` };
  });
}
