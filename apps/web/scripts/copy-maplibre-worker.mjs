// Copies MapLibre's self-contained module worker into /public so it can be served
// statically; bundlers do not emit it automatically. Runs before dev and build.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const distDir = dirname(require.resolve("maplibre-gl/dist/maplibre-gl.mjs"));
const target = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "vendor");
mkdirSync(target, { recursive: true });
copyFileSync(join(distDir, "maplibre-gl-worker.mjs"), join(target, "maplibre-gl-worker.mjs"));
console.log("Copied maplibre-gl-worker.mjs to public/vendor");
