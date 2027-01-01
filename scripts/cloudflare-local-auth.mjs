// This helper lets a developer run the status checks on their own computer using the Cloudflare sign-in they already have.
// The status collector uses it only when the developer asks for it. It is refused on automatic build systems.

// Brings in the tool for running another program.
import { execFile } from "node:child_process";
// Brings in the tool that makes it easy to wait for that program to finish.
import { promisify } from "node:util";
// Brings in the tool that turns a file address into a normal folder path.
import { fileURLToPath } from "node:url";

// Explicit local opt-in only. Never opens a login page and never writes a token to a file.
// Finds the developer's Cloudflare sign-in and returns the settings with a token (a kind of digital pass) added. The values below can be replaced in tests.
export async function resolveCloudflareLocalAuth({
  // Uses this computer's settings.
  env = process.env,
  // Uses the normal way of running another program.
  execFileImpl = promisify(execFile),
  // Works out where Wrangler, Cloudflare's command tool, is installed.
  wranglerPath = fileURLToPath(
    // Builds the location,
    new URL(
      // using the copy installed with the partners-api project beside this one,
      "../../partners-api/node_modules/wrangler/bin/wrangler.js",
      // starting from this file's own place.
      import.meta.url,
    ),
  ),
// If the caller gives no settings at all, the values above are used.
} = {}) {
  // Checks whether this is running on an automatic build system.
  if (env.CI)
    // If so, refuses,
    throw new Error(
      // and explains that a dedicated token must be set up there.
      "Local Wrangler authentication is disabled in CI; configure a dedicated analytics token.",
    );
  // Tries to read the sign-in.
  try {
    // Runs Wrangler and keeps what it prints.
    const { stdout } = await execFileImpl(
      // Uses the same Node program that is running this script.
      process.execPath,
      // Asks Wrangler for the current token in a form that programs can read.
      [wranglerPath, "auth", "token", "--json"],
      // Sets how it is run.
      {
        // Reads the output as ordinary text.
        encoding: "utf8",
        // Gives up after 30 seconds.
        timeout: 30000,
        // Accepts no more than 64 kilobytes of output.
        maxBuffer: 64 * 1024,
        // Does not open a window on Windows.
        windowsHide: true,
        // Tokens from the environment must not take precedence.
        // Chooses the settings Wrangler will see.
        env: {
          // Starts with the computer's own settings.
          ...env,
          // Hides any Cloudflare token already set.
          CLOUDFLARE_API_TOKEN: "",
          // Hides any Cloudflare key.
          CLOUDFLARE_API_KEY: "",
          // Hides the Cloudflare email.
          CLOUDFLARE_EMAIL: "",
          // Hides a token under its older name.
          CF_API_TOKEN: "",
          // Hides a key under its older name.
          CF_API_KEY: "",
          // Hides the email under its older name.
          CF_EMAIL: "",
          // Tells Wrangler that no person is there to answer questions.
          CI: "true",
          // Stops Wrangler from sending usage statistics.
          WRANGLER_SEND_METRICS: "false",
        },
      },
    );
    // Reads the answer,
    const auth = JSON.parse(
      // taking only the part between the first and last curly bracket, in case other text was printed.
      stdout.slice(stdout.indexOf("{"), stdout.lastIndexOf("}") + 1),
    );
    // Checks that the answer makes sense:
    if (
      // it must be one of two known kinds of sign-in,
      !["oauth", "api_token"].includes(auth.type) ||
      // the token must be text,
      typeof auth.token !== "string" ||
      // and it must not be empty.
      !auth.token.trim()
    )
      // If any of that is wrong, stops.
      throw new Error();
    // Returns the settings with the token added.
    return { ...env, CLOUDFLARE_API_TOKEN: auth.token };
  // If anything failed, the steps below run instead.
  } catch {
    // Reports one general error, so that no private detail from the sign-in is shown.
    throw new Error(
      // Suggests setting up a dedicated token.
      "Existing local Wrangler authentication could not be read or refreshed; configure a dedicated analytics token.",
    );
  }
}
