// Brukertester for Takstgruppen Aktiv.
// Lokalt/CI:  TEST_URL er tom -> testene starter en egen webserver mot en lokal testdatabase.
// Staging:    TEST_URL=https://klinkenberg79.github.io/takstgruppen-aktiv/staging/
import { defineConfig, devices } from "@playwright/test";

const url = process.env.TEST_URL || "http://localhost:4173/";

export default defineConfig({
  testDir: "./tester",
  // Testene deler testbrukere, så de kjører én og én.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "rapport" }]],
  outputDir: "resultater",
  use: {
    baseURL: url,
    locale: "nb-NO",
    timezoneId: "Europe/Oslo",
    screenshot: "on",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "mobil", use: { ...devices["Pixel 7"] } },
    { name: "pc", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 860 } }, grep: /@pc/ },
  ],
  webServer: process.env.TEST_URL ? undefined : {
    command: "node server.mjs",
    url,
    reuseExistingServer: !process.env.CI,
  },
});
