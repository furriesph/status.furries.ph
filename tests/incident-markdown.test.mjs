// Checks that incident reports, the notices about service problems on status.furries.ph, are read correctly from text files.
// Staff write these reports in Markdown, a simple way to format text. Developers run this test; it is not part of the live site.

// Brings in the tool that stops a test when a result is wrong.
import assert from "node:assert/strict";
// Brings in the tool for writing tests.
import test from "node:test";
// Starts bringing in the pieces being tested.
import {
  // The list of file types accepted as incident reports.
  MARKDOWN_EXTENSIONS,
  // The reader that turns a report's text into organised details.
  parseIncidentMarkdown,
} from "../scripts/incident-markdown.mjs";

// A made-up incident report used by the tests. It opens with a block of details between two dashed lines.
// The details give the report a short ID, the title "API request delays", the state "investigating" and the impact "degraded".
// They also list the two affected services, the API and RegoSite, and the time the problem started.
// Next comes the "Updates" heading, with each update under its own date and time.
// The first update says that request delays are being looked into. It uses bold text and a link, to check that formatting survives.
// The second update, five minutes later, is a list that says a fix is under way and when to expect more news.
// The second update also holds a small table, a ticked item and a footnote, to check that richer formatting is kept too.
const source = `---
id: api-delay
title: API request delays
status: investigating
impact: degraded
serviceIds: api, regosite
startedAt: 2026-09-09T12:00:00Z
---

## Updates

### 2026-09-09T12:00:00Z

We are investigating **request delays**. See [status](https://status.furries.ph).

### 2026-09-09T12:05:00Z

- Mitigation is in progress.
- Next update at 12:15 UTC.

#### Affected capabilities

| Capability | State |
| --- | --- |
| Requests | Degraded |

- [x] Mitigation started
[^status]: Additional operator context.
`;

// First test: a well written report is accepted and its updates keep their formatting.
test("incident Markdown produces a validated incident shape and retains Markdown updates", () => {
  // Reads the sample report.
  const incident = parseIncidentMarkdown(source);
  // Checks that both affected services were found.
  assert.deepEqual(incident.serviceIds, ["api", "regosite"]);
  // Checks that both updates were found.
  assert.equal(incident.updates.length, 2);
  // Checks that the bold text in the first update was kept.
  assert.match(incident.updates[0].message, /\*\*request delays\*\*/);
  // Checks that the list in the second update was kept.
  assert.match(incident.updates[1].message, /^- Mitigation/m);
  // Checks that the table in the second update was kept.
  assert.match(incident.updates[1].message, /\| Capability \| State \|/);
});

// Second test: every accepted file type is recognised.
test("all supported Markdown extensions are recognized", () => {
  // Goes through each file ending that should be accepted.
  for (const extension of [".md", ".markdown", ".mdown", ".mkd", ".mkdn", ".mdwn", ".mdtxt", ".mdtext", ".text", ".mdx", ".rmd"])
    // Checks that it is on the list.
    assert.ok(MARKDOWN_EXTENSIONS.has(extension));
});

// Third test: incomplete reports are refused.
test("incident Markdown rejects missing front matter, updates and empty messages", () => {
  // A report without the block of details must be refused.
  assert.throws(() => parseIncidentMarkdown("# no metadata"));
  // A report without an "Updates" heading must be refused.
  assert.throws(() => parseIncidentMarkdown(source.replace("## Updates", "## Notes")));
  // A report with an empty update must be refused.
  assert.throws(() => parseIncidentMarkdown(source.replace("We are investigating **request delays**. See [status](https://status.furries.ph).", "")));
});
