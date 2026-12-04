export function saveDownload(response, fallback = "cavegames-backup.json.gz") {
  const disposition = response.headers["content-disposition"] || "";
  const filename = disposition.match(/filename="([^"]+)"/)?.[1] || fallback;
  const url = URL.createObjectURL(response.data);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function backupError(error) {
  let data = error.response?.data;
  if (data instanceof Blob)
    data = await data
      .text()
      .then((text) => JSON.parse(text))
      .catch(() => null);
  return (
    data?.error ||
    (!error.isAxiosError && error.message) ||
    "Aktion fehlgeschlagen. Bitte erneut versuchen."
  );
}
