# PropertySphere

PropertySphere is an educational property and rental-lifecycle workspace for owners, brokers, prospective tenants, tenants, facility staff and administrators. It covers property discovery, rental applications, leases, invoices, maintenance and role-scoped operations using synthetic data.

## Evaluator verification — 3 December 2026

| Evidence | Result |
|---|---|
| Public application | [PropertySphere](https://propertiesphere.vercel.app) — HTTP 200 observed on 3 December |
| Hosted CI on `fe95047` | [Run 47048648180](https://github.com/Naik1437/PropertySphere/actions/runs/47048648180) — passed |
| Automated production release | [Vercel production run 47049030083](https://github.com/Naik1437/PropertySphere/actions/runs/47049030083) — migration and deployment passed |
| Local verification | [Project status](PROJECT_STATUS.md) — browser role/workflow checks, Node/Python checks, Newman and integration evidence |

The CI baseline passed Node build/tests, Python tests, dependency audit and isolated Compose integration/Newman scenarios. The deployment evidence supersedes older pending-release notes in the project's historical documentation. A reachable hosted frontend and a successful release do not establish every hosted worker/notification path or real third-party provider integration. Independent review and full evaluator acceptance are not claimed. [Current Actions runs](https://github.com/Naik1437/PropertySphere/actions).

## Run the local demo stack

1. Install Docker with Compose, then copy .env.example to .env.
2. Set a local database password in both PostgreSQL environment variables. Set separate random JWT and payment simulation secrets.
3. Run `docker compose up --build -d` and inspect `docker compose ps`.
4. Once the API is healthy, run `docker compose exec api npm run seed`.
5. Open http://localhost:3000. The UI proxies http://localhost:3000/api/v1 to Express. PostgreSQL and analytics stay on Compose networks.

Seed accounts use `owner`, `broker`, `prospective`, `tenant`, `facility`, and `administrator` at `propertysphere.test`. The local sandbox password is `PropertySphereDemo1!`.

Run core calculations with `node --test api/domain.node-test.mjs`. Run analytics tests with `docker compose run --rm analytics pytest -q`. See [project status](PROJECT_STATUS.md#local-verification) for the latest local verification results.

## Local integration modes and boundaries

The Express API calls the private FastAPI service for portfolio analytics; it reads current PostgreSQL aggregates and fails with a bounded 503 when analytics is unavailable. Lease files use a private local filesystem object adapter (`private-files` Compose volume, random object keys, restrictive file modes, authenticated download). This is a free local storage simulator, not S3. `ENABLE_SIMULATIONS=true` enables sandbox signature activation and invoice payment; these are local state transitions, not a legal e-sign vendor or payment processor. BullMQ runs Redis-backed retries and records invoice reminder delivery as a local notification simulation in the audit log; no email/SMS provider is configured.

## Recording order

After the stack passes integration checks, show public search and the map link, submit an application as prospective tenant, approve it as the owner, return to the applicant and simulate signing, then show the generated lease and rent schedule. Use current lease dates to show a maintenance request. Use the synthetic accounts and do not record real secrets or private credentials. Disclose limitations listed in PROJECT_STATUS.md and identify the difference between local simulated and hosted functionality.

See [architecture](docs/architecture.md), [deployment preparation](docs/deployment.md), and [incident runbooks](docs/incidents.md).
