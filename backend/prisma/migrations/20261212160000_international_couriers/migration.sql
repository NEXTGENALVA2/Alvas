-- Couriers become pluggable, country-aware providers identified by a lowercase key.
-- Converts the old enum values in place so existing accounts and orders keep working.

ALTER TABLE "Workspace" ADD COLUMN "country" TEXT NOT NULL DEFAULT 'BD';

ALTER TABLE "CourierAccount" ALTER COLUMN "provider" TYPE TEXT USING lower("provider"::text);
ALTER TABLE "CourierAccount" ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;

-- The first connected account of each workspace becomes its default.
UPDATE "CourierAccount" c SET "isDefault" = true
WHERE c."id" = (SELECT c2."id" FROM "CourierAccount" c2 WHERE c2."workspaceId" = c."workspaceId" ORDER BY c2."createdAt" ASC LIMIT 1);

ALTER TABLE "Order" ALTER COLUMN "courierProvider" TYPE TEXT USING lower("courierProvider"::text);

DROP TYPE "CourierProvider";
