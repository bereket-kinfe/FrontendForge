# Browser QA: desktop and mobile

FrontendForge includes Playwright end-to-end tests for generated client sites.

## Install once in the master project

```bash
npm run install:e2e
```

This installs `@playwright/test` 1.65.1 and the Chromium browser binary. See the [Playwright installation guide](https://playwright.dev/docs/intro).

## Test registered demo websites

```bash
npm run test:clients:e2e -- --demo
```

The runner starts each client independently on a dedicated local port and runs desktop Chromium (1440 × 960) and mobile Chromium (390 × 844). Client dependencies are installed from that project's lockfile when needed.

Target a starter or one registered demo:

```bash
npm run test:clients:e2e -- --template cafe
npm run test:clients:e2e -- --client machi-coffee-demo
```

The source of demo identities and starter associations is `scripts/demo-registry.mjs`. Manual CI runs can select a starter with the `demo_template` workflow input.

Tests cover:
- Branded homepage and document title
- Local navigation targets and configured niche routes
- First product detail and ordering route when enabled
- Food order, retail checkout, and furniture enquiry-cart journeys
- Responsive navigation, horizontal overflow, and screenshot evidence

## Test one client

```bash
CLIENT_PROJECT_DIR=client-projects/machi-coffee-demo npm run test:e2e
```

On Windows PowerShell:

```powershell
$env:CLIENT_PROJECT_DIR = "client-projects/machi-coffee-demo"
npm run test:e2e
```

For a deterministic project-local run, install the client's locked dependencies with `npm ci` first. Install Chromium with `npm run install:e2e`. The unit tests do not require Playwright.
