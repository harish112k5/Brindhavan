import { isWeekendNight } from './date.js';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface RateInput {
  basePrice: number;
  weekendPrice?: number | null;
  seasonalRates?: {
    startDate: Date;
    endDate: Date;
    nightlyPrice: number;
    priority: number;
  }[];
}

export function computeNightlyRate(night: Date, rate: RateInput): number {
  const time = night.getTime();
  const matchingSeason = (rate.seasonalRates ?? [])
    .filter((sr) => time >= sr.startDate.getTime() && time <= sr.endDate.getTime())
    .sort((a, b) => b.priority - a.priority)[0];

  if (matchingSeason) return roundMoney(matchingSeason.nightlyPrice);
  if (rate.weekendPrice != null && isWeekendNight(night)) return roundMoney(rate.weekendPrice);
  return roundMoney(rate.basePrice);
}

export interface BookingPricingInput {
  roomSubtotal: number;
  extrasSubtotal?: number;
  membershipDiscountPercent: number;
  taxRatePercent: number;
}

export interface BookingPricingResult {
  roomSubtotal: number;
  extrasSubtotal: number;
  grossSubtotal: number;
  discountPercent: number;
  discountAmount: number;
  taxableAmount: number;
  taxRatePercent: number;
  taxAmount: number;
  totalAmount: number;
}

export function computeBookingPrice(input: BookingPricingInput): BookingPricingResult {
  const roomSubtotal = roundMoney(input.roomSubtotal);
  const extrasSubtotal = roundMoney(input.extrasSubtotal ?? 0);
  const grossSubtotal = roundMoney(roomSubtotal + extrasSubtotal);
  const discountPercent = roundMoney(Math.max(0, Math.min(100, input.membershipDiscountPercent)));
  const discountAmount = roundMoney((roomSubtotal * discountPercent) / 100);
  const taxableAmount = roundMoney(Math.max(0, grossSubtotal - discountAmount));
  const taxRatePercent = roundMoney(Math.max(0, input.taxRatePercent));
  const taxAmount = roundMoney((taxableAmount * taxRatePercent) / 100);
  const totalAmount = roundMoney(taxableAmount + taxAmount);

  return {
    roomSubtotal,
    extrasSubtotal,
    grossSubtotal,
    discountPercent,
    discountAmount,
    taxableAmount,
    taxRatePercent,
    taxAmount,
    totalAmount,
  };
}

export interface CommissionInput {
  ownershipType: 'BRINDHAVAN_OWNED' | 'THIRD_PARTY';
  roomSubtotal: number;
  extrasSubtotal?: number;
  discountAmount: number;
  taxAmount: number;
  gatewayFeeAmount: number;
  commissionType: 'PERCENTAGE' | 'FIXED';
  rateValue: number;
  basis: 'PRE_TAX_AFTER_DISCOUNT' | 'GROSS_PRE_TAX' | 'TAX_INCLUSIVE';
  applyToEventExtras: boolean;
  gatewayFeeBearer: 'BRINDHAVAN' | 'OWNER' | 'SPLIT';
}

export interface CommissionResult {
  commissionBasisAmount: number;
  commissionAmount: number;
  ownerGatewayFeeShare: number;
  brindhavanGatewayFeeShare: number;
  ownerNetPayable: number;
}

export function computeCommission(input: CommissionInput): CommissionResult {
  const extras = input.applyToEventExtras ? input.extrasSubtotal ?? 0 : 0;
  const grossTotal = roundMoney(input.roomSubtotal + (input.extrasSubtotal ?? 0) - input.discountAmount + input.taxAmount);

  // Brindhavan-owned properties NEVER generate external owner payouts or third-party commission
  if (input.ownershipType === 'BRINDHAVAN_OWNED') {
    return {
      commissionBasisAmount: 0,
      commissionAmount: 0,
      ownerGatewayFeeShare: 0,
      brindhavanGatewayFeeShare: roundMoney(input.gatewayFeeAmount),
      ownerNetPayable: 0,
    };
  }

  let basisAmt = 0;
  if (input.basis === 'GROSS_PRE_TAX') {
    basisAmt = roundMoney(input.roomSubtotal + extras);
  } else if (input.basis === 'TAX_INCLUSIVE') {
    basisAmt = roundMoney(Math.max(0, input.roomSubtotal + extras - input.discountAmount + input.taxAmount));
  } else {
    // PRE_TAX_AFTER_DISCOUNT
    basisAmt = roundMoney(Math.max(0, input.roomSubtotal + extras - input.discountAmount));
  }

  const commissionAmount =
    input.commissionType === 'FIXED'
      ? roundMoney(Math.min(basisAmt, Math.max(0, input.rateValue)))
      : roundMoney((basisAmt * Math.max(0, Math.min(100, input.rateValue))) / 100);

  let ownerGatewayFeeShare = 0;
  let brindhavanGatewayFeeShare = roundMoney(input.gatewayFeeAmount);
  if (input.gatewayFeeBearer === 'OWNER') {
    ownerGatewayFeeShare = roundMoney(input.gatewayFeeAmount);
    brindhavanGatewayFeeShare = 0;
  } else if (input.gatewayFeeBearer === 'SPLIT') {
    ownerGatewayFeeShare = roundMoney(input.gatewayFeeAmount / 2);
    brindhavanGatewayFeeShare = roundMoney(input.gatewayFeeAmount - ownerGatewayFeeShare);
  }

  const ownerNetPayable = roundMoney(Math.max(0, grossTotal - commissionAmount - ownerGatewayFeeShare));

  return {
    commissionBasisAmount: basisAmt,
    commissionAmount,
    ownerGatewayFeeShare,
    brindhavanGatewayFeeShare,
    ownerNetPayable,
  };
}

export interface CancellationTier {
  hoursBeforeCheckIn: number;
  refundPercent: number;
}

export function computeCancellationRefund(params: {
  grossPaid: number;
  hoursUntilCheckIn: number;
  tiers: CancellationTier[];
  initiatedBy: 'MEMBER' | 'OWNER' | 'BRINDHAVAN' | 'FORCE_MAJEURE' | 'NO_SHOW';
}): { cancellationCharge: number; refundAmount: number; refundPercent: number } {
  const grossPaid = roundMoney(Math.max(0, params.grossPaid));
  if (grossPaid === 0) {
    return { cancellationCharge: 0, refundAmount: 0, refundPercent: 100 };
  }

  if (params.initiatedBy === 'OWNER' || params.initiatedBy === 'BRINDHAVAN' || params.initiatedBy === 'FORCE_MAJEURE') {
    return { cancellationCharge: 0, refundAmount: grossPaid, refundPercent: 100 };
  }
  if (params.initiatedBy === 'NO_SHOW') {
    return { cancellationCharge: grossPaid, refundAmount: 0, refundPercent: 0 };
  }

  const sorted = [...params.tiers].sort((a, b) => b.hoursBeforeCheckIn - a.hoursBeforeCheckIn);
  const matched = sorted.find((t) => params.hoursUntilCheckIn >= t.hoursBeforeCheckIn) ?? {
    hoursBeforeCheckIn: 0,
    refundPercent: 0,
  };

  const refundPercent = Math.max(0, Math.min(100, matched.refundPercent));
  const refundAmount = roundMoney((grossPaid * refundPercent) / 100);
  const cancellationCharge = roundMoney(grossPaid - refundAmount);
  return { cancellationCharge, refundAmount, refundPercent };
}
