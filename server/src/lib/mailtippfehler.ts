import { BusinessError } from '../errors.js';

/**
 * Offensichtliche Tippfehler in E-Mail-Adressen erkennen (E-Mail-Protokoll 2026-12: Rückläufer an „icloud.con“, „gogglemail.com“,
 * „gmail.de“ …). Bewusst nur eine feste Liste sicher falscher Schreibweisen großer Anbieter und Endungen, die es nicht gibt –
 * eine ungewöhnliche, aber echte Adresse wird nie abgelehnt.
 */

/** falsch geschriebene Domain → richtige */
const DOMAINS: Record<string, string> = {
  // Gmail / Googlemail (gmail.de gibt es als Postfach nicht)
  'gmail.de': 'gmail.com', 'gmial.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmaill.com': 'gmail.com',
  'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com', 'gmail.co': 'gmail.com',
  'gogglemail.com': 'googlemail.com', 'googelmail.com': 'googlemail.com', 'googlemai.com': 'googlemail.com', 'googlemal.com': 'googlemail.com',
  'goglemail.com': 'googlemail.com',
  // GMX, Web.de, T-Online
  'gmx.ed': 'gmx.de', 'gmx.d': 'gmx.de', 'gmx.dw': 'gmx.de', 'gmx.e': 'gmx.de', 'gxm.de': 'gmx.de', 'gmc.de': 'gmx.de', 'gmy.de': 'gmx.de',
  'web.ed': 'web.de', 'wed.de': 'web.de', 'web.d': 'web.de', 'wbe.de': 'web.de',
  't-onlin.de': 't-online.de', 't-onine.de': 't-online.de', 't-onlie.de': 't-online.de', 't-onlne.de': 't-online.de', 't-online.e': 't-online.de',
  // Microsoft, Apple, Yahoo
  'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotamil.com': 'hotmail.com', 'hotmal.com': 'hotmail.com',
  'hotmial.de': 'hotmail.de', 'hotmai.de': 'hotmail.de', 'hotmal.de': 'hotmail.de',
  'outlok.com': 'outlook.com', 'outllok.com': 'outlook.com', 'outloo.com': 'outlook.com', 'outlok.de': 'outlook.de', 'outllok.de': 'outlook.de',
  'icoud.com': 'icloud.com', 'iclod.com': 'icloud.com', 'icluod.com': 'icloud.com', 'icloud.de': 'icloud.com',
  'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yaho.de': 'yahoo.de',
};

/** Endungen, die es nicht gibt, mit der gemeinten (.co, .cm und .om gibt es – die stehen nur oben bei bekannten Anbietern) */
const ENDUNGEN: Record<string, string> = {
  con: 'com', cmo: 'com', ocm: 'com', comm: 'com', cpm: 'com', coom: 'com', xom: 'com', vom: 'com',
  dee: 'de', ed: 'de', dd: 'de',
};

/** gemeinte Adresse, wenn die Domain ein sicherer Tippfehler ist; sonst null */
export function mailTippfehler(adresse: string | null | undefined): string | null {
  const a = (adresse ?? '').trim();
  const at = a.lastIndexOf('@');
  if (at < 1) return null;
  const lokal = a.slice(0, at);
  let domain = a.slice(at + 1).toLowerCase().replace(/\.+$/, '');
  const teile = domain.split('.');
  const endung = teile[teile.length - 1];
  if (teile.length > 1 && ENDUNGEN[endung]) domain = [...teile.slice(0, -1), ENDUNGEN[endung]].join('.');
  domain = DOMAINS[domain] ?? domain;
  const neu = `${lokal}@${domain}`;
  return neu.toLowerCase() === a.toLowerCase() ? null : neu;
}

/** wirft mit Vorschlag, wenn eine (oder eine von mehreren, Komma/Semikolon) Adresse(n) einen sicheren Tippfehler enthält */
export function mailTippfehlerPruefen(adressen: string | null | undefined, wer = ''): void {
  for (const x of (adressen ?? '').split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
    const richtig = mailTippfehler(x);
    if (richtig) throw new BusinessError(`${wer}Die E-Mail-Adresse „${x}“ enthält vermutlich einen Tippfehler – gemeint ist wohl „${richtig}“. Bitte korrigieren.`);
  }
}
