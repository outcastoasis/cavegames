# Spieleverwaltung und Kategorien

## Bedienung

Unter Admin → Spieleverwaltung stehen die Bereiche **Spiele** und **Kategorien** zur Verfügung. Spiele können nach Name, Beschreibung, Archivstatus und Kategorie gefiltert werden. «Ohne Kategorie» zeigt auch ältere Spiele mit noch ungeklärter Freitextzuordnung.

Eine Kategorie gehört zur Spielform oder zum Spielcharakter. Ein Spiel kann mehrere Kategorien aus beiden Gruppen haben. Neue Spiele können während eines Abends vorerst ohne Kategorie erfasst werden. Admins können Kategorien erstellen, umbenennen, archivieren, wiederherstellen oder zusammenführen. Archivierte Kategorien bleiben bei bisherigen Zuordnungen sichtbar. Beim Zusammenführen werden Spielreferenzen zur Zielkategorie übertragen und die Quellkategorie archiviert. Im Testmodus ist der gemeinsame Kategorienkatalog schreibgeschützt.

Die Beschreibung in der Abendkarte wird gemeinsam mit den Abenddetails geladen und ist standardmässig eingeklappt.

## Migration vor dem Rollout

Die Entwicklungsmigration auf `cavegames_dev` wurde am 21. Dezember 2026 mit einem geprüften Backup (72 Dokumente) und einer isolierten Wiederherstellungsprobe erfolgreich ausgeführt. Die sechs vorhandenen Spiele sind neu zugeordnet, 14 Kategorien stehen zur Verfügung. Alle zehn Abende und 17 Spielrunden samt Punkten wurden mit der Sicherung verglichen. Die normale Backend-Startmigration aktualisierte anschliessend lediglich den Zeitstempel des Testspieljahrs 2026. Am selben Tag erfolgte die freigegebene produktive Migration auf `test` mit einer geprüften Sicherung von 67 Dokumenten und einer Wiederherstellungsprobe. Acht Spiele, neun Abende und 14 Spielrunden wurden abgeglichen. Die Deployments von Railway und Vercel für Commit `e7817d6` sowie der produktive Backend-Healthcheck und die abschliessende Datenbankprüfung waren erfolgreich.

Die neue App verwendet `Game.categoryIds` und die Collection `gamecategories`. Die ursprüngliche optionale Angabe `Game.category` bleibt bei bestehenden Dokumenten erhalten. Eine fehlende `categoryIds`-Liste bedeutet, dass die Altangabe noch zu prüfen ist. Die bestehende Spiel-ID wird weiterverwendet.

Die Migration wird ausdrücklich ausgeführt. Vor einem produktiven Rollout zuerst die Zieldatenbank und den Zuordnungsplan prüfen. Das Skript startet weder das Backend noch die normalen Startmigrationen.

### 1. Zuordnungsvorschau erstellen

Im Projektverzeichnis einen sicheren lokalen Ordner ausserhalb des Git-Repositories für Vorschau und Backup verwenden. `MONGODB_URI` muss ausdrücklich auf die geprüfte Zieldatenbank gesetzt sein. Die vorhandene lokale Konfiguration kann mit `node --env-file=backend/.env` geladen werden, sofern sie tatsächlich auf die gewünschte Datenbank verweist. Zugangsdaten nicht im Terminal anzeigen oder in Dateien einchecken.

```powershell
node --env-file=backend/.env backend/scripts/migrateGameCategories.js --preview "$env:USERPROFILE\Documents\cavegames-kategorien-plan.json"
```

Die Vorschau liest den vorhandenen Katalog und erzeugt eine Datei mit der Datenbank, den vorgeschlagenen Kategorien und den einzelnen noch nicht zugeordneten Spielen. Die `categoryIds` eines Spiels können anhand der IDs unter `categories` geprüft und angepasst werden. `null` lässt die alte Zuordnung offen, `[]` kennzeichnet ein bewusst unzugeordnetes Spiel. Bekannte Schreibvarianten erhalten Vorschläge. Andere Freitexte bleiben vollständig erhalten.

Bei einer bereits bestehenden Kategorie wird ihre vorhandene ID verwendet. Die Vorschau schreibt keine MongoDB-Dokumente. Ein bereits vorhandener Dateipfad wird nicht überschrieben.

### 2. Sicherheitskopie vor der eigentlichen Umstellung

Wenn die bisherige App-Backupfunktion verfügbar ist, zunächst unter Admin → Backups → **Backup herunterladen** eine zusätzliche Datei sichern. Siehe [Backups.md](Backups.md). Diese Datei enthält persönliche Daten und Passwort-Hashes und muss vertraulich aufbewahrt werden.

Für die eigentliche Migration sämtliche Backend-Instanzen und Hintergrundjobs anhalten. Danach eine aktuelle, direkt verwendbare Sicherheitskopie mit dem neuen Migrationsskript erstellen. Die Snapshot-Abfrage verwendet alle Anwendungscollections einschliesslich Live-/Testdaten, Spielrunden, Punkte, Statistiken und Jahresresultaten. Die Datei wird mit Prüfsumme erzeugt und validiert, selbst wenn die Admin-Backupfunktion noch deaktiviert ist. Cloudinary-Bilddateien werden durch die Migration nicht verändert.

```powershell
node --env-file=backend/.env backend/scripts/migrateGameCategories.js --backup "$env:USERPROFILE\Documents\cavegames-vor-kategorien.json.gz"
```

Die Sicherheitskopie zusätzlich an einem geschützten Speicherort ablegen. Vor dem produktiven Schritt den Wiederherstellungsablauf an einer isolierten Datenbank erproben. Eine Wiederherstellung in eine leere Datenbank ist in [Backups.md](Backups.md) beschrieben.

### 3. Geprüften Plan anwenden

Erst wenn der Plan überprüft, die Sicherung verfügbar und alle App-Instanzen angehalten sind, kann der Plan angewendet werden.

```powershell
$env:CONFIRM_CATEGORY_BACKUP = 'yes'
$env:CONFIRM_ALL_APP_INSTANCES_STOPPED = 'yes'
node --env-file=backend/.env backend/scripts/migrateGameCategories.js --apply "$env:USERPROFILE\Documents\cavegames-kategorien-plan.json" "$env:USERPROFILE\Documents\cavegames-vor-kategorien.json.gz"
```

Das Skript prüft, ob die Backup-Datei dem aktuellen Stand entspricht, richtet die Kategorienindizes ein und führt die Zuordnungen innerhalb einer MongoDB-Transaktion aus. Geänderte Spiele oder ein veränderter Katalog führen zur Ablehnung veralteter Zuordnungen. Nach der Transaktion vergleicht es die übrigen Spielfelder, Spiel-IDs und die übrigen Anwendungscollections mit der Sicherheitskopie. Bei einer Abweichung bleibt die App zur Untersuchung angehalten. Eine erneute Ausführung über einen neuen, aktuellen Backup-Stand ist möglich.

Frontend und Backend anschliessend gemeinsam bereitstellen. Im alten Frontend zwischengespeicherte Freitext-Schreibanfragen werden mit einem Hinweis zum Neuladen abgelehnt. Bereits gespeicherte Speicherkennungen für Spieleinträge können weiterhin unverändert wiederholt werden.

## Backups

Neue App-Backups verwenden Formatversion 2 mit `gamecategories`. Ein gespeichertes Backup der Version 1 wird beim Prüfen und Wiederherstellen in den aktuellen Datenstand überführt. Bekannte alte Kategorien können zugeordnet werden, unklare Angaben bleiben zur Prüfung erhalten. Beide Restore-Wege verwenden dieselbe Konvertierung. Das Steuerdokument `app_operations/backups-v1` bleibt bestehen.
