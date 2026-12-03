# PropertySphere on Vercel Hobby

The project `propertiesphere` in `nileshchavan932263-4223` serves Next.js and Express on one HTTPS origin. Express calls FastAPI through a private Vercel Services binding. PostgreSQL uses Neon Free and document bytes use a dedicated private Vercel Blob store. The shared Upstash Free database is used for a single short-lived lock under `propertiesphere:*`, via a dedicated REST ACL limited to `SET` and that prefix.

Vercel invokes the reminder endpoint daily. Each run takes one Redis lock and processes up to 25 invoices. PostgreSQL stores the receipt and inbox event in one transaction. Reminders are simulated inbox events. Payment and e-signature workflows also use synthetic simulators. The local Docker stack retains its Redis worker, Mailpit and S3-compatible object store.

The production workflow deploys the exact successful main revision from PropertySphere checks. GitHub's `vercel-production` environment provides the team-scoped `VERCEL_TOKEN`. Vercel Production holds the runtime credentials. Migrations run against the direct Neon endpoint before Vercel deploys, and the workflow checks HTTPS, readiness, listings and the cron authorization boundary. The deployment bundle uses an explicit runtime file allowlist.

To initialize synthetic accounts, run `vercel env run -e production -- node scripts/migrate-vercel.mjs --seed` with `CLOUD_DEMO_SECRET` supplied by an authorized operator outside source control. The script requires a direct Neon endpoint before it writes. The demo account passwords derive from that secret and the account role. With the same secret in the process environment, run `node scripts/verify-vercel.mjs https://propertiesphere.vercel.app` to verify login and analytics without printing any credentials.

Keep the providers on their free plans. Vercel cron runs within its scheduled hour. Neon may scale to zero between requests. Blob and shared Redis can become unavailable when their quotas are exhausted.
