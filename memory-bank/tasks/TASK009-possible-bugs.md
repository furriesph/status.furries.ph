# TASK009 - Possible bugs found while commenting

**Status:** In review
**Added:** 2027-01-01
**Updated:** 2027-01-01

## Original request

Check every possible bug that was noticed while the code was being commented, and fix the real ones.

## Result

All three were real.

- The summary counted services marked Not launched as worse than operational, so it could never say that all is well.
  `overallStatus` in `app/lib/service-status.ts` now leaves them out. Test: `tests/overall-status.test.mjs`.
- The Cloudflare account message said "below configured warning levels" even without a daily level. It now says so only
  when there is one. Test: `tests/cloudflare.test.mjs`.
- Missing Supabase pooler or Realtime measurements were published as zero, and the page divided by zero. They are now
  named as not reported, and the page skips a pooler without a limit. Test: `tests/supabase.test.mjs`.
