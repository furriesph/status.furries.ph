// Shared by the GitHub backup workflow and the backup Worker, so it uses no Node module.

// The normal start comes every 10 minutes, so an older result means that one was missed.
export const DUE_AFTER_MINUTES = 14;

/** True when the last published result is old, missing or unreadable. */
export function collectionDue(published, now = Date.now()) {
  let checkedAt = NaN;
  try {
    checkedAt = Date.parse(JSON.parse(published).generatedAt);
  } catch {
    // An unreadable file needs a new check.
  }
  const minutes = (now - checkedAt) / 60_000;
  return !(minutes > -5 && minutes < DUE_AFTER_MINUTES);
}
