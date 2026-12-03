import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run the real stack: the FastAPI service in demo mode (simulated,
 * clearly labelled traffic — deterministic and independent of OpenSky availability)
 * behind a production build of the Next.js app.
 */
const API_PORT = 8001;
const WEB_PORT = 3100;
const python =
  process.env.PYTHON ?? (process.platform === "win32" ? String.raw`.venv\Scripts\python.exe` : "python");
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      testIgnore: /responsive/,
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
      },
    },
    {
      name: "mobile",
      use: {
        ...devices["Pixel 7"],
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
      },
      testMatch: /responsive/,
    },
  ],
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --port ${API_PORT}`,
      cwd: "../api",
      url: `http://localhost:${API_PORT}/health`,
      reuseExistingServer: !isCI,
      env: {
        AEROTRACK_DEMO_MODE: "true",
        AEROTRACK_DATABASE_URL: "sqlite+aiosqlite:///./e2e.db",
        AEROTRACK_RATE_LIMIT_ENABLED: "false",
        AEROTRACK_LOG_JSON: "false",
        DISABLE_SQLALCHEMY_CEXT_RUNTIME: "1",
      },
      timeout: 60_000,
    },
    {
      command: `npm run build && npx next start --port ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: !isCI,
      env: {
        AEROTRACK_API_ORIGIN: `http://localhost:${API_PORT}`,
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
      },
      timeout: 240_000,
    },
  ],
});
