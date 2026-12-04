# Pendenzen

Stand der Analyse: 4. Dezember 2026. Aufgaben innerhalb einer Priorität in der angegebenen Reihenfolge bearbeiten.

| Priorität | Bedeutung                | Schwerpunkt                                     |
| --------- | ------------------------ | ----------------------------------------------- |
| P0        | Sofort beheben           | Zugriffsschutz                                  |
| P1        | Als Nächstes umsetzen    | Korrekte Ergebnisse und verlässliche Daten      |
| P2        | Danach verbessern        | Bedienbarkeit, Barrierefreiheit und Performance |
| P3        | Anschliessend bearbeiten | Bereinigung und optionale Erweiterungen         |

## P0 – Zugriffsschutz

- [x] **Berechtigungslücke bei Abendaktionen schliessen.**
      Bestehende Abendaktionen prüfen ausschliesslich die URL-ID; nur das Erstellen einer Umfrage verwendet ausdrücklich die `eveningId` aus dem Body. Abweichende IDs im Body können die Rechteprüfung nicht umleiten. Ungültige IDs werden abgelehnt. Bei Planungs- und Spieleaktionen wird auch ein zwischenzeitlicher Wechsel der Spielleitung berücksichtigt.
      **Abnahme:** Ein Spielleiter kann fremde Abende auch mit abweichender `eveningId` im Request-Body nicht verändern. Alle Routen mit dieser Middleware durch Regressionstests absichern.

## P1 – Fachlogik und Datenkonsistenz

- [x] **Umfrage- und Abendstatus serverseitig absichern.**
      Abstimmen ist nur bei offener Umfrage und offenem Abend möglich. Die erstmalige Finalisierung erfordert einen vorhandenen Vorschlag. Zustandswechsel sind zentral abgesichert; erneutes Finalisieren kann abgeschlossene Abende nicht zurücksetzen. Umfrage und Abend werden gemeinsam in Transaktionen geändert; Planungsänderungen verwenden Versionsschutz.
      **Abnahme:** Nach Fixierung sind keine weiteren Stimmen möglich; ein abgeschlossener Abend lässt sich über die Umfrage nicht erneut fixieren. Manuelle Terminkorrekturen durch Spielleiter bei fixierten Abenden und durch Admins auch bei abgeschlossenen Abenden eines noch nicht abgeschlossenen Spieljahrs bleiben möglich. Sie dürfen ausserhalb der Umfragevorschläge liegen, erhalten den bestehenden Abschlussstatus und gleichen den angezeigten Umfragetermin ab. Gezieltes Wiederöffnen durch Admins bleibt vor der Spieleerfassung möglich.

- [x] **Platzierungen, Gleichstände und Jahresgewinner korrigieren.**
      Alle Plätze werden berechnet, einschliesslich Platz 4 und tiefer. Abend- und Jahresranglisten verwenden bei Gleichstand dieselbe Regel (`1, 1, 3`); alle Jahressieger werden gleichwertig angezeigt. Der Durchschnitt über alle Jahre gewichtet die einzelnen Platzierungen. Bestehende Einträge werden beim Lesen aus den Spielepunkten berechnet, ohne MongoDB-Dokumente umzuschreiben. Vorhandene Altdaten ohne Originalspiele beziehungsweise Abenddokumente bleiben als Rückfallquelle erhalten. Neue reguläre Abschlüsse und Korrekturen verwenden ebenfalls die korrigierte Berechnung.
      **Abnahme:** Platz 1 und Platz 4 ergeben 2,5; gleiche Jahrespunkte ergeben denselben Rang. Ein laufendes Spieljahr liefert einen Zwischenstand und erst ein abgeschlossenes Jahr endgültige Jahressieger. Es gibt keine neue Datenmigration, Schemaänderung oder automatische Bereinigung. Produktive MongoDB sowie Vercel-/Railway-Deployments wurden nicht verändert; der Produktionsrollout bleibt separat.

- [x] **Historische Daten beim Löschen von Benutzern und Spielen erhalten.**
      Verknüpfte Benutzer werden deaktiviert, verwendete Spiele archiviert; endgültiges Löschen ist nur ohne Verknüpfungen möglich. Die Prüfung umfasst alle Jahre sowie Live- und Testdaten, einschliesslich Umfragen und alter Statistikfelder. Verwaltung bietet Deaktivierung/Aktivierung und Archivierung/Wiederherstellung. Neue Zuteilungen und Löschungen sind durch gemeinsame Schreibsperren innerhalb von Transaktionen abgesichert. Offene/fixierte Abende müssen vor der Deaktivierung ihrer Leitung neu zugeteilt oder abgeschlossen werden. Bisherige Teilnahmen und Resultate bleiben unverändert; historische Korrekturen mit unveränderter deaktivierter Leitung bleiben möglich. Deaktivierung widerruft bestehende Sitzungen und Push-Abonnements.
      **Abnahme:** Automatisierte Routen- und Mongoose-Persistenztests decken Löschsperren, Wiederherstellung, veraltete Auswahllisten, Transaktionsabbruch, Berechtigungen und Testdaten-Reset ab. Fehlende historische Referenzen liefern Platzhalter mit vorhandener ID und Punktzahl; frühere gelöschte Namen werden nicht erfunden. Archivierte Spiele bleiben in Abenddetails und Statistiken sichtbar und bestehende Resultate bearbeitbar. Frontend-Lint und Produktionsbuild sind erfolgreich. Datenbankzugriffe werden in Tests ersetzt; ein echter MongoDB-Parallelbetrieb und ein produktiver UI-End-to-End-Test wurden nicht ausgeführt. Keine Live-Datenänderung, Migration oder Bereitstellung erfolgt; ein fehlendes Archivfeld bedeutet weiterhin verfügbar.

- [x] **Datenbackups und Profilbild-Korrektur für Admins.**
      Unverschlüsseltes Gesamtbackup als Download, einschliesslich Live-/Testdaten und Bildverknüpfungen. Geprüfte Wiederherstellung mit Sicherheitskopie, Wartungssperre, Transaktion und Sitzungswiderruf. Freie Profilbilder auswählen, neu hochladen oder Standardbild setzen; belegte Bilder aller Profile werden ausgeschlossen und parallele Zuordnungen abgesichert. Keine Bilddateien im Backup. Einrichtungs-/Recovery-Skripte werden nicht automatisch ausgeführt. Die benötigten Live-Indizes wurden am 3. Dezember 2026 rein lesend geprüft; anschliessend wurde nach Freigabe ausschliesslich `app_operations/backups-v1` angelegt und mit Status `ready` verifiziert. Bestehende App-Daten und Indizes blieben unverändert. Das optionale Benutzerfeld `authEpoch` wird erst bei einem Restore gesetzt. Funktion ist standardmässig ausgeschaltet; Deployment und Aktivierung stehen aus. Ablauf und Freigabeschritte: [docs/Backups.md](docs/Backups.md).
      **Abnahme:** 266 Backend-Tests inklusive echtem isoliertem MongoDB-Durchlauf erfolgreich: vollständige Wiederherstellung, BSON-/ID-Erhalt, Rückabwicklung bei Schreibfehlern, Jahresindizes, alte Statistiken, Zugänge, konkurrierende Bildauswahl, Verbindungsabbruch und Offline-Recovery auf einer leeren Zieldatenbank. 18 Browser-Tests prüfen Desktop und Touch-Ansichten mit simulierten APIs; Frontend-Lint, Produktionsbuild und visuelle Prüfung sind erfolgreich.

- [x] **Statistikneuaufbau und Jahresabschluss atomar ausführen**
      Abendänderung, Abendwerte, Benutzerstatistiken und Jahresabschluss verwenden gemeinsame MongoDB-Transaktionen. Eine tatsächliche Änderung der bestehenden Jahresrevision (`__v`) koordiniert auch neue Abende, Umfragen, Jahresaktivierung, Verschiebungen, Löschungen und Testdatenreset. Treiberwiederholungen verwenden unveränderte Eingabeentwürfe; veraltete Abendversionen ergeben einen Konflikt. Der manuelle Teil-Rollback des Jahresabschlusses entfällt. Hinzufügen von Spielen zu abgeschlossenen Abenden und Wechsel der Spielleitung aktualisieren ebenfalls die Statistik.
      Abendfoto-Löschaufträge werden zusammen mit der Datenänderung dauerhaft in der bestehenden Collection `app_operations` gespeichert und erst nach dem Commit ausgeführt. Fehlgeschlagene Aufträge lassen sich unter Admin → Backups → Bildbereinigung erneut ausführen. Noch verwendete Bilder bleiben erhalten; abweichende Cloudinary-Clouds werden nicht bereinigt. Ein erfolgreicher Restore verwirft bisherige Aufträge atomar und behält das Backupformat v1 bei. Bedienung und technische Grenzen: [docs/Backups.md](docs/Backups.md#wiederholbare-abendfoto-bereinigung).
      **Abnahme:** 311 Backend-Tests erfolgreich, darunter 45 neue Tests im isolierten echten MongoDB-Replica-Set. Geprüft sind Schreibfehler nach Teilschritten, tatsächliche parallele Zugriffe, Versionskonflikte, Live-/Testtrennung, Fotoersatz während des Jahresabschlusses, fehlgeschlagene Bildlöschungen, Wiederholung, Wartung und Restore-Rückabwicklung. 27 Browser-Tests mit simulierten APIs bei 1280, 390 und 320 Pixeln sowie Frontend-Lint, Produktionsbuild und visuelle Prüfung der Bildbereinigung erfolgreich. Keine App-Datenbank oder produktiven Cloudinary-Dateien für Tests verwendet, keine Migration und kein Deployment ausgeführt.

- [x] **Alle offenen Umfragen in der Spieleransicht anzeigen.**
      Offene Umfragen des aktiven und der geplanten Spieljahre erscheinen als separate Karten mit Spieljahr, Spielleitung, Ort und Abendverknüpfung. Auswahl, Speicherstatus und Fehler sind je Umfrage getrennt; Speichern, erneutes Laden und Fixieren erhalten die Entwürfe anderer Karten. Abendkarten, Home-Hinweise, neu erstellte Umfragen und Push-Mitteilungen führen gezielt zur zugehörigen Umfrage.
      Fixierte Umfragen sind je Spieljahr eingeklappt und werden erst beim Öffnen des Bereichs abgerufen; erneutes Aufklappen verwendet die bereits geladenen Daten. Ein ausdrücklicher Direktlink zu einer fixierten Umfrage öffnet nur deren Verlauf. Abgeschlossene Spieljahre werden in der Spieleransicht weder angezeigt noch als Umfragen abgerufen, auch nicht über Direktlinks. Abendlisten liefern nur Umfrage-IDs und laden keine Umfrageinhalte vor. Die Adminverwaltung behält ihren vollständigen Zugriff. Manuell korrigierte Termine ausserhalb der ursprünglichen Vorschläge bleiben sichtbar. Keine Schemaänderung oder Migration erforderlich.
      **Abnahme:** 321 Backend-Tests erfolgreich, darunter zehn neue Testfälle mit echtem isoliertem MongoDB-Replica-Set. Geprüft sind der Ausschluss archivierter Umfragedokumente bereits vor dem Abruf, getrennte offene und historische Abfragen, unveränderte Daten bei Lesezugriffen, Live-/Testtrennung, unabhängige parallele Stimmen und Statuswechsel. 90 unterschiedliche Browserfälle mit simulierten APIs erfolgreich (63 Umfragefälle, 27 bestehende Verwaltungsfälle); Frontend-Lint und Produktionsbuild ebenfalls erfolgreich. Umfragen bei 320, 360, 390, 768 und 1280 Pixeln geprüft, einschliesslich Tastaturbedienung, Touch-Zielen ab 44 Pixeln, Fehlerwiederholung, Entwurfserhalt und Direktlinks. Bestehende Komponenten für Karten, Buttons, Avatare, Status und Bestätigung wiederverwendet; neue Klappbereiche folgen dem [WAI-Accordion-Muster](https://www.w3.org/WAI/ARIA/apg/patterns/accordion/) und die Touch-Ziele dem [WCAG-Ziel von 44 CSS-Pixeln](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html). Die bestehende Bundle-Grössenwarnung bleibt. Keine App-Datenbank oder produktiven Bild-/Push-Dienste für Tests verwendet; kein Deployment ausgeführt.

- [x] **Mehrfachspeichern und Verlust ungespeicherter Eingaben verhindern.**
      «Spiel hinzufügen» sperrt sofort gegen Mehrfachauslösung, kennzeichnet das Speichern und sperrt Eingaben und Schliessen während des Requests. Katalogspiel, Abendzuordnung, Statistik und Speicherbeleg werden gemeinsam in einer Transaktion geschrieben. Eine pro Aktion unveränderte `requestId` ist serverseitig erforderlich; Wiederholungen mit gleicher Kennung und gleichem Inhalt führen auch nach verlorener Antwort oder späterem Löschen des Spieleintrags zu keinem neuen Eintrag. Eine neue Kennung erlaubt ausdrücklich eine weitere Runde desselben Spiels. Bei unklarem Speicherergebnis bleibt die Eingabe für die unveränderte Wiederholung gesperrt. Der optionale Speicherbeleg im Abend benötigt keine Bestandsmigration und bleibt im bestehenden Backupformat erhalten. Frontend und Backend müssen bei der Bereitstellung gemeinsam aktualisiert werden; ältere Spielrequests ohne Kennung werden mit einem Hinweis zum Neuladen abgelehnt.
      Punkte, Umfrageauswahlen und der Spieldialog verwenden einen gemeinsamen Schutz vor interner Navigation, Browser-Zurück, Neuladen, Abmelden und Wechsel des Datenbereichs. Verwerfen erfordert eine Bestätigung; laufendes Speichern blockiert interne Navigation. Punkteentwürfe werden getrennt vom geladenen Abend gehalten. Andere Abendaktionen können sie nicht überschreiben. Versionskonflikte erhalten die Eingaben und bieten einen Vergleich mit den aktuellen Serverpunkten sowie eine ausdrückliche, erneut versionsgeprüfte Ersetzung. Sobald ein erfolgreicher Abruf bestätigt, dass eine Umfrage nicht mehr offen ist, wird ihre ungespeicherte Auswahl automatisch entfernt und ihr Navigationsschutz aufgehoben. Ein einmaliger, schliessbarer Hinweis erklärt dies; eine zusätzliche Verwerfen-Aktion entfällt. Speicherkonflikte lösen dafür automatisch einen Abruf aus. Bei Abruffehlern oder weiterhin offener Umfrage bleiben Auswahl und Schutz erhalten; Entwürfe anderer offener Umfragen werden nicht verworfen. Browser-Neuladen und Tab-Schliessen verwenden den nativen `beforeunload`-Schutz; es gibt keine automatische Entwurfsspeicherung nach bestätigtem Verlassen oder erzwungenem Beenden des Browsers.
      **Abnahme:** Doppelklicks, parallele identische Requests, verlorene Antworten, Transaktionsabbrüche, wiederholte Runden, gelöschte Einträge und veraltete Punkteversionen sind geprüft. Interne Navigation, Browser-Zurück, Abbrechen, Umfrage-Neuladen, Abmelden und externe Testmoduswechsel erhalten offene Eingaben bei abgelehntem Verwerfen. Der native Neuladen-Dialog wurde auf Desktop geprüft; die Registrierung und Aufhebung des Neuladeschutzes zusätzlich in allen drei Browsergrössen. Spieldialog und Fehlermeldungen sind bei 320, 390 und 1280 Pixeln geprüft; der Dialog bleibt auch bei geringer Höhe scrollbar.

- [x] **Mindestens einen aktiven Admin erhalten.**
      Rollenwechsel, Deaktivierung und Löschung sichern aktive Live-Admins innerhalb der bestehenden Benutzertransaktion ab. Gemeinsame Schreibsperren auf den aktiven Admins verhindern auch parallele Entfernungen unterschiedlicher Admins; eine reine Zählprüfung reicht dafür nicht. Inaktive Konten und Testbenutzer zählen nicht als verbleibender Zugang. Ungültige Rollen und Aktivwerte werden abgelehnt. Die eigene Herabstufung ist erst nach Ernennung eines anderen aktiven Live-Admins möglich; die Oberfläche erklärt den Rechteverlust und aktualisiert Rolle und Navigation nach erfolgreicher Änderung sofort. Die bestehenden Sperren für eigene Deaktivierung und Löschung bleiben erhalten. Backup-Wiederherstellungen prüfen bereits einen nutzbaren aktiven Live-Admin; Testdatenreset löscht keine Live-Admins.
      **Abnahme:** Der letzte aktive Admin bleibt erhalten. Echte überlappende Transaktionen für Herabstufung gegen Herabstufung, Deaktivierung und Löschung sind im isolierten MongoDB-Replica-Set geprüft, einschliesslich Treiberwiederholung. Fehler rollen Änderungen vollständig zurück. Der Fehlercode `LAST_ACTIVE_ADMIN` liefert eine verständliche Meldung; der Bearbeitungsdialog erhält die Eingabe nach einer Ablehnung.

Prüfergebnis dieser beiden P1-Punkte: **340 Backend-Tests und 144 unterschiedliche Browserfälle erfolgreich**, einschliesslich gezielter Wiederholungen nach den Schlusskorrekturen. Die 19 neuen Backend-Tests verwenden ein isoliertes echtes MongoDB-Replica-Set und die vollständigen authentifizierten Routen. Die Browserfälle verwenden simulierte APIs bei 1280, 390 und 320 Pixeln; Frontend-Lint und Produktionsbuild mit `--configLoader runner` sind erfolgreich. Die Nachkorrektur zur automatischen Entfernung nicht mehr speicherbarer Umfrageauswahlen ist durch insgesamt 90 Umfragefälle abgesichert, davon 15 zusätzliche Fälle für automatische Bereinigung, einmalige Hinweise, weiterhin offene Umfragen, fehlgeschlagene Abrufe und parallele Terminfixierung. Die bestehende Bundle-Grössenwarnung bleibt. Keine produktive Datenbank, kein externer Bild- oder Pushdienst für Tests verwendet; keine Bestandsmigration und kein Deployment ausgeführt.

## P2 – Bedienbarkeit und technische Qualität

- [x] **Lade-, Fehler- und Speicherzustände vereinheitlichen.**
      Alle angemeldeten Seiten verwenden einen gemeinsamen Scrollbereich zwischen den sichtbaren Leisten. Ziehen am oberen Rand steuert die Cavegames-Logoanimation direkt und reversibel; erst Loslassen ab 140 CSS-Pixeln aktualisiert die tatsächlichen Seitendaten einschliesslich sichtbarer Unterbereiche. Der zusätzliche Aktualisieren-Button in der Topbar wurde auf Wunsch entfernt; Browser-Neuladen bleibt verfügbar. Die Animation wartet auf die Datenübernahme; mehrfaches Auslösen, natives Pull-to-Refresh, horizontale und verschachtelte Gesten sowie Abbrüche sind berücksichtigt. Reduzierte Bewegung zeigt ruhige Posen.
      Gemeinsame Fehlerrückmeldungen bieten erneutes Laden; vorhandene Inhalte bleiben bei Aktualisierungsfehlern erhalten. Teilnahmefehler erscheinen auch auf Home. Meldungen bleiben bis zur Behebung oder zum Schliessen sichtbar. Normale API-Aufrufe sind auf 20 Sekunden, Sitzungsaufrufe auf 12 Sekunden begrenzt; Uploads und Backupaktionen behalten längere Fristen. Fehlgeschlagene Sitzungsprüfungen bieten Wiederholung. Überholte Leseantworten werden abgebrochen beziehungsweise ignoriert; entfernte Profiljahre führen auf ein verfügbares Jahr zurück. Speichern und nachfolgendes Laden werden getrennt behandelt, unbestätigte Schreibaktionen nicht automatisch wiederholt.
      Aktualisieren erhält Umfrageentwürfe und sperrt während Dialogen, Punktebearbeitung und Schreibaktionen. Während der Aktualisierung sind Eingabeaktionen gesperrt; Navigation und Leisten bleiben verfügbar. Die bestehende automatische Bereinigung nachweislich geschlossener Umfragen bleibt erhalten. Technische Konventionen: [docs/design.md](docs/design.md#feedback--states).
      **Abnahme:** 260 unterschiedliche Browserfälle mit simulierten APIs erfolgreich: 254 im Gesamtlauf sowie anschliessend 128 gezielte Nachprüfungen nach den Schlusskorrekturen, darunter sechs zusätzliche Fälle. Geprüft bei 1280, 390 und 320 Pixeln, einschliesslich echter Chrome-Touch-Ereignisse, Ziehschwelle, Rückwärtsbewegung, Abbruch, Entwurfsschutz, Sitzungs- und Request-Timeouts, verspäteter Jahresantworten, sichtbarer Teilabrufe sowie normaler Scrollbewegungen. Nach Entfernen des Topbar-Buttons wurden die Aktualisierungsprüfungen auf die Ziehgeste umgestellt; 134 Browserfälle bei 1280, 390 und 320 Pixeln sind erfolgreich. Der reine Touch-Fall wird auf Desktop erwartungsgemäss ausgelassen. Frontend-Lint, Produktionsbuild und visuelle Prüfung erfolgreich; die bekannte Bundle-Grössenwarnung bleibt. Physische iOS-/Safari- und Android-/Chrome-Geräteprüfung steht aus. Keine produktiven Daten oder externen Bild-/Pushdienste für Tests verwendet; kein Deployment ausgeführt.

- [ ] **«Kein Termin möglich» als Umfrageantwort ermöglichen.**
      Zwischen ausstehender Antwort, gewählten Terminen und «Kein Termin möglich» unterscheiden. Antwortstatus unabhängig von einzelnen Stimmen speichern und für Beteiligungsanzeigen sowie Erinnerungen verwenden.
      **Abnahme:** Auch eine Absage für alle Termine lässt sich speichern und gilt für Erinnerungen als beantwortet.

- [ ] **Teilnahmezustände und erlaubte Aktionen vereinheitlichen.**
      «Noch offen», «Dabei» und «Abgesagt» unterscheiden. Eine gemeinsame Regel für Teilnahmeänderungen auf Home, Abende und Abenddetails verwenden, insbesondere am Veranstaltungstag und nach der ersten Spieleerfassung. Bei gesperrten Änderungen den Grund anzeigen.
      **Abnahme:** Derselbe Abend bietet auf allen Seiten dieselben zulässigen Teilnahmeaktionen; eine fehlende Antwort erscheint nicht als Absage.

- [ ] **Dialoge und Formulare barrierearm und konsistent gestalten.**
      Eine gemeinsame Dialogkomponente mit initialem Fokus, Fokusbegrenzung, Escape-Verhalten, Fokuswiederherstellung und gesperrtem Hintergrund verwenden. Login- und Punktefelder eindeutig beschriften. Browser-`alert` und `confirm` in den Abenddetails ersetzen. Dateneingabedialoge nicht durch einen versehentlichen Hintergrundklick schliessen.
      **Abnahme:** Zentrale Abläufe sind vollständig mit Tastatur bedienbar; Fokus und Eingaben bleiben nachvollziehbar.

- [ ] **API-Eingaben und Referenzen einheitlich validieren.**
      Typen, Grenzen, eindeutige Terminvorschläge, erlaubte Update-Felder und referenzierte Datensätze prüfen. Beim Hinzufügen eines Spiels dessen Existenz und zulässigen Live-/Testbereich sicherstellen. Fehlerhafte Eingaben mit verständlichem `400` statt unerwartetem `500` beantworten; Schema-Validierung auch bei Updates berücksichtigen.
      **Abnahme:** Ungültige IDs, Datentypen, Termine und unzulässige Referenzen führen zu kontrollierten Fehlern ohne Teiländerungen.

- [ ] **Startpaket und Datenabrufe verkleinern.**
      Seiten und Diagramme bedarfsgesteuert laden, insbesondere Adminbereiche und Recharts. Wiederholte vollständige Abendlisten durch gezieltere Abfragen und gemeinsam genutzte Daten reduzieren. Umfrageverläufe werden bereits eingeklappt und erst beim Öffnen geladen; abgeschlossene Spieljahre bleiben vom Spielerabruf ausgeschlossen.
      **Abnahme:** Bundle-Grösse und mobile Ladezeit vor und nach der Änderung vergleichen. Ausgangswert des Analyse-Builds: rund 854 KB JavaScript, rund 257 KB gzip.

- [ ] **Abschluss eines Abends als klaren Prüfablauf gestalten.**
      Den Ablauf «Teilnehmer prüfen → Spiele und Punkte erfassen → Ergebnis prüfen → Abschliessen» sichtbar unterstützen. Fehlende Teilnehmer, Spiele und Scores bereits beim Abendabschluss serverseitig prüfen und im UI erklären. Reine Nullwertungen gesondert zur Prüfung anzeigen; Warnungen und blockierende Fehler unterscheiden.
      **Abnahme:** Ungültige oder unvollständige Abende werden vor dem Abschluss erkannt und müssen nicht erst beim Jahresabschluss korrigiert werden.

## P3 – Bereinigung und Erweiterungen

- [ ] **Spielbeschreibungen in Abenddetails zugänglich machen.**
      Die bereits erfasste Beschreibung über die API mitliefern und bei Bedarf in den Abenddetails anzeigen. Umfangreiche Zusatzinformationen einklappbar halten.

- [ ] **CSS und UI auf das gemeinsame Designsystem vereinheitlichen.**
      Alte CSS-Variablen schrittweise durch die gemeinsamen Tokens ersetzen und globale Login-Regeln eingrenzen. Wiederkehrende Rückmeldungen, Dialoge und Teilnahmeaktionen über gemeinsame Komponenten abbilden. Interaktive Karten eindeutig kennzeichnen. Dokumentation und Pendenzen an den tatsächlichen Funktionsstand anpassen.

- [ ] **Statistikneuaufbau pro Jahr als Admin-Aktion ergänzen.**
      Die abgesicherte zentrale Berechnung wiederverwenden und Live-/Testbereich klar ausweisen. Bestätigung, laufenden Zustand und Ergebnis anzeigen; Berechtigungen für abgeschlossene Jahre ausdrücklich festlegen.

- [ ] **Kontrolliertes Wiederöffnen eines Jahres prüfen.**
      Vor der Umsetzung Regeln für Abendstatus, Statistiken und erneuten Abschluss definieren. Die bisherige Unveränderbarkeit abgeschlossener Jahre bewusst berücksichtigen; eine Umsetzung muss nachvollziehbare Admin-Korrekturen ermöglichen.

- [ ] **Berechtigungsmodell für Admin, Spieler und Spielleiter präzisieren.**
      Die bisherige offene Anforderung an feinere Rollen anhand konkreter Aktionen prüfen. Spielleitung ist bereits pro Abend zugewiesen; zunächst diese lokalen Rechte dokumentieren und testen. Zusätzliche globale Rollen nur bei einem begründeten Anwendungsfall einführen.

- [ ] **Profilbilder und Abendbilder zuerst zuschneiden vor dem eigentlichen Speichern auf Cloudinary.**
      Manuell durch Admin ergänzt. Umsetzungsplan noch offen.

- [ ] **Möglichkeit, als User auf andere User zuzugreifen und deren Profil und Statistiken anzuschauen und vergleichen.**
      Manuell durch Admin ergänzt. Umsetzungsplan noch offen.

- [ ] **Kategorien von Spielen vorgeben und auswählbar machen.**
      Manuell durch Admin ergänzt. Umsetzungsplan noch offen.

## Qualitätssicherung

Umsetzung Platzierungen/Jahresgewinner: Tests der echten Statistik- und Abend-Leserouten verbieten Datenbankverbindungen sowie Schreib- und Löschoperationen. Sie vergleichen die gesamten Ausgangsdaten vor und nach dem Abruf. Testfälle umfassen vorhandene Top-3-Caches, fehlende UserStat-Einträge, laufende Jahre mit bereits erfassten Abenden, Gleichstände, gewichtete Mehrjahresdurchschnitte, Live-/Testbereiche und ältere Daten ohne Originalspiele. Prüfung und Rollout der produktiven Vercel-/Railway-Version stehen aus.

Lesende Bestandsprüfung der über `backend/.env` konfigurierten Atlas-Datenbank `test`: Im Live-Bereich ist 2026 aktiv, mit drei abgeschlossenen und einem fixierten Abend, acht erfassten Spielen und acht gewerteten Spielern. Die abgeschlossenen Abende ergeben zusammen 80 Punkte. Spielepunkte, Teilnehmer und Referenzen sind in den geprüften Einträgen vollständig; gespeicherte Abendplatzierungen, Sieger und Benutzerstatistiken stimmen mit der korrigierten Berechnung überein. Aktuell ist dafür keine Datenkorrektur erforderlich. 2027 ist geplant und ohne Abende. Die Jahresrangliste hat einen Gleichstand mit zweimal 13 Punkten auf Platz 2, den die korrigierte API gleichwertig anzeigen muss. Ein Abend vom 20.12.2025 ist dem Spieljahr 2026 zugeordnet; diese möglicherweise beabsichtigte Zuordnung wurde nicht verändert.

Die Prüfung verwendete ausschliesslich den separaten MongoDB-Treiber mit `find`, `listCollections` und `listIndexes`; weder Backendstart noch Migrationen, Indexabgleich oder Schreiboperationen wurden ausgeführt. Die vorhandenen Jahresfelder und Jahresindizes entsprechen bereits dem erwarteten Stand. Ob Railway exakt dieselbe MongoDB-Verbindung verwendet, wurde nicht gegengeprüft. Es wurden keine Zugangsdaten oder vollständigen Datensätze als Bericht gespeichert.

Prüfergebnis der Platzierungskorrektur: **174 Tests bestanden (26 neu), Frontend-Linting und lokaler Produktionsbuild mit `--configLoader runner` erfolgreich.** Die bestehende Bundle-Grössenwarnung bleibt bestehen. Kein Backendstart mit produktiver Konfiguration, keine neue Startmigration und keine Schemaänderung.

Umsetzung P0 und Umfrage-/Abendstatus: Neue automatisierte Routentests verwenden die echten Express-Routen inklusive Authentifizierung und Berechtigungsprüfung mit ersetzter Datenbank und simulierten Transaktionen. Zusätzliche Persistenztests prüfen die tatsächliche Mongoose-Erzeugung von Versionsbedingungen und die Weitergabe der Transaktionssitzung. Ein Test gegen eine echte MongoDB-Instanz und eine visuelle Geräteprüfung stehen weiterhin aus.

Prüfergebnis dieser Umsetzung: **148 Backend-Tests bestanden (100 neu), Frontend-Linting bestanden, Produktionsbuild mit `--configLoader runner` erfolgreich.** Abgedeckt sind unter anderem manipulierte IDs, Rollenwechsel, Live-/Testbereich, offene und abgeschlossene Spieljahre, manuelle Terminkorrekturen, Umfrageantworten, Statuswechsel und simulierte Schreibfehler. Die bestehende Warnung zur JavaScript-Bundle-Grösse bleibt unverändert.

Ausgangsstand: 48 Backend-Tests und Frontend-Linting bestanden. Der Produktionsbuild mit `--configLoader runner` war erfolgreich. Der normale Build-Aufruf scheiterte in der Analyseumgebung an einer Zugriffsbegrenzung. Die vorhandenen HTML-Dateien unter `tests/` sind Oberflächenprototypen, keine automatisierten Frontend-Ablauftests.

Die Berechtigungslücke, nachträgliche Stimmen, erneute Terminfixierung, fehlerhafte Platzierungen und Ranglisten, der Schreibfehler beim Statistikneuaufbau sowie die eigene Admin-Herabstufung wurden isoliert mit ersetzten Datenbankzugriffen reproduziert. Aussagen zu UI und UX beruhen auf Komponenten, CSS und Ablauflogik; eine visuelle Geräteprüfung steht aus.

- [ ] Jeden korrigierten Fehler durch einen passenden Regressionstest absichern; Berechtigungen zusätzlich über vollständige Routentests prüfen.
- [ ] Integrationstests für Rollen, Abend- und Jahresstatus, Live-/Testbereich, parallele Änderungen und fehlgeschlagene Schreibvorgänge ergänzen.
- [ ] Frontend-Ablauftests für Anmeldung, Absagen, Teilnahme, Punkteerfassung und Jahresabschluss ergänzen. Mehrere Umfragen einschliesslich Verlauf, Entwurfserhalt und Direktlinks sind bereits abgedeckt.
- [ ] Darstellung bei 360, 390, 768 und 1280 Pixeln Breite sowie mit Bildschirmtastatur, langen Namen, vielen Terminen und Fehlermeldungen prüfen.
- [ ] Tastaturbedienung, Fokusführung, Screenreader-Beschriftungen und Kontraste prüfen.
- [ ] Langsame oder unterbrochene Verbindungen, Sitzungsablauf und Doppelklicks in den zentralen Abläufen prüfen.

## Bereits erledigt

Diese Einträge dokumentieren den bisherigen Funktionsstand. Offene Korrekturen und Ergänzungen dazu stehen oben.

- [x] Punktebearbeitung mit Abbrechen-Aktion; Statistikaktualisierung nach dem Löschen eines Spieleintrags.
- [x] Durchschnittsplatzierung mit Nachkommastellen darstellen; persönlicher Statistikzugriff über die Jahresrouten korrigiert.
- [x] Historie übersichtlicher darstellen und Diagramme über alle Jahre ergänzen.
- [x] Spiele direkt in den Abenddetails mit Kategorie, Bild-URL und Beschreibung erfassen; Spielbilder anzeigen.
- [x] Spielbild-Vorschauen nach Änderung der Bild-URL sofort aktualisieren, auch nach vorherigem Ladefehler. Spieleverwaltung und Abenddetails sind durch 15 Browserfälle bei 1280, 390 und 320 Pixeln abgesichert; Frontend-Lint und Produktionsbuild erfolgreich.
- [x] Abend über die Jahresdetails bearbeiten; Bearbeitungsdialog mittig darstellen.
- [x] Abend mit Datumauswahl manuell fixieren und Terminfixierung zurücksetzen.
- [x] Abendstatistik über eine Verwaltungsaktion neu berechnen.
- [x] Umfragenverwaltung mit Anzeigen, Löschen, Finalisieren und erneutem Öffnen.
- [x] Testdaten zurücksetzen beziehungsweise löschen, Testspieler neu erzeugen und Testmodus im Layout kennzeichnen.
- [x] Jahresabschluss mit Vorschau und Prüfung offener Abende, fehlender Scores und fehlender Teilnehmer; Toast nach Abschluss.
- [x] Benutzerpasswörter zurücksetzen und Profilbilder entfernen.
- [x] Eigene Deaktivierung verhindern.
- [x] Benutzer nach Aktivstatus, Rolle und Testbenutzerstatus sortieren beziehungsweise filtern.
- [x] Gruppenbild eines Abends hochladen und anzeigen.
- [x] Mobile Abendansicht mit geringeren seitlichen Abständen überarbeiten.
