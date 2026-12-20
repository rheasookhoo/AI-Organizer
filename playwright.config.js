import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";

const edge = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const channel = process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" && existsSync(edge) ? "msedge" : undefined);

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  timeout: 65_000,
  expect: { timeout: 18_000 },
  use: {
    ...devices["Desktop Chrome"],
    channel,
    baseURL: "http://127.0.0.1:3106",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/browser-server.js",
    url: "http://127.0.0.1:3106/api/workspace",
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
