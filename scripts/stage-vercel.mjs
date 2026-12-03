import { cp, mkdir, readdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../', import.meta.url));
if (!process.argv[2]) throw new Error('Provide a new staging directory');
const target = resolve(process.argv[2]);
try {
  await stat(target);
  throw new Error('Staging directory already exists');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const files = [
  'vercel.json', 'package.json', 'package-lock.json', 'next.config.mjs',
  'postcss.config.cjs', 'tailwind.config.cjs', 'tsconfig.json',
  'app/layout.tsx', 'app/page.tsx', 'app/style.css',
  'analytics/main.py', 'analytics/requirements.txt',
  'api/app.mjs', 'api/cloud-jobs.mjs', 'api/domain.mjs', 'api/payments.mjs',
  'api/signatures.mjs', 'api/storage.mjs', 'vercel-server.mjs',
  'prisma/schema.prisma', 'prisma/seed.mjs', 'prisma/migrations/migration_lock.toml',
];
for (const entry of await readdir(resolve(source, 'prisma/migrations'), { withFileTypes: true })) {
  if (entry.isDirectory()) files.push(`prisma/migrations/${entry.name}/migration.sql`);
}
await mkdir(target, { recursive: true });
for (const file of files) await cp(resolve(source, file), resolve(target, file));
