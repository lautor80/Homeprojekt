// Systemlandschaft als Architekturbild (Portal, eigene Dienste, externe Dienste).
// Das Bild wird von Hand gepflegt: Kästen und Pfeile stehen unten mit festen Koordinaten.
// Aufruf: node scripts/systemlandschaft.mjs          -> docs/architektur/systemlandschaft.html
//         node scripts/systemlandschaft.mjs --bild   -> zusätzlich systemlandschaft.png (braucht Playwright)
// Wann anpassen: neue Anbindung, neuer Dienst im Docker-Stack, neuer Fachbereich oder Wegfall eines Systems.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const WURZEL=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const ORDNER=path.join(WURZEL,'docs','architektur');
const B=[];const A=[];const P=[];
const box=(x,y,w,h,cls,html,st='')=>B.push(`<div class="b ${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${st}">${html}</div>`);
const chip=(x,y,w,h,t,sub,cls='chip')=>box(x,y,w,h,cls,`<div><b>${t}</b>${sub?`<i>${sub}</i>`:''}</div>`);
const badge='<span class="tco">TCO</span>';
const col={g:'#4a5560',gr:'#3f8f3f',m:'#c026d3',t:'#2a9d8f'};
const line=(pts,c,o={})=>A.push(`<polyline points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="${col[c]}" stroke-width="1.8" ${o.dash?'stroke-dasharray="6 4"':''} ${o.start?`marker-start="url(#s${c})"`:''} ${o.noend?'':`marker-end="url(#e${c})"`}/>`);
const pill=(x,y,t,c)=>P.push(`<div class="pill" style="left:${x}px;top:${y}px;border-color:${col[c]};color:${col[c]}">${t}</div>`);

// Benutzer + Clients
box(40,235,110,110,'plain',`<svg width="54" height="54" viewBox="0 0 54 54"><circle cx="27" cy="27" r="24" fill="none" stroke="#111" stroke-width="4"/><circle cx="27" cy="21" r="8" fill="none" stroke="#111" stroke-width="4"/><path d="M11 43c4-9 28-9 32 0" fill="none" stroke="#111" stroke-width="4"/></svg><div class="s"><b>Mitglied · Vorstand</b><br>Trainer · Gast</div>`);
box(15,375,180,122,'client',`<svg width="56" height="40" viewBox="0 0 56 40"><rect x="3" y="3" width="36" height="24" rx="3" fill="none" stroke="#111" stroke-width="4"/><path d="M14 36h16M22 27v9" stroke="#111" stroke-width="4"/><rect x="38" y="12" width="15" height="25" rx="3" fill="#fff" stroke="#111" stroke-width="4"/></svg><div class="s">Handy · Tablet · PC</div><div class="big">Browser / Portal-App</div><div class="s"><i>auch öffentliche Seiten ohne Anmeldung</i></div>`);

// Plattform
box(240,110,890,680,'plat',`<h2>${badge} Portalbasis <small>Heimserver · Docker-Stack (Portainer)</small></h2>`);
box(262,150,498,100,'band',`<h3>${badge} Steuerung &amp; Überblick</h3>`);
chip(278,192,150,46,'Vereinsübersicht','Cockpits, Kennzahlen');
chip(436,192,150,46,'Auswertungen','Designer, Präsentationen');
chip(594,192,152,46,'Vereinshandbuch','Prozesse, Notfallplan');
box(262,280,408,280,'work',`<h3>${badge} Vorstandsarbeit</h3>`);
box(278,322,185,222,'inner',`<h4>Vorstandssitzungen</h4>`);
chip(290,356,161,34,'Tagesordnung','', 'chip pur');
chip(290,398,161,34,'Protokoll &amp; Beschlüsse','', 'chip pur');
chip(290,440,161,34,'Umlaufbeschluss','', 'chip pur');
B.push(`<div class="note" style="left:290px;top:484px;width:161px">Themen, Ressorts, Vertretung</div>`);
box(475,322,180,92,'inner',`<h4>Aufgaben &amp; Projekte</h4><div class="it">Aufgabe = Vorgang<br>Projekte, Förderanträge</div>`);
chip(475,430,84,34,'Checklisten','', 'chip pur');
chip(571,430,84,34,'Kapazität','', 'chip pur');
B.push(`<div class="note" style="left:475px;top:480px;width:180px">Meine Aufgaben für Helfer</div>`);
box(690,280,70,280,'band vert',`<div><b>Bausteine</b> <i>Anlagen mit Drag &amp; Drop, Scannen,<br>Varianten, Druck (PDF), Push</i></div>`);
chip(262,590,170,90,'Jobs &amp; Zeitpläne','Sammelversand, Mahnlauf, nuLiga-Import, Sicherung','chip big');
chip(520,590,240,90,'Schnittstellen · Anbindungen','Administration → Schnittstellen: Webhooks, REST, WebDAV, Dateien','chip big');

// Heimserver-Dienste
box(800,150,310,550,'acct',`<h3>Eigene Dienste</h3><div class="it" style="text-align:left;margin:-4px 0 0 10px">im selben Docker-Stack</div>`);
box(820,205,270,105,'band',`<h4>Dokumente &amp; Bilder</h4>`);
chip(832,240,120,58,'Paperless-ngx','Archiv, Volltext');
chip(958,240,120,58,'Immich','Fotos, Folienbilder');
box(820,335,270,145,'n8n',`<h4>n8n Workflows</h4>`);
chip(835,368,240,30,'Maileingang · Mailversand','', 'chip w');
chip(835,404,240,30,'Paperless-Qualifizierung','', 'chip w');
chip(835,440,240,30,'Schulferien · Rückmeldungen','', 'chip w');
box(820,505,270,82,'band',`<h4>Sicherung</h4>`);
chip(832,538,120,38,'Kopia','Delta-Sicherung');
chip(958,538,120,38,'DB-Backup','täglich');
chip(820,612,270,70,'Laufzeit','PostgreSQL 16 · Gotenberg (PDF) · Caddy (HTTPS)','chip big');

// Fachbereiche
box(240,840,720,280,'band',`<h2>${badge} Fachbereiche <small>Modul tco · Apps für Mitglieder und Vorstand</small></h2>`);
const F=[['Mitglieder','Stammdaten, Beiträge, Rundschreiben, Umfragen'],['Sport &amp; Jugend','Turniere, Spielberichte, Training'],['Tennishalle &amp; Plätze','Platz buchen, Abos, Hallenabrechnung'],['Clubhaus','Theke, Verzehr, Fundsachen'],['Finanzen','FI-Belege, SEPA, Mahnwesen, Abschluss'],['Dokumente','Eingang, Upload, Suche'],['Instandhaltung','Schäden, Zähler, Inventar'],['Mein Bereich','Meine Daten, Aufgaben, Gutscheine']];
F.forEach((f,i)=>chip(260+(i%4)*172,902+Math.floor(i/4)*102,160,86,f[0],f[1],'chip big'));

// Anmeldung
box(1000,868,150,150,'plain',`<svg width="60" height="60" viewBox="0 0 60 60"><circle cx="30" cy="30" r="28" fill="#fff" stroke="#bcd3e6" stroke-width="2"/><circle cx="24" cy="24" r="7" fill="none" stroke="#1f5fa8" stroke-width="3.5"/><path d="M12 44c2-10 22-10 24 0" fill="none" stroke="#1f5fa8" stroke-width="3.5"/><path d="M38 22a8 8 0 0 1 0 12M43 17a14 14 0 0 1 0 22" fill="none" stroke="#1f5fa8" stroke-width="3"/></svg><div class="s"><b>Anmeldung &amp; Rollen</b><br>Benutzer, Sitzungen,<br>Berechtigungen</div>`);

// Netzwerk
B.push(`<div class="net" style="left:1168px;top:105px;height:1045px"></div><div class="s" style="position:absolute;left:1130px;top:86px;width:80px;text-align:center"><b>Internet</b></div>`);
box(1210,200,410,930,'ext',`<h2 style="text-align:center">Externe Dienste</h2>`);
const sub=(y,h,t)=>box(1230,y,370,h,'inner',`<h4>${t}</h4>`);
const ec=(i,y,t,s)=>chip(1244+i*174,y,166,44,t,s);
sub(245,92,'Verband &amp; Sport'); ec(0,280,'nuLiga','Spielplan, Spieler'); ec(1,280,'LSVSnet','Bestandsmeldung');
sub(352,142,'Zahlung &amp; Bank'); ec(0,387,'SumUp','Karte, Online'); ec(1,387,'PayPal','Online-Zahlung'); chip(1244,437,340,44,'Bank','Kontoauszug CSV · SEPA pain.008');
sub(509,92,'Öffentlichkeit'); ec(0,544,'Homepage','WordPress-Plugin'); ec(1,544,'Facebook · Instagram','Beiträge');
sub(616,142,'Ablage, Mail &amp; KI'); ec(0,651,'Mailserver','IMAP · SMTP'); ec(1,651,'KI-Dienste','Claude · OpenAI'); chip(1244,701,340,44,'Nextcloud','Ablage und Sicherungsziel (WebDAV)');
box(1230,775,370,80,'inner dash',`<h4>Geplant</h4><div class="it">Hallenzutritt: Türcode (2N) und Platzlicht (Shelly) aus Buchungen</div>`);
box(1300,885,230,200,'plain',`<svg width="70" height="56" viewBox="0 0 70 56"><rect x="4" y="8" width="62" height="42" rx="5" fill="none" stroke="#555" stroke-width="4"/><path d="M6 12l29 22 29-22" fill="none" stroke="#555" stroke-width="4"/></svg><div class="s" style="color:#666"><b>Postfach und Handy des Mitglieds</b><br>Einladung, Bestätigungslink,<br>Rechnung, Push-Nachricht</div>`);

// Pfeile
line([[95,348],[95,372]],'g');
line([[195,420],[238,420]],'g');
line([[60,497],[60,985],[238,985]],'g');
line([[130,497],[130,805],[1085,805],[1085,866]],'gr'); pill(560,794,'Anmelden','gr');
line([[1030,866],[1030,792]],'gr',{start:1}); pill(990,826,'Vertrauen','gr');
line([[962,950],[1010,950]],'gr',{start:1});
line([[1140,940],[1325,940]],'gr',{start:1}); pill(1185,929,'Link per Mail','gr');
line([[460,250],[460,278]],'g');
line([[347,560],[347,588]],'g',{dash:1});
line([[432,635],[518,635]],'m',{start:1,dash:1}); pill(452,624,'startet','m');
line([[760,620],[782,620],[782,407],[818,407]],'m',{start:1,dash:1}); pill(742,500,'Webhook · HTTP','m');
line([[725,280],[725,262],[818,262]],'t',{dash:1}); pill(752,251,'REST','t');
line([[347,790],[347,838]],'g',{start:1}); B.push(`<div class="s" style="position:absolute;left:356px;top:819px;color:#555;background:#fff;padding:0 3px">nutzen Bausteine, Jobs und Schnittstellen</div>`);
line([[640,680],[640,745],[1195,745],[1195,290],[1228,290]],'g');
line([[1195,415],[1228,415]],'g'); line([[1195,555],[1228,555]],'g');
pill(850,734,'REST · Dateien · Abruf','g');
line([[1090,407],[1160,407],[1160,672],[1228,672]],'m',{dash:1}); pill(1118,470,'IMAP · SMTP','m');
line([[1090,556],[1128,556],[1128,722],[1228,722]],'t',{dash:1}); pill(1096,600,'WebDAV','t');

const mk=Object.entries(col).map(([k,c])=>`<marker id="e${k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker><marker id="s${k}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M10 0L0 5L10 10z" fill="${c}"/></marker>`).join('');
const html=`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>TCO Portal – System- und Funktionslandschaft </title><style>
body{margin:0;background:#fff;font-family:Arial,Helvetica,sans-serif;color:#111}
#c{position:relative;width:1640px;height:1180px;margin:0 auto;overflow:hidden}
h1{margin:0;text-align:center;font-size:50px;line-height:1;padding-top:8px}h1 span{color:#2f5fe3}
.subt{text-align:center;font-size:30px;font-weight:bold}
.b{position:absolute;box-sizing:border-box;border-radius:10px}
.b h2{margin:10px 14px;font-size:18px}.b h2 small{font-size:12px;font-weight:normal;color:#555;margin-left:6px}
.b h3{margin:9px 12px;font-size:16px}.b h4{margin:8px 0 4px;font-size:13.5px;text-align:center}
.tco{display:inline-block;background:#1f5fa8;color:#fff;font-size:11px;font-weight:bold;padding:2px 5px;border-radius:3px;vertical-align:2px;margin-right:4px;letter-spacing:.5px}
.plat{border:2px solid #8a6fe0;background:#fff}
.band{border:2px solid #5aa3cf;background:#eaf4fb}
.work{border:2px solid #8a6fe0;background:#f0ecfc}
.acct{border:2px solid #5aa3cf;background:#fff}
.inner{border:1.5px solid #8b8f96;background:#fff}.dash{border-style:dashed}
.ext{border:2px solid #8b8f96;background:#eef1f5}
.client{border:2px solid #8b8f96;background:#f2f3f5;text-align:center;padding-top:8px}
.plain{text-align:center}
.n8n{background:#0b4fd6;border:2px solid #083a9e;color:#fff}
.chip{border:1.5px solid #6b7280;background:#fff;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12.5px;line-height:1.2;border-radius:8px}
.chip b{display:block}.chip i{display:block;font-size:11px;color:#333}
.chip.big b{font-size:14px;margin-bottom:3px}.chip.big{padding:0 8px}
.chip.pur{border-color:#8a6fe0;background:#f0ecfc}.chip.w{color:#111;border-color:#083a9e}
.vert{display:flex;align-items:center;justify-content:center}.vert div{transform:rotate(-90deg);white-space:nowrap;text-align:center;font-size:12.5px;line-height:1.35}
.it,.note{font-style:italic;font-size:11.5px;text-align:center;line-height:1.3}.note{position:absolute}
.s{font-size:11.5px;line-height:1.3}.big{font-size:14.5px;font-weight:bold}
.pill{position:absolute;background:#fff;border:1.8px solid;border-radius:10px;font-size:10.5px;font-weight:bold;padding:2px 8px;white-space:nowrap;line-height:1.3}
.net{position:absolute;width:4px;background:#4a5560}
svg.a{position:absolute;left:0;top:0;pointer-events:none}
.leg{position:absolute;left:15px;top:1040px;font-size:11px;line-height:1.9}.leg span{display:inline-block;width:34px;border-top:2.5px solid;vertical-align:middle;margin-right:6px}
.foot{position:absolute;left:1210px;top:1140px;width:410px;text-align:right;font-size:11.5px;font-weight:bold}
</style></head><body><div id="c">
<h1>TCO Portal + <span>Umsysteme</span></h1><div class="subt">(System- und Funktionslandschaft)</div>
${B.join('\n')}
<svg class="a" width="1640" height="1180"><defs>${mk}</defs>${A.join('')}</svg>${P.join('')}
<div class="leg"><b>Legende</b><br><span style="border-color:#4a5560"></span>Aufruf, Daten<br><span style="border-color:#3f8f3f"></span>Anmeldung, Vertrauen<br><span style="border-color:#c026d3;border-top-style:dashed"></span>Webhook, Mail<br><span style="border-color:#2a9d8f;border-top-style:dashed"></span>Ablage (REST, WebDAV)</div>
<div class="foot">Stand ${new Date().toLocaleDateString('de-DE',{day:'2-digit',month:'2-digit',year:'numeric'})} · TC Oberthal</div>
</div></body></html>`;
const ziel=path.join(ORDNER,'systemlandschaft.html');
fs.mkdirSync(ORDNER,{recursive:true});
fs.writeFileSync(ziel,html);
console.log('geschrieben:',path.relative(process.cwd(),ziel));
if(process.argv.includes('--bild')){
  // Playwright kommt aus e2e/ (npm ci in e2e) oder ist global installiert.
  const req=createRequire(path.join(WURZEL,'e2e','package.json'));
  let chromium;
  try{({chromium}=req('playwright'));}catch{try{({chromium}=req('@playwright/test'));}catch{({chromium}=createRequire(import.meta.url)('playwright'));}}
  const b=await chromium.launch();
  const p=await b.newPage({viewport:{width:1640,height:1180},deviceScaleFactor:2});
  await p.goto('file://'+ziel);
  const png=path.join(ORDNER,'systemlandschaft.png');
  await p.screenshot({path:png});
  await b.close();
  console.log('geschrieben:',path.relative(process.cwd(),png));
}
