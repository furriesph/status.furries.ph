# TASK008 - Plain-language comments on every line of code

**Status:** Completed (waiting for review)
**Added:** 2026-12-31
**Updated:** 2027-01-01

## Original Request

Explain every line of every code file for people without coding knowledge, including how it relates to
the whole system, and update the README so it is easy to find what each function, call and route does.

## Implementation

- A comment above each line of code. Lines that hold only brackets have none.
- `docs/code-map/` lists every code file, function, address and outgoing call. The README links to it.
- Comments sit above the block, as "Line 2: ...", where text inside would be stored or sent to visitors.
- Files that are sent to visitors unchanged, or checked by fingerprint, have their notes in `docs/code-map/explained/`.
- Comments only. No code was changed.

## Keeping it current

- When a line changes, change the comment above it, and update its entry in `docs/code-map/`.

## README

- 2027-01-01: The README was rewritten from scratch with a banner, badges, icons, numbers and a shorter layout.
  The long code guide moved to `docs/code-guide.md`, and the images are in `docs/readme/`.
