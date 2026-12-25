import { describe, it, expect } from 'vitest';
import { calculateCampaignAmount, chooseBestDiscount, type CampaignCandidate } from '../discounts.js';

describe('Seasonal Discount Campaigns & Best-Discount Engine', () => {
  const percentCap: CampaignCandidate = {
    id: 'c1',
    code: 'FESTIVE20',
    name: 'Festive 20% Off',
    discountType: 'PERCENT',
    discountValue: 20,
    maxDiscountAmount: 1500,
    minNights: 1,
    stackableWithMembership: false,
  };

  const flatStackable: CampaignCandidate = {
    id: 'c2',
    code: 'WELCOME500',
    name: 'Welcome Flat 500',
    discountType: 'FLAT',
    discountValue: 500,
    maxDiscountAmount: null,
    minNights: 1,
    stackableWithMembership: true,
  };

  it('caps percentage discounts at maxDiscountAmount', () => {
    expect(calculateCampaignAmount(10000, percentCap)).toBe(1500);
    expect(calculateCampaignAmount(5000, percentCap)).toBe(1000);
  });

  it('chooses the better single discount when non-stackable', () => {
    // Member 10% = 1000 vs Campaign capped = 1500 -> Campaign wins
    const res1 = chooseBestDiscount({ baseSubtotal: 10000, membershipDiscountPercent: 10, campaign: percentCap });
    expect(res1.mode).toBe('CAMPAIGN');
    expect(res1.totalDiscount).toBe(1500);

    // Member 20% = 2000 vs Campaign capped = 1500 -> Membership wins
    const res2 = chooseBestDiscount({ baseSubtotal: 10000, membershipDiscountPercent: 20, campaign: percentCap });
    expect(res2.mode).toBe('MEMBERSHIP');
    expect(res2.totalDiscount).toBe(2000);
  });

  it('stacks discounts ONLY when stackableWithMembership is true', () => {
    const res = chooseBestDiscount({ baseSubtotal: 10000, membershipDiscountPercent: 10, campaign: flatStackable });
    expect(res.mode).toBe('COMBINED');
    expect(res.membershipDiscount).toBe(1000);
    expect(res.campaignDiscount).toBe(500);
    expect(res.totalDiscount).toBe(1500);
  });
});
