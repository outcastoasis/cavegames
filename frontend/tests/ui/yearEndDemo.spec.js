import { expect, test } from "@playwright/test";

const demo = "/jahresabschluss-demo.html";

test.beforeEach(async ({ page }) => {
  await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
});

test("closes, moderates, publishes and corrects the local year from both perspectives", async ({ page, hasTouch }) => {
  const requests = [];
  const errors = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) requests.push(request.url());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  const act = (control) => hasTouch ? control.tap() : control.click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const nav = (name) => page.getByRole("navigation", { name: "Demo-Perspektiven" }).getByRole("link", { name });
  const table = page.getByRole("table", { name: "Jahresrangliste" });
  const widthFits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

  await page.goto(demo);
  await expect(page.getByRole("heading", { name: "Jahresabschluss", exact: true })).toBeVisible();
  expect(await widthFits()).toBe(true);
  await act(button("Abschluss prüfen"));
  await expect(button("Jahr abschliessen")).toBeDisabled();
  await expect(page.getByText("Skyjo · Punkte fehlen für Noa")).toBeVisible();
  await act(page.getByRole("button", { name: /Abend vom 13/ }));
  await act(button("0 Punkte erfassen"));
  await expect(page.getByText("Skyjo · Alle Punkte sind 0")).toBeVisible();
  await act(button("Jahr abschliessen"));
  await expect(page.getByRole("dialog", { name: "Spieljahr 2026 abschliessen?" })).toBeVisible();
  await act(page.getByRole("dialog", { name: "Spieljahr 2026 abschliessen?" }).getByRole("button", { name: "Jahr abschliessen" }));
  await expect(page.getByText("Geschlossen · unveröffentlicht")).toBeVisible();

  await act(nav("Historie"));
  await expect(page.getByRole("heading", { name: "Jahr geschlossen" })).toBeVisible();
  await expect(table).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Deine bisherige Bilanz" })).toBeVisible();
  await act(nav("Profil"));
  await expect(page.getByText("Jahresrang folgt nach der Freigabe.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Spieljahr 2025" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Spieljahr 2026" })).toHaveCount(0);

  await act(nav("Verwaltung"));
  await act(button("Rangverkündung starten"));
  await expect(page.getByRole("heading", { name: "Unser Spieljahr" })).toBeFocused();
  const tiles = page.locator(".yd-show-tiles .yd-metric");
  await expect(tiles).toHaveCount(3);
  await expect(tiles.first()).toHaveCSS("animation-name", "yd-tile-land");
  await expect(tiles.last()).toHaveCSS("animation-delay", "0.21s");
  if (hasTouch) await act(button("Weiter"));
  else await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("heading", { name: "Besondere Momente" })).toBeVisible();
  await expect(page.getByText("Cavegames-Jahressieg")).toHaveCount(0);
  if (hasTouch) await act(button("Zurück"));
  else await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("heading", { name: "Unser Spieljahr" })).toBeVisible();
  for (const heading of ["Besondere Momente", "Rang 6", "Rang 5", "Rang 4", "Geteilter Rang 2", "Der Jahressieg", "Der Endstand"]) {
    if (hasTouch) await act(button("Weiter"));
    else await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeFocused();
    expect(await widthFits()).toBe(true);
    if (heading === "Rang 6") await expect(page.getByText("0 Punkte", { exact: true })).toBeVisible();
    if (heading === "Geteilter Rang 2") {
      await expect(page.locator(".yd-reveal__players li")).toHaveText([/Jascha32 Punkte/, /M-CHEES32 Punkte/]);
      await expect(page.locator(".yd-reveal__cover")).toHaveCSS("animation-name", "yd-card-sweep");
    }
    if (heading === "Der Jahressieg") await expect(page.locator(".yd-victory__token").first()).toHaveCSS("animation-name", "yd-token-fan");
  }
  await act(button("Endstand freigeben"));
  await act(page.getByRole("dialog", { name: "Endstand freigeben?" }).getByRole("button", { name: "Endstand freigeben" }));
  await act(nav("Historie"));
  await expect(table.getByRole("row")).toHaveCount(7);
  await expect(table.getByRole("row", { name: /6 Noa 0 1/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /2 Jascha Du 32 6/ })).toBeVisible();
  expect(await widthFits()).toBe(true);

  await act(table.getByRole("button", { name: "Jascha Du" }));
  await act(page.getByRole("button", { name: /21\. August 2026/ }));
  await expect(page.getByRole("heading", { name: "Punktebeleg · Jascha" })).toBeVisible();
  await expect(page.getByText("Codenames", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("22 Punkte gesamt")).toBeVisible();
  await act(page.getByRole("dialog", { name: "21. August 2026" }).getByRole("button", { name: "Schliessen" }));
  await act(page.getByRole("dialog", { name: "Jascha" }).getByRole("button", { name: "Schliessen" }));

  await act(nav("Profil"));
  const collection = page.getByRole("region", { name: "Auszeichnungen von Jascha" });
  await expect(collection.getByRole("heading", { level: 3 })).toHaveText(["Spieljahr 2026", "Spieljahr 2025"]);
  await expect(collection.getByText("Fester Platz am Tisch", { exact: true })).toHaveCount(2);
  await expect(collection.getByText("6 von 6 Abenden dabei")).toBeVisible();
  await expect(collection.getByText("3 von 3 Abenden dabei")).toBeVisible();
  await act(button("Alle Jahre"));
  await expect(page.getByRole("link", { name: /2026 32 Punkte · Rang 2/ })).toBeVisible();

  await act(nav("Verwaltung"));
  await act(button("Abendresultat korrigieren"));
  await expect(page.getByText("5 Punkte", { exact: true })).toBeVisible();
  await expect(page.getByText("9 Punkte", { exact: true })).toBeVisible();
  await act(button("Korrektur speichern"));
  await expect(page.getByRole("status")).toHaveText("Die Korrektur wurde übernommen.");
  await act(nav("Historie"));
  await expect(page.getByText(/Korrigiert am/)).toBeVisible();
  await expect(table.getByRole("row", { name: /1 Jascha Du 36 6/ })).toBeVisible();
  await act(nav("Profil"));
  await expect(page.getByText("Jahresrang", { exact: true }).locator("..")).toContainText("1");
  await expect(page.getByText("Jahrespunkte", { exact: true }).locator("..")).toContainText("36");
  await expect(collection.getByText("Cavegames-Jahressieg", { exact: true })).toHaveCount(2);
  await act(collection.getByRole("button", { name: /9 Punkte am 4/ }));
  await expect(page.getByRole("heading", { name: "4. Dezember 2026" })).toBeVisible();
  await expect(page.getByText("Abendpunkte", { exact: true }).locator("..")).toContainText("9");
  await act(button("Schliessen"));
  await page.getByLabel("Demo-Spieler").selectOption("ida");
  await expect(page.getByText("In diesem Spieljahr nicht gewertet")).toBeVisible();
  await expect(page.getByText("Cavegames-Jahressieg")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Jahrespunkte", { exact: true }).locator("..")).toContainText("36");
  await act(nav("Verwaltung"));
  await act(button("Verkündung wiederholen"));
  for (let index = 0; index < 7; index += 1) await act(button("Weiter"));
  await expect(page.getByRole("heading", { name: "Der Jahressieg" })).toBeVisible();
  await expect(page.locator(".yd-reveal__players li")).toHaveText(/Jascha36 Punkte/);
  expect(requests).toEqual([]);
  expect(errors).toEqual([]);
});

test("reduced motion keeps the presentation and tied winners available immediately", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${demo}#/verwaltung/2025`);
  await page.getByRole("button", { name: "Verkündung wiederholen" }).click();
  await expect(page.locator(".yd-show-tiles .yd-metric").first()).toHaveCSS("animation-name", "none");
  const next = page.getByRole("button", { name: "Weiter" });
  for (let index = 0; index < 5; index += 1) await next.click();
  await expect(page.getByRole("heading", { name: "Geteilter Jahressieg" })).toBeVisible();
  await expect(page.locator(".yd-reveal__players li")).toHaveText([/Jascha18 Punkte/, /Jasmin18 Punkte/]);
  await expect(page.locator(".yd-victory__token").first()).toBeHidden();
  await next.click();
  await expect(page.getByRole("table", { name: "Jahresrangliste" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verkündung beenden" })).toBeEnabled();
});
