# Pendenzen

Stand der Analyse: 3. Dezember 2026. Aufgaben innerhalb einer Priorität in der angegebenen Reihenfolge bearbeiten.

| Priorität | Bedeutung | Schwerpunkt |
| --- | --- | --- |
| P0 | Sofort beheben | Zugriffsschutz |
| P1 | Als Nächstes umsetzen | Korrekte Ergebnisse und verlässliche Daten |
| P2 | Danach verbessern | Bedienbarkeit, Barrierefreiheit und Performance |
| P3 | Anschliessend bearbeiten | Bereinigung und optionale Erweiterungen |

## P0 – Zugriffsschutz

- [ ] **Berechtigungslücke bei Abendaktionen schliessen.**
  Die Middleware kann einen anderen Abend prüfen als den anschliessend bearbeiteten. Bei bestehenden Abenden ausschliesslich die URL-ID für die Rechteprüfung verwenden; das Erstellen einer Umfrage separat über deren `eveningId` prüfen. Den geprüften Abend an den Controller übergeben und unerwartete Eingabefelder ablehnen.
  **Abnahme:** Ein Spielleiter kann fremde Abende auch mit abweichender `eveningId` im Request-Body nicht verändern. Alle Routen mit dieser Middleware durch Regressionstests absichern.

## P1 – Fachlogik und Datenkonsistenz

- [ ] **Umfrage- und Abendstatus serverseitig absichern.**
  Abstimmen nur bei offener Umfrage erlauben. Finalisieren nur aus einem zulässigen Abendstatus und mit einem vorhandenen Terminvorschlag ermöglichen. Erneutes Finalisieren darf abgeschlossene Abende nicht zurücksetzen. Zustandswechsel zentral definieren und widersprüchliche Änderungen mit `409` ablehnen.
  **Abnahme:** Nach Fixierung sind keine weiteren Stimmen möglich; ein abgeschlossener Abend lässt sich über die Umfrage nicht erneut fixieren.

- [ ] **Platzierungen, Gleichstände und Jahresgewinner korrigieren.**
  Alle Platzierungen speichern, auch ausserhalb der Top 3. Gleichstände in Abend- und Jahresranglisten einheitlich behandeln und alle Jahressieger in der Historie anzeigen. Den Platzierungsdurchschnitt über alle Jahre anhand der tatsächlichen Platzierungen gewichten. Bestehende Statistiken nach der Korrektur neu berechnen.
  **Abnahme:** Platz 1 und Platz 4 ergeben einen Durchschnitt von 2,5; gleiche Jahrespunkte ergeben denselben Rang und gleichwertig dargestellte Sieger.

- [ ] **Historische Daten beim Löschen von Benutzern und Spielen erhalten.**
  Verwendete Benutzer und Spiele bevorzugt deaktivieren beziehungsweise archivieren. Fehlende Referenzen in Ranglisten und Abenddetails abfangen. Für endgültige Löschungen eine Strategie für historische Namen und Ergebnisse festlegen.
  **Abnahme:** Ein fehlender Benutzer verursacht keinen `500`-Fehler; archivierte Spiele bleiben in vergangenen Abenden erkennbar.

- [ ] **Statistikneuaufbau und Jahresabschluss atomar ausführen.**
  Zusammengehörende MongoDB-Änderungen in einer Transaktion ausführen. Beim Neuaufbau dürfen bestehende Statistiken bei einem Schreibfehler nicht verloren gehen. Jahresabschluss und Statistikaufbau gegen parallele Änderungen absichern. Cloudinary-Aufräumarbeiten separat mit Wiederholungsmöglichkeit behandeln.
  **Abnahme:** Simulierte Fehler und parallele Änderungen hinterlassen einen konsistenten Datenstand; fehlgeschlagene Speicherbereinigungen lassen sich erneut ausführen.

- [ ] **Alle offenen Umfragen in der Spieleransicht anzeigen.**
  Die Beschränkung auf die erste gefundene Umfrage entfernen. Offene Umfragen mit Spieljahr und Abend beschriften; Auswahl und Speicherstatus je Umfrage verwalten. Abendkarten direkt zur zugehörigen Umfrage führen.
  **Abnahme:** Umfragen mehrerer geplanter oder aktiver Spieljahre sind erreichbar und unabhängig voneinander beantwortbar.

- [ ] **Mehrfachspeichern und Verlust ungespeicherter Eingaben verhindern.**
  Insbesondere im Dialog «Spiel hinzufügen» laufende Aktionen sperren und sichtbar kennzeichnen. Doppelte Requests serverseitig berücksichtigen. Ungespeicherte Punkte und Umfrageauswahlen vor Navigation oder erneutem Laden schützen; dafür einen gemeinsamen Umgang mit offenen Änderungen festlegen.
  **Abnahme:** Doppelklicks erzeugen keine unbeabsichtigten Doppeleinträge; Eingaben werden nicht ohne Hinweis verworfen oder überschrieben.

- [ ] **Mindestens einen aktiven Admin erhalten.**
  Rollenwechsel, Deaktivierung und Löschung serverseitig so absichern, dass mindestens ein aktiver Admin verbleibt. Die eigene Herabstufung berücksichtigen und eine verständliche Fehlermeldung anzeigen.
  **Abnahme:** Der letzte aktive Admin kann seine Adminrolle nicht entfernen und auch nicht durch eine andere Verwaltungsaktion verloren gehen.

## P2 – Bedienbarkeit und technische Qualität

- [ ] **Lade-, Fehler- und Speicherzustände vereinheitlichen.**
  Home, Abende und Abenddetails um sichtbare Fehlerrückmeldungen und eine Wiederholen-Aktion ergänzen. Teilnahmefehler auch auf Home behandeln. Requests inklusive Sitzungswiederherstellung zeitlich begrenzen und veraltete Antworten beim Wechsel des ausgewählten Jahres ignorieren. Fehlermeldungen ausreichend lange beziehungsweise bis zum Schliessen anzeigen.
  **Abnahme:** Verbindungsfehler erscheinen nicht als leere Erfolgsansicht; die App bleibt nicht unbegrenzt im Ladezustand.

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
  Seiten und Diagramme bedarfsgesteuert laden, insbesondere Adminbereiche und Recharts. Wiederholte vollständige Abendlisten durch gezieltere Abfragen und gemeinsam genutzte Daten reduzieren. Umfangreiche abgeschlossene Umfragen kompakt beziehungsweise eingeklappt anzeigen.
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

## Qualitätssicherung

Ausgangsstand: 48 Backend-Tests und Frontend-Linting bestanden. Der Produktionsbuild mit `--configLoader runner` war erfolgreich. Der normale Build-Aufruf scheiterte in der Analyseumgebung an einer Zugriffsbegrenzung. Die vorhandenen HTML-Dateien unter `tests/` sind Oberflächenprototypen, keine automatisierten Frontend-Ablauftests.

Die Berechtigungslücke, nachträgliche Stimmen, erneute Terminfixierung, fehlerhafte Platzierungen und Ranglisten, der Schreibfehler beim Statistikneuaufbau sowie die eigene Admin-Herabstufung wurden isoliert mit ersetzten Datenbankzugriffen reproduziert. Aussagen zu UI und UX beruhen auf Komponenten, CSS und Ablauflogik; eine visuelle Geräteprüfung steht aus.

- [ ] Jeden korrigierten Fehler durch einen passenden Regressionstest absichern; Berechtigungen zusätzlich über vollständige Routentests prüfen.
- [ ] Integrationstests für Rollen, Abend- und Jahresstatus, Live-/Testbereich, parallele Änderungen und fehlgeschlagene Schreibvorgänge ergänzen.
- [ ] Frontend-Ablauftests für Anmeldung, mehrere Umfragen, Absagen, Teilnahme, Punkteerfassung und Jahresabschluss ergänzen.
- [ ] Darstellung bei 360, 390, 768 und 1280 Pixeln Breite sowie mit Bildschirmtastatur, langen Namen, vielen Terminen und Fehlermeldungen prüfen.
- [ ] Tastaturbedienung, Fokusführung, Screenreader-Beschriftungen und Kontraste prüfen.
- [ ] Langsame oder unterbrochene Verbindungen, Sitzungsablauf und Doppelklicks in den zentralen Abläufen prüfen.

## Bereits erledigt

Diese Einträge dokumentieren den bisherigen Funktionsstand. Offene Korrekturen und Ergänzungen dazu stehen oben.

- [x] Punktebearbeitung mit Abbrechen-Aktion; Statistikaktualisierung nach dem Löschen eines Spieleintrags.
- [x] Durchschnittsplatzierung mit Nachkommastellen darstellen; persönlicher Statistikzugriff über die Jahresrouten korrigiert.
- [x] Historie übersichtlicher darstellen und Diagramme über alle Jahre ergänzen.
- [x] Spiele direkt in den Abenddetails mit Kategorie, Bild-URL und Beschreibung erfassen; Spielbilder anzeigen.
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
