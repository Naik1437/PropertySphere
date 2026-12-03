import { spawnSync } from 'node:child_process';

const url = process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING;
if (!url || !new URL(url).hostname.endsWith('.neon.tech') || new URL(url).hostname.includes('-pooler')) {
  throw new Error('A direct Neon production database URL is required');
}
const seed = process.argv.includes('--seed');
if (seed && (!process.env.CLOUD_DEMO_SECRET || process.env.CLOUD_DEMO_SECRET.length < 32)) {
  throw new Error('A protected cloud demo seed secret is required');
}
const args = seed ? ['prisma/seed.mjs'] : ['node_modules/prisma/build/index.js', 'migrate', 'deploy'];
const result = spawnSync(process.execPath, args, {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url, ...(seed && { ENABLE_SIMULATIONS: 'true' }) },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
