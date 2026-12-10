# Cavegames Jahresabschluss und Jahresrückblick

Konzept für eine spätere Umsetzung. Stand der fachlichen Abstimmung: 10. Dezember 2026.

Das Jahresfinale verbindet die gemeinsame Rangverkündung mit einem dauerhaft abrufbaren Rückblick. Der Admin bestimmt, wann das Spieljahr abgeschlossen und wann die Rangliste enthüllt wird. Nach der Enthüllung sieht jeder Spieler seinen Jahresrang, seine Punkte und die Abende, aus denen sich das Ergebnis zusammensetzt. Bereits abgeschlossene Jahre können bei Fehlern gezielt korrigiert werden.

**Vorgehen.** Zuerst entsteht eine neue, bedienbare Frontend-Demo mit Beispieldaten. Sie dient dazu, Gestaltung, Bedienung, Animationen, angezeigte Statistiken und die Auszeichnungssammlung gemeinsam zu prüfen. Das Backend folgt nach ausdrücklicher Freigabe der Demo. Der frühere provisorische HTML-Entwurf ist für diese Demo keine Design-, Layout- oder Bedienvorlage. Massgeblich sind dieses Konzept, die bestehende App und ihr Designsystem.

## Bestätigte Wertungsregeln

- Die eingetragenen Werte sind **Cavegames-Punkte**. Die Gruppe legt eine höhere Gewichtung beim Eintragen des Spiels fest, indem sie entsprechend mehr Punkte vergibt. Die Jahreswertung übernimmt die Werte direkt und summiert sie.
- Wer auf der Teilnehmerliste eines Abends steht, hat an diesem **Abend** teilgenommen. Pro Spiel kann ein Teilnehmer 0 Punkte erhalten, etwa beim Aussetzen oder bei einem Ergebnis mit null Punkten. Aussetzen wird bewusst nicht erfasst. Eine Null bleibt eine erfasste Null und hat keine Auswirkung darauf, ob der Abend als Teilnahme zählt. Ein fehlender Punkteeintrag bleibt davon unterscheidbar.
- Die Summe der Spieleinträge ergibt die Abendpunktzahl des Spielers. Die Summe seiner gewerteten Abende ergibt seine Jahrespunktzahl. Massgebend ist das zugeordnete **Spieljahr** des Abends. Das Kalenderjahr des Abenddatums kann davon abweichen.
- Ein gewerteter Abend genügt für einen Jahresrang, auch mit null Gesamtpunkten. Wer an keinem gewerteten Abend teilgenommen hat, erhält im persönlichen Rückblick den Hinweis «In diesem Spieljahr nicht gewertet». Abwesende Spieler werden für diesen Abend weder als Teilnehmer gezählt noch mit null Punkten in den Abendverlauf aufgenommen.
- Die höchste Jahrespunktzahl gewinnt. Gleichstand ergibt einen geteilten Rang. Wenn zwei Spieler Rang 2 teilen, folgt Rang 4. Siege, Teilnahmen und Punkteschnitt sind Kontext. Die Regel gilt auch am ersten Platz. Bei Gleichstand an der Spitze werden alle Jahressieger gleichwertig genannt.
- «Abendsiege» zählt gewonnene Abende, einschliesslich geteilter Siege. «Ø Abendplatz» ist der Durchschnitt der persönlichen Abendplatzierungen. «Jahresrang» bezeichnet den Rang nach der Jahressumme. Diese Werte werden getrennt beschriftet.

### Abgleich mit einem echten Abend

Die Nutzer-Screenshots vom Freitag, 21. August, zeigen fünf Teilnehmer und drei erfasste Spiele. Der folgende Abgleich zeigt, welche Zahlen bei der Jahresauswertung übernommen werden.

| Abendrang | Spieler | Zug um Zug | Skyjo | Codenames | Abendpunkte |
| --- | --- | ---: | ---: | ---: | ---: |
| 1 | Jasmin | 4 | 1 | 2 | **7** |
| 2 | Jascha | 3 | 3 | 0 | **6** |
| 3 | M-CHEES | 2 | 0 | 2 | **4** |
| 3 | ÖstriichsFinest | 0 | 2 | 2 | **4** |
| 5 | Leon | 1 | 0 | 0 | **1** |
| | **Summe** | **10** | **6** | **6** | **22** |

Das entspricht den Platzierungen und 22 Gesamtpunkten auf der Abendseite. Jasmin gewinnt den Abend mit einem Punkt Vorsprung. Alle fünf Personen erhalten je eine Abendteilnahme. Der Jahresrückblick kann für Jascha beispielsweise zeigen, dass seine Abendpunkte aus `3 + 3 + 0 = 6` bestehen. Ob die Null bei Codenames durch Aussetzen oder durch das Spielergebnis entstanden ist, bleibt offen. Der Screenshot belegt diesen Abend und erlaubt keine Aussage über den Jahresrang.

## Ablauf für Admin und Gruppe

### 1. Abschluss vorbereiten

In **Jahresverwaltung → Jahr → Abschluss prüfen** bleibt der bestehende Prüfablauf der Einstieg. Der Admin wählt den Zeitpunkt selbst. Ein Datum, der Kalenderwechsel und der zuletzt eingetragene Abend lösen keinen Jahresabschluss aus. Die Gruppe kann ihre bisherigen Abendresultate vorab prüfen. Es braucht keine Bestätigung durch alle Spieler.

Die Vorschau zeigt die Anzahl der Abende und der gewerteten Spieler sowie die Blocker und Hinweise. Jeder Befund führt möglichst direkt zum betroffenen Abend. Offene oder fixierte Abende, ungültige Termine, fehlende Teilnehmer, fehlende Spiele und fehlende oder ungültige Punkte müssen vor dem Abschluss geklärt werden. Ein Jahr ohne Abende kann nicht regulär abgeschlossen werden. Spiele mit ausschliesslich null Punkten bleiben gemäss bestehender Logik ein Hinweis. Die Vorschau erklärt, dass gültige Nullwertungen zu geteilten Rängen führen können. Eine optionale Ranglistenvorschau ist nur für Admins sichtbar und bleibt beim Teilen des Bildschirms zunächst geschlossen.

### 2. Jahr manuell abschliessen

Der Admin bestätigt den Abschluss. Der Server prüft erneut, ob die Abende vollständig sind, berechnet die Abend- und Jahreswerte neu und sperrt die Resultate für die normale Bearbeitung. Der Stand für die Enthüllung entsteht aus derselben erfolgreichen Transaktion. Bei einem Konflikt oder Fehler bleibt der bisherige Stand erhalten. Ein erfolgreich abgeschlossener Jahrgang kann später enthüllt werden. Ein geplantes Folgejahr wird wie im aktuellen Ablauf separat aktiviert.

### 3. Rangfolge gemeinsam enthüllen

Der Admin öffnet **«Rangverkündung starten»** an einem Zeitpunkt seiner Wahl. Für die erste Version führt eine Person auf einem gemeinsamen Bildschirm durch die Verkündung. Die Präsentation hat eine eigene, gut lesbare Ansicht mit klaren Aktionen für «Weiter» und «Zurück». Sie funktioniert auch auf dem Handy und über die Tastatur. Der Abschlussdialog und die Freigabe bleiben davon unterscheidbar.

1. **Unser Spieljahr.** Die Zusammenfassung beginnt mit einer kurzen animierten Abfolge aus gewerteten Abenden, Spielern und erfassten Spielen. Als Idee landen die Kennzahlen nacheinander wie Spielplättchen auf dem Tisch. Werte und Einheiten bleiben gut lesbar. Bei vorhandenem Gruppenfoto kann ein passender Abend aufgerufen werden.
2. **Besondere Momente.** Wenige belegte Auszeichnungen erzählen etwas über das Jahr. Titel, die den Jahressieg erkennbar vorwegnehmen würden, folgen nach der Rangverkündung.
3. **Ränge.** Die Verkündung beginnt bei den hinteren Rängen und endet mit Rang 1. Eine Karte kann sich kurz aufdecken und Rang, Namen und Punkte sichtbar machen. Geteilte Ränge werden gemeinsam und gleichwertig enthüllt. Rang 1 erhält einen besonderen Moment, etwa einen kurzen Effekt mit Spielsteinen oder Konfetti. Bei einer grossen Runde können mehrere hintere Ränge auf einer Folie zusammengefasst werden.
4. **Endstand freigeben.** Ein kurzer Übergang von der letzten Rangkarte zur vollständigen Schlussrangliste verbindet die Verkündung mit dem Rückblick. Mit der ausdrücklichen Freigabe wird er für die Gruppe verfügbar. Die Verkündung kann danach erneut angesehen werden.

**Bewegung gehört zur ersten Demo.** Die Zusammenfassung und die Rangenthüllung brauchen erkennbare, spielerische Übergänge. Die konkrete Bildsprache und das Tempo werden in der neuen Demo erprobt. Effekte laufen kurz und gezielt, vor allem bei Szenenwechseln und beim Jahressieg. Die Moderation entscheidet über das Weitergehen. Bedienung und Resultate bleiben direkt erreichbar, auch wenn ein Effekt übersprungen wird. Bei reduzierter Bewegung werden dieselben Schritte ruhig oder unmittelbar dargestellt. Ton ist optional und standardmässig aus.

**Bestätigte Anforderung:** Der Jahreszwischenstand bleibt bis zur Enthüllung eine Überraschung. **Vorgeschlagene Umsetzung:** Abschluss und Veröffentlichung werden getrennt gespeichert. Gewöhnliche Spieler sehen bis zur Freigabe keine Jahresränge, Jahressieger, Führenden oder Auszeichnungen zur Jahresrangliste, auch wenn das Jahr schon geschlossen ist. Die gewohnten Abendresultate und persönlichen Statistiken bleiben lesbar. Wer sie selbst zusammenrechnet, kann die Rangfolge grundsätzlich herleiten. Eine optionale spätere Erweiterung ist die gleichzeitige Enthüllung auf den gerade aktiven Mobilgeräten. Für die erste Version ist kein synchroner Sitzungsbetrieb nötig.

## Wo die Ergebnisse stehen

| Einstieg | Vorgeschlagene Darstellung |
| --- | --- |
| **Historie → Spieljahr → Jahresrückblick** | Zentraler Ort mit freigegebener Rangliste, Jahresgewinner, persönlicher Bilanz, Auszeichnungen und den bisherigen Abendkarten. Ein Link wählt das konkrete Spieljahr aus. |
| **Profil → Jahresstatistik → Spieljahr** | Persönlicher Jahresrang neben Jahrespunkten und Teilnahmen, sobald freigegeben. «Ø Abendplatz» bleibt als eigene Kennzahl sichtbar. Ein Link führt zur Rangliste desselben Jahres. |
| **Profil → Alle Jahre** | Rang je freigegebenem Jahr in der Jahresübersicht. Die Gesamtstatistik über alle Jahre enthält weiterhin die Punkte aus vergangenen Jahren. Ein neues Spieljahr hat eine eigene Wertung. |
| **Home** | Ein kompakter Hinweis «Dein Jahresrückblick ist da» für den neu freigegebenen Rückblick. Der Link führt ins passende Jahr. |
| **Jahresverwaltung** | Abschluss prüfen, abschliessen, Verkündung starten, freigeben und später Ergebnisse korrigieren. Ein abgeschlossener, noch nicht freigegebener Jahrgang zeigt diesen Zustand klar an. |

In der Historie folgen auf den Jahressieg die persönliche Karte «Dein Jahresergebnis» mit Rang, Punkten, Teilnahmen und Abendsiegen sowie die vollständige Rangliste. Auf dem Handy genügen **Rang, Spieler, Punkte und Abende** als Spalten. Die eigene Zeile wird farblich und mit «Du» markiert. Eine kurze Erklärung zur Wertung erläutert Gleichstände auch dann, wenn Ränge übersprungen werden. Bei der persönlichen Platzierung kann optional der Abstand zur nächsthöheren Punktesumme erscheinen. Gleiche Jahrespunkte sind kein Abstand zu einem höheren Rang.

Ein Tipp auf einen Spielernamen zeigt den Weg **Jahressumme → Abendpunktzahl → erfasste Spielpunkte**. Das Datum führt zum bestehenden Abenddetail, das bereits Platzierungen, Teilnehmer und Spielpunkte zeigt. Der persönliche Rückblick kann den besten eigenen Abend mit direktem Link hervorheben. Vergleiche mit dem Vorjahr sind bei tragfähigen Daten möglich und sollten die Anzahl der Abende mitzeigen. Die Gestaltung orientiert sich an der bestehenden mobilen Navigation und den Karten, Statusanzeigen und Farben des [Cavegames-Designsystems](design.md).

**Gestaltung und Bedienung.** Beim Handy beginnt der Entwurf mit der Reihenfolge der Inhalte, gut erreichbaren Aktionen und einer lesbaren Rangliste ohne horizontales Scrollen. Die Darstellung bleibt kompakt und kann für kleine Breiten als Liste reflowen. Auf Desktop dienen der zusätzliche Platz und eine ruhige Präsentationsansicht der Lesbarkeit auf Abstand. Die normale Historie und das Profil bleiben übersichtlich, während die Verkündung sichtbar spielerischer sein darf.

Pro Ansicht gibt es eine erkennbare Hauptaktion. Texte, Kennzahlen und Status werden dort gezeigt, wo sie bei einer Entscheidung oder beim Verständnis helfen. Zusätzliche Erklärungen und Statistiken lassen sich bei Bedarf öffnen. Bekannte Symbole aus dem vorhandenen Iconsatz eignen sich für vertraute Aktionen wie «Zurück» oder «Schliessen». Reine Icon-Buttons erhalten einen zugänglichen Namen, eine gut erreichbare Fläche und sichtbaren Fokus. Entscheidende Aktionen wie «Jahr abschliessen» und «Endstand freigeben» bleiben kurz und eindeutig beschriftet. Bestehende Komponenten wie `Card`, `Button`, `StatusBadge`, `Dialog` und `EveningCard` werden dort eingesetzt, wo sie zum Ablauf passen.

## Auszeichnungen als Sammlung

Eine Auszeichnung soll eine Leistung oder einen besonderen Moment des Spieljahrs festhalten. Sie erscheint beim freigegebenen Jahresrückblick und bleibt im **Profil → Auszeichnungen** beim jeweiligen Jahr auffindbar. So kann ein Spieler beispielsweise nachsehen, in welchen Jahren er an jedem Abend dabei war. Die Sammlung zeigt zunächst die tatsächlich erhaltenen Titel. Eine Ehrung in mehreren Jahren ergibt je einen Eintrag pro Jahr. Eine zusätzliche Übersicht kann wiederholte Ehrungen später bündeln. Die erste Version braucht dafür keine eigens gestalteten Badge-Grafiken. Ein vorhandenes Icon, der Titel, das Spieljahr und ein kurzer Beleg genügen. Individuelle Badge-Designs lassen sich nachträglich zuordnen.

Im Detail zeigt jede Auszeichnung, **wer sie in welchem Jahr wofür erhalten hat**, etwa «6 von 6 Abenden dabei». Bei einer Auszeichnung für einen einzelnen Abend führt der Beleg direkt zum Abenddetail. Bei Gleichstand erhalten alle Berechtigten dieselbe Auszeichnung. Auszeichnungen verändern die Punktesumme und die Rangliste nicht. In der Verkündung genügen zwei bis vier ausgewählte Momente. Die persönliche Sammlung kann alle tatsächlich vergebenen Auszeichnungen enthalten. Wenn Daten fehlen oder die Regel kein aussagekräftiges Ergebnis liefert, entfällt die jeweilige Ehrung.

| Titel | Regel und Datengrundlage |
| --- | --- |
| **Cavegames-Jahressieg** | Jahresrang 1. Bei geteiltem Sieg erhalten alle Erstplatzierten dieselbe Ehrung mit ihrer Jahressumme als Beleg. |
| **Fester Platz am Tisch** | An allen gewerteten Abenden dabei. Bei nur einem Abend auslassen. Der Beleg nennt die Anzahl besuchter und gewerteter Abende. |
| **Punktfeuerwerk** | Höchste positive persönliche Punktesumme an einem Abend. Der Beleg nennt die Abendpunkte und das Datum. |
| **Abendkrone** | Die meisten Abendsiege im Spieljahr. Geteilte Abendsiege zählen für alle Sieger. Die Ehrung entfällt, wenn die Kennzahl nur aus Abenden mit lauter Nullresultaten entsteht. |
| **Regie am Spieltisch** | Die meisten gewerteten Abende als eingetragener Spielleiter. Die Zuordnung über `spielleiterId` zählen und Namen und Anzahl zeigen. |
| **Hauchdünn gewonnen** | Kleinster positiver Abstand zwischen einem alleinigen Abendsieger und dem nächstbesten Spieler. Es braucht mindestens zwei gewertete Spieler am Abend. Im Beispiel beträgt der Abstand einen Punkt. |

Die Titel und die Auswahl sind Vorschläge, die in der Demo beurteilt werden. Ein geteilter zweiter Platz ist ein schöner Moment in der Verkündung, aber noch kein eigener Sammlungstitel. Der Jahressieg und positive, belegte Leistungen erhalten einen eigenen Platz in der Sammlung.

Sinnvolle Gruppenkennzahlen sind «6 Abende», «6 gewertete Spieler», «12 erfasste Spiele» und gegebenenfalls «am häufigsten erfasst». Ein Spieleintrag ist kein Beleg für die Anzahl gespielter Partien oder die individuelle Teilnahme an diesem Spiel. Die Daten erlauben auch keine Aussagen über Lieblingsspiele, Aussetzen, Glück oder Pech. Die Auszeichnungen bleiben anerkennend und heben keine Spieler wegen des letzten Platzes hervor. Auch ohne Sieg kann jemand im persönlichen Rückblick einen starken Abend oder die eigene Teilnahme sehen.

## Korrekturen nach dem Abschluss

**Bestätigte Anforderung:** Später erkannte Fehler müssen korrigierbar sein. **Vorgeschlagener Ablauf:** In der Jahresverwaltung kann ein Admin «Abendresultat korrigieren» wählen, die fehlerhaften Werte vergleichen und eine kurze Begründung festhalten. Die Korrektur ist auf den betreffenden gesperrten Abend begrenzt. Das Spieljahr bleibt geschlossen, und das nächste Spieljahr kann aktiv bleiben. Für die erste Version steht die Korrektur bereits erfasster Resultate im Vordergrund. Das nachträgliche Anlegen ganzer Abende oder Ändern der Jahreszuordnung ist ein eigener Entscheid.

Bei erfolgreicher Speicherung werden der betroffene Abend, die davon abhängigen Statistiken, Jahresränge, Jahressieger und Auszeichnungen zusammen berichtigt. Änderungen an Abendrang, Jahresrang oder Sieger ergeben sich aus der Berechnung. Es gibt keinen direkten Eingriff in einen Rang. Die Historie zeigt den neuen Stand und, bei einer freigegebenen Wertung, den Hinweis «Korrigiert am …». Vor der Enthüllung fliesst die Korrektur in die vorbereitete Präsentation ein. Nach der Freigabe bleibt der Rückblick verfügbar. Ein späteres Wiederabspielen verwendet den korrigierten Stand. Wenn eine Auszeichnung dadurch den Besitzer wechselt, folgt auch das Profil dem korrigierten Jahrgang. Die ursprüngliche Vergabe bleibt im geschützten Änderungsverlauf nachvollziehbar.

Für Nachvollziehbarkeit empfiehlt sich ein geschütztes Änderungsprotokoll mit Abend, Zeitpunkt, Admin, Begründung und alten und neuen Werten. Ein paralleler Schreibversuch auf einen veralteten Stand soll einen verständlichen Konflikt melden. Die vorhandene Transaktions- und Versionslogik ist dafür wiederzuverwenden. Bei einem Fehler darf kein Zustand entstehen, in dem beispielsweise die Rangliste schon korrigiert ist und das Abenddetail noch alte Punkte zeigt.

## Technische Anknüpfungspunkte

| Bestand im Projekt | Konsequenz für die spätere Umsetzung |
| --- | --- |
| [Jahrescontroller](../backend/controllers/yearController.js), [Validierung](../backend/utils/yearClosing.js), [Jahresmodell](../backend/models/Year.js) | Der Abschluss prüft, berechnet und sperrt vorhandene Abende und speichert `closedAt`. Die Freigabe der Enthüllung braucht einen davon getrennten Zeitpunkt oder Zustand. |
| [Schreibtransaktionen für Jahre](../backend/services/yearWriteService.js) | Jahresabschluss und spätere Korrektur sollen denselben transaktionalen Schutz für Abend, Jahr und Statistiken nutzen. Nur der gezielte Admin-Ablauf darf abgeschlossene Resultate ändern. |
| [Statistikberechnung](../backend/utils/stats.js), [Rangberechnung](../backend/utils/ranking.js) | Die gleichen Funktionen für Abendpunkte, Abendsiege und geteilte Ränge weiterhin als Grundlage verwenden. `bestEveningPoints` ist die beste persönliche Abendpunktzahl. Das Abendfeld `maxPoints` bezeichnet bei regulären Daten den höchsten einzelnen Spielscore. `longestWinStreak` und `lastWinDate` sind im Modell vorhanden, werden derzeit jedoch durch die reguläre Berechnung nicht befüllt und eignen sich so noch nicht für Ehrungen. |
| [Statistik-API](../backend/controllers/statsController.js), [Statistikrouten](../backend/routes/statsRoutes.js) | Die Ganzjahresrangliste wird bereits serverseitig berechnet. Der authentifizierte Ranglisten-Endpunkt gibt sie auch für aktive Jahre aus. Für die Überraschung müssen die API und alle Oberflächen unveröffentlichte Rang- und Siegerdaten für gewöhnliche Spieler zurückhalten. Die Veröffentlichung darf nicht allein vom Ausblenden in der Oberfläche abhängen. Persönliche Statistik und Rangliste sollen nach der Freigabe denselben Ergebnisstand verwenden. |
| [Historie](../frontend/src/pages/Historie.jsx), [Profil](../frontend/src/pages/Profile.jsx), [Abenddetails](../frontend/src/pages/AbendDetail.jsx) | Die Historie lädt die Rangliste bereits für die Siegerkarte, rendert jedoch keine vollständige Rangfolge. Das Profil zeigt Jahrespunkte und Ø Abendplatz. Die Detailansicht der einzelnen Abende kann für den Punktebeleg bestehen bleiben. |
| [Statistikleser](../backend/services/readStatisticsService.js), [historische Referenzen](../backend/utils/historicalPopulation.js) | Abende mit Originalscores haben Vorrang. Historische Abendsummen und importierte Jahresstatistiken ohne Abende bleiben als Rückfallquellen lesbar. Deaktivierte oder nicht mehr auflösbare historische Teilnehmer sollen ihre Platzierung behalten. Fehlende Detaildaten werden als solche behandelt. |

Für neue Abschlüsse empfiehlt sich ein **gespeicherter, versionierter Abschlussstand**. So verwenden Rangliste, Präsentation und Profil dieselben Ränge, Jahressummen und abgeleiteten Auszeichnungen. Die Version bezeichnet die angewandte Wertungsregel und die Revision des Abschlussstands. Eine bewusste Korrektur erzeugt einen neuen Stand. Ein späteres Update der Berechnungsregeln ändert frühere Ehrungen dadurch nicht stillschweigend. Die Abenddaten bleiben die Grundlage für Korrekturen und den Detailbeleg. Auch eine leere Rangliste braucht einen ausdrücklichen Veröffentlichungszustand. Der Status kann in diesem Fall nicht aus dem ersten Ranglisteneintrag abgeleitet werden.

Für die Sammlung empfiehlt sich pro Ehrung eine stabile Kategorie, die unabhängig vom sichtbaren Titel oder der Grafik bleibt. Spieljahr und Spieler-ID ordnen die Ehrung zu. Der Abschlussstand enthält den Beleg mit Messwert und, wenn vorhanden, Abend-ID. Die Profilansicht liest die Vergaben aus den freigegebenen Abschlussständen. Dadurch führt ein erneutes Abspielen oder Abrufen zu keinem doppelten Sammlungseintrag, und neue Badge-Grafiken können später bestehenden Kategorien zugeordnet werden.

**Altdaten und Rollout.** Bestehende abgeschlossene Jahre sollten als bereits verfügbar gelten, damit heute sichtbare Ergebnisse nicht plötzlich verschwinden. Gibt es nur importierte Jahreswerte, kann das Jahr über die vorhandenen Jahres- und Statistikdaten auswählbar sein, auch wenn die aktuelle Historie für dieses Jahr keine gesperrten Abendkarten findet. In diesem Fall sind Rangliste und vorhandene Kennzahlen möglich. Datumsbezogene Highlights, Punktedetails und Fotos erscheinen nur bei vorhandenen Belegen. Die anfängliche Anzeige bestehender Jahrgänge soll lesend funktionieren. Ein späterer gespeicherter Abschlussstand für solche Jahrgänge ist eine getrennte Migration oder entsteht über eine ausdrücklich vorgenommene Korrektur.

Live- und Testdaten bleiben bei Vorschau, Abschluss, Freigabe, Abruf und Korrektur getrennt. Neue gespeicherte Ergebnisse und Korrekturprotokolle müssen bei der Umsetzung auch für Backup, Restore, Jahreslöschung und Testdatenreset berücksichtigt werden. Die Historie bleibt für angemeldete Spieler zugänglich. Abendfotos folgen den vorhandenen Zugriffsmöglichkeiten.

## Phase 1 – Neue Frontend-Demo zur Freigabe

Die Demo ist ein separat aufrufbarer, funktionaler Entwurf im Cavegames-Stil. Sie verwendet lokale, klar als Demo gekennzeichnete Beispieldaten mit Spielern, Spielabenden und Spielpunkten. Daraus leitet sie Ränge, Kennzahlen und Auszeichnungen konsistent ab. Die Beispieldaten bilden mindestens zwei Spieljahre sowie einen geteilten Rang ab. Den Referenzabend mit 22 Punkten kann die Umsetzung als Kontrollbeispiel verwenden. Die Demo simuliert Prüfung, Abschluss, Freigabe und Korrektur lokal. APIs, Produktionsdaten, Datenbank, bestehende Seitenabläufe und produktive Navigation brauchen dafür keine Anpassung.

| In der Demo bedienbar | Was sich damit prüfen lässt |
| --- | --- |
| Admin prüft, schliesst ab, startet die Verkündung später und gibt den Endstand frei | Zusammenhängender Ablauf mit blockiertem Abschluss und mit geschlossenem, noch nicht freigegebenem Spieljahr. |
| Animierte Zusammenfassung, Rangenthüllung und Schlussansicht | Tempo, Moderation, geteilte Ränge, Gewinner-Effekt und Nutzung mit reduzierter Bewegung. |
| Spieleransicht für Historie und Profil vor und nach der Freigabe | Sichtbarer eigener Rang, vollständige Rangliste, mobiles Layout und Punktebeleg bis zum Abend. |
| Auszeichnungssammlung nach Jahr mit mindestens einer wiederholten Auszeichnung | Verständlichkeit der Titel, Belege, Verlinkung zum Abend und Wert einer dauerhaften Sammlung. |
| Simulierte nachträgliche Korrektur eines bekannten Abendresultats | Konsistente Änderungen in Rangliste, persönlicher Statistik und Auszeichnungen. |

Die Demo soll auf schmalen Handys mit Berührung sowie auf Desktop mit Maus und Tastatur geprüft werden. Der Desktop-Ablauf umfasst die Verkündung auf einem gemeinsamen Bildschirm. Ein leerer oder nur teilweise belegter Jahrgang ist als Beispiel sinnvoll, damit die Oberfläche mit fehlenden Daten aufgeräumt bleibt. Bei der Freigabe werden mobile Bedienung, Desktop-Darstellung, Textmenge, Animationen, Datenwahl und Sammlung zusammen beurteilt. Danach beginnt **Phase 2**, die Anbindung der freigegebenen Abläufe an echte Daten und die Umsetzung von Berechtigungen, Speicherung und Korrekturen. Die simulierte Freigabe in der Demo ersetzt keine serverseitige Prüfung.

## Abnahme für die erste Version

- [ ] Das Screenshot-Beispiel ergibt die Abendränge `1, 2, 3, 3, 5` und zusammen 22 Punkte. Die fünf Abendpunktzahlen fliessen unverändert in die jeweiligen Jahressummen.
- [ ] Nullpunkte zählen als erfasst. Ein eingetragener Teilnehmer mit null Punkten zählt für Teilnahme und Rang. Ein fehlender Punkteeintrag bei einem eingetragenen Teilnehmer blockiert den Abschluss gemäss vorhandener Validierung. Niemand erhält aus einer Null einen abgeleiteten Status pro Spiel.
- [ ] Ein gültiger Abend reicht für eine Wertung. Personen ohne Teilnahme werden nicht gewertet. Geteilte Jahresränge und geteilte Jahressiege bleiben überall gleich. Ein ausschliesslich aus gültigen Nullwerten bestehendes Jahr zeigt den mathematischen Gleichstand und verzichtet auf wenig aussagekräftige Auszeichnungen.
- [ ] Ein Admin kann den Abschluss manuell prüfen und ausführen und erst später enthüllen. Die gewöhnliche Spieleransicht und direkte API-Abfragen verraten bis zur Freigabe keine offizielle Jahresrangfolge. Bestehende Abendresultate und persönliche Statistik bleiben zugänglich.
- [ ] Auf einem Bildschirm lassen sich animierte Zusammenfassung, Auszeichnungen und alle Ränge schrittweise anzeigen. Geteilte Ränge erscheinen zusammen. Die Verkündung funktioniert auch mit reduzierter Bewegung und auf Desktop mit Tastatur. Nach der Freigabe stimmen Historie, Profil und wiederholte Verkündung überein.
- [ ] Auf einem schmalen Handy sind Rangliste, eigener Rang und Detailaktionen bequem erreichbar. Die Oberfläche bleibt frei von doppelten Texten und unnötigen Bedienelementen. Wichtige Aktionen sind eindeutig beschriftet.
- [ ] Auszeichnungen bleiben im Profil pro Spieljahr mit Wert oder Abendbeleg auffindbar. Eine Korrektur aktualisiert auch die Sammlung. Eigene Badge-Grafiken können unabhängig davon später entstehen.
- [ ] Jahres- und Abendpunkte lassen sich auf den vorhandenen Detailansichten nachvollziehen. Bei fehlenden Originaldaten zeigt die Oberfläche nur belegbare Kennzahlen.
- [ ] Eine Admin-Korrektur kann den Jahresrang oder Sieger ändern. Alle betroffenen Werte werden gemeinsam aktualisiert, der Jahrgang bleibt geschlossen und freigegebene Resultate bleiben verfügbar. Konflikte, erneute Anfragen und fehlgeschlagene Schreibvorgänge liefern einen konsistenten Stand.
- [ ] Historische Flüsse, ein Wechsel ins nächste Spieljahr und die Trennung von Live- und Testdaten sind geprüft. Tests verwenden isolierte Daten.

Eine ausführliche Fotopräsentation, Rangentwicklung über das Jahr und die synchrone Enthüllung auf Mobilgeräten können später auf der ersten Version aufbauen.

## Startprompt für die Frontend-Demo

```text
Erstelle im Cavegames-Projekt eine neue, separat aufrufbare Frontend-Demo für den Jahresabschluss. Lies docs/Jahresabschluss.md und docs/design.md. Orientiere dich an der aktuellen App und den vorhandenen Komponenten. Entwickle die Gestaltung und Bedienung neu auf Basis des Konzepts.

Baue mit lokalen Beispieldaten zwei bedienbare Perspektiven. Der Admin prüft und schliesst das Spieljahr ab, startet die Verkündung zu einem selbst gewählten Zeitpunkt und gibt den Endstand danach frei. Spieler sehen nach der Freigabe in Historie und Profil ihren Jahresrang, die vollständige Rangliste und die Punkte bis zum Abenddetail. Zeige auch die geschlossene, unveröffentlichte Ansicht und eine simulierte Korrektur, die Rangliste, persönliche Statistik und Ehrungen zusammen aktualisiert.

Gestalte die Zusammenfassung und die Rangenthüllung kreativ und sichtbar animiert. Entwickle kurze Effekte im Charakter eines Brettspielabends, einen gemeinsamen Moment für geteilte Ränge und einen besonderen Übergang für den Jahressieg. Die Moderation entscheidet, wann es weitergeht. Die Verkündung muss auch mit Tastatur und reduzierter Bewegung funktionieren.

Zeige die Auszeichnungen als dauerhafte Sammlung im Profil, sortiert nach Spieljahr. Jede Auszeichnung braucht einen aussagekräftigen Titel und einen konkreten Beleg. Demonstriere ein Beispiel über zwei Jahre. Bestehende Icons genügen für die Demo. Badge-Grafiken können später ergänzt werden.

Gestalte zuerst für ein schmales Handy und danach für Desktop und einen gemeinsam genutzten Bildschirm. Verwende das Cavegames-Designsystem und passende Komponenten wie Card, Button, StatusBadge, Dialog und EveningCard. Halte die Seiten übersichtlich. Vermeide doppelte Aussagen, Fülltexte und überflüssige Bedienelemente. Verwende erkennbare Icons mit zugänglichen Namen für vertraute Aktionen und kurze eindeutige Labels für wichtige Entscheidungen. Zeige Details bei Bedarf.

Leite Jahrespunkte, Rangfolge und Ehrungen nachvollziehbar aus den Beispieldaten ab. Prüfe Nullpunkte, einen geteilten Rang, den Wechsel von unveröffentlicht zu freigegeben, die Korrektur und die Sammlung. Teste die fertige Demo auf Handy und Desktop. Liefere den Einstieg zur Demo und fasse die wichtigsten Designentscheidungen für die Freigabe zusammen. Beende den Auftrag mit der geprüften Frontend-Demo. Die Anbindung echter Daten und Backend-Änderungen folgen erst nach ausdrücklicher Freigabe.
```
