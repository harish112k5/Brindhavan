import { describe, it, expect } from 'vitest';
import { expandStayNights, formatIsoDate } from '../date.js';
import { computeBookingPrice, computeCancellationRefund, computeCommission, computeNightlyRate } from '../pricing.js';

describe('Hotel date calculation [checkIn, checkOut)', () => {
  it('includes check-in date and excludes check-out date', () => {
    const nights = expandStayNights('2026-01-10', '2026-01-13');
    expect(nights.map(formatIsoDate)).toEqual(['2026-01-10', '2026-01-11', '2026-01-12']);
  });

  it('rejects check-out equal to or before check-in', () => {
    expect(() => expandStayNights('2026-01-10', '2026-01-10')).toThrow();
    expect(() => expandStayNights('2026-01-12', '2026-01-10')).toThrow();
  });

  it('rejects invalid calendar dates', () => {
    expect(() => expandStayNights('2026-02-30', '2026-03-02')).toThrow();
  });
});

describe('Pricing & rate engine', () => {
  it('prioritizes seasonal rate over weekend and base price', () => {
    const fri = new Date('2026-01-09T00:00:00.000Z'); // Friday
    const price = computeNightlyRate(fri, {
      basePrice: 5000,
      weekendPrice: 6500,
      seasonalRates: [{ startDate: new Date('2026-01-01T00:00:00.000Z'), endDate: new Date('2026-01-15T00:00:00.000Z'), nightlyPrice: 9000, priority: 2 }],
    });
    expect(price).toBe(9000);
  });

  it('uses weekend price on Friday/Saturday when no seasonal rate matches', () => {
    const sat = new Date('2026-01-10T00:00:00.000Z');
    const sun = new Date('2026-01-11T00:00:00.000Z');
    expect(computeNightlyRate(sat, { basePrice: 5000, weekendPrice: 6500 })).toBe(6500);
    expect(computeNightlyRate(sun, { basePrice: 5000, weekendPrice: 6500 })).toBe(5000);
  });

  it('calculates member discount and tax accurately', () => {
    const res = computeBookingPrice({
      roomSubtotal: 10000,
      extrasSubtotal: 0,
      membershipDiscountPercent: 10,
      taxRatePercent: 12,
    });
    expect(res.discountAmount).toBe(1000);
    expect(res.taxableAmount).toBe(9000);
    expect(res.taxAmount).toBe(1080);
    expect(res.totalAmount).toBe(10080);
  });
});

describe('Commission & ownership accounting', () => {
  it('never generates external owner payable for BRINDHAVAN_OWNED properties', () => {
    const res = computeCommission({
      ownershipType: 'BRINDHAVAN_OWNED',
      roomSubtotal: 10000,
      discountAmount: 1000,
      taxAmount: 1080,
      gatewayFeeAmount: 200,
      commissionType: 'PERCENTAGE',
      rateValue: 15,
      basis: 'PRE_TAX_AFTER_DISCOUNT',
      applyToEventExtras: false,
      gatewayFeeBearer: 'OWNER',
    });
    expect(res.commissionAmount).toBe(0);
    expect(res.ownerNetPayable).toBe(0);
    expect(res.brindhavanGatewayFeeShare).toBe(200);
  });

  it('computes THIRD_PARTY percentage commission pre-tax after discount with SPLIT gateway fee', () => {
    const res = computeCommission({
      ownershipType: 'THIRD_PARTY',
      roomSubtotal: 10000,
      discountAmount: 1000,
      taxAmount: 1080,
      gatewayFeeAmount: 200,
      commissionType: 'PERCENTAGE',
      rateValue: 15,
      basis: 'PRE_TAX_AFTER_DISCOUNT',
      applyToEventExtras: false,
      gatewayFeeBearer: 'SPLIT',
    });
    expect(res.commissionBasisAmount).toBe(9000);
    expect(res.commissionAmount).toBe(1350);
    expect(res.ownerGatewayFeeShare).toBe(100);
    expect(res.brindhavanGatewayFeeShare).toBe(100);
    // Gross total = 10080; net = 10080 - 1350 - 100 = 8630
    expect(res.ownerNetPayable).toBe(8630);
  });

  it('supports FIXED commission and optional event extras', () => {
    const res = computeCommission({
      ownershipType: 'THIRD_PARTY',
      roomSubtotal: 10000,
      extrasSubtotal: 5000,
      discountAmount: 0,
      taxAmount: 1800,
      gatewayFeeAmount: 0,
      commissionType: 'FIXED',
      rateValue: 2000,
      basis: 'GROSS_PRE_TAX',
      applyToEventExtras: true,
      gatewayFeeBearer: 'BRINDHAVAN',
    });
    expect(res.commissionBasisAmount).toBe(15000);
    expect(res.commissionAmount).toBe(2000);
    expect(res.ownerNetPayable).toBe(14800);
  });
});

describe('Cancellation & refund policy engine', () => {
  const sampleTiers = [
    { hoursBeforeCheckIn: 168, refundPercent: 100 },
    { hoursBeforeCheckIn: 72, refundPercent: 50 },
    { hoursBeforeCheckIn: 0, refundPercent: 0 },
  ];

  it('applies tiered refund for member cancellations', () => {
    expect(computeCancellationRefund({ grossPaid: 10000, hoursUntilCheckIn: 200, tiers: sampleTiers, initiatedBy: 'MEMBER' }).refundAmount).toBe(10000);
    expect(computeCancellationRefund({ grossPaid: 10000, hoursUntilCheckIn: 96, tiers: sampleTiers, initiatedBy: 'MEMBER' }).refundAmount).toBe(5000);
    expect(computeCancellationRefund({ grossPaid: 10000, hoursUntilCheckIn: 12, tiers: sampleTiers, initiatedBy: 'MEMBER' }).refundAmount).toBe(0);
  });

  it('grants 100% refund on OWNER, BRINDHAVAN, or FORCE_MAJEURE cancellations', () => {
    expect(computeCancellationRefund({ grossPaid: 10000, hoursUntilCheckIn: 2, tiers: sampleTiers, initiatedBy: 'OWNER' }).refundAmount).toBe(10000);
    expect(computeCancellationRefund({ grossPaid: 10000, hoursUntilCheckIn: 2, tiers: sampleTiers, initiatedBy: 'BRINDHAVAN' }).refundAmount).toBe(10000);
    expect(computeCancellationRefund({ grossPaid: 10000, hoursUntilCheckIn: 2, tiers: sampleTiers, initiatedBy: 'FORCE_MAJEURE' }).refundAmount).toBe(10000);
  });

  it('retains full amount on NO_SHOW', () => {
    const res = computeCancellationRefund({ grossPaid: 10000, hoursUntilCheckIn: 0, tiers: sampleTiers, initiatedBy: 'NO_SHOW' });
    expect(res.refundAmount).toBe(0);
    expect(res.cancellationCharge).toBe(10000);
  });
});
