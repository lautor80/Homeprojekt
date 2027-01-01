// Aushang „Club-Tour in der Halle“ (A4, 300 dpi) als fertiges Bild OHNE QR-Code zeichnen:
//   node scripts/club-tour-aushang/aushang.cjs   → web/public/tennis/aushang/club-tour-halle.webp (Vorschau) und modules/tco/server/assets/aushang-club-tour.jpg (PDF)
// Von Hand, nicht in der CI; braucht Playwright mit Chromium und die Schriften Inter und Inter Display.
// Den gültigen QR-Code legt das Portal auf die weiße Karte: in der Vorschau modules/tco/web/tennis/tour/HalleAushang.tsx, im PDF modules/tco/server/tour/halle.ts.
// Platz des QR-Codes dort wie hier: links 20 mm, oben 98 mm, Breite 68 mm.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const R = path.join(__dirname, '../..');
const b64 = (p) => `data:image/png;base64,${fs.readFileSync(path.join(R, p)).toString('base64')}`;
const B = 'modules/tco/anwenderhandbuch/bilder/club-tour-';
const I = { stadion: b64(`${B}zuschauen.png`), figur: b64(`${B}anprobe.png`), rang: b64(`${B}rangliste.png`), turnier: b64(`${B}turnier.png`), weiss: b64('modules/tco/server/assets/logo_weiss.png') };
const schritte = [['Scannen', 'Kamera vom Handy auf den Code halten.'], ['Bestätigen', 'Im Portal anmelden und „Ich habe hier gespielt“ antippen.'], ['Punkt kassieren', 'Dein Tour-Spieler bekommt 1 Trainingspunkt.']];
const karten = [['figur', 'Dein Spieler', 'Aussehen, Spielstil und Stärken legst du fest.'], ['turnier', 'Jede Woche ein Turnier', 'Das Portal rechnet die Spiele. Du schaust live zu.'], ['rang', 'Eine Rangliste', 'Wer steht im Verein ganz oben?']];
const css = `*{box-sizing:border-box;margin:0;padding:0}body{width:210mm;height:297mm;font:11pt/1.35 Inter,sans-serif;position:relative;overflow:hidden}
h1,h2,h3{font-family:'Inter Display',Inter,sans-serif;font-weight:800;letter-spacing:-.02em}
.qr img{display:block;width:100%;margin-bottom:2.5mm}.qr{background:#fff;position:absolute;text-align:center;color:#14100a}
.sch{display:grid;gap:6mm}.sch div{display:grid;align-content:start;grid-template-columns:13mm 1fr;column-gap:4mm;align-items:center}.sch i{font:800 20pt 'Inter Display';width:13mm;height:13mm;border-radius:50%;display:grid;place-items:center;background:#E2701F;color:#fff;font-style:normal;grid-row:span 2}.sch h3{font-size:19pt;line-height:1.1}.sch p{font-size:11.5pt}
.ka{display:grid;grid-template-columns:repeat(3,1fr);gap:5mm;position:absolute;left:14mm;right:14mm}.ka h3{font-size:13.5pt;letter-spacing:-.01em;margin-bottom:.5mm}.ka p{font-size:10pt}.ka .b{height:29mm;border-radius:3mm;background-repeat:no-repeat;margin-bottom:2.5mm;background-color:#0d1b3d}
.b.figur{background-image:url(${I.figur});background-size:62%;background-position:50% 17%}.b.turnier{background-image:url(${I.turnier});background-size:185%;background-position:2% 23%}.b.rang{background-image:url(${I.rang});background-size:190%;background-position:3% 30%}
.fu{position:absolute;left:0;right:0;bottom:0;padding:4.5mm 14mm;display:flex;justify-content:space-between;align-items:center;gap:8mm;font-size:10pt}.fu b{font:800 14pt 'Inter Display';white-space:nowrap}body{background:#F6F4F2;color:#1f1f1f}
.o{position:absolute;inset:0 0 auto;height:128mm;background:#E2701F;overflow:hidden}.o::after{content:'';position:absolute;right:-40mm;top:-45mm;width:130mm;height:130mm;border-radius:50%;border:1.2mm solid rgba(255,255,255,.25)}
.lo{position:absolute;left:14mm;top:11mm;height:20mm}.ki{position:absolute;right:14mm;top:17mm;font:800 15pt 'Inter Display';color:#fff}
h1{position:absolute;left:14mm;top:38mm;font-size:54pt;line-height:.98;color:#fff}h1 b{display:block;color:#1f1f1f}
.st{position:absolute;left:84mm;right:-6mm;top:84mm;height:78mm;border-radius:5mm;background:url(${I.stadion}) 60% 100%/auto 90mm;transform:rotate(2.5deg);border:1.6mm solid #fff;box-shadow:0 4mm 12mm rgba(60,30,5,.35)}
.qr{left:14mm;top:92mm;width:80mm;padding:6mm 6mm 4mm;border-radius:6mm;box-shadow:0 4mm 14mm rgba(60,30,5,.35)}.qr b{font:800 16pt 'Inter Display';color:#B4500C}
.sch{position:absolute;left:14mm;right:14mm;top:193mm;grid-template-columns:repeat(3,1fr);gap:5mm}.sch div{column-gap:3mm;align-items:start}.sch h3{font-size:14pt;padding-top:1mm}.sch p{font-size:10pt;color:#4a4440}
.ka{top:224mm}.ka p{color:#4a4440}.fu{background:#1f1f1f;color:#fff}.fu b{color:#FFB27A}
.qr .leer{height:68mm;margin-bottom:2.5mm}`;
const html = `<!doctype html><html lang="de"><meta charset="utf-8"><style>${css}</style>
<div class="o"></div><img class="lo" src="${I.weiss}"><div class="ki">CLUB-TOUR</div><h1>Gerade gespielt?<b>Hol dir deinen Punkt!</b></h1><div class="st"></div>
<div class="qr"><div class="leer"></div><b>Jetzt scannen</b></div>
<div class="sch">${schritte.map(([t, x], i) => `<div><i>${i + 1}</i><h3>${t}</h3><p>${x}</p></div>`).join('')}</div>
<div class="ka">${karten.map(([k, t, x]) => `<div><div class="b ${k}"></div><h3>${t}</h3><p>${x}</p></div>`).join('')}</div>
<div class="fu"><b>Mein Bereich → Club-Tour</b><span>Zählt beim Abo, in der Einzelstunde, im Jugendtraining und im Mannschaftstraining. Einmal am Tag, höchstens 3 Punkte pro Woche.</span></div></html>`;

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 3.125 });
  await p.setContent(html, { waitUntil: 'load' });
  const png = (await p.screenshot()).toString('base64');
  // WebP und JPEG schreibt der Browser selbst – so braucht das Repo kein Bildpaket
  const bild = (art, guete) => p.evaluate(async ([d, art, guete]) => {
    const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode();
    const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; c.getContext('2d').drawImage(i, 0, 0);
    return c.toDataURL(art, guete).split(',')[1];
  }, [png, art, guete]);
  for (const [datei, art, guete] of [['web/public/tennis/aushang/club-tour-halle.webp', 'image/webp', 0.9], ['modules/tco/server/assets/aushang-club-tour.jpg', 'image/jpeg', 0.88]]) {
    const ziel = path.join(R, datei);
    fs.mkdirSync(path.dirname(ziel), { recursive: true });
    fs.writeFileSync(ziel, Buffer.from(await bild(art, guete), 'base64'));
    console.log(ziel, Math.round(fs.statSync(ziel).size / 1024), 'KB');
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
