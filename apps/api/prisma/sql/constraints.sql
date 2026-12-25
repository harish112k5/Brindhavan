-- =============================================================================
-- Brindhavan PostgreSQL Integrity & Double-Booking Prevention Constraints
-- Apply right after initial Prisma migration so DB enforces invariants even
-- under concurrent transactions.
-- =============================================================================

-- 1. Guarantee physical room cannot be double-booked / double-held / blocked on the same night
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_room_night
  ON inventory_reservations (room_id, stay_date)
  WHERE status IN ('HELD', 'CONFIRMED', 'BLOCKED');

-- 2. Enforce property ownership discriminator integrity
ALTER TABLE properties
  DROP CONSTRAINT IF EXISTS chk_property_ownership;
ALTER TABLE properties
  ADD CONSTRAINT chk_property_ownership
  CHECK (
    (ownership_type = 'THIRD_PARTY' AND owner_id IS NOT NULL)
    OR
    (ownership_type = 'BRINDHAVAN_OWNED' AND owner_id IS NULL)
  );

-- 3. Enforce valid stay date range on bookings
ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS chk_booking_dates;
ALTER TABLE bookings
  ADD CONSTRAINT chk_booking_dates
  CHECK (check_out_date > check_in_date AND nights > 0);

-- 4. Enforce review rating range
ALTER TABLE reviews
  DROP CONSTRAINT IF EXISTS chk_review_rating;
ALTER TABLE reviews
  ADD CONSTRAINT chk_review_rating
  CHECK (rating >= 1 AND rating <= 5);
