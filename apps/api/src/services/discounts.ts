import { prisma } from '../config/db.js';
import { roundMoney } from '../common/pricing.js';

export interface CampaignCandidate {
  id: string;
  code: string;
  name: string;
  discountType: string; // PERCENT | FLAT
  discountValue: number;
  maxDiscountAmount: number | null;
  minNights: number;
  stackableWithMembership: boolean;
}

export function calculateCampaignAmount(baseSubtotal: number, c: CampaignCandidate): number {
  let raw = c.discountType === 'PERCENT' ? (baseSubtotal * c.discountValue) / 100 : c.discountValue;
  if (c.maxDiscountAmount != null) {
    raw = Math.min(raw, c.maxDiscountAmount);
  }
  return roundMoney(Math.max(0, Math.min(baseSubtotal, raw)));
}

export function chooseBestDiscount(params: {
  baseSubtotal: number;
  membershipDiscountPercent: number;
  campaign: CampaignCandidate | null;
}): {
  membershipDiscount: number;
  campaignDiscount: number;
  totalDiscount: number;
  campaignId: string | null;
  campaignCode: string | null;
  mode: 'NONE' | 'MEMBERSHIP' | 'CAMPAIGN' | 'COMBINED';
} {
  const memAmt = roundMoney((params.baseSubtotal * Math.max(0, Math.min(100, params.membershipDiscountPercent))) / 100);
  const campAmt = params.campaign ? calculateCampaignAmount(params.baseSubtotal, params.campaign) : 0;

  if (params.campaign?.stackableWithMembership && memAmt > 0 && campAmt > 0) {
    const combined = roundMoney(Math.min(params.baseSubtotal, memAmt + campAmt));
    return {
      membershipDiscount: memAmt,
      campaignDiscount: roundMoney(combined - memAmt),
      totalDiscount: combined,
      campaignId: params.campaign.id,
      campaignCode: params.campaign.code,
      mode: 'COMBINED',
    };
  }
  if (campAmt > memAmt && params.campaign) {
    return {
      membershipDiscount: 0,
      campaignDiscount: campAmt,
      totalDiscount: campAmt,
      campaignId: params.campaign.id,
      campaignCode: params.campaign.code,
      mode: 'CAMPAIGN',
    };
  }
  if (memAmt > 0) {
    return {
      membershipDiscount: memAmt,
      campaignDiscount: 0,
      totalDiscount: memAmt,
      campaignId: null,
      campaignCode: null,
      mode: 'MEMBERSHIP',
    };
  }
  return { membershipDiscount: 0, campaignDiscount: 0, totalDiscount: 0, campaignId: null, campaignCode: null, mode: 'NONE' };
}

export async function findActiveCampaign(params: {
  propertyId: string;
  checkInDate: Date;
  nights: number;
  promoCode?: string | null;
}): Promise<CampaignCandidate | null> {
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  const rows = await prisma.seasonalDiscountCampaign.findMany({
    where: {
      status: 'ACTIVE',
      stayDateFrom: { lte: params.checkInDate },
      stayDateTo: { gte: params.checkInDate },
      bookingDateFrom: { lte: today },
      bookingDateTo: { gte: today },
      minNights: { lte: params.nights },
      OR: [{ propertyId: null }, { propertyId: params.propertyId }],
      ...(params.promoCode ? { code: params.promoCode.trim().toUpperCase() } : {}),
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
  });

  const valid = rows.find((r) => r.usageLimit == null || r.usageCount < r.usageLimit);
  if (!valid) return null;

  return {
    id: valid.id,
    code: valid.code,
    name: valid.name,
    discountType: valid.discountType,
    discountValue: Number(valid.discountValue),
    maxDiscountAmount: valid.maxDiscountAmount != null ? Number(valid.maxDiscountAmount) : null,
    minNights: valid.minNights,
    stackableWithMembership: valid.stackableWithMembership,
  };
}
