ALTER TABLE "Document" ADD COLUMN "contentHash" text;

ALTER TABLE "PaymentEvent"
  ADD COLUMN "status" text NOT NULL DEFAULT 'SETTLED',
  ADD COLUMN "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "reconciledAt" timestamp(3);
CREATE INDEX "PaymentEvent_invoiceId_status_idx" ON "PaymentEvent"("invoiceId", "status");

CREATE TABLE "SignatureEvent" (
  "eventId" text PRIMARY KEY,
  "leaseId" text NOT NULL,
  "documentHash" text NOT NULL,
  "signedAt" timestamp(3) NOT NULL,
  "expiresAt" timestamp(3) NOT NULL,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SignatureEvent_leaseId_idx" ON "SignatureEvent"("leaseId");
