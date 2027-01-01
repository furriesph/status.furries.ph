// This holds the one rule that decides whether the published service status is too old and needs a new check.
// Two backups share it: the GitHub job and the small Cloudflare program. Both step in when the normal ten-minute start is missed.

// Shared by the GitHub backup workflow and the backup Worker, so it uses no Node module.

// The normal start comes every 10 minutes, so an older result means that one was missed.
// A result counts as old after 14 minutes.
export const DUE_AFTER_MINUTES = 14;

/** True when the last published result is old, missing or unreadable. */
// Answers yes if a new check is needed. It is given the text of the last published result and the current time.
export function collectionDue(published, now = Date.now()) {
  // Starts by assuming that the time of the last check is not known.
  let checkedAt = NaN;
  // Tries to read it.
  try {
    // Takes the time the result was made.
    checkedAt = Date.parse(JSON.parse(published).generatedAt);
  // If the text cannot be read, the time stays unknown.
  } catch {
    // An unreadable file needs a new check.
  }
  // Works out how many minutes ago that was.
  const minutes = (now - checkedAt) / 60_000;
  // Says a check is needed unless the result is less than 14 minutes old. A time more than five minutes in the future, or an unknown time, also needs a new check.
  return !(minutes > -5 && minutes < DUE_AFTER_MINUTES);
}
