# Project status

## Verified local implementation

The local assessment run recorded 18 of 18 Node tests, 4 of 4 Python tests, 6 of 6 Playwright tests and 14 of 14 Newman assertions. Newman ran both signature scripts successfully. The live integration exercised PostgreSQL workflows, sandbox callbacks, object storage, notification delivery and queue retry behavior. These are historical local results.

## GitHub and CI

This publication copy preserves implementation history with public-safe commit metadata. Repository governance is documented in [Git and releases](docs/git-workflow.md). GitHub Actions defines Node, Python, dependency audit, migration policy and integration jobs.

### First hosted run

GitHub Actions run [46936005846](https://github.com/Naik1437/PropertySphere/actions/runs/46936005846) passed Node and migration policy. Python setup could not install the pinned patch release on the default runner image. Integration stopped when the worker exited during fresh PostgreSQL startup. The dependency audit reported 32 vulnerabilities and failed its high severity threshold.

GitHub protects main with the five required checks, current branch status, conversation resolution and one independent approval. Administrator enforcement is enabled. Issue [#1](https://github.com/Naik1437/PropertySphere/issues/1) tracks the CI fixes and release evidence.

### Hosted review

[PR #2](https://github.com/Naik1437/PropertySphere/pull/2) carries the CI fixes. The [first review run](https://github.com/Naik1437/PropertySphere/actions/runs/46938021682) verified the Python runner adjustment and migration policy. The [next run](https://github.com/Naik1437/PropertySphere/actions/runs/46940632693) passed Node, Python, dependency audit and migration policy. Integration reached the UI container and stopped during startup. The audit gate uses its original high severity threshold and reports two moderate findings.

The UI build change lets the non-root container user write the framework's generated files. Integration retests the complete startup and sandbox workflow on GitHub. Main remains protected and requires an independent approval. A reviewed release tag and deployment evidence are pending.

## Demo-screen verification (2026-12-03)

Fix: the production UI build failed type checking because `RecordRow` in `app/page.tsx` lacked `kind`, `message` and `scheduled`, which the inquiries screen reads. The type now declares them and the `ui` image builds and starts healthy.

Local verification against the running Compose stack: Playwright 7/7 passed in Microsoft Edge (via `PW_CHROMIUM_PATH`), covering the role portals and the demo inquiry, maintenance and invoice screens. Demo inquiries, maintenance requests (assign, in-progress, resolve), broker status updates and one sandbox payment were created through the public API. A rent reminder was delivered by the worker queue through local SMTP (Mailpit message, audit row and `GET /notifications` item). Local simulation only; no external provider, deployment or paid service was used.
