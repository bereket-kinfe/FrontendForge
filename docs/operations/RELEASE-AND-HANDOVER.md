# Client release and handover

Use the release command when a client website is ready for external review.

```bash
npm run release:client -- <client-slug>
```

The release workflow:
1. Runs the client's `audit:client` checks.
2. Runs `next build` in the independent client folder.
3. Stops immediately if either stage fails.
4. Packages a secret-free handover ZIP in `client-deliverables/<slug>-handover.zip`.

The package excludes `.env.local`, `.env`, `node_modules`, `.next`, `.git`, test reports and build output. It includes the client source, public assets, package manifests and lockfile, runtime version metadata, configuration, docs, tests and a release audit report.

Generated client projects install their own dependencies with `npm ci`; do not rely on the master project's `node_modules`. The locked environment is also used by client production builds and browser QA.

To update the generated local editor/runtime from the FrontendForge master project:

```bash
npm run upgrade:client-runtime -- <client-slug>
```

Runtime updates are versioned in `templates/client-runtime/runtime-manifest.json`; bump its semantic version whenever a managed runtime file changes. The updater checks file hashes and stops without changing the project when it detects client edits or missing legacy baseline metadata.

To create an audit-checked package without rerunning the production build:

```bash
npm run package:client -- <client-slug>
```

Do not describe a website as production-ready solely because the audit passed. A successful release command requires an actual successful production build. Browser QA is a separate step and should also be completed before handover:

```bash
npm run test:clients:e2e
```

Provider integrations selected in the config are not automatically connected. Confirm accounts, implement provider adapters, test workflows, configure secrets privately, and obtain client approval before launch.


## Package every client

To create audit-checked handover ZIPs for all folders under `client-projects/` without claiming that a production build has passed:

```bash
npm run package:all
```

Each client archive is written to `client-deliverables/<slug>-handover.zip`. For a production release, use `release:client` after dependencies are installed; it stops if the audit or build fails.


## CI-generated customer handover packages

The main-branch release workflow packages each generated demo website after all production builds and desktop/mobile browser tests pass. Download the `frontendforge-client-websites` artifact from the successful GitHub Actions run to obtain one independent ZIP per generated client. The separate `playwright-reports` artifact contains browser QA evidence.

The archive is a front-end source handover. A database, payment provider, production domain and hosting account are not prerequisites for this package. Replace demo assets and business details with client-approved content before delivering a real customer copy.
