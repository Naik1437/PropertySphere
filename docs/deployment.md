# Deployment preparation

The local baseline is Docker Compose. For a hosted evaluation, use an existing eligible host with HTTPS at a reverse proxy and keep the database and service network private. Validate migrations and restore a backup in a separate database before accepting a release. Host and DNS availability remain unverified.

Vercel Hobby is a conditional candidate for the Next.js, Express, and FastAPI workloads if this project qualifies as personal and noncommercial. Confirm worker eligibility separately. Neon is a PostgreSQL candidate, and private S3-compatible object storage needs an independently verified provider. Upstash is a Redis candidate subject to free quotas and BullMQ compatibility. Account eligibility and capacity were not inspected. No resources were provisioned.

- [Vercel Hobby](https://vercel.com/docs/plans/hobby)
- [Neon Free](https://neon.com/blog/how-to-make-the-most-of-neons-free-plan)
- [Upstash Redis](https://upstash.com/pricing/redis)
