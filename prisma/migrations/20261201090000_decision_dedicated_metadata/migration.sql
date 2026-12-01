-- Issue #387: Dedicated metadata columns on Decision so acceptedViolations stores only actual accepted violations.
ALTER TABLE "decisions" ADD COLUMN "complianceStatus" TEXT NOT NULL DEFAULT 'Compliant';
ALTER TABLE "decisions" ADD COLUMN "complianceRationale" TEXT;
ALTER TABLE "decisions" ADD COLUMN "portability" TEXT NOT NULL DEFAULT 'project_specific';
ALTER TABLE "decisions" ADD COLUMN "decisionMode" TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE "decisions" ADD COLUMN "fastTrackRationale" TEXT;
