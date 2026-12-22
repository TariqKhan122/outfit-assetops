import { defineConfig, devices } from "@playwright/test";

const webOrigin = "http://127.0.0.1:3200";
const apiOrigin = "http://127.0.0.1:3201";
const demoPassword = process.env.TEST_DEMO_PASSWORD;
const browserMatrix = process.env.TEST_BROWSER_MATRIX;
const compatibility = "**/hardening.spec.ts";

export default defineConfig({
  testDir: "./tests",
  use: { baseURL: webOrigin },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
    ...(browserMatrix
      ? [
          {
            name: "firefox",
            testMatch: compatibility,
            use: { ...devices["Desktop Firefox"] },
          },
          {
            name: "mobile-webkit",
            testMatch: compatibility,
            use: { ...devices["iPhone 15"] },
          },
        ]
      : []),
    ...(browserMatrix === "installed"
      ? [
          {
            name: "chrome",
            testMatch: compatibility,
            use: { ...devices["Desktop Chrome"], channel: "chrome" },
          },
          {
            name: "edge",
            testMatch: compatibility,
            use: { ...devices["Desktop Edge"], channel: "msedge" },
          },
        ]
      : []),
  ],
  webServer: [
    {
      command: demoPassword
        ? "npm --prefix ../backend run db:seed && npm --prefix ../backend start"
        : "npm --prefix ../backend start",
      url: apiOrigin + "/api/v1/health/live",
      env: {
        API_HOST: "127.0.0.1",
        API_PORT: "3201",
        APP_ORIGIN: webOrigin,
        NODE_ENV: "test",
        ...(demoPassword
          ? { ALLOW_FICTIONAL_SEED: "1", DEMO_PASSWORD: demoPassword }
          : {}),
      },
    },
    {
      command: "npm start -- --hostname 127.0.0.1 --port 3200",
      url: webOrigin,
      env: { ASSETOPS_API_ORIGIN: apiOrigin },
    },
  ],
});
