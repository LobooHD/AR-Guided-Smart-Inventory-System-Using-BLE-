// Copies the built dashboard (../dashboard/dist) into hosting-dist/ next to firebase.json.
// The Firebase CLI refuses a hosting "public" folder outside the folder that holds firebase.json,
// so `npm run deploy:hosting` copies the build in first. Build the dashboard before running this.
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "..", "..", "dashboard", "dist");
const target = join(here, "..", "hosting-dist");

if (!existsSync(join(source, "index.html"))) {
  console.error(`No dashboard build at ${source}. Run "npm run build" in dashboard/ first.`);
  process.exit(1);
}
rmSync(target, { recursive: true, force: true });
cpSync(source, target, { recursive: true });
console.log(`Copied the dashboard build to ${target}`);
