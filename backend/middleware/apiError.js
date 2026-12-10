const { sendInputError } = require("../utils/inputValidation");

module.exports = function apiError(error, req, res, next) {
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Bitte gültiges JSON übermitteln.", code: "INVALID_INPUT" });
  }
  if (!sendInputError(res, error)) next(error);
};
