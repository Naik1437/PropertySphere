ALTER TABLE "Document" ALTER COLUMN "content" DROP NOT NULL;
ALTER TABLE "Document" ADD COLUMN IF NOT EXISTS "storageKey" text;
CREATE UNIQUE INDEX IF NOT EXISTS "Document_storageKey_key" ON "Document"("storageKey");
