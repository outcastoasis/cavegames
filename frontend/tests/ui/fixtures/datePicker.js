export async function selectPollDateTime(dialog, suggestion, value, { close = true } = {}) {
  const [day, time] = value.split("T");
  const [year, month, date] = day.split("-");
  await dialog.getByLabel(`Datum und Zeit für Vorschlag ${suggestion}`, { exact: true }).click();
  await dialog.locator(".react-datepicker__year-select").selectOption(year);
  await dialog.locator(".react-datepicker__month-select").selectOption(String(Number(month) - 1));
  await dialog.locator(`.react-datepicker__day--${date.padStart(3, "0")}:not(.react-datepicker__day--outside-month)`).click();
  await dialog.getByRole("listbox", { name: "Zeit", exact: true }).getByRole("option", { name: time, exact: true }).click();
  if (close) await dialog.getByRole("button", { name: "Fertig", exact: true }).click();
}
