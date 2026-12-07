import { defineConfig } from '@playwright/test';

/**
 * Browser-Tests gegen ein laufendes Portal (Adresse in PORTAL_URL, Vorgabe http://localhost:8080) mit leerer Datenbank –
 * in der CI der Job „browser“ (.github/workflows/ci.yml). Die Tests laufen nacheinander: Der erste richtet das Portal ein.
 */
export default defineConfig({
  testDir: './tests',
  timeout: 15 * 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'bericht' }]],
  use: {
    baseURL: process.env.PORTAL_URL ?? 'http://localhost:8080',
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
