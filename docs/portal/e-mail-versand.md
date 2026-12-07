# E-Mail-Versand

ein generischer n8n-Workflow für alle Mails (beliebige Inhalte und Anhänge, an/cc/bcc, Antwortadresse, Entwurf); **Absender ist, wer auf „Senden“ drückt** (Anfragekontext), Rückfall auf Ersatzabsender je Anwendung und Standard – siehe [E-Mail-Versand](e-mail-versand-n8n.md). Adressen, die ein Modul als unzustellbar vermerkt hat (`ServerModule.mailGesperrt`, z. B. im Mitgliederstamm), gehen nicht mehr an n8n; dauerhafte Empfängerfehler und Rückläufer meldet der Kern den Modulen (`ServerModule.mailUnzustellbar`)
