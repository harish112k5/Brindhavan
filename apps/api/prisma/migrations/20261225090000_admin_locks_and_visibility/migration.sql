-- AlterTable: additive admin lock & owner visibility controls
ALTER TABLE "properties"
  ADD COLUMN IF NOT EXISTS "is_owner_visible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "is_admin_locked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "admin_lock_reason" TEXT;

ALTER TABLE "room_types"
  ADD COLUMN IF NOT EXISTS "is_admin_locked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "admin_lock_reason" TEXT;

ALTER TABLE "rooms"
  ADD COLUMN IF NOT EXISTS "is_admin_locked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "admin_lock_reason" TEXT;
