const TEST_MODE_HEADER = "x-test-mode";
const { optional, booleanParameter, sendInputError } = require("./inputValidation");

function isTestModeRequest(req) {
  return (
    req.headers?.[TEST_MODE_HEADER] === "true" ||
    req.query?.testMode === "true"
  );
}

function testModeMiddleware(req, res, next) {
  try {
    optional(booleanParameter)(req.headers?.[TEST_MODE_HEADER], "headers.x-test-mode");
    optional(booleanParameter)(req.query?.testMode, "query.testMode");
  } catch (error) {
    if (!sendInputError(res, error)) next(error);
    return;
  }
  req.isTestMode = isTestModeRequest(req);
  next();
}

function scopedFilter(req, filter = {}) {
  return req.isTestMode
    ? { ...filter, isTestData: true }
    : { ...filter, isTestData: { $ne: true } };
}

function modeFilter(isTestData, filter = {}) {
  return isTestData
    ? { ...filter, isTestData: true }
    : { ...filter, isTestData: { $ne: true } };
}

module.exports = {
  testModeMiddleware,
  scopedFilter,
  modeFilter,
};
