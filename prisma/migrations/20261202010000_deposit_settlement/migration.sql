CREATE TABLE "DepositSettlement" ("id" text PRIMARY KEY,"leaseId" text NOT NULL REFERENCES "Lease","amount" integer NOT NULL CHECK ("amount">=0),"note" text NOT NULL,"actorId" text NOT NULL REFERENCES "Account","created" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX ON "DepositSettlement" ("leaseId");
ALTER TABLE "Application" DROP CONSTRAINT "Application_unitId_applicantId_key";
CREATE INDEX ON "Application" ("unitId","applicantId");
CREATE UNIQUE INDEX application_one_pending_per_applicant ON "Application" ("unitId","applicantId") WHERE "status" IN ('SUBMITTED','LEASE_PENDING');
CREATE TABLE "JobReceipt" ("jobId" text PRIMARY KEY,"completed" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
