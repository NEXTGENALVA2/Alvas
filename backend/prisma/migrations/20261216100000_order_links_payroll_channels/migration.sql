-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ChannelType" ADD VALUE 'TIKTOK';
ALTER TYPE "ChannelType" ADD VALUE 'YOUTUBE';

-- AlterTable
ALTER TABLE "AiSettings" ADD COLUMN     "commentFilters" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "month" TEXT,
ADD COLUMN     "payslipId" TEXT,
ADD COLUMN     "recurringId" TEXT;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "origin" TEXT;

-- AlterTable
ALTER TABLE "ScheduledPost" ADD COLUMN     "collaborators" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "firstComment" TEXT,
ADD COLUMN     "format" TEXT NOT NULL DEFAULT 'post',
ADD COLUMN     "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "perChannel" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "videoUrl" TEXT;

-- CreateTable
CREATE TABLE "OrderLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'other',
    "note" TEXT,
    "linkedById" TEXT,
    "linkedByType" "ActorType" NOT NULL DEFAULT 'HUMAN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationTag" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'gray',
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversationTag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringCost" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amountPaisa" INTEGER NOT NULL,
    "dayOfMonth" INTEGER NOT NULL DEFAULT 1,
    "startMonth" TEXT NOT NULL,
    "endMonth" TEXT,
    "vendor" TEXT,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "title" TEXT,
    "department" TEXT,
    "userId" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "salaryType" TEXT NOT NULL DEFAULT 'monthly',
    "baseSalaryPaisa" INTEGER NOT NULL DEFAULT 0,
    "allowancePaisa" INTEGER NOT NULL DEFAULT 0,
    "commissionPerOrderPaisa" INTEGER NOT NULL DEFAULT 0,
    "payMethod" TEXT,
    "payAccount" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "workingDays" INTEGER NOT NULL DEFAULT 26,
    "note" TEXT,
    "createdById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payslip" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "basePaisa" INTEGER NOT NULL DEFAULT 0,
    "daysWorked" DOUBLE PRECISION,
    "absentDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "absentDeductionPaisa" INTEGER NOT NULL DEFAULT 0,
    "allowancePaisa" INTEGER NOT NULL DEFAULT 0,
    "commissionOrders" INTEGER NOT NULL DEFAULT 0,
    "commissionPaisa" INTEGER NOT NULL DEFAULT 0,
    "bonusPaisa" INTEGER NOT NULL DEFAULT 0,
    "overtimePaisa" INTEGER NOT NULL DEFAULT 0,
    "deductionPaisa" INTEGER NOT NULL DEFAULT 0,
    "advancePaisa" INTEGER NOT NULL DEFAULT 0,
    "grossPaisa" INTEGER NOT NULL DEFAULT 0,
    "netPaisa" INTEGER NOT NULL DEFAULT 0,
    "paidPaisa" INTEGER NOT NULL DEFAULT 0,
    "paidAt" TIMESTAMP(3),
    "payMethod" TEXT,
    "note" TEXT,

    CONSTRAINT "Payslip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalaryAdvance" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "amountPaisa" INTEGER NOT NULL,
    "givenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT,
    "recoveredRunId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalaryAdvance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderLink_workspaceId_conversationId_idx" ON "OrderLink"("workspaceId", "conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderLink_orderId_conversationId_key" ON "OrderLink"("orderId", "conversationId");

-- CreateIndex
CREATE UNIQUE INDEX "ConversationTag_workspaceId_name_key" ON "ConversationTag"("workspaceId", "name");

-- CreateIndex
CREATE INDEX "RecurringCost_workspaceId_idx" ON "RecurringCost"("workspaceId");

-- CreateIndex
CREATE INDEX "Employee_workspaceId_active_idx" ON "Employee"("workspaceId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PayrollRun_workspaceId_month_key" ON "PayrollRun"("workspaceId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "Payslip_runId_employeeId_key" ON "Payslip"("runId", "employeeId");

-- CreateIndex
CREATE INDEX "SalaryAdvance_employeeId_idx" ON "SalaryAdvance"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_payslipId_key" ON "Expense"("payslipId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_recurringId_month_key" ON "Expense"("recurringId", "month");

-- AddForeignKey
ALTER TABLE "OrderLink" ADD CONSTRAINT "OrderLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLink" ADD CONSTRAINT "OrderLink_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderLink" ADD CONSTRAINT "OrderLink_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationTag" ADD CONSTRAINT "ConversationTag_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recurringId_fkey" FOREIGN KEY ("recurringId") REFERENCES "RecurringCost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringCost" ADD CONSTRAINT "RecurringCost_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayrollRun" ADD CONSTRAINT "PayrollRun_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalaryAdvance" ADD CONSTRAINT "SalaryAdvance_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Orders placed in a chat get that chat attached.
INSERT INTO "OrderLink" ("id", "workspaceId", "orderId", "conversationId", "reason", "linkedByType", "createdAt")
SELECT gen_random_uuid()::text, o."workspaceId", o."id", o."conversationId", 'placed', o."createdByType", o."createdAt"
FROM "Order" o WHERE o."conversationId" IS NOT NULL
ON CONFLICT DO NOTHING;
