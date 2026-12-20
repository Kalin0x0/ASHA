-- The guest id of a fixed server on its VM provider, so sessions on that
-- server can show the hypervisor's CPU and memory figures.
-- Additive and nullable — existing servers are untouched.

-- AlterTable
ALTER TABLE "Server" ADD COLUMN "vmRef" TEXT;
