# Cavegames · Pull-to-Refresh

Animierbare, vereinfachte SVG-Adaption des mitgelieferten Cavegames-Logos. Höhle, Bierkrug, Meeple, rote Spielfigur und vierfarbiges Spielbrett bleiben erkennbar. Die Bitmap-Textur und der Schriftzug wurden für eine klare Darstellung im kleinen Ladebereich weggelassen. Das ursprüngliche Bild wird nicht verändert.

## Vorschau öffnen

`cavegames-demo.html` im Browser öffnen. Die Datei enthält alle benötigten Styles, Grafiken und Skripte und benötigt keine Installation oder Internetverbindung.

- Im gezeichneten Handy mit Finger oder Maus nach unten ziehen.
- Unter 140 CSS-Pixeln Ziehstrecke loslassen: Abbruch.
- Ab 140 CSS-Pixeln loslassen: Aktualisieren.
- Vor dem Loslassen zurückziehen: Fortschritt läuft zurück, die Auslöseschwelle kann wieder unterschritten werden.
- Der Schieberegler erkundet die einzelnen Posen. Die Geschwindigkeitsauswahl betrifft die zeitgesteuerte Ladeschleife.
- Der Knopf „Aktualisieren“ im Handy ist die Alternative zur Geste.
- Die Demo simuliert den Datenabruf für 1,8 Sekunden.

## Dateien

| Datei | Verwendung |
| --- | --- |
| `cavegames-loader.js` | Custom Element mit eingebettetem SVG, beliebig ansteuerbar |
| `pull-to-refresh.js` | Gestensteuerung mit Auslöseschwelle und echtem Promise-Lebenszyklus |
| `cavegames-demo.html` | Vollständige, unabhängige Testvorschau |
| `cavegames-loading.svg` | Transparente, automatisch wiederholte Ladeanimation als Bild |
| `artwork.svg` | Statisches SVG als bearbeitbare Grafikbasis |
| `cavegames-preview.gif` | Bewegte Ansicht der Ladeschleife, 384 × 300 Pixel |
| `tests/cavegames.test.cjs` | Automatisierte Logikprüfungen mit simuliertem DOM |

Für die vom Finger gesteuerte Animation das Custom Element verwenden. SVG als `<img>` und GIF eignen sich für die Ansicht beziehungsweise die automatische Ladeschleife; sie bieten keine API für den Ziehfortschritt.

## Nur die Animation einbauen

```html
<script src="/assets/cavegames-loader.js" defer></script>
<cavegames-loader id="refresh-logo"></cavegames-loader>
<style>
  cavegames-loader { --cave-loader-size: 112px; }
</style>
```

Nach Laden des Skripts bzw. nach `await customElements.whenDefined('cavegames-loader')`:

```js
const logo = document.querySelector('#refresh-logo');

// Jeder Gesture-Update liefert einen neuen Streckenwert.
// Kein Zeitfaktor: schnell, langsam, Pause und Zurückziehen funktionieren gleich.
logo.setProgress(Math.min(1, Math.max(0, pullDistance / 140)));

// Erst beim Loslassen oberhalb der Schwelle starten:
logo.speed = 1;        // 0.1 bis 4; nur Ladeschleife, Standard: 1
logo.setLoading(true); // wiederholt sich bis zur expliziten Beendigung

// Nach erfolgreichem Abruf:
logo.setComplete();    // vollständiges Logo + Bestätigungshäkchen

// Nach Einklappen des Ladebereichs oder bei Abbruch:
logo.setProgress(0);
```

`setLoading(false)` setzt ebenfalls auf den Anfang zurück. `seekLoading(ms)` zeigt eine bestimmte Zeitposition der Ladeschleife ohne automatisches Weiterlaufen. Bei einer getrennten Zustandsmaschine kann die Animation damit ebenfalls gesteuert werden.

## Komplette Gestensteuerung einbauen

Die Steuerung erwartet einen eigenen scrollbaren App-Bereich mit definierter Höhe. Der Ladebereich liegt als Geschwisterelement darüber; beim Ziehen wird nur der Inhaltswrapper verschoben. Einen Wrapper ohne eigenen `transform` verwenden. Verschachtelte Scrollbereiche oder zusätzliche Gestenbibliotheken müssen im Zielprojekt abgestimmt werden.

```html
<script src="/assets/cavegames-loader.js" defer></script>
<script src="/assets/pull-to-refresh.js" defer></script>

<div class="refresh-shell">
  <div class="refresh-header" id="header">
    <cavegames-loader id="logo"></cavegames-loader>
    <span id="status" role="status" aria-live="polite"></span>
  </div>
  <div class="refresh-scroll" id="scroller" tabindex="0">
    <div id="content">Deine App-Inhalte …</div>
  </div>
</div>
<button id="refresh-button" type="button">Aktualisieren</button>

<style>
  .refresh-shell {
    position: relative;
    height: 100dvh; /* an dein App-Layout anpassen */
    overflow: hidden;
  }
  .refresh-header {
    position: absolute;
    inset: 0 0 auto;
    height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 11px;
  }
  .refresh-header cavegames-loader { --cave-loader-size: 112px; }
  .refresh-scroll { height: 100%; overflow-y: auto; overscroll-behavior-y: contain; }
</style>
```

Nach Laden beider Skripte:

```js
const cleanup = attachCavePullToRefresh({
  scroller: document.querySelector('#scroller'),
  content: document.querySelector('#content'),
  header: document.querySelector('#header'),
  loader: document.querySelector('#logo'),
  status: document.querySelector('#status'),
  threshold: 140,   // tatsächliche Fingerstrecke bis zum Auslösen
  resistance: 0.55, // sichtbare Inhaltsbewegung pro gezogenem Pixel
  hold: 124,       // Höhe des Ladebereichs während des Abrufs
  settleMs: 380,   // Dauer der Erfolgsbestätigung
  async onRefresh({ signal }) {
    // Durch den echten Aktualisierungsaufruf deiner App ersetzen.
    // Dieses Promise erst nach Abruf UND Aktualisierung der Ansicht auflösen.
    await reloadAppData({ signal });
  }
});

document.querySelector('#refresh-button').onclick = () => cleanup.refresh();

// Beim Unmount/Seitenwechsel aufrufen:
// cleanup();
```

`reloadAppData` ist hier der Platzhalter für deine vorhandene Ladefunktion. Das Demo-HTML enthält stattdessen einen vollständig ausführbaren simulierten Abruf. Die Komponente nutzt keine Bibliothek und kann auch in React, Vue oder Svelte eingebettet werden; dort Listener beim Unmount mit `cleanup()` entfernen.

## Verhalten

Die Geste beginnt nur am oberen Rand (`scrollTop <= 0`). Horizontales Wischen, Mehrfinger-Gesten und `touchcancel` lösen keinen Abruf aus. Während des Abrufs wird kein zweiter gestartet. Abgewiesene Promises zeigen eine Fehlermeldung und geben den Bereich danach wieder frei. Details werden über das Ereignis `cave-refresh-error` am Scrollbereich gemeldet. `cleanup()` entfernt Listener, beendet die Animation und bricht den übergebenen `AbortSignal` ab; die App-Ladefunktion muss diesen berücksichtigen.

Die Ladeschleife dauert bei Geschwindigkeit 1 etwa 1,6 Sekunden. Beim Ziehen wird die Pose direkt aus der Strecke berechnet. Die Animation erkennt `prefers-reduced-motion` und zeigt dann ruhige Posen ohne Drehung oder Hüpfen; die Statusmeldungen bleiben erhalten. Das Custom Element und die SVG-Datei unterstützen diese Einstellung, die GIF-Vorschau selbst nicht.

Für sehr kleine Anzeigen unter etwa 72 Pixeln Breite sind die Logo-Details schwer erkennbar. Empfohlene Breite im Ladebereich: 96–120 Pixel. Der tatsächliche Ladefortschritt des Servers wird nicht vorgetäuscht: Nach dem Loslassen läuft eine unbestimmte Schleife bis zum Abschluss des App-Promises.

## Prüfung und Grenzen

Die JavaScript-Syntax aller Dateien und der Demo-Skripte wurde geprüft. 16 automatisierte Prüfungen im simulierten DOM decken u. a. langsames und schnelles Ziehen, Rückwärtsbewegung, Abbruch, Schwelle, Mehrfinger-Gesten, Scrollposition, reduzierte Bewegung, einen einzelnen laufenden Abruf, Promise-Abschluss, Fehler und Cleanup ab. Ausführen mit Node.js 22 oder neuer:

```sh
node tests/cavegames.test.cjs
```

Die SVG-Grafik und aus dem tatsächlichen Animationscode abgetastete Einzelbilder wurden gerendert und visuell geprüft. Die HTML-Vorschau konnte in dieser Umgebung nicht in einem Browser ausgeführt werden. Es gab noch keinen Test auf physischen iOS-/Android-Geräten. Vor Übernahme in die App insbesondere natives Pull-to-Refresh, Safari-Rubberbanding, verschachtelte Scrollbereiche und vorhandene Gestensteuerung im tatsächlichen Layout prüfen. Ein Test mit simuliertem DOM ersetzt diese Prüfung nicht.

Technische Referenzen: [MDN: overscroll-behavior](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/overscroll-behavior), [Chrome: passive Touch-Listener](https://developer.chrome.com/blog/scrolling-intervention), [MDN: touchmove](https://developer.mozilla.org/en-US/docs/Web/API/Element/touchmove_event).
