# Spielabend App – API Dokumentation

## 🌐 Basis-URL

```
/api/
```

---

## 🔐 Authentifizierung

| Methode | Route               | Beschreibung                |
| ------- | ------------------- | --------------------------- |
| POST    | `/api/auth/login`   | Login mit Username/Passwort |
| POST    | `/api/auth/refresh` | Zugriffstoken per `HttpOnly`-Sitzung erneuern |
| POST    | `/api/auth/logout`  | Aktuelle Langzeitsitzung widerrufen |
| POST    | `/api/auth/session` | Gültiges altes JWT einmalig migrieren |
| GET     | `/api/auth/me`      | Aktuellen User abrufen      |

### Beispiel

**POST /api/auth/login**

```json
{ "username": "max", "password": "secret" }
```

Beim Login setzt das Backend zusätzlich das Cookie `cavegames_refresh`. Das kurzlebige JWT wird als Bearer-Token verwendet und vom Frontend bei Ablauf automatisch erneuert. Refresh-Geheimnisse liegen in der Datenbank ausschliesslich als Hash vor und werden bei erfolgreicher Erneuerung rotiert. Auth-Antworten dürfen nicht gecacht werden.

**Response:**

```json
{
  "token": "jwt_token_here",
  "user": {
    "_id": "u1",
    "username": "max",
    "displayName": "Max Mustermann",
    "role": "spielleiter"
  }
}
```

---

## 👥 Benutzer (Users)

### Admin-Backups

Alle Sicherungen umfassen Live- und Testdaten. Standardmässig ausgeschaltet;
Einrichtung und produktive Aktivierung erst nach Prüfung gemäss [Backups](docs/Backups.md).

| Methode | Route | Zweck |
| --- | --- | --- |
| GET | `/api/backups/status` | Freigabe-/Wartungsstatus und eigenen offenen Auftrag abrufen (Admin) |
| POST | `/api/backups/export` | Unverschlüsseltes `.json.gz` herunterladen (Admin) |
| POST | `/api/backups/inspect` | Multipart-Feld `backup` prüfen, Vorschau liefern (Admin) |
| POST | `/api/backups/prepare` | Multipart-Feld `backup`; Sicherheitskopie und Restore-Ticket liefern (Admin) |
| POST | `/api/backups/restore` | Dieselbe Datei im Feld `backup`, `confirmSafety=true`, Header `X-Backup-Ticket` |
| POST | `/api/backups/cancel` | Offenen Auftrag mit `X-Backup-Ticket` abbrechen |
| POST | `/api/backups/result` | Erfolgsmarker des Auftrags mit `X-Backup-Ticket` prüfen |

`prepare` hält die Wartung bis zur Übernahme oder zum Abbruch offen. Das kurzlebige
Ticket ist an Adminzugang, Dateiprüfsumme, Sicherheitskopie und Auftrag gebunden.
`restore` prüft das Ticket vor Verarbeitung des Uploads. Normale API-Zugriffe sind
bei Wartung mit `423` gesperrt; während der Bestätigung bleiben Auth-Routen verfügbar.
Login-Sitzungen werden beim Restore gelöscht und alle alten Access-Tokens entwertet.
Downloads setzen `Cache-Control: no-store`; CORS gibt Dateiname und Restore-Ticket
an das konfigurierte Frontend frei. Maximal 5 MiB Datei, 20 MiB entpackt, 20'000 Dokumente.

Zusätzliche Profilbild-Routen:

| Methode | Route | Zweck |
| --- | --- | --- |
| GET | `/api/users/profile-images?cursor=…` | Freie Profilbilder, `images` und `nextCursor` (Admin) |
| PATCH | `/api/users/:id/avatar/selection` | `{ publicId, expectedImage }`; `publicId=null` wählt Standardbild (Admin) |

`imageKey` aus Benutzerliste/-detail dient als `expectedImage` gegen veraltete Dialoge.
Auch Upload (Multipart) und Entfernen (JSON) akzeptieren diesen Wert. Bereits belegte
oder inzwischen gelöschte Bilder liefern `409`. Die Galerie ignoriert den Testmodus
bei der Belegungsprüfung; Änderungen am Zielprofil bleiben auf den aktuellen
Datenbereich beschränkt. Upload/Zuordnung speichert zuerst den Benutzer und entfernt
anschliessend die bisherige Datei, sofern unbenutzt. Eine fehlgeschlagene Bereinigung
wird bei erfolgreicher Zuordnung mit `warning` gemeldet.

| Methode | Route            | Beschreibung                      |
| ------- | ---------------- | --------------------------------- |
| GET     | `/api/users`     | Alle Benutzer (Admin)             |
| POST    | `/api/users`     | Benutzer anlegen (Admin)          |
| PATCH   | `/api/users/me/password` | Eigenes Passwort ändern und Sitzungen widerrufen |
| GET     | `/api/users/:id` | Benutzer-Details (Admin)          |
| PATCH   | `/api/users/:id` | Benutzer bearbeiten, deaktivieren oder aktivieren (Admin) |
| DELETE  | `/api/users/:id` | Unbenutzten Benutzer endgültig löschen (Admin) |

`PATCH` mit `{ "active": false }` erhält die Benutzer-ID, Namen, Resultate und
historischen Verknüpfungen. Neue Zuteilungen und Anmeldungen sind danach gesperrt;
Access-Tokens, Refresh-Sitzungen und Push-Abonnements werden widerrufen. Eine
spätere Aktivierung erfolgt mit `{ "active": true }`; alte Tokens bleiben ungültig.
Die eigene Deaktivierung oder Löschung ist nicht erlaubt.

Leitet ein Benutzer noch offene oder fixierte Abende (auch im Testbereich),
antwortet die Deaktivierung mit `409 USER_HAS_PENDING_EVENINGS`. Diese Abende
müssen zuerst neu zugeteilt oder abgeschlossen werden. Bestehende Teilnahmen
bleiben unverändert. In abgeschlossenen Abenden darf eine deaktivierte Leitung
beibehalten werden, wenn der Admin Datum oder Ort korrigiert.

`DELETE` prüft Verknüpfungen zu Abenden (einschliesslich gespeicherter Resultate),
Umfragen, Statistiken und erstellten Spielen über alle Jahre und Datenbereiche.
Bei Verwendung: `409 USER_IN_USE`, stattdessen deaktivieren. Nur ohne Verknüpfung
werden Benutzer und zugehörige Sitzungs-/Benachrichtigungsdaten gemeinsam gelöscht.
Ein Fehler beim anschliessenden Entfernen der Bilddatei liefert eine erfolgreiche
Antwort mit `warning`; die Datenbanklöschung ist dann bereits abgeschlossen.

`GET /api/users` ergänzt `canDelete`, `referenceTypes` und
`pendingLeaderAssignments` für die Verwaltung. Diese Informationen sind eine
Momentaufnahme; jede Änderung wird serverseitig erneut geprüft.

---

## 🎮 Spiele (Games)

| Methode | Route            | Beschreibung                             |
| ------- | ---------------- | ---------------------------------------- |
| GET     | `/api/games`     | Verfügbare Spiele abrufen                |
| POST    | `/api/games`     | Neues Spiel anlegen (angemeldet)         |
| GET     | `/api/games/:id` | Spiel-Detail abrufen                     |
| PATCH   | `/api/games/:id` | Spiel bearbeiten, archivieren oder wiederherstellen (Admin) |
| DELETE  | `/api/games/:id` | Unbenutztes Spiel endgültig löschen (Admin) |
| GET | `/api/games/categories` | Verfügbare Kategorien abrufen |
| POST | `/api/games/categories` | Kategorie erstellen (Live-Admin) |
| PATCH | `/api/games/categories/:id` | Kategorie ändern, archivieren oder wiederherstellen (Live-Admin) |
| POST | `/api/games/categories/:id/merge` | Kategorie in `targetId` zusammenführen (Live-Admin) |

Spiele erhalten `categoryIds` als Liste eindeutiger Kategorie-IDs. Die API liefert zusätzlich die aufgelösten `categories` mit Name, Gruppe (`format`, `character`) und Archivstatus. `GET /api/games?categoryId=...` filtert nach ID. `GET /api/games/categories?includeArchived=true` ist Admins vorbehalten. Neue Freitextkategorien werden abgelehnt; alte Freitexte bleiben bis zur Zuordnung lesbar. Die Abenddetails und Spieleinträge liefern auch `description`. Migration und Backup siehe [docs/Spieleverwaltung.md](docs/Spieleverwaltung.md).

Archivieren: `PATCH` mit `{ "archived": true }`, wiederherstellen mit
`{ "archived": false }`. Der normale Katalog und die Auswahl neuer Spieleinträge
blenden archivierte Spiele aus. Bereits erfasste Spiele, Bilder, Punkte und
Statistiken bleiben erhalten; vorhandene Resultate können im Rahmen der bisherigen
Jahres-/Abendberechtigungen weiterhin korrigiert werden.

`GET /api/games?includeArchived=true` ist Admins vorbehalten und liefert auch
archivierte Spiele sowie `canDelete` und `referenceTypes`. Im Testmodus bleibt der
Live-Katalog sichtbar, aber seine Verwaltung ist schreibgeschützt. Spiele ohne
gespeichertes `archived`-Feld gelten weiterhin als verfügbar. Keine Migration oder
vorbereitende Änderung bestehender MongoDB-Dokumente ist erforderlich.

`DELETE` verweigert verwendete Spiele mit `409 GAME_IN_USE`; auch Verknüpfungen
aus Testabenden oder alten `gameCount`-Zusammenfassungen zählen. Neue Einträge
prüfen den verfügbaren Katalog innerhalb derselben Transaktion wie das Speichern
des Abends. Die Erstellung eines gleichnamigen archivierten Spiels liefert
`409 GAME_ARCHIVED` mit Hinweis auf die Wiederherstellung.

Bereits früher gelöschte Benutzer/Spiele werden in historischen Ansichten als
„Gelöschter Spieler“ beziehungsweise „Gelöschtes Spiel“ angezeigt. Vorhandene IDs
und Punkte bleiben beim Lesen erhalten; verlorene Namen lassen sich daraus nicht
rekonstruieren. Diese Anzeige schreibt keine Ersatzdokumente in die Datenbank.

Auch `DELETE /api/test-mode/all` schützt noch aus Live-Daten referenzierte
Testbenutzer/-spiele und meldet deren Anzahl unter `retained: { users, games }`.
Der normale Testdaten-Reset entfernt weiterhin die übrigen Testdaten.

---

## 📅 Spieleabende (Evenings)

| Methode | Route                      | Beschreibung                |
| ------- | -------------------------- | --------------------------- |
| GET     | `/api/evenings`            | Alle Abende anzeigen        |
| POST    | `/api/evenings`            | Neuen Abend anlegen (Admin) |
| GET     | `/api/evenings/:id`        | Abend-Details               |
| PATCH   | `/api/evenings/:id`        | Abend bearbeiten            |
| PATCH   | `/api/evenings/:id/status` | Status ändern               |
| GET     | `/api/evenings/:id/close-preview` | Fixierten Abend prüfen |
| DELETE  | `/api/evenings/:id`        | Abend löschen (Admin)       |

### Status-Übergänge

`offen → fixiert → abgeschlossen → gesperrt`

Spielleiter des jeweiligen Abends und Admins dürfen einen offenen Abend manuell
fixieren, den Termin eines fixierten Abends ändern und einen fixierten Abend
abschliessen. Eine Terminfixierung kann nur vor der Spieleerfassung zurückgesetzt
werden. `gesperrt` wird ausschliesslich durch den Jahresabschluss gesetzt.
Abgeschlossene Abende lassen sich über die Statusroute nicht zurücksetzen.
Spiele und Punkte können erst bei einem fixierten Abend im aktiven Spieljahr
erfasst werden; Admin-Korrekturen abgeschlossener Abende bleiben möglich.

Die Abschlussvorschau liefert `preview.version`, `blockers`, `warnings`,
`placements` und `hasPhoto`. Beim Abschliessen kann die geprüfte Version als
`expectedVersion` mitgegeben werden. Der Server prüft Termin, Teilnehmer und
Spiele mit vollständigen Punkteständen in der Schreibtransaktion. Blocker oder
eine veraltete Version ergeben HTTP 409. Bestätigte Nullwertungen und ein
fehlendes Abendfoto erlauben den Abschluss.

**Manuelle Terminkorrektur:** `PATCH /api/evenings/:id/status` mit
`{ "status": "fixiert", "date": "2026-12-15T18:30:00.000Z" }` erlaubt auch
Termine ausserhalb der Umfragevorschläge. Über `PATCH /api/evenings/:id` kann ein
Admin zusätzlich das Datum eines abgeschlossenen Abends korrigieren, ohne dessen
Status zu verändern. Ein offener Abend wird beim manuellen Setzen eines Datums
fixiert. Bei fixierten und abgeschlossenen Abenden darf das Datum nicht geleert
werden; hierfür ist vor der Spieleerfassung die Zurücksetzen-Aktion vorgesehen.
Abgeschlossene Spieljahre und gesperrte Abende bleiben unveränderbar.

Manuelle Änderungen gleichen den angezeigten fixierten Umfragetermin an den
Abendtermin an. Vorschläge und Stimmen bleiben erhalten. Bei einer Datumsänderung
abgeschlossener Abende werden auch die Statistikzeitreihen neu aufgebaut.

**Berechtigungsprüfung:** Bei allen Routen unter `/api/evenings/:id` bestimmt die
URL den geprüften Abend. Ein zusätzliches `eveningId` im Body kann das Prüfziel
nicht ändern. Nur das Erstellen einer Umfrage identifiziert den Abend über den
Body. Ungültige IDs werden mit `400`, fehlende Rechte mit `403` beantwortet.

---

## 🙋 Teilnahme (Participants)

| Methode | Route                                    | Beschreibung            |
| ------- | ---------------------------------------- | ----------------------- |
| PATCH   | `/api/evenings/:id/participation`         | Eigene Zu- oder Absage speichern |
| POST    | `/api/evenings/:id/participants`         | Teilnehmer hinzufügen   |
| DELETE  | `/api/evenings/:id/participants/:userId` | Teilnehmer entfernen    |
| GET     | `/api/evenings/:id`                     | Teilnehmer und Absagen abrufen |

Eigene Antworten verwenden `{ "status": "confirmed" }` oder
`{ "status": "declined" }`. Sie sind bei fixierten Abenden eines geplanten oder
aktiven Spieljahrs möglich, auch am Veranstaltungstag, solange kein Spiel
vorhanden ist. Der aktuelle Spielleiter ist bereits Teilnehmer und kann sich
nicht selbst abmelden. Die bestehenden POST-/DELETE-Routen erlauben ebenfalls
keine Umgehung dieser Selbstbedienungsregeln.

Die Abendliste und die Abenddetails liefern für den angemeldeten Benutzer
`participation: { status, canEdit }`. Der Status ist `pending`, `confirmed` oder
`declined`. Explizite Absagen stehen im optionalen Feld `declinedParticipantIds`
und werden als `declinedParticipantRefs` mit Namen ausgeliefert. Fehlende
Antworten werden nicht als Absagen interpretiert; Lesezugriffe verändern keine
Bestandsdaten. Eigene Antworten verändern ausschliesslich den angemeldeten
Benutzer. Antwort und Teilnehmerliste werden gemeinsam versionsgesichert
gespeichert. Beim Spielleiter eines ansonsten für Teilnahmeantworten offenen
Abends liefert die API zusätzlich `lockedReason: "leader"`. Die Oberfläche zeigt
seine bestätigte Teilnahme ausgegraut an und erklärt beim Antippen die Sperre
mit einem Toast. Andere gesperrte Teilnahmeaktionen werden ausgeblendet.
Frontend und Backend müssen gemeinsam bereitgestellt werden; eine
Bestandsmigration ist für das optionale Absagefeld nicht erforderlich.

Bis zum Abschluss dürfen Spielleiter und Admins
weiterhin Teilnehmer hinzufügen; für neue Teilnehmer wird in jedem bestehenden
Spiel automatisch ein Punktestand von 0 angelegt und eine bisherige Absage
zurückgenommen. Entfernen ist nur möglich, wenn sämtliche vorhandenen
Punktestände dieser Person 0 sind. Sobald ein Punktestand ungleich 0 ist,
antwortet die API mit HTTP 409 und `PARTICIPANT_HAS_POINTS`; die Oberfläche zeigt
einen Toast. Das frühere `confirmScoreDeletion` hebt diese Sperre nicht auf.
Beim erlaubten Entfernen werden nur die zugehörigen Nullpunktestände gelöscht;
andere Resultate bleiben unverändert. Eine Verwaltungskorrektur erzeugt keine
persönliche Absage. Bereits erzeugte Statistiken werden atomar neu berechnet.
Admins dürfen Nullpunkteteilnehmer auch aus abgeschlossenen Abenden entfernen,
solange das Spieljahr nicht abgeschlossen und der Abend nicht gesperrt ist.

---

## 📊 Umfragen (Polls)

| Methode | Route                     | Beschreibung                  |
| ------- | ------------------------- | ----------------------------- |
| POST    | `/api/polls`              | Neue Termin-Umfrage erstellen |
| GET     | `/api/polls/:id`          | Umfrage anzeigen              |
| PATCH   | `/api/polls/:id/vote`     | Stimme abgeben                |
| PATCH   | `/api/polls/:id/finalize` | Umfrage finalisieren          |
| PATCH   | `/api/polls/:id/reopen`   | Umfrage erneut öffnen (Admin) |
| DELETE  | `/api/polls/:id`          | Umfrage löschen               |

- Erstellen: Spielleiter des Abends oder Admin; zwei bis fünf unterschiedliche,
  gültige Terminvorschläge. Stimmen aus dem Erstellungs-Request werden nicht übernommen.
- Abstimmen: nur solange Umfrage und Abend offen sind, noch kein Datum feststeht
  und keine Spiele erfasst sind. `optionDates` ist eine Liste vorhandener
  Vorschläge; eine leere Liste entfernt die eigenen Stimmen. Stimmen anderer
  Benutzer bleiben erhalten.
- Finalisieren: Spielleiter des Abends oder Admin; nur einmal aus dem offenen
  Zustand und nur mit einem vorhandenen Vorschlag. Für spätere Terminkorrekturen
  ist die manuelle Abendbearbeitung vorgesehen.
- Erneut öffnen: ausschliesslich Admin; nur bei offenen oder fixierten Abenden
  ohne Spiele. Datum und Fixierung werden gemeinsam zurückgesetzt.
- Löschen: ausschliesslich Admin. Ein bereits festgelegter Abendtermin und der
  Abendstatus bleiben erhalten.

Diese Aktionen sind in geplanten und aktiven Spieljahren möglich; abgeschlossene
Jahre bleiben gesperrt. Veraltete oder unzulässige Zustandswechsel erhalten `409`.
Datumseingaben verwenden ISO-Zeitstempel mit Zeitzone; gleiche Zeitpunkte mit
unterschiedlichen UTC-Offsets werden als derselbe Vorschlag behandelt.

Änderungen an Umfrage und Abend erfolgen gemeinsam in MongoDB-Transaktionen.
Die Datenbank muss Transaktionen unterstützen, beispielsweise MongoDB Atlas oder
ein lokales Replica Set. Der Versionsschutz bei Planungsänderungen verhindert,
dass veraltete Anfragen neuere Abendänderungen überschreiben.

---

## 🎲 Spiele innerhalb eines Abends

| Methode | Route                                  | Beschreibung                    |
| ------- | -------------------------------------- | ------------------------------- |
| GET     | `/api/evenings/:id/games`              | Spieleinträge abrufen           |
| POST    | `/api/evenings/:id/games`              | Neues Spiel + Punkte hinzufügen |
| PATCH   | `/api/evenings/:id/games/:gameEntryId` | Spiel-Eintrag bearbeiten        |
| DELETE  | `/api/evenings/:id/games/:gameEntryId` | Spiel-Eintrag löschen           |

Neue Spiele und neu hinzugefügte Teilnehmer erhalten vorläufige Nullwerte
(`awaitingPoints: true`). In fixierten Abenden gilt das auch für leere oder
fehlende Punktwerte beim Speichern. Erst ein ausdrücklich gespeicherter
Zahlenwert, einschliesslich `0`, zählt für die Abschlussprüfung.
Nachträglich hinzugefügte Spiele beginnen ebenfalls mit offenen Punkten.
Bei Punktekorrekturen in abgeschlossenen Abenden müssen alle Werte eingetragen sein.

---

## 🖼️ Uploads (Bilder)

| Methode | Route                                    | Beschreibung                         |
| ------- | ---------------------------------------- | ------------------------------------ |
| PATCH   | `/api/evenings/:id/group-photo`          | Abendfoto als Multipart-Datei laden  |
| DELETE  | `/api/evenings/:id/group-photo`          | Abendfoto und Varianten löschen     |
| GET     | `/api/evenings/:id/group-photo/original` | Original-Link für Teilnehmer abrufen |
| PATCH   | `/api/games/:id/image`                   | Spielbild-URL speichern              |

Der Upload verwendet das Multipart-Feld `file` und akzeptiert bis zu 10 MB
(Limit des Cloudinary-Free-Plans).
Unterstützt werden JPEG, PNG, WebP, HEIC/HEIF und AVIF. Das Original wird
unverändert gespeichert; API-Antworten enthalten eine optimierte URL und ein
`groupPhotoSrcSet` für 480, 960 und 1600 Pixel.

Spielleiter und Admins dürfen das Bild bei `fixiert` oder `abgeschlossen`
bearbeiten. Bei `gesperrt` darf dies nur ein Admin. Zum Ersetzen muss das
Multipart-Feld `confirmReplacement=true`, zum Löschen der JSON-Wert
`{ "confirmDeletion": true }` gesendet werden. Das Original kann von
Teilnehmern des Abends und von Admins abgerufen werden.

Die CDN-URLs verwenden vorläufig zufällige Asset-IDs, sind aber bei Kenntnis des
Links direkt erreichbar. Vollständig authentifizierte Cloudinary-Auslieferung ist
als spätere Erweiterung vorgesehen.

---

## 🗓️ Spieljahre

| Methode | Route                    | Beschreibung               |
| ------- | ------------------------ | -------------------------- |
| GET     | `/api/years`             | Liste aller Spieljahre     |
| POST    | `/api/years`             | Neues Jahr anlegen (Admin) |
| GET     | `/api/years/:year`       | Jahresdetails abrufen      |
| GET     | `/api/years/:year/close-preview` | Abschluss prüfen (Admin) |
| POST    | `/api/years/:year/close` | Jahr abschliessen (Admin)  |
| GET     | `/api/years/recaps` | Spieljahre mit Jahresrückblick auswählen |
| GET     | `/api/years/:year/recap` | Jahresrückblick und Freigabestatus abrufen |
| GET     | `/api/years/:year/recap/players/:userId` | Punktebeleg zum freigegebenen Jahresergebnis abrufen |
| GET     | `/api/years/awards` | Eigene Auszeichnungen aus freigegebenen Jahren abrufen |
| GET     | `/api/years/:year/recap/presentation` | Gespeicherten Stand für die Verkündung laden (Admin) |
| POST    | `/api/years/:year/recap/reveal` | Erreichen des Endstands bestätigen (Admin) |
| POST    | `/api/years/:year/recap/publish` | Enthüllten Endstand veröffentlichen (Admin) |
| PATCH   | `/api/years/:year/recap/evenings/:eveningId` | Erfasste Punkte eines gesperrten Abends korrigieren (Admin) |
| GET     | `/api/years/:year/recap/corrections` | Änderungsverlauf abrufen (Admin) |

Der Abschluss speichert den Ergebnisstand gemeinsam mit den gesperrten Abendresultaten.
`reveal` und `publish` erwarten `expectedRevision` aus der Verkündungsantwort.
Die Freigabe setzt voraus, dass der Endstand dieser Revision erreicht wurde.
Die Korrektur erwartet `expectedRevision`, `expectedVersion` des Abends,
`gameEntryId`, eine Begründung (`reason`) und eine Liste `scores` mit `userId`
und dem neuen Wert `points`. Bei einem veralteten Stand antwortet der Server mit HTTP 409.

---

## 🧮 Statistiken

| Methode | Route                               | Beschreibung            |
| ------- | ----------------------------------- | ----------------------- |
| GET     | `/api/stats/leaderboard?year=2025`  | Jahresrangliste abrufen |
| GET     | `/api/stats/user/:userId?year=2025` | Benutzerstatistik       |
| GET     | `/api/stats/user/:userId/all`       | Statistik über alle Jahre |
| GET     | `/api/stats/evenings?year=2025`     | Zusammenfassung der gewerteten Abende |
| GET     | `/api/stats/games?year=2025`        | Spielstatistik          |

Liegt für ein vorhandenes Profil und Spieljahr noch keine Benutzerstatistik vor,
liefert die Jahresabfrage HTTP 200 mit dem JSON-Wert `null`. Die Abfrage über
alle Jahre liefert bei leerer Statistik ebenfalls HTTP 200 mit `years: []`
und `byYear: {}`.

`eveningResults` in der Jahresstatistik liefert die zugehörigen Punkte und die
Platzierung pro Abend. `null` steht für einen fehlenden Messwert. Jahresübergreifende
Quoten verwenden nur Spieljahre mit bekanntem Zähler und passendem Nenner.

Platzierungen werden für alle Spieler berechnet. Bei gleicher Punktzahl teilen
sich Spieler den Platz; der nächste Platz berücksichtigt die Zahl der bereits
platzierten Spieler (`1, 1, 3`). Siege und Teilnahmen lösen keinen Punktegleichstand
auf. Die Reihenfolge innerhalb eines Gleichstands ist lediglich stabil sortiert.
Der Platzierungsdurchschnitt über alle Jahre verwendet die einzelnen bekannten
Platzierungen; gerundet wird erst in der Oberfläche.

**Bestehende Daten und laufende Jahre:** Die Lese-Endpunkte berechnen ihre
Antworten aus den gespeicherten Spielepunkten. Veraltete Top-3-Platzierungen und
UserStat-Zusammenfassungen werden dabei im Arbeitsspeicher ersetzt, ohne die
gespeicherten Dokumente zu verändern. Es zählen die Abende mit Status
`abgeschlossen` oder `gesperrt`; das Spieljahr selbst muss nicht abgeschlossen
sein. `offen` und `fixiert` gehen nicht in die Jahreswertung ein.

Der Ranglisten-Endpunkt liefert vor der Freigabe ein leeres Array. Nach der
Freigabe erhalten gleichplatzierte Sieger denselben Rang. Im Profil ist
`annualRank` ab Freigabe verfügbar. `isFinal` beschreibt den Abschluss der
Abende und `yearResultState` den Stand des Jahresrückblicks.

Statistikabrufe lesen den gespeicherten Ergebnisstand neuer Abschlüsse.
Bereits abgeschlossene Spieljahre bleiben über die historische Leseauswertung
verfügbar. Auch vorhandene Zusammenfassungen ohne
zugrunde liegende Abenddokumente bleiben lesbar und gespeichert. Bei älteren
Abenden ohne Spielaufzeichnungen dienen vorhandene Spieler-Gesamtpunkte als
Rückfallquelle. Nicht vorhandene Einzelplatzierungen lassen sich aus einer reinen
Jahressumme nicht rekonstruieren; solche Daten werden nicht automatisch bereinigt.

Die bestehenden ausdrücklich ausgelösten Schreibabläufe (Abend abschliessen,
Punkte korrigieren, Statistik neu berechnen) verwenden die korrigierte Berechnung.
Ein produktiver Statistik-Neuaufbau wurde nicht ausgeführt. Lokale Tests und ein
Vite-Build führen keinen Rollout nach Vercel oder Railway aus.

---

## 🔔 Push-Benachrichtigungen

| Methode | Route                                       | Beschreibung                         |
| ------- | ------------------------------------------- | ------------------------------------ |
| GET     | `/api/notifications/vapid-public-key`       | Öffentlichen VAPID-Schlüssel abrufen |
| GET     | `/api/notifications/preferences`            | Eigene Kategorien abrufen             |
| PATCH   | `/api/notifications/preferences`            | Eigene Kategorien aktualisieren       |
| POST    | `/api/notifications/subscriptions`          | Browser-Abonnement speichern         |
| DELETE  | `/api/notifications/subscriptions`          | Browser-Abonnement entfernen         |

Alle Routen benötigen eine Anmeldung. Ein Benutzer kann mehrere Geräte
registrieren. Beim Erstellen einer produktiven Umfrage werden alle aktiven
Benutzer mit aktiviertem Abonnement ausser dem Ersteller benachrichtigt.
Testmodus-Umfragen versenden keine echten Push-Meldungen.

Verfügbare Kategorien sind `pollAssignment`, `pollCreated`, `pollReminder`,
`pollFinalized`, `eveningChanged`, `resultsAvailable` und `eveningUpcoming`.
Beim Erstellen eines offenen Abends oder beim Wechsel der Spielleitung wird nur
der neu zugewiesene Spielleiter zur Erstellung der Umfrage aufgefordert. Offene
Umfragen werden höchstens einmal pro Kalenderwoche und nur bei fehlender eigener
Stimme gemeldet. Die Termin-Erinnerung wird einmalig sieben Tage vor dem Abend
versendet.

---

## ⚙️ Utilities

| Methode | Route            | Beschreibung             |
| ------- | ---------------- | ------------------------ |
| GET     | `/api/health`    | API-Status prüfen        |
| GET     | `/api/config/ui` | UI-Konfiguration abrufen |
| GET     | `/api/search`    | Globale Suche            |

---

## 🚨 Fehlerformat

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "scores[1].points must be a number",
    "details": { "path": "scores[1].points", "expected": "number" }
  }
}
```

---

## 📋 HTTP Status Codes

| Code | Bedeutung            |
| ---- | -------------------- |
| 200  | OK                   |
| 201  | Created              |
| 204  | No Content           |
| 400  | Bad Request          |
| 401  | Unauthorized         |
| 403  | Forbidden            |
| 404  | Not Found            |
| 409  | Conflict             |
| 422  | Unprocessable Entity |
| 500  | Server Error         |
