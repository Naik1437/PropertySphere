CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE "Lease" ADD CONSTRAINT lease_dates CHECK ("start" < "end");
ALTER TABLE "Lease" ADD CONSTRAINT no_overlapping_active_leases
EXCLUDE USING gist ("unitId" WITH =, daterange("start","end",'[)') WITH &&)
WHERE ("status" = 'ACTIVE');
ALTER TABLE "Unit" ADD CONSTRAINT positive_rent CHECK ("monthlyRent" > 0);
ALTER TABLE "Lease" ADD CONSTRAINT nonnegative_deposit CHECK ("deposit" >= 0);
