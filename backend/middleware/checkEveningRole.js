// middleware/checkEveningRole.js
const Evening = require("../models/Evening");
const Poll = require("../models/Poll");
const mongoose = require("mongoose");
const { scopedFilter } = require("../utils/testMode");

function checkEveningRole(allowedRoles, { fromBody = false } = {}) {
  return async (req, res, next) => {
    const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    // Only poll creation identifies its evening through the body. Existing
    // evening routes must authorize the exact resource addressed by the URL.
    const eveningId = fromBody ? req.body?.eveningId : req.params.id;

    if (!eveningId) {
      return res.status(400).json({ error: "Abend-ID fehlt" });
    }
    if (typeof eveningId !== "string" || !mongoose.isObjectIdOrHexString(eveningId)) {
      return res.status(400).json({ error: "Ungültige Abend-ID" });
    }

    try {
      const abend = await Evening.findOne(scopedFilter(req, { _id: eveningId }));
      if (!abend)
        return res.status(fromBody ? 400 : 404).json({ error: "Abend nicht gefunden" });

      const userId = req.user._id?.toString();
      const isSpielleiter = abend.spielleiterId?.toString() === userId;
      const isAdmin = req.user.role === "admin";

      const authorized =
        (roles.includes("spielleiter") && isSpielleiter) ||
        (roles.includes("admin") && isAdmin);

      if (!authorized) {
        return res
          .status(403)
          .json({ error: "Keine Berechtigung für diese Aktion" });
      }

      req.evening = abend;
      next();
    } catch (err) {
      console.error("Fehler in checkEveningRole:", err);
      res
        .status(500)
        .json({ error: "Middleware-Fehler", details: err.message });
    }
  };
}

function checkPollRole(role) {
  return async (req, res, next) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ error: "Ungültige Umfrage-ID" });
    }
    try {
      const poll = await Poll.findOne(scopedFilter(req, { _id: req.params.id }));
      if (!poll) return res.status(404).json({ error: "Poll nicht gefunden" });

      const abend = await Evening.findOne(
        scopedFilter(req, { _id: poll.eveningId })
      );
      if (!abend)
        return res.status(404).json({ error: "Abend nicht gefunden" });

      const isSpielleiter =
        abend.spielleiterId?.toString() === req.user._id?.toString();
      const isAdmin = req.user.role === "admin";

      if (role === "spielleiter" && !(isSpielleiter || isAdmin)) {
        return res
          .status(403)
          .json({ error: "Nur Spielleiter oder Admin dürfen das" });
      }

      req.evening = abend;
      req.poll = poll;
      next();
    } catch (err) {
      console.error("Fehler in checkPollRole:", err);
      res
        .status(500)
        .json({ error: "Middleware-Fehler", details: err.message });
    }
  };
}

module.exports = { checkEveningRole, checkPollRole };
