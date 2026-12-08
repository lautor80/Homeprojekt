# Einstellungen

Organisationsname, Logo, Akzentfarbe, Anschrift, Portal-Adresse für Links in E-Mails. Die Portal-Adresse (z. B. `https://portal.tc-oberthal.de`) gilt auch für Links, die die Oberfläche zum Weitergeben anzeigt – Formular-Link Mitgliedsantrag (`/beitritt`) und Schnuppertraining, Einladungslink Veranstaltung, Turnier-Links, Link am Zähler-QR-Code. Sie kommt über `/api/settings/public` bzw. `/api/auth/me` (`portal.url`) und wird in `web/src/branding.ts` (`portalAdresse()`) gehalten; ohne Eintrag gilt die gerade aufgerufene Adresse

Saisonale Gestaltung (Kopfleiste und Startseite je Jahreszeit, Weihnachten als Anlass): siehe [saisonale-gestaltung.md](saisonale-gestaltung.md).
