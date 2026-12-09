/**
 * Glückwunsch-E-Mail zu Geburtstag und Vereinsjubiläum (Mitglieder → Geburtstage und Jubiläen → Gratulieren) – ohne
 * Server-Importe, damit die Oberfläche dieselbe Vorschau zeigt, die verschickt wird.
 *
 * Aufbau der HTML-E-Mail (Tabellenlayout, Inline-Stile – so stellen auch Outlook und Webmailer sie dar):
 *  - Kopf im Layout der Vereinsdrucke: orangefarbenes Band mit dem weißen Vereinslogo, rechts groß Alter bzw. Mitgliedsjahre
 *  - darunter wahlweise ein Motivbild (Sandplatz, Konfetti, Am Netz) oder keines
 *  - der Text des Absenders (Absätze, erste Zeile als Anrede hervorgehoben), Fußband mit Vereinsname und Portal
 * Logo und Motive liegen öffentlich im Portal (/api/m/tco/jubilaeen/bild/<name>.png) – ohne persönliche Daten.
 *
 * Standardtexte je Anlass (Kinder und Jugend, 18., 19–29, 30–59, ab 60, runder Geburtstag bis 69 bzw. ab 70, Vereinsjubiläum) stehen im Verzeichnis der
 * E-Mail-Texte (mailtexte.ts) und sind dort änderbar.
 */

export type GrussArt = 'GEBURTSTAG' | 'JUBILAEUM';
export const MOTIVE = [
  { id: 'sandplatz', text: 'Sandplatz' },
  { id: 'konfetti', text: 'Konfetti' },
  { id: 'netz', text: 'Am Netz' },
  { id: '', text: 'ohne Bild' },
] as const;
export type Motiv = typeof MOTIVE[number]['id'];
export const motivGueltig = (m: string): m is Motiv => MOTIVE.some((x) => x.id === m);

/** Bildpfad relativ zur Portal-Adresse */
export const BILD_PFAD = '/api/m/tco/jubilaeen/bild';
export const bildUrl = (basis: string, name: string) => `${basis.replace(/\/+$/, '')}${BILD_PFAD}/${name}.png`;

// ---------------------------------------------------------------- Vorlagen

export type VorlageArt = 'jugend' | 'volljaehrig' | 'jung' | 'geburtstag' | 'senioren' | 'rund' | 'rund70' | 'jubilaeum';
export const VORLAGE_SCHLUESSEL: Record<VorlageArt, string> = {
  jugend: 'gruss.geburtstag.jugend', volljaehrig: 'gruss.geburtstag.18', jung: 'gruss.geburtstag.jung',
  geburtstag: 'gruss.geburtstag', senioren: 'gruss.geburtstag.60', rund: 'gruss.geburtstag.rund', rund70: 'gruss.geburtstag.rund70',
  jubilaeum: 'gruss.jubilaeum',
};

/**
 * welche Vorlage passt: Jubiläum; unter 18 Jugend; genau 18; runder Geburtstag (Stufe) bis 69 bzw. ab 70;
 * sonst nach Alter 19–29 (junge Erwachsene), 30–59 (Erwachsene), ab 60
 */
export function vorlageArt(art: GrussArt, zahl: number, rund: boolean): VorlageArt {
  if (art === 'JUBILAEUM') return 'jubilaeum';
  if (zahl < 18) return 'jugend';
  if (zahl === 18) return 'volljaehrig';
  if (rund) return zahl >= 70 ? 'rund70' : 'rund';
  if (zahl < 30) return 'jung';
  return zahl < 60 ? 'geburtstag' : 'senioren';
}

export const GRUSS_PLATZHALTER: Record<string, string> = {
  Anrede: '„Lieber Paul“, „Liebe Anna“ bzw. „Hallo Kim“ (nach dem Geschlecht im Mitgliederstamm)',
  Vorname: 'Vorname des Mitglieds',
  Alter: 'Alter am Geburtstag (bei Jubiläen leer)',
  Jahre: 'Mitgliedsjahre am Tag des Anlasses',
  Eintrittsjahr: 'Jahr des Vereinseintritts',
  Seit: 'Satz zur Mitgliedschaft, z. B. „Seit 1998 gehörst du zur TCO-Familie – das sind schon 28 Jahre …“ (passend zur Dauer)',
  Absender: 'Name des Benutzers, der die E-Mail sendet',
};

const GRUSS = (v: string) => `Herzliche Grüße\n{Absender}\nfür den Vorstand und alle Mitglieder – ${v}`;

export const GRUSS_VORLAGEN: Record<VorlageArt, { name: string; standard: (verein: string) => { betreff: string; text: string } }> = {
  jugend: {
    name: 'Glückwunsch zum Geburtstag – Kinder und Jugendliche (bis 17)',
    standard: (v) => ({
      betreff: 'Happy Birthday, {Vorname}!',
      text: '{Anrede},\n\nhappy birthday! Der ganze TCO gratuliert dir ganz herzlich zu deinem {Alter}. Geburtstag!\n\n'
        + 'Wir freuen uns jedes Mal, wenn du auf der Anlage bist – im Training, bei den Mannschaftsspielen und bei allem, '
        + 'was im TCO sonst los ist. Es macht richtig Spaß zu sehen, mit wie viel Einsatz und Freude du dabei bist und wie viel du schon draufhast.\n\n'
        + 'Für dein neues Lebensjahr wünschen wir dir jede Menge Spaß, spannende Matches, viele Asse und noch ganz viele schöne gemeinsame Stunden '
        + 'mit deinen Freunden im TCO. Feier schön – wir sehen uns auf dem Platz!\n\n'
        + `Sportliche Grüße\n{Absender}\nund dein ganzer TCO – ${v}`,
    }),
  },
  volljaehrig: {
    name: 'Glückwunsch zum 18. Geburtstag',
    standard: (v) => ({
      betreff: 'Herzlichen Glückwunsch zum 18., {Vorname}!',
      text: '{Anrede},\n\nendlich 18! Dazu gratuliert dir der ganze TC Oberthal von Herzen.\n\n'
        + '{Seit} Wir haben viele schöne Stunden mit dir im TCO erlebt – im Jugendtraining, bei Mannschaftsspielen und Turnieren, '
        + 'auf Vereinsfesten und an so manchem langen Sommerabend auf der Anlage. Es ist toll zu sehen, wie du in unserem Verein groß geworden bist.\n\n'
        + 'Jetzt beginnt ein neuer Abschnitt – mit Führerschein, neuen Plänen und vielleicht bald auch bei den Aktiven. Wir wünschen dir für alles, '
        + 'was kommt, viel Glück, Gesundheit und Erfolg, und dass du dem TCO noch lange treu bleibst. Lass dich heute richtig feiern!\n\n'
        + GRUSS(v),
    }),
  },
  jung: {
    name: 'Glückwunsch zum Geburtstag – junge Erwachsene (19 bis 29)',
    standard: (v) => ({
      betreff: 'Happy Birthday, {Vorname}!',
      text: '{Anrede},\n\nalles Gute zum {Alter}. Geburtstag – der TCO gratuliert dir herzlich!\n\n'
        + '{Seit} Schön, dass du dabei bist – ob auf dem Platz, beim Feiern im Clubhaus oder einfach mal auf ein Getränk auf der Terrasse.\n\n'
        + 'Für dein neues Lebensjahr wünschen wir dir viel Glück, Gesundheit und Erfolg bei allem, was du dir vorgenommen hast. '
        + 'Feier schön – wir freuen uns auf viele weitere gemeinsame Stunden mit dir im TCO.\n\n'
        + GRUSS(v),
    }),
  },
  geburtstag: {
    name: 'Glückwunsch zum Geburtstag – Erwachsene (30 bis 59)',
    standard: (v) => ({
      betreff: 'Alles Gute zum Geburtstag, {Vorname}!',
      text: '{Anrede},\n\nherzlichen Glückwunsch zum {Alter}. Geburtstag! Der TC Oberthal wünscht dir alles Gute.\n\n'
        + '{Seit} Schön, dass du zu unserem Verein gehörst – ob du regelmäßig spielst, ab und zu vorbeischaust oder uns einfach als Mitglied die Treue hältst.\n\n'
        + 'Für das neue Lebensjahr wünschen wir dir Gesundheit, Glück und Zufriedenheit. '
        + 'Wir freuen uns auf weitere gemeinsame Stunden mit dir im TCO – auf dem Platz oder daneben.\n\n'
        + GRUSS(v),
    }),
  },
  senioren: {
    name: 'Glückwunsch zum Geburtstag – ab 60',
    standard: (v) => ({
      betreff: 'Herzlichen Glückwunsch zum Geburtstag, {Vorname}!',
      text: '{Anrede},\n\nzu deinem {Alter}. Geburtstag gratuliert dir der TC Oberthal ganz herzlich.\n\n'
        + '{Seit} Schön, dass du zu unserem Verein gehörst – danke für deine Treue.\n\n'
        + 'Für das neue Lebensjahr wünschen wir dir vor allem Gesundheit, Zufriedenheit und viele schöne Momente mit Familie und Freunden. '
        + 'Schau gern auf der Anlage vorbei – wir freuen uns immer auf gemeinsame Stunden mit dir im TCO.\n\n'
        + GRUSS(v),
    }),
  },
  rund: {
    name: 'Glückwunsch zum runden Geburtstag (bis 69)',
    standard: (v) => ({
      betreff: 'Herzlichen Glückwunsch zum {Alter}. Geburtstag, {Vorname}!',
      text: '{Anrede},\n\n{Alter} – herzlichen Glückwunsch zu diesem runden Geburtstag! Der ganze TC Oberthal gratuliert dir von Herzen.\n\n'
        + '{Seit} Schön, dass du zu unserem Verein gehörst – ob auf dem Platz, beim Vereinsfest oder bei einem Gespräch auf der Terrasse.\n\n'
        + 'Für die kommenden Jahre wünschen wir dir Gesundheit, Glück und Zufriedenheit und noch viele gemeinsame Stunden mit uns im TCO. '
        + 'Lass dich heute schön feiern!\n\n'
        + GRUSS(v),
    }),
  },
  rund70: {
    name: 'Glückwunsch zum runden Geburtstag – ab 70',
    standard: (v) => ({
      betreff: 'Herzlichen Glückwunsch zum {Alter}. Geburtstag, {Vorname}!',
      text: '{Anrede},\n\nzu deinem {Alter}. Geburtstag gratulieren wir dir im Namen des ganzen TC Oberthal ganz herzlich.\n\n'
        + '{Seit} Wir danken dir für deine Treue zu unserem Verein und freuen uns über jede Begegnung mit dir – '
        + 'ob auf der Anlage, beim Vereinsfest oder bei der Generalversammlung.\n\n'
        + 'Für das neue Lebensjahr wünschen wir dir vor allem Gesundheit, Zufriedenheit und viele schöne Stunden im Kreis deiner Familie '
        + 'und Freunde – und natürlich auch im TCO.\n\n'
        + GRUSS(v),
    }),
  },
  jubilaeum: {
    name: 'Glückwunsch zum Vereinsjubiläum',
    standard: (v) => ({
      betreff: '{Jahre} Jahre TCO – danke, {Vorname}!',
      text: '{Anrede},\n\n{Jahre} Jahre bist du jetzt Mitglied im TC Oberthal – dazu gratulieren wir dir herzlich, und vor allem sagen wir: Danke!\n\n'
        + 'Seit {Eintrittsjahr} gehörst du zur TCO-Familie. Ob auf dem Platz, bei Vereinsfesten, beim Arbeitseinsatz oder einfach als treues Mitglied – '
        + 'Mitglieder wie du halten den TCO zusammen.\n\n'
        + 'Wir freuen uns auf viele weitere Jahre und gemeinsame Stunden mit dir.\n\n'
        + GRUSS(v),
    }),
  },
};

// ---------------------------------------------------------------- Werte

/** „Lieber Paul“, „Liebe Anna“, sonst „Hallo Kim“ – aus Geschlecht bzw. Anrede im Mitgliederstamm */
export function anredeText(vorname: string, geschlecht = '', anrede = ''): string {
  // Geschlecht wie im Mitgliederstamm (SAP: 1 = männlich, 2 = weiblich; auch M/W/F), sonst die Anrede „Herr“/„Frau“
  const g = geschlecht.trim().toUpperCase();
  const a = anrede.trim().toLowerCase();
  const name = vorname.trim();
  if (['W', 'F', '2'].includes(g) || /^weiblich|^female/i.test(g) || (!g && /^frau\b/.test(a))) return `Liebe ${name}`.trim();
  if (['M', '1'].includes(g) || /^männlich|^maennlich|^male/i.test(g) || (!g && /^herr\b/.test(a))) return `Lieber ${name}`.trim();
  return `Hallo ${name}`.trim();
}

/** Satz zur Mitgliedschaft am Tag des Anlasses – leer ohne Eintritt */
export function seitSatz(eintrittsjahr: number | null, jahr: number): string {
  if (!eintrittsjahr) return '';
  const jahre = jahr - eintrittsjahr;
  // nüchtern – das „Schön, dass du dabei bist“ steht in den Vorlagen
  if (jahre <= 0) return 'Seit diesem Jahr bist du Mitglied im TCO.';
  if (jahre < 5) return `Seit ${eintrittsjahr} bist du Mitglied im TCO.`;
  return `Seit ${eintrittsjahr} gehörst du zur TCO-Familie – das sind schon ${jahre} Jahre.`;
}

/** Platzhalter {Name} ersetzen (unbekannte bleiben stehen), überzählige Leerzeilen weg */
export function einsetzen(vorlage: string, werte: Record<string, string>): string {
  return vorlage.replace(/\{([A-Za-z]+)\}/g, (ganz, k: string) => (k in werte ? werte[k] : ganz)).replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------------------------------------------------------------- HTML

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Links im Text klickbar, sonst nur Text */
const verlinken = (s: string) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#B9561A">${u}</a>`);

export interface Karte {
  art: GrussArt;
  zahl: number;
  text: string;
  motiv: string;
  verein: string;
  /** Adresse, unter der Logo und Motive liegen (Portal-Adresse); null = ohne Bilder */
  bilder: string | null;
  /** Portal-Adresse für das Fußband (leer = ohne) */
  portal?: string;
}

export const ORANGE = '#E2701F';

export function grussHtml(k: Karte): string {
  const titel = k.art === 'GEBURTSTAG' ? 'ALLES GUTE ZUM GEBURTSTAG' : 'JAHRE IM VEREIN – DANKE!';
  const absaetze = k.text.replace(/\r/g, '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  const [erster, ...rest] = absaetze;
  const kopfzeile = erster && !erster.includes('\n') && erster.length <= 60 && erster.endsWith(',');
  const p = (x: string, letzt: boolean) => `<p style="margin:0 0 ${letzt ? 0 : 16}px;font-size:15px;line-height:1.6;color:#1d2d3e">${verlinken(x).replace(/\n/g, '<br>')}</p>`;
  const koerper = [
    kopfzeile ? `<p style="margin:0 0 16px;font-size:22px;line-height:1.3;font-weight:bold;color:#1d2d3e">${esc(erster)}</p>` : '',
    ...(kopfzeile ? rest : absaetze).map((x, i, l) => p(x, i === l.length - 1)),
  ].join('\n');
  const logo = k.bilder
    ? `<img src="${esc(bildUrl(k.bilder, 'logo'))}" width="150" alt="${esc(k.verein)}" style="display:block;width:150px;height:auto;border:0">`
    : `<span style="font-size:20px;font-weight:bold;color:#ffffff">${esc(k.verein)}</span>`;
  const motiv = k.bilder && k.motiv && motivGueltig(k.motiv)
    ? `<tr><td style="padding:0;line-height:0"><img src="${esc(bildUrl(k.bilder, k.motiv))}" width="600" alt="" style="display:block;width:100%;max-width:600px;height:auto;border:0"></td></tr>`
    : '';
  const host = (k.portal ?? '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titel)}</title></head>
<body style="margin:0;padding:0;background:#eef0f2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef0f2"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:6px;overflow:hidden;font-family:Arial,Helvetica,sans-serif">
<tr><td style="background:${ORANGE};padding:22px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td valign="middle" style="width:160px">${logo}</td>
<td valign="middle" align="right" style="color:#ffffff;font-family:Arial,Helvetica,sans-serif">
<div style="font-size:72px;line-height:72px;font-weight:bold">${k.zahl}</div>
<div style="font-size:13px;letter-spacing:2px;font-weight:bold;padding-top:8px">${esc(titel)}</div>
</td></tr></table>
</td></tr>
${motiv}
<tr><td style="padding:28px 36px 32px">
${koerper}
</td></tr>
<tr><td style="background:${ORANGE};padding:14px 36px;color:#ffffff;font-size:12px;font-family:Arial,Helvetica,sans-serif">
<b>${esc(k.verein)}</b>${host ? ` · <a href="${esc(k.portal!.replace(/\/+$/, ''))}" style="color:#ffffff">${esc(host)}</a>` : ''}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
