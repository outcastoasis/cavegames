// Validate the original request values before Mongoose can coerce their types.
// These rules intentionally do not tighten persisted schemas: historical data
// and backups remain readable, editable and restorable without a migration.
class InputError extends Error {
  constructor(message, field = "body") {
    super(message);
    this.status = 400;
    this.code = "INVALID_INPUT";
    this.fields = { [field]: message };
  }
}

const fail = (field, message) => { throw new InputError(message, field); };
const own = (value, key) => Object.hasOwn(value, key);
const optional = (rule) => (value, field) => value === undefined ? undefined : rule(value, field);
function text(max, { min = 0, trim = true, label = "Text" } = {}) {
  return (value, field) => {
    if (typeof value !== "string") fail(field, `${label} muss als Text übermittelt werden.`);
    const clean = trim ? value.trim() : value;
    if (clean.length < min || clean.length > max) {
      fail(field, `${label} muss ${min ? `${min} bis ` : "höchstens "}${max} Zeichen enthalten.`);
    }
    return clean;
  };
}
const id = (value, field) => {
  if (typeof value !== "string" || !/^[a-f\d]{24}$/i.test(value)) fail(field, "Ungültige ID.");
  return value.toLowerCase();
};
const integer = (min, max, label) => (value, field) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    fail(field, `${label} muss eine ganze Zahl von ${min} bis ${max} sein.`);
  }
  return value;
};
const year = integer(1900, 2200, "Das Spieljahr");
const yearParameter = (value, field) => {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) fail(field, "Ungültiges Spieljahr.");
  year(Number(value), field);
  return value;
};
const boolean = (value, field) => {
  if (typeof value !== "boolean") fail(field, "Bitte true oder false übermitteln.");
  return value;
};
const booleanParameter = (value, field) => {
  if (value !== "true" && value !== "false") fail(field, "Bitte true oder false übermitteln.");
  return value;
};
const choice = (...values) => (value, field) => {
  if (!values.includes(value)) fail(field, "Ungültiger Auswahlwert.");
  return value;
};
const nullable = (rule) => (value, field) => value === null ? null : rule(value, field);
const password = (value, field) => {
  text(72, { min: 6, trim: false, label: "Das Passwort" })(value, field);
  if (Buffer.byteLength(value, "utf8") > 72) fail(field, "Das Passwort darf höchstens 72 UTF-8-Bytes enthalten.");
  return value;
};
function object(fields, { nonempty = false } = {}) {
  return (value, path = "body") => {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(path, "Bitte ein gültiges Datenobjekt übermitteln.");
    const keys = Object.keys(value);
    for (const key of keys) {
      if (!own(fields, key)) fail(`${path}.${key}`, `Das Feld «${key}» ist hier nicht erlaubt.`);
    }
    if (nonempty && !keys.length) fail(path, "Mindestens ein Änderungsfeld ist erforderlich.");
    const clean = {};
    for (const [key, rule] of Object.entries(fields)) {
      const parsed = rule(value[key], `${path}.${key}`);
      if (parsed !== undefined) clean[key] = parsed;
    }
    return clean;
  };
}
const list = (rule, min = 0, max = Number.MAX_SAFE_INTEGER) => (value, field) => {
  if (!Array.isArray(value)) fail(field, "Bitte eine Liste übermitteln.");
  if (value.length < min || value.length > max) fail(field, `Bitte eine Liste mit ${min} bis ${max} Einträgen übermitteln.`);
  return value.map((item, index) => rule(item, `${field}.${index}`));
};
const imageUrl = (value, field) => {
  const clean = text(2048, { label: "Die Bild-URL" })(value, field);
  if (clean) {
    try {
      const url = new URL(clean);
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error();
    } catch { fail(field, "Bitte eine gültige HTTP- oder HTTPS-Bild-URL eingeben."); }
  }
  return clean;
};

function sendInputError(res, error) {
  if (error instanceof InputError) {
    res.status(400).json({ error: error.message, code: error.code, fields: error.fields });
    return true;
  }
  if (error?.name === "CastError" || error?.name === "ValidationError") {
    // Never expose database paths, raw values or internal error messages.
    res.status(400).json({ error: "Bitte die eingegebenen Werte prüfen.", code: "INVALID_INPUT" });
    return true;
  }
  return false;
}

module.exports = { InputError, fail, own, optional, text, id, integer, year,
  yearParameter, boolean, booleanParameter, choice, nullable, password, object,
  list, imageUrl, sendInputError };
