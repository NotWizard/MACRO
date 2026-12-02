import { defineConfig } from '@playwright/test'

// Static production bundle + local fixtures. No connections to real data/AI services.
const webkit = process.env.WEBKIT === '1'
export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: 'http://127.0.0.1:18173',
    launchOptions: { executablePath: webkit ? undefined : process.env.CHROME_BIN },
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 18173',
    url: 'http://127.0.0.1:18173',
    reuseExistingServer: false,
  },
  projects: webkit
    ? [{ name: 'webkit', use: { browserName: 'webkit', viewport: { width: 1280, height: 900 } } }]
    : [
        { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
        {
          name: 'phone',
          use: { viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' },
        },
      ],
})
