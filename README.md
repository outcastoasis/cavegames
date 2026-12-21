# 🎲 Spielabend App – Konzeption & Systemüberblick

## 🎯 Ziel der Anwendung

Die **Spielabend-App** ermöglicht einer privaten Freundesgruppe, gemeinsame Spieleabende (Brettspiele, Kartenspiele etc.) zu planen, Punkte zu erfassen und am Jahresende automatisch den Gewinner zu küren.  
Die Anwendung ist **mobiloptimiert**, **modern gestaltet**, **datenschutzfreundlich** und wird ausschliesslich von einer kleinen, geschlossenen Benutzergruppe verwendet.

---

## ✅ Kernfunktionen

- 🧑‍🤝‍🧑 Benutzerverwaltung (Admin, Spieler, Spielleiter, Gäste)
- 📅 Planung von Spieleabenden mit Termin-Umfragen (ähnlich Doodle)
- 🎮 Erfassen gespielter Spiele & individueller Punkte
- 🏆 Automatische Berechnung von Tages- und Jahresgewinnern
- 🗃️ Archivierung von Abenden mit Detailansicht & Bild des Abends
- 🏅 Jahresrückblick & Hall of Fame
- 🔐 Login über Benutzername & Passwort (ohne E-Mail)
- 📱 Mobiloptimierte Oberfläche im „Friendly Play“-Stil (inspiriert von Kahoot)

## Anleitungen

- [Push-Benachrichtigungen aktivieren](docs/Push-Benachrichtigungen-aktivieren.md)

---

## 🧱 Technischer Stack

- **Frontend:** React (mit eigener CSS-Architektur & Poppins-Font)
- **Backend:** Node.js + Express
- **Datenbank:** MongoDB Atlas (Cloud)
- **Deployment:** Frontend über Vercel, Backend über Railway/Render
- **Bildspeicher:** Cloudinary (CDN + URL-Referenzen)

Admin-Backups und Profilbild-Korrekturen: [Bedienung, Einrichtung und Recovery](docs/Backups.md).
`ADMIN_BACKUPS_ENABLED` bleibt bis zur geprüften Datenbank-Einrichtung deaktiviert.

---

## Lokal starten

### 1. Abhängigkeiten installieren

Im Projektroot:

```powershell
npm install
npm --prefix backend install
npm --prefix frontend install
```

### 2. Backend konfigurieren

Datei `backend/.env` anlegen:

```env
PORT=5000
MONGODB_URI=mongodb+srv://...
JWT_SECRET=dev-secret-irgendwas-langes
CLIENT_ORIGIN=http://localhost:5173

# Sitzungen: Zugriffstoken standardmässig 15 Minuten, erneuerbare Sitzung 90 Tage
AUTH_ACCESS_TOKEN_TTL=15m
AUTH_SESSION_DAYS=90
# Bei getrennten HTTPS-Domains für Vercel und Railway erforderlich:
# AUTH_COOKIE_SAME_SITE=none
# AUTH_COOKIE_SECURE=true

# Web Push (einmalig mit `npx web-push generate-vapid-keys` erzeugen)
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:admin@example.com

# Geplante Push-Erinnerungen (auf Railway aktivieren)
NOTIFICATION_SCHEDULER_ENABLED=true
NOTIFICATION_TIMEZONE=Europe/Zurich
# 0 = Sonntag, 1 = Montag, ...; Standard: Montag ab 18 Uhr
NOTIFICATION_REMINDER_WEEKDAY=1
NOTIFICATION_REMINDER_HOUR=18
# Optional, Standard: 60; erlaubt sind 15 bis 1440 Minuten
NOTIFICATION_SCHEDULER_INTERVAL_MINUTES=60

CLOUDINARY_CLOUD_NAME=...
CLOUDINARY_API_KEY=...
CLOUDINARY_API_SECRET=...

# Nur bei einem Deployment hinter genau einem Reverse Proxy aktivieren:
# TRUST_PROXY_HOPS=1
```

`MONGODB_URI`, `JWT_SECRET` und `CLIENT_ORIGIN` werden für den lokalen Start benötigt. Zugriffstokens sind standardmässig 15 Minuten gültig und werden über eine rotierende, in MongoDB gespeicherte 90-Tage-Sitzung automatisch erneuert. Der dauerhafte Sitzungsschlüssel wird ausschliesslich als `HttpOnly`-Cookie gespeichert. Bei getrennten Vercel- und Railway-Domains müssen auf Railway `AUTH_COOKIE_SAME_SITE=none` und `AUTH_COOKIE_SECURE=true` gesetzt werden. Für iOS/Safari sind eigene Subdomains unter derselben Hauptdomain oder ein Same-Origin-API-Proxy zuverlässiger als Drittanbieter-Cookies. Die drei `VAPID_*`-Werte aktivieren Push-Benachrichtigungen und müssen auf Railway als Service-Variablen mit denselben, dauerhaft beibehaltenen Schlüsseln gesetzt werden. `NOTIFICATION_SCHEDULER_ENABLED=true` aktiviert die wöchentlichen Erinnerungen an noch nicht beantwortete Umfragen sowie die Meldung sieben Tage vor einem Spieleabend. Die Zustellungen werden in MongoDB dedupliziert und deshalb auch bei stündlicher Prüfung nur einmal pro Zeitraum versendet. Die Cloudinary-Werte werden für Bild-Uploads verwendet. `TRUST_PROXY_HOPS` muss beim Deployment auf die tatsächliche Anzahl vertrauenswürdiger Reverse-Proxy-Hops gesetzt werden, damit das Login-Limit die echte Client-IP verwendet.

### Push-Benachrichtigungen überprüfen

Unter **Einstellungen → Benachrichtigungen** wird die Registrierung dieses Geräts mit dem angemeldeten Konto auf dem Server und dem aktuellen VAPID-Schlüssel verglichen. Bei einer fehlenden oder veralteten Registrierung **Erneut aktivieren** wählen. Eine Browser-Berechtigung allein genügt nicht.

**Testbenachrichtigung senden** testet den echten Versand vom Backend an genau dieses Gerät, unabhängig von den Benachrichtigungsarten. Die Bestätigung bedeutet, dass der Push-Dienst die Nachricht angenommen hat; die sichtbare Anzeige auf dem Gerät muss zusätzlich geprüft werden. Abgelaufene Abonnements (HTTP 404/410) werden entfernt. Andere Fehler werden mit dem HTTP-Status des Push-Dienstes in Railway protokolliert.

- **Neue Umfrage:** Der Ersteller erhält selbst keine Meldung. Testdaten lösen keine Pushs aus.
- **Offene Abstimmungen:** Mit den Standardwerten montags ab 18 Uhr in `Europe/Zurich`, nur wenn noch keine Stimme abgegeben wurde.
- **Abend in einer Woche:** Am lokalen Kalendertag sieben Tage vorher, beim nächsten Scheduler-Durchlauf, nur für echte Abende mit Status `fixiert`. `NOTIFICATION_REMINDER_WEEKDAY` und `NOTIFICATION_REMINDER_HOUR` betreffen ausschliesslich offene Abstimmungen.
- **Railway-Logs:** Beim Start muss `Push-Scheduler läuft alle 60 Minuten.` erscheinen. Jeder abgeschlossene Durchlauf protokolliert auch null Zustellungen. Bei `Push-Konfiguration fehlerhaft` die drei `VAPID_*`-Variablen prüfen; öffentliches und privates Schlüsselpaar müssen zusammenpassen und dauerhaft beibehalten werden.
- **Betrieb:** Der Scheduler läuft innerhalb des Backend-Prozesses. In Railway muss dieser für verlässliche Erinnerungen durchgehend laufen (Serverless/App Sleeping deaktivieren). Ausfallzeiten über das gesamte Versandfenster werden nicht nachgeholt.

Gezielte lokale Prüfung ohne Produktionsdaten oder echte Push-Nachrichten:

```powershell
cd backend
node --test tests/pushNotifications.test.js tests/notificationDelivery.integration.test.js
```

#### Eine bestehende Umfrage einmalig nachmelden

Das manuelle Skript `backend/scripts/notifyPoll.js` verwendet ausschliesslich die ausdrücklich gesetzten Service-Variablen; es lädt keine lokale `.env`. Auf Railway nach Deployment im Backend-Verzeichnis ausführen (z. B. per [Railway SSH](https://docs.railway.com/cli/ssh)):

```sh
node scripts/notifyPoll.js --list
node scripts/notifyPoll.js --poll-id UMFRAGE_ID
node scripts/notifyPoll.js --poll-id UMFRAGE_ID --send
```

Falls die Railway-Shell `node: command not found` meldet, den Befehl über die vorhandene Mise-Laufzeit starten:

```sh
mise exec -- node scripts/notifyPoll.js --list
mise exec -- node scripts/notifyPoll.js --poll-id UMFRAGE_ID
mise exec -- node scripts/notifyPoll.js --poll-id UMFRAGE_ID --send
```

Jeden Befehl auf einer Zeile ohne abschliessenden Backslash eingeben. Railway beschreibt `mise exec --` als [Workaround für fehlende Node-Werkzeuge in der Service-Konsole](https://station.railway.com/questions/service-console-no-longer-recognizes-npm-899afb6f).

`--list` zeigt die IDs offener echter Umfragen, der zweite Befehl nur Nachricht und Empfängerzahlen. Ausschliesslich `--send` versendet. Der Nachversand schliesst den Ersteller ein und respektiert aktive Konten, vorhandene Geräte-Abonnements und die Kategorie „Neue Umfragen“. Er ist auf offene Umfragen in aktiven oder geplanten Spieljahren beschränkt. Erfolgreich benachrichtigte Nutzer werden in MongoDB vermerkt und bei erneutem oder parallelem Aufruf übersprungen; vollständig fehlgeschlagene Zustellungen bleiben wiederholbar. Ein Nutzer kann die Meldung auf mehreren registrierten Geräten erhalten. Der Bericht zählt vom Push-Dienst angenommene Zustellungen pro Nutzer, keine bestätigten Anzeigen auf den Geräten. Bei `inProgressUsers` zunächst laufende Aufrufe bzw. unvollständige Zustellungsbelege prüfen. Das Skript wird beim Serverstart nie automatisch ausgeführt.

### 3. Frontend konfigurieren

Datei `frontend/.env` anlegen:

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

### 4. Frontend und Backend starten

Im Projektroot:

```powershell
npm run dev
```

Das startet parallel:

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:5000`

Backend-Test:

```text
http://localhost:5000/api/test
```

---

## 🧱 Strukturvorlage (Beispiel)

```
spielabend-app/
│
├── backend/
│   ├── controllers/
│   ├── models/
│   ├── routes/
│   ├── middleware/
│   ├── config/
│   ├── utils/
│   ├── server.js
│   ├── .env
│   ├── package.json
│   ├── README.md
│
│
├── frontend/
│   ├── public/
│   │   ├── index.html
│   │   ├── manifest.json
│   │   └── icons/
│   │
│   ├── src/
│   │   ├── assets/
│   │   │   ├── images/
│   │   │   └── fonts/
│   │   │
│   │   ├── components/
│   │   │   ├── ui/
│   │   │   ├── forms/
│   │   │   ├── charts/
│   │   │   └── common/
│   │   │
│   │   ├── pages/
│   │   │   ├── Home.jsx
│   │   │   ├── Evenings.jsx
│   │   │   ├── EveningDetail.jsx
│   │   │   ├── Polls.jsx
│   │   │   ├── Leaderboard.jsx
│   │   │   ├── Admin.jsx
│   │   │   ├── Login.jsx
│   │   │
│   │   ├── layouts/
│   │   │   ├── DashboardLayout.jsx
│   │   │   ├── AdminLayout.jsx
│   │   │   └── AuthLayout.jsx
│   │   │
│   │   ├── context/
│   │   │   ├── AuthContext.jsx
│   │   │   └── ThemeContext.jsx
│   │   │
│   │   ├── hooks/
│   │   │   ├── useAuth.js
│   │   │   ├── useFetch.js
│   │   │   └── useModal.js
│   │   │
│   │   ├── styles/
│   │   │   ├── foundations/
│   │   │   │   ├── tokens.css
│   │   │   │   └── base.css
│   │   │   ├── components/
│   │   │   │   └── Form.css
│   │   │   ├── layouts/
│   │   │   └── pages/
│   │   │
│   │   ├── services/
│   │   │   ├── api.js
│   │   │   └── endpoints.js
│   │   │
│   │   ├── App.jsx
│   │   ├── index.js
│   │   └── router.js
│   │
│   ├── .env
│   ├── package.json
│   ├── vite.config.js
│   └── README.md
│
└── README.md (Hauptprojekt)
```

---

## 🗺️ Sitemap / Seitenstruktur

- **Startseite / Dashboard**
  - Begrüssung & aktuelles Spieljahr
  - Nächster Abend (Countdown, Details, Abstimmung)
  - Letzter Abend (Datum, Sieger, Bild des Abends)
- **Abende (Liste)** → sortiert nach Datum, mit Ort & Siegern
- **Abend-Details** → Spiele, Punkte, Fotos, Spielleiter, Teilnehmer
- **Punkte erfassen** → nur Spielleiter/Admin
- **Umfragen** → Terminabstimmungen mit Auswahl
- **Jahresrückblick / Hall of Fame**
- **Profilseite (optional)** → persönliche Statistiken, Siege, Teilnahmen
  **Adminbereich**
  - 👥 Benutzerverwaltung
  - 📅 Jahre verwalten (inkl. Jahr abschliessen)
  - 📤 Datenexport (optional)

---

## 🎨 Designkonzept

- **Stil:** Freundliche, übersichtliche mobile Oberfläche mit dezenten Spielmotiven.
- **Farben:** Violett als Hauptfarbe, helle neutrale Flächen und semantische Farben für Erfolg, Warnungen und Fehler.
- **Schrift:** [Poppins](https://fonts.google.com/specimen/Poppins)
- **Navigation:** Bottom-Navigation mit Lucide-Icons
- **UI:** Gemeinsame Karten, Buttons, Formularfelder, Dialoge und Rückmeldungen.
- **Übergänge:** Ruhiger Seitenwechsel mit kurz sichtbarer vorheriger Ansicht, dezente Richtungswechsel bei Detailansichten und verzögerte Ladeanzeigen mit Mindestdauer.
- **Toasts:** Automatische Anzeigezeit von fünf Sekunden für normale Hinweise und Bestätigungen, acht Sekunden für kurzzeitige Warnungen und Fehler. Wichtige Fehler und Meldungen mit Wiederholungsaktion bleiben verfügbar. Zeitlich begrenzte Meldungen zeigen eine pausierende Ablaufleiste und werden kurz ausgeblendet.

Die Gestaltungsregeln und Komponenten sind im [Cavegames-Designsystem](docs/design.md) dokumentiert. Die gemeinsamen CSS-Tokens liegen in `frontend/src/styles/foundations/tokens.css`.

---

## 👥 Rollen & Berechtigungen

### Globale Rollen (Systemweit)

| Rolle       | Beschreibung                                     | Beispielrechte                      |
| ----------- | ------------------------------------------------ | ----------------------------------- |
| **Admin**   | Vollzugriff, Jahresabschluss, Benutzerverwaltung | `canManageUsers`, `canLockEvenings` |
| **Spieler** | Teilnahme an Abenden, Punkte & Ergebnisse sehen  | `canViewStats`, `canVote`           |
| **Gast**    | Nur Lesezugriff, kein Login nötig (optional)     | `canViewPublic`                     |

### Abend-spezifische Rollen (pro Evening)

| Lokale Rolle    | Beschreibung                                                                                               |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| **Spielleiter** | Vom Admin oder beim Anlegen des Abends zugewiesen. Darf Spiele & Punkte beim zugewiesenen Abend verwalten. |

**Beispiel:**

- User A → nur „Spieler“
- User B → „Admin“ und „Spieler“
- User C → „Spieler“, aber „Spielleiter“ bei mehreren Abenden

Die Spielleiter-Zuweisung erfolgt im jeweiligen `evenings`-Dokument über das Feld `spielleiterId`.

---

## 🛠️ Admin-Funktionen

Admins verwalten zentrale Inhalte über ein eigenes Menü im Header (Zahnrad-Icon).  
Die folgenden Seiten stehen nur für Admins zur Verfügung:

- 👥 `/admin/users` – Benutzer und Rollen verwalten
- 📅 `/admin/years` – Spieljahre erstellen & Jahresabschluss
- 📤 `/admin/export` – CSV-Export und Bilder (optional)
- 📆 `/abende` – Admins können direkt Abende erstellen und verwalten
- 🧮 `/admin/years/:year` – Alle Abende eines Jahres einsehen & Jahr abschliessen

Die Admin-Funktionen sind über ein Dropdown-Menü im Header erreichbar, nicht über ein eigenes Dashboard.

---

## 🔐 Authentifizierung & Autorisierung

- **Token-Art:** kurzlebiges JWT-Zugriffstoken plus rotierende, serverseitig widerrufbare Refresh-Sitzung
- **Gültigkeit:** Zugriffstoken standardmässig 15 Minuten; aktive Sitzung rollierend 90 Tage
- **Speicherung:** Zugriffstoken nur im Arbeitsspeicher, Refresh-Schlüssel als `HttpOnly`-/`Secure`-Cookie
- **Middleware:** `checkAuth` prüft Token, `checkRole()` prüft Berechtigung
- **Erstinstallation:** Der erste Admin wird manuell provisioniert. Weitere Benutzer werden ausschliesslich über die Admin-Benutzerverwaltung angelegt.

**Middleware-Beispiel (Express):**

```js
app.post("/api/evenings", checkAuth, checkRole("admin"), createEvening);
app.patch(
  "/api/evenings/:id/games",
  checkAuth,
  checkRole("spielleiter"),
  updateGames,
);
```

---

## 🧩 Datenbankmodelle (MongoDB)

### 🧑 `users`

```json
{
  "_id": "ObjectId",
  "username": "Max",
  "displayName": "Max Mustermann",
  "passwordHash": "hashed_pw",
  "role": "spieler",
  "createdAt": "...",
  "active": true
}
```

### 🎲 `games`

```json
{
  "_id": "ObjectId",
  "name": "Uno",
  "categoryIds": ["category123"],
  "imageUrl": "https://...",
  "description": "...",
  "createdBy": "user123",
  "timesPlayed": 7,
  "createdAt": "..."
}
```

### 📅 `evenings`

```json
{
  "_id": "ObjectId",
  "date": "2025-10-06T19:00:00Z",
  "organizerId": "user123",
  "spielleiterId": "user456",
  "participantIds": ["user123", "user456"],
  "spieljahr": 2025,
  "status": "open",
  "pollId": "poll123",
  "games": [
    {
      "gameId": "game456",
      "scores": [
        { "userId": "user123", "points": 10 },
        { "userId": "user456", "points": 6 }
      ],
      "notes": "Zweimal UNO gespielt"
    }
  ],
  "groupPhotoUrl": "https://...",
  "createdAt": "...",
  "updatedAt": "..."
}
```

### 🧮 `userStats` (automatisch, pro Spieljahr)

```json
{
  "_id": "ObjectId",
  "userId": "user123",
  "spieljahr": 2025,
  "totalPoints": 187,
  "totalWins": 5,
  "eveningsAttended": 9
}
```

---

## 🧮 Punktelogik & Statistik-Regeln

### Abendwertung

- Jeder Abend kann mehrere Spiele enthalten.
- Punkte jedes Spielers werden pro Abend **aufsummiert**.
- Nach dem Schliessen des Abends werden die Gesamtsummen fixiert.

### Tagessieger

- Der Spieler mit der höchsten Punktzahl am Abend ist Tagessieger.
- Bei Gleichstand gibt es mehrere Sieger.

### Jahreswertung

- Wird erst nach Abschluss **aller Abende** eines Jahres erstellt.
- Die Gesamtpunkte aller Abende werden pro Spieler summiert.
- Der Spieler mit den meisten Punkten ist Jahressieger.
- Gleichstände sind möglich und werden gemeinsam angezeigt.
- Siege zählen nur als Statistikwert.

### Statistische Felder

| Feld               | Beschreibung                    |
| ------------------ | ------------------------------- |
| `totalPoints`      | Summe aller Punkte eines Jahres |
| `totalWins`        | Anzahl gewonnener Abende        |
| `eveningsAttended` | Anzahl besuchter Abende         |
| `rank`             | Platz im Jahresranking          |

---

## 🔄 Spielabend-Workflow (finale Version mit nur einem offenen Abend)

### 🧩 Phasenübersicht

1. 🛠️ **Planung durch Admin**
2. 📊 **Umfrage durch Spielleiter**
3. 📆 **Fixierung & Teilnahme durch Spieler**
4. 🎲 **Durchführung & Punkteerfassung**
5. ✅ **Abschluss & Archivierung**

---

### 1. 🛠️ Admin erstellt einen neuen Abend

- Nur **ein offener Abend** gleichzeitig erlaubt
- Wird einem **Spieljahr** zugeordnet
- Ort wird automatisch durch den Organisator bestimmt
- **Spielleiter** wird eingetragen, Datum bleibt leer
- Status: `offen`
- Spielleiter erhält Meldung: _„Dir wurde ein neuer Abend zur Koordination zugeteilt.“_

---

### 2. 📊 Spielleiter erstellt Umfrage

- Legt mehrere Terminvorschläge an
- Alle Spieler erhalten Benachrichtigung _„Neue Termin-Umfrage verfügbar“_
- Spieler dürfen für **einen oder mehrere Termine abstimmen**
- Nach Entscheidung durch Spielleiter wird Termin fixiert → Status: `fixiert`

---

### 3. 📆 Spieler bestätigen Teilnahme

- Nach Fixierung sehen alle Spieler: **Datum, Uhrzeit, Ort**
- Spieler klicken „Ich nehme teil“ (Eintrag in Teilnehmerliste)
- Optionale Vorab-Spielvorschläge möglich

---

### 4. 🎲 Durchführung & Bearbeitung durch Spielleiter

- Am Abend oder danach:
  - Teilnehmerliste bearbeiten
  - Spiele mit Punkten eintragen (mit Dropdown + „Neues Spiel hinzufügen“)
  - Gruppenfoto hochladen
- Abend wird manuell auf `abgeschlossen` gesetzt
- Sieger wird automatisch ermittelt (höchste Punktzahl)

---

### 5. ✅ Abschluss durch Admin

- Admin prüft und **sperrt den Abend**
- Abend wird in die **Historie** übernommen
- Jahresstatistik (`userStats`, `gameStats`) wird aktualisiert (Achtung: Gleichstand möglich)

---

### Status-Phasen

| Status          | Beschreibung                       | Verantwortlich      |
| --------------- | ---------------------------------- | ------------------- |
| `offen`         | Abend angelegt, Umfrage ausstehend | Admin / Spielleiter |
| `fixiert`       | Datum steht fest, Teilnahme läuft  | Spielleiter         |
| `abgeschlossen` | Spiele & Punkte eingetragen        | Spielleiter         |
| `gesperrt`      | Final archiviert                   | Admin               |

---

## 🖼️ Upload-Handling (Bilder)

- Bilder werden **nicht** in MongoDB gespeichert. Dort liegen nur Cloudinary-ID,
  URL und technische Metadaten.
- Abendfotos werden als unverändertes Original in **Cloudinary** gespeichert.
  Die App liefert daraus responsive Varianten mit 480, 960 oder 1600 Pixeln
  sowie automatischer Format- und Qualitätsoptimierung aus.
- Abendfotos: maximal 10 MB; JPEG, PNG, WebP, HEIC/HEIF oder AVIF. Das
  entspricht dem aktuellen Bildlimit des Cloudinary-Free-Plans.
- Die Abendfoto-Uploads sind bewusst vom bestehenden Profilbild-Upload-Service
  getrennt.

| Typ         | Hochgeladen von            | Zugriff               |
| ----------- | -------------------------- | --------------------- |
| Abendfoto   | Spielleiter/Admin          | Teilnehmer des Abends |
| Spielbild   | Spielleiter/Admin          | Alle Spieler          |
| Profilbild  | Benutzer selbst (optional) | Nur eingeloggter User |

---

## 📦 Vorteile von Cloudinary

- 🚀 CDN-Auslieferung weltweit
- 🖼️ Automatische Optimierung & Thumbnails
- 🧰 Transformationen via URL
- 🆓 Kostenloser Plan für kleine Projekte

Abendfotos verwenden vorläufig den öffentlichen Cloudinary-Delivery-Typ mit
zufälligen, nicht vorhersagbaren Asset-IDs. Sie erscheinen nur in der
angemeldeten App, sind bei Kenntnis der CDN-URL technisch jedoch direkt
erreichbar. Eine vollständig authentifizierte Medienauslieferung kann später im
separaten Abendfoto-Service aktiviert werden.

---

## 📊 Sicherheit & Validierung

- Nur authentifizierte Benutzer dürfen Daten ändern
- Bildvalidierung über Backend (Grösse, Typ)
- Passwörter mit **bcrypt** gehasht
- Kurzlebige JWTs werden automatisch erneuert; Refresh-Geheimnisse werden nur gehasht gespeichert und bei jeder Erneuerung rotiert
- Passwortwechsel, Deaktivierung und Benutzerlöschung widerrufen alle Langzeitsitzungen des Users
- Rate-Limiting für Login-Endpunkte
- API-Eingaben werden vor der Verarbeitung auf Typen, Grenzen und erlaubte Felder geprüft, auch bei Updates und verschachtelten Einträgen. Unbekannte Felder werden abgelehnt; Validierungsfehler führen zu keinen Teiländerungen.
- Ungültige Eingaben und unzulässige übermittelte Referenzen ergeben `400`, fehlende adressierte Datensätze `404` und Zustands- oder Versionskonflikte `409`. Das bisherige Antwortfeld `error` bleibt erhalten; die gemeinsame Eingabevalidierung ergänzt `code: INVALID_INPUT` und gegebenenfalls feldbezogene Hinweise unter `fields`.
- Punkte sind ganze Zahlen von **0 bis 1’000’000 je Spieler und Spieleintrag**. Ein leeres Punktefeld beziehungsweise ein übermittelter Score ohne `points` zählt als 0; pro aktuellem Teilnehmer bleibt genau ein Score erforderlich. Andere Datentypen werden nicht in Zahlen umgewandelt.
- Termineingaben verwenden immer **Schweizer Ortszeit (`Europe/Zurich`)**, auch auf Geräten im Ausland. Ein kombiniertes Feld öffnet den React-Datepicker-Kalender mit einer grafischen Viertelstunden-Auswahl; deren Beschriftung lautet «Zeit». Auch bei 320 und 360 Pixeln bleiben Datum und Zeit im selben Eingabefeld. Der Kalender wird erst beim Öffnen nachgeladen. Neue Umfragevorschläge dürfen nicht an vergangenen Schweizer Kalendertagen liegen. Historische Terminkorrekturen bleiben möglich; Kalenderjahr und Spieljahr sind unabhängig. Unveränderte alte Termine werden einschliesslich Sekunden erhalten. Fehlende Ortszeiten bei der Frühlingsumstellung sind gesperrt; die gültigen Zeiten davor und danach bleiben auswählbar.
- Für neue Passwörter gelten mindestens sechs Zeichen und höchstens 72 UTF-8-Bytes. Texte sind begrenzt: Spielname 120, Kategorie 80, Beschreibung und Notizen jeweils 5’000, Bild-URL 2’048 und Ort 120 Zeichen. Die bisherigen Benutzer- und Anzeigenamensgrenzen bleiben bestehen.
- Neue Verknüpfungen werden innerhalb der bestehenden Transaktionen gegen Löschung, Archivierung und Deaktivierung abgesichert. Testabende dürfen verfügbare Live- und Testspiele nutzen; Liveabende ausschliesslich Livespiele. Spielnamen bleiben bereichsübergreifend eindeutig. Kategorien werden zentral verwaltet und über IDs zugeordnet. Der kontrollierte Übergang vorhandener Spiele und die Unterstützung älterer Backups sind in [docs/Spieleverwaltung.md](docs/Spieleverwaltung.md) beschrieben.

---

## 📂 Lizenz & Hinweise

Private Freizeit-App, nicht für öffentliche Nutzung vorgesehen.  
© 2025 – Spielabend App | Alle Rechte beim Entwickler.
