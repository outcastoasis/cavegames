const express = require("express");

// Track the lifetime of promise-based controllers AND callback middleware (for
// example multer). An aborted socket must not release the maintenance admission
// while its already-started controller still writes to MongoDB.
function tracked(handler) {
  if (Array.isArray(handler)) return handler.map(tracked);
  if (typeof handler !== "function") return handler;
  const invoke = (req, res, next, error) => {
    const context = req.appOperation;
    if (!context)
      return error ? handler(error, req, res, next) : handler(req, res, next);
    if (context.ended) return;
    context.activeHandlers += 1;
    let completed = false;
    let returned = false;
    let asynchronous = false;
    let advanced = false;
    const done = () => {
      if (completed) return;
      completed = true;
      res.off("finish", done);
      context.activeHandlers -= 1;
      context.finish();
    };
    const advance = (...args) => {
      advanced = true;
      try {
        if (!context.ended) return next(...args);
      } finally {
        if (returned && !asynchronous) done();
      }
    };
    res.once("finish", done);
    try {
      const result = error
        ? handler(error, req, res, advance)
        : handler(req, res, advance);
      asynchronous = Boolean(result?.then);
      returned = true;
      if (asynchronous) {
        res.off("finish", done);
        return Promise.resolve(result).finally(done);
      }
      if (advanced || res.writableFinished) done();
      return result;
    } catch (failure) {
      done();
      throw failure;
    }
  };
  if (handler.length === 4)
    return function errorHandler(error, req, res, next) {
      return invoke(req, res, next, error);
    };
  return function requestHandler(req, res, next) {
    return invoke(req, res, next);
  };
}

module.exports = function appRouter() {
  const router = express.Router();
  const { id, sendInputError } = require("./inputValidation");
  // Validate IDs before authorization middleware performs its first DB lookup.
  for (const name of ["id", "userId", "gameEntryId"]) {
    router.param(name, (req, res, next, value) => {
      try { req.params[name] = id(value, `params.${name}`); next(); }
      catch (error) { if (!sendInputError(res, error)) next(error); }
    });
  }
  for (const method of [
    "use",
    "get",
    "post",
    "put",
    "patch",
    "delete",
    "all",
    "options",
    "head",
  ]) {
    const register = router[method];
    router[method] = function (...args) {
      return register.apply(this, args.map(tracked));
    };
  }
  return router;
};
