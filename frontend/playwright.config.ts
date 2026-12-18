import { defineConfig, devices } from "@playwright/test";

const webOrigin = "http://127.0.0.1:3200";
const apiOrigin = "http://127.0.0.1:3201";

export default defineConfig({
  testDir: "./tests",
  use: { baseURL: webOrigin },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: "npm --prefix ../backend start",
      url: apiOrigin + "/api/v1/health/live",
      env: { API_HOST: "127.0.0.1", API_PORT: "3201" },
    },
    {
      command: "npm start -- --hostname 127.0.0.1 --port 3200",
      url: webOrigin,
      env: { ASSETOPS_API_ORIGIN: apiOrigin },
    },
  ],
});
