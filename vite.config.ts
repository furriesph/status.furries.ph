// Settings for Vite, the tool that turns this project's code into the finished status.furries.ph website.
// Only developers and the build process use it. Visitors who check whether Furries PH services are up get the finished result.

// Brings in Tailwind, which creates the site's styling from short style names used in the pages.
import tailwindcss from "@tailwindcss/vite";
// Brings in React Router's build support, which turns the page files into a working site.
import { reactRouter } from "@react-router/dev/vite";
// Brings in the helper that checks these settings are written correctly.
import { defineConfig } from "vite";
// Turns on the two add-ons the site needs: one for its pages and one for its styling.
export default defineConfig({ plugins: [reactRouter(), tailwindcss()] });
