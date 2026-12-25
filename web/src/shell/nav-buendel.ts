import type { NavEntry } from '../platform';

/** Apps desselben Bündels (`buendel`) zu einem Eintrag zusammenfassen – an der Stelle der ersten, geöffnet wird die erste */
export function navBuendeln(nav: NavEntry[]): NavEntry[] {
  return nav.flatMap((e, i) => {
    if (e.children) return [{ ...e, children: navBuendeln(e.children) }];
    if (!e.buendel) return [e];
    const seiten = nav.filter((x) => x.buendel === e.buendel);
    if (nav.findIndex((x) => x.buendel === e.buendel) !== i) return [];
    return [seiten.length > 1 ? { ...e, text: e.buendel, seiten } : e];
  });
}

/** Bündel der geöffneten Seite für die Reiter darüber (aus dem gebündelten Menü, also in der persönlichen Anordnung); null, wenn die Seite dort allein steht oder eine Unterseite ist */
export function buendelZuPfad(nav: NavEntry[], pfad: string): NavEntry | null {
  for (const e of nav) {
    if (e.seiten?.some((s) => s.path === pfad)) return e;
    const tiefer = e.children && buendelZuPfad(e.children, pfad);
    if (tiefer) return tiefer;
  }
  return null;
}
