-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "filterReason" TEXT;


-- Every order says how it came in.
UPDATE "Order" SET "origin" = CASE
  WHEN "source" = 'POS' THEN 'pos'
  WHEN "source" = 'STOREFRONT' THEN 'website'
  WHEN "conversationId" IS NOT NULL OR "channelType" IS NOT NULL THEN 'chat'
  ELSE 'manual' END
WHERE "origin" IS NULL;
