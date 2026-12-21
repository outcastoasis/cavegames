# Backups und Profilbilder

## Stand und Freigabe

Implementiert auf `feature/admin-backups-profile-images`. Die freigegebene
Einrichtung der konfigurierten Live-Datenbank wurde am 3. Dezember 2026 nach
rein lesender Prüfung ausgeführt: `app_operations/backups-v1` ist vorhanden,
Status `ready`, keine laufenden Operationen. Die Befehlsüberwachung erfasste
ausschliesslich das Upsert dieses Steuerdokuments. Die Datensatzanzahlen aller
neun Anwendungscollections blieben unverändert; bestehende Daten und Indizes
wurden nicht geändert. Kein Backendstart, keine Startmigration, kein Push oder
Deployment und keine Änderung der Railway-Konfiguration erfolgten.
Die Funktion bleibt ohne `ADMIN_BACKUPS_ENABLED=true` ausgeschaltet.

Die geprüfte Datenbank-Erweiterung umfasst:

- Angelegte Collection `app_operations` mit einem Steuerdokument `backups-v1`.
  Sie koordiniert laufende Anfragen, Hintergrundjobs und Wiederherstellungen.
- Optionales Benutzerfeld `authEpoch`, ohne Standardwert oder Migration.
  Erst ein ausdrücklich bestätigter Restore setzt einen neuen Wert und macht
  damit auch ältere, zwischenzeitlich widerrufene Zugriffstokens ungültig.
- Keine neuen Indizes auf vorhandenen Anwendungsdaten. Die Einrichtung und der
  Restore prüfen bestehende Eindeutigkeitsindizes und ändern sie nicht.

Die Einrichtungsdatei `backend/scripts/backupStorage.js` ist ausdrücklich kein
Start-, Build-, Installations- oder Deployment-Schritt. Sie lädt keine `.env`.
`--check` liest nur, `--prepare` ergänzt nach ausdrücklicher Bestätigung allein
das Steuerdokument. Bestehende Spieler, Abende, Spiele und Statistiken bleiben
dabei unverändert. Fehlende Anwendungsindizes müssen separat geprüft werden.

Für weitere Umgebungen nach Code- und Datenbankprüfung, zuerst separat testen:

```powershell
# MONGODB_URI ausdrücklich auf die geprüfte Zieldatenbank setzen, nicht ausgeben.
node backend/scripts/backupStorage.js --check

# Erst nach Freigabe der Erweiterung:
$env:CONFIRM_BACKUP_STORAGE_CHANGE = 'yes'
node backend/scripts/backupStorage.js --prepare
```

Anschliessend `ADMIN_BACKUPS_ENABLED=true` auf **allen** Backend-Instanzen setzen
und kontrolliert neu starten. Gemischte Versionen oder Instanzen mit deaktivierter
Sperre dürfen nicht gleichzeitig auf diese Datenbank schreiben. Mit aktivierter
Funktion sind automatische Mongoose-Index-/Collection-Erstellung und die bisherigen
Startmigrationen deaktiviert. Ein fehlendes Steuerdokument blockiert den Start.

## Bedienung

Adminmenü → **Backups**:

1. **Backup herunterladen** erstellt eine unverschlüsselte `.json.gz`-Datei.
2. **Datei auswählen** prüft ein Backup und zeigt Zeitpunkt, Datenanzahlen und
   historische Referenzlücken. Die Datei bleibt im Browser und wird beim
   Wiederherstellen erneut vollständig geprüft.
3. **Sicherheitskopie herunterladen** pausiert die App und sichert den aktuellen
   Stand. Login und Sitzungserneuerung bleiben während der Bestätigung möglich.
4. Nach Bestätigung der gespeicherten Kopie **Wiederherstellen** auswählen und
   den Ersatz sämtlicher Live- und Testdaten bestätigen. Alle Benutzer müssen
   sich danach mit den Zugangsdaten des Backupzeitpunkts neu anmelden.
5. **Abbrechen** beendet die Wartung ohne Übernahme. Nach einem Neuladen kann
   derselbe Admin die identische Backup-Datei erneut auswählen, die unveränderte
   Sicherheitskopie erneut herunterladen oder den Auftrag abbrechen.

Backups enthalten Benutzer und Passwort-Hashes, Spiele, Jahre, Abende mit allen
Spieleinträgen/Punkten, Umfragen/Stimmen, UserStat-Altdaten, Push-Abonnements,
Benachrichtigungseinstellungen und Zustellhistorie. Anmeldesitzungen werden nicht
gesichert und beim Restore gelöscht. Cloudinary-Dateien werden nicht exportiert,
hochgeladen, gelöscht oder verschoben. API-Schlüssel und Serverkonfiguration sind
nicht enthalten. Die Datei ist nicht verschlüsselt und enthält persönliche Daten.

Format v2 verwendet kanonisches Extended JSON mit SHA-256-Prüfsumme und Gzip und enthält zusätzlich den Kategorienkatalog. Dateien der Version 1 lassen sich weiterhin wiederherstellen. Einzelheiten zur [Kategorienmigration](Spieleverwaltung.md) beschreiben die Umstellung vorhandener Spiele.
Rohdaten werden direkt gelesen; ObjectIds, Daten, Zahlen-Typen und optionale
Altfelder bleiben erhalten. Die Prüfsumme erkennt Beschädigungen; sie ist keine
Signatur und ersetzt nicht die serverseitige Datenprüfung.

Grenzen: 5 MiB Dateigrösse, 20 MiB entpackte Daten, 20'000 Datensätze insgesamt.
Grössere Datenstände werden ohne Datenersatz abgelehnt. Vollständige Wiederherstellung,
keine Zusammenführung und kein Einzelimport. Bestehende Indizes bleiben erhalten.
Statistik-Altdaten werden nicht pauschal neu aufgebaut oder gelöscht. Fehlende
historische Referenzen sind Warnungen; Struktur-/Indexkonflikte blockieren den
Restore. Die Datei muss einen aktiven Live-Admin mit gültigem Passwort-Hash enthalten.

Profilbild-Verfügbarkeit wird über Cloudinary geprüft, soweit IDs vorhanden sind
und die API erreichbar ist; höchstens 250 eindeutige Profilbilder. Bei Ausfall
erscheint eine Warnung. Externe Spielbild-URLs und beliebige Fremd-URLs werden nicht
serverseitig heruntergeladen oder aufgerufen. Keine Garantie für die spätere
Erreichbarkeit der verknüpften Bilder.

## Wartung und Fehlerbehandlung

Alle regulären API-Anfragen und Benachrichtigungsjobs nehmen an der gemeinsamen
Sperre teil. Bereits laufende Vorgänge werden abgewartet. Auch implizite Schreiber
wie Testbenutzer-Erzeugung, Auth-Refresh, Bild-Uploads und verzögerte Push-Aufträge
sind berücksichtigt. Parallele Schreibgruppen werden vor Fehlerantworten vollständig
abgewartet. Während des eigentlichen Restores ist auch Auth vorübergehend gesperrt.

Die Übernahme aller Anwendungscollections, das Löschen alter Sitzungen und der
Erfolgsmarker erfolgen in einer MongoDB-Transaktion. Ein Schreibfehler rollt alles
zurück. Direkte Datenbankzugriffe anderer Anwendungen/Operatoren dürfen währenddessen
nicht stattfinden; eine Änderung seit dem Sicherheitsbackup wird vor Übernahme
erkannt und abgelehnt. Restore-Tickets sind kurzlebig, zweckgebunden und an die
geprüfte Datei sowie die Sicherheitskopie gebunden. Ein Ergebnisabruf ermöglicht
die Prüfung nach einem Verbindungsabbruch.

Bei unklarem Commit oder Prozessabsturz erfolgt **keine automatische Entsperrung**.
Abgebrochene HTTP-Anfragen bleiben registriert, bis die bereits gestarteten
Controller und Upload-Middlewares beendet sind. Neue Handler starten nach einem
Verbindungsabbruch nicht mehr. Nach einem Prozessabsturz können Registrierungen
übrig bleiben: Die App kann im normalen Modus weiterarbeiten, aber ein Backup
bleibt dann bis zur geprüften Recovery blockiert.

Recovery erst nach Stoppen **aller** Backend-Instanzen und Worker, Prüfung des
letzten Restore-Markers (`lastRestore`) und des Datenstands:

```powershell
$env:CONFIRM_BACKUP_STORAGE_CHANGE = 'yes'
$env:CONFIRM_ALL_APP_INSTANCES_STOPPED = 'yes'
node backend/scripts/backupStorage.js --check
node backend/scripts/backupStorage.js --recover
```

Dieser Befehl hebt nur die Wartung auf. Er spielt keine Daten zurück und darf nie
als automatische Timeout-Behandlung gestartet werden.

## Wiederherstellung bei Ausfall der App

`backend/scripts/restoreBackup.js` kann eine Datei ohne App-Anmeldung in eine
**neue, vollständig leere MongoDB-Datenbank** einspielen. Es verweigert jede
Zieldatenbank mit vorhandenen Collections. Die alte Datenbank bleibt erhalten.
Auch dieses Skript erfordert Prüfung/Freigabe und wird nirgendwo automatisch ausgeführt.

```powershell
# MONGODB_URI ausdrücklich auf eine neue, leere Datenbank setzen.
$env:CONFIRM_BACKUP_NEW_DATABASE = 'yes'
$env:CONFIRM_ALL_APP_INSTANCES_STOPPED = 'yes'
node backend/scripts/restoreBackup.js 'C:\Backups\cavegames-backup.json.gz'
```

Das Skript erstellt die Anwendungscollections samt Schema-Indizes und Steuerdokument
auf dem leeren Ziel, importiert transaktional und setzt neue Auth-Epochen.
Vor Umschalten der App auf die neue Verbindung Daten, Indexzustand und Anmeldung
prüfen. Bildverknüpfungen zeigen weiterhin auf dieselben Dateien.

## Profilbilder

Benutzerverwaltung → Bildsymbol: neues Bild hochladen, freies vorhandenes Bild
aus dem eigenen Cloudinary-Profilbildbereich auswählen oder Standardbild verwenden.
Alle belegten Bilder werden ausgeschlossen, einschliesslich deaktivierter und
Testprofile sowie bekannter Cloudinary-URLs ohne gespeicherte Public-ID. Bei weiteren
Seiten kann die Auswahl nachgeladen werden. Ohne freie Bilder bleibt das Standardbild
verfügbar. Erst Speichern ändert die Zuordnung; Öffnen des Dialogs ändert nichts.

Das Backend prüft die Belegung innerhalb einer serialisierten Transaktion erneut.
Gleichzeitige Auswahl desselben Bilds führt bei einer Anfrage zu einem Konflikt.
Ein veralteter Dialog überschreibt kein neueres Bild. Uploads erhalten eindeutige
Public-IDs, zuerst wird die Zuordnung gespeichert und danach die bisherige Datei
entfernt, sofern kein anderes Profil sie verwendet. Fehlgeschlagene Datei-Bereinigung
wird als Warnung gemeldet. Bereits gelöschte Bilder werden nicht rekonstruiert.

## Wiederholbare Abendfoto-Bereinigung

Unter **Admin → Backups → Bildbereinigung** werden ausstehende Löschungen von
Abendfotos im ausgewählten normalen oder Testbereich angezeigt. Die Aktion
**Bereinigung erneut versuchen** bearbeitet bis zu 50 vorgemerkte Dateien pro
Aufruf. Nach einem Fehler oder Backend-Neustart bleiben die Aufträge erhalten.
Weitere verbleibende Aufträge können mit derselben Aktion verarbeitet werden.

Beim Löschen eines Abends, eines Jahres, eines Abendfotos oder beim Ersetzen
eines Abendfotos wird die Datenänderung zusammen mit dem Bereinigungsauftrag
transaktional gespeichert. Auch der Testdatenreset verwendet diese Vormerkung.
Die Cloudinary-Löschung erfolgt erst nach dem Commit. Scheitert sie, bleibt die
Datenänderung erfolgreich; der Auftrag mit letzter Fehlermeldung kann später
erneut ausgeführt werden. Ein bereits fehlendes Cloudinary-Bild gilt als erledigt.
Die bestehende Profilbild-Bereinigung ist davon getrennt.

Die technischen Aufträge liegen mit `kind: evening-photo-cleanup` in der bereits
vorhandenen Collection `app_operations`, neben dem Backup-Steuerdokument. Für
eine bereits eingerichtete Backup-Datenbank sind weder eine neue Collection noch
zusätzliche Indizes oder ein erneuter Einrichtungsschritt nötig. Das bestehende
Bereinigungsaufträge sind keine exportierten
Anwendungsdaten. Bei erfolgreicher Wiederherstellung werden bisherige Aufträge
innerhalb derselben Transaktion verworfen; bei einem Restore-Fehler bleiben sie
erhalten. Eine Bereinigung nimmt an der Wartungssperre teil und kann deshalb
nicht während einer Wiederherstellung laufen.

Vor der Dateilöschung werden noch vorhandene Bildreferenzen in beiden Datenbereichen
geprüft. Weiter verwendete Bilder bleiben erhalten. Aus dem Quellbild abgeleitete
Cloudinary-Cloud-Namen müssen mit dem konfigurierten Bildspeicher übereinstimmen;
Bilder aus einer in die Entwicklung kopierten produktiven Cloud werden dort
nicht gelöscht. Bei fehlender Konfiguration oder unklarer Cloud-Zuordnung bleibt
der Auftrag mit einem Hinweis bestehen. Solche Aufträge werden nicht durch einen
automatischen Hintergrundjob wiederholt.

Die Admin-API bietet `GET /api/photo-cleanup` für den Zustand und
`POST /api/photo-cleanup/retry` für einen erneuten Versuch. Beide verwenden den
bestehenden Live-/Testbereich und erfordern einen angemeldeten Admin.

## Prüfung

`npm --prefix backend test` führt Regressionstests und einen echten MongoDB-
Replica-Set-Test aus. Dieser startet ausschliesslich eine temporäre Instanz auf
`127.0.0.1`, lädt keine `.env` und verwendet niemals `MONGODB_URI`. Beim ersten
Testlauf wird die offizielle Testbinary geladen. Die Testabhängigkeit hat kein
Installationsskript; Installation/Build starten keine Testdatenbank. Cloudinary-
Zugriffe werden in Tests ersetzt.

`npm --prefix frontend run test:ui` prüft Desktop und Touch-Ansicht im installierten
Chrome mit lokaler Vite-Instanz und simulierten APIs. Externe HTTP-Ziele sind gesperrt.
Neue Bedienelemente verwenden mindestens 48 × 48 CSS-Pixel grosse Ziele, sichtbaren
Fokus, beschriftete Icons und einen Tastatur-Fokusbereich im Profilbilddialog.

Lokale Abnahme: 266 Backend-Tests, davon 19 Tests im echten isolierten MongoDB-
Durchlauf, sowie 18 Browser-Tests auf Desktop und Touch-Ansichten mit 390 und
320 Pixel Breite erfolgreich. Frontend-Lint, Produktionsbuild und visuelle Prüfung
der neuen Ansichten sind erfolgreich. Keine Live-Datenbank oder echten Cloudinary-
Dateien wurden für diese Abnahme verwendet.

Die zusätzliche npm-Prüfung meldet bereits im Ausgangsstand vorhandene Schwachstellen
in unveränderten Abhängigkeiten. Die neuen Testpakete sind davon nicht betroffen.
Eine allgemeine Aktualisierung der bestehenden Abhängigkeiten gehört in einen
separaten Wartungsschritt.
