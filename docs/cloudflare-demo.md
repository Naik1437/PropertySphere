# Temporary Cloudflare demo

The [frontend](https://letters-floating-brochures-model.trycloudflare.com/) and [backend readiness](https://letters-floating-brochures-model.trycloudflare.com/api/v1/ready) returned HTTP 200. This self-hosted demo needs the existing Compose stack, gateway and Cloudflare Quick Tunnel to remain running.

Run node scripts/public-demo-gateway.mjs and point cloudflared at http://127.0.0.1:3001. The gateway forwards allowlisted requests to the UI on port 3000. A browser verified listings, tenant sign-in, notifications and sign-out. Public administrator sign-in and reconciliation are blocked. Local administrator access remains available.

The Git revision identifies the deployed public gateway. The underlying Compose images and local configuration have separate provenance and were reused. No paid service was used.
