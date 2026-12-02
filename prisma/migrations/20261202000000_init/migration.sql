CREATE TABLE "Account" ("id" text PRIMARY KEY,"email" text UNIQUE NOT NULL,"password" text NOT NULL,"role" text NOT NULL);
CREATE TABLE "Session" ("digest" text PRIMARY KEY,"accountId" text NOT NULL REFERENCES "Account","family" text NOT NULL,"expires" timestamp NOT NULL,"used" boolean NOT NULL DEFAULT false);
CREATE INDEX ON "Session" ("family");
CREATE TABLE "Property" ("id" text PRIMARY KEY,"ownerId" text NOT NULL REFERENCES "Account","brokerId" text REFERENCES "Account","title" text NOT NULL,"area" text NOT NULL,"address" text NOT NULL,"description" text NOT NULL,"latitude" double precision NOT NULL,"longitude" double precision NOT NULL);
CREATE INDEX ON "Property" ("area");
CREATE INDEX ON "Property" ("ownerId");
CREATE INDEX ON "Property" ("brokerId");
CREATE TABLE "Unit" ("id" text PRIMARY KEY,"propertyId" text NOT NULL REFERENCES "Property","label" text NOT NULL,"monthlyRent" integer NOT NULL,"listed" boolean NOT NULL DEFAULT false,UNIQUE("propertyId","label"));
CREATE TABLE "Application" ("id" text PRIMARY KEY,"unitId" text NOT NULL REFERENCES "Unit","applicantId" text NOT NULL REFERENCES "Account","status" text NOT NULL DEFAULT 'SUBMITTED',UNIQUE("unitId","applicantId"));
CREATE TABLE "Lease" ("id" text PRIMARY KEY,"unitId" text NOT NULL REFERENCES "Unit","applicationId" text UNIQUE REFERENCES "Application","tenantId" text NOT NULL REFERENCES "Account","start" date NOT NULL,"end" date NOT NULL,"monthlyRent" integer NOT NULL,"deposit" integer NOT NULL,"status" text NOT NULL DEFAULT 'PENDING_SIGNATURE');
CREATE INDEX ON "Lease" ("tenantId");
CREATE TABLE "Invoice" ("id" text PRIMARY KEY,"leaseId" text NOT NULL REFERENCES "Lease","due" date NOT NULL,"amount" integer NOT NULL,"paid" boolean NOT NULL DEFAULT false,UNIQUE("leaseId","due"));
CREATE TABLE "Interaction" ("id" text PRIMARY KEY,"unitId" text NOT NULL REFERENCES "Unit","requesterId" text NOT NULL REFERENCES "Account","kind" text NOT NULL,"message" text NOT NULL,"scheduled" timestamp,"status" text NOT NULL DEFAULT 'OPEN');
CREATE INDEX ON "Interaction" ("unitId");
CREATE TABLE "Maintenance" ("id" text PRIMARY KEY,"leaseId" text NOT NULL REFERENCES "Lease","requesterId" text NOT NULL REFERENCES "Account","assigneeId" text REFERENCES "Account","title" text NOT NULL,"description" text NOT NULL,"status" text NOT NULL DEFAULT 'OPEN',"cost" integer NOT NULL DEFAULT 0);
CREATE INDEX ON "Maintenance" ("leaseId");
CREATE TABLE "Document" ("id" text PRIMARY KEY,"leaseId" text NOT NULL REFERENCES "Lease","name" text NOT NULL,"content" bytea NOT NULL);
CREATE INDEX ON "Document" ("leaseId");
CREATE TABLE "PaymentEvent" ("id" text PRIMARY KEY,"invoiceId" text NOT NULL REFERENCES "Invoice","amount" integer NOT NULL);
CREATE TABLE "Audit" ("id" text PRIMARY KEY,"actorId" text NOT NULL,"action" text NOT NULL,"targetId" text NOT NULL,"created" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX ON "Audit" ("targetId");
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Lease" ADD CONSTRAINT lease_dates CHECK ("start" < "end");
ALTER TABLE "Lease" ADD CONSTRAINT no_overlapping_active_leases
EXCLUDE USING gist ("unitId" WITH =, daterange("start","end",'[)') WITH &&)
WHERE ("status" = 'ACTIVE');
ALTER TABLE "Unit" ADD CONSTRAINT positive_rent CHECK ("monthlyRent" > 0);
ALTER TABLE "Lease" ADD CONSTRAINT nonnegative_deposit CHECK ("deposit" >= 0);
