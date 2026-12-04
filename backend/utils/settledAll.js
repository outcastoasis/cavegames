// Await every concurrent operation before returning an error, so a failed
// request cannot release its maintenance admission while other writes continue.
module.exports = async function settledAll(promises) {
  const results = await Promise.allSettled(promises);
  const failed = results.find((result) => result.status === "rejected");
  if (failed) throw failed.reason;
  return results.map((result) => result.value);
};
