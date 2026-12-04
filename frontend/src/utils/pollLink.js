export const pollLink = (poll) => {
  const id = poll?._id ?? poll;
  return id ? `/umfragen?poll=${encodeURIComponent(id)}` : "/umfragen";
};
