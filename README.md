# PropertySphere

PropertySphere is a rental lifecycle workspace for six roles. This checkpoint contains a partial implementation and requires runtime verification.

## Run the local demo stack

1. Install Docker with Compose, then copy .env.example to .env.
2. Set a local database password in both PostgreSQL environment variables. Set separate random JWT and payment simulation secrets.
3. Run `docker compose up --build -d` and inspect `docker compose ps`.
4. Once the API is healthy, run `docker compose exec api npm run seed`.
5. Open http://localhost:3000. The UI proxies http://localhost:3000/api/v1 to Express. PostgreSQL and analytics stay on Compose networks.

Seed accounts use `owner`, `broker`, `prospective`, `tenant`, `facility`, and `administrator` at `propertysphere.test`. The local sandbox password is `PropertySphereDemo1!`.

Run core calculations with `node --test api/domain.node-test.mjs`. Run analytics tests with `docker compose run --rm analytics pytest -q`. See [project status](PROJECT_STATUS.md#local-verification) for the latest local verification results.

## Recording order

After the stack passes integration checks, show public search and the map link, submit an application as prospective tenant, approve it as the owner, return to the applicant and simulate signing, then show the generated lease and rent schedule. Use current lease dates to show a maintenance request. Record credentials as local synthetic examples. Disclose features listed in PROJECT_STATUS.md.

See [architecture](docs/architecture.md), [deployment preparation](docs/deployment.md), and [incident runbooks](docs/incidents.md).
