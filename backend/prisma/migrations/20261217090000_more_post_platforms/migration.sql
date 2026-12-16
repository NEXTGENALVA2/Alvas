-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ChannelType" ADD VALUE 'X';
ALTER TYPE "ChannelType" ADD VALUE 'THREADS';
ALTER TYPE "ChannelType" ADD VALUE 'LINKEDIN';
ALTER TYPE "ChannelType" ADD VALUE 'PINTEREST';
ALTER TYPE "ChannelType" ADD VALUE 'REDDIT';
ALTER TYPE "ChannelType" ADD VALUE 'BLUESKY';
ALTER TYPE "ChannelType" ADD VALUE 'MASTODON';
ALTER TYPE "ChannelType" ADD VALUE 'TUMBLR';
ALTER TYPE "ChannelType" ADD VALUE 'GOOGLE_BUSINESS';
ALTER TYPE "ChannelType" ADD VALUE 'DISCORD';

-- AlterTable
ALTER TABLE "Channel" ADD COLUMN     "refreshTokenEnc" TEXT;

