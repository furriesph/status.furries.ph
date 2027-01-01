// Checks whether public pictures on Furries PH sites can be loaded.
// status.furries.ph uses the result. It asks partners-api for one real picture and makes sure a proper image comes back.

// Exercises an existing public image through the platform proxy, never the storage origin.
// Runs the check and gives back a result with a status and a message.
export async function probeMedia(
  // Takes the service being checked, including the address of the test picture.
  service,
  // Allows a pretend web request, clock and time limit in tests. The normal limit is 10 seconds.
  { fetchImpl = fetch, now = () => new Date(), timeoutMs = 10000 } = {},
// The steps of the check begin here.
) {
  // Notes the starting time.
  const start = performance.now();
  // Builds every result in the same shape, marked as really tested unless said otherwise.
  const result = (status, message, evidence = "direct") => ({
    // Says which service was checked.
    serviceId: service.id,
    // Says how it is doing.
    status,
    // Explains the result in words.
    message,
    // Says whether it was really tested or is a gap in the monitoring.
    evidence,
    // Records when the check was made.
    checkedAt: now().toISOString(),
    // Records how long it took, in thousandths of a second.
    latencyMs: Math.round(performance.now() - start),
  });
  // Tries the check, so a failure can be reported.
  try {
    // Reads the address of the test picture.
    const url = new URL(service.check.url);
    // Makes sure the address is one that this check is meant to use.
    if (
      // It must be on the partners-api server.
      url.origin !== "https://api.furries.ph" ||
      // It must be a public picture with a simple file name.
      !/^\/api\/img\/[a-zA-Z0-9._-]+$/.test(url.pathname) ||
      // It must have no extra options at the end.
      url.search ||
      // It must have no marker pointing to part of a page.
      url.hash
    )
      // If any of these is wrong, prepares a result.
      return result(
        // Says the state is not known.
        "unknown",
        // Explains that the check itself is set up wrongly.
        "Media probe configuration is invalid.",
        // Marks it as a gap in the monitoring.
        "monitoring-gap",
      );
    // Asks for the picture.
    const response = await fetchImpl(url, {
      // Notices if the request is sent elsewhere, without following it.
      redirect: "manual",
      // Gives up when the time limit is reached.
      signal: AbortSignal.timeout(timeoutMs),
      // Asks for an image.
      headers: { Accept: "image/*" },
    });
    // Checks that the picture was found.
    if (response.status !== 200) {
      // If not, discards the content.
      await response.body?.cancel();
      // Prepares a result for the failed request.
      return result(
        // Looks for an error on the server's side.
        response.status >= 500
          // Calls that an outage.
          ? "outage"
          // Looks for a reply saying there were too many requests.
          : response.status === 429
            // Calls that working poorly.
            ? "degraded"
            // Calls anything else unknown, such as a test picture that has been removed.
            : "unknown",
        // Gives the reply number that was sent.
        `Public media proxy returned HTTP ${response.status}.`,
        // Decides how sure the result is.
        response.status === 429 || response.status >= 500
          // Too many requests or a server error really shows a problem with the service.
          ? "direct"
          // Anything else is only a gap in the monitoring.
          : "monitoring-gap",
      );
    }
    // Checks what kind of file the server says it sent.
    if (
      // It must be a WebP, PNG or JPEG picture.
      !/^image\/(webp|png|jpeg)(?:;|$)/i.test(
        // Reads that from the reply, treating a missing answer as blank.
        response.headers.get("content-type") ?? "",
      )
    // The steps below run only for a file that is not one of those picture types.
    ) {
      // If it is something else, discards the content.
      await response.body?.cancel();
      // Prepares a result.
      return result(
        // Reports it as working poorly.
        "degraded",
        // Explains that no picture of the expected kind came back.
        "Media proxy did not return the expected image format.",
      );
    }
    // Gets ready to read the picture piece by piece.
    const reader = response.body?.getReader();
    // Checks whether there is anything to read.
    if (!reader)
      // If not, prepares a result.
      return result(
        // Says the state is not known.
        "unknown",
        // Explains that the picture could not be looked at.
        "Media response could not be inspected.",
        // Marks it as a gap in the monitoring.
        "monitoring-gap",
      );
    // Will hold the pieces of the picture.
    const parts = [];
    // Counts how much has arrived.
    let size = 0;
    // Reads the picture, making sure the connection is closed afterwards.
    try {
      // Keeps reading until there is nothing left.
      for (;;) {
        // Reads the next piece.
        const { done, value } = await reader.read();
        // Stops when everything has arrived.
        if (done) break;
        // Adds the size of this piece to the total.
        size += value.length;
        // Checks whether the picture is larger than 2 MB.
        if (size > 2 * 1024 * 1024)
          // If so, prepares a result.
          return result(
            // Says the state is not known.
            "unknown",
            // Explains that the picture was larger than the check allows.
            "Media response exceeded the verification bound.",
            // Marks it as a gap in the monitoring.
            "monitoring-gap",
          );
        // Keeps this piece.
        parts.push(value);
      }
    // Runs whether the reading worked or not.
    } finally {
      // Closes the connection and ignores any problem in doing so.
      await reader.cancel().catch(() => {});
    }
    // Joins the pieces into the whole picture.
    const b = Buffer.concat(parts);
    // Checks that the file really is a picture, using the marks every picture file starts with.
    const valid =
      // Looks for the first mark of a WebP picture.
      (b.subarray(0, 4).toString() === "RIFF" &&
        // Looks for its second mark.
        b.subarray(8, 12).toString() === "WEBP") ||
      // Or looks for the mark of a PNG picture.
      b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      // Or looks for the mark of a JPEG picture.
      (b[0] === 255 && b[1] === 216 && b[2] === 255);
    // Checks whether none of these was found.
    if (!valid)
      // If so, prepares a result.
      return result(
        // Reports it as working poorly.
        "degraded",
        // Explains that the file was not a valid picture.
        "Media proxy returned an invalid image payload.",
      );
    // If everything passed, prepares the final result.
    return result(
      // Reports it as working, or as working poorly if it took more than 3 seconds.
      performance.now() - start > 3000 ? "degraded" : "operational",
      // Says what was tested, and that uploading and private files were not.
      "Public media proxy delivered a verified image payload. Upload and protected-file workflows are not exercised.",
    );
  // Handles a request that failed or took too long.
  } catch {
    // Prepares a result for it.
    return result(
      // Reports an outage.
      "outage",
      // Explains that the picture could not be delivered in time.
      "Public media delivery failed or exceeded its request deadline.",
    );
  }
}
