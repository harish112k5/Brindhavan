import { AccountScope, LedgerEntryType, Prisma } from '@prisma/client';
import { generateCode } from '../common/response.js';
import { computeCommission } from '../common/pricing.js';

export async function postLedgerEntry(
  tx: Prisma.TransactionClient,
  entry: {
    accountScope: AccountScope;
    entryType: LedgerEntryType;
    amount: number;
    currency?: string;
    description: string;
    ownerId?: string | null;
    propertyId?: string | null;
    bookingId?: string | null;
    paymentId?: string | null;
    refundId?: string | null;
    settlementId?: string | null;
    createdById?: string | null;
    metadataJson?: unknown;
  },
) {
  return tx.financialLedgerEntry.create({
    data: {
      entryNumber: generateCode('LDG'),
      accountScope: entry.accountScope,
      entryType: entry.entryType,
      amount: entry.amount,
      currency: entry.currency ?? 'INR',
      description: entry.description,
      ownerId: entry.ownerId ?? null,
      propertyId: entry.propertyId ?? null,
      bookingId: entry.bookingId ?? null,
      paymentId: entry.paymentId ?? null,
      refundId: entry.refundId ?? null,
      settlementId: entry.settlementId ?? null,
      createdById: entry.createdById ?? null,
      metadataJson: entry.metadataJson !== undefined ? (entry.metadataJson as Prisma.InputJsonValue) : undefined,
    },
  });
}

/**
 * Finds the most specific active commission rule for a property/owner on the booking date.
 * Precedence: property-specific > owner-specific > global default.
 */
export async function resolveCommissionRule(
  tx: Prisma.TransactionClient,
  propertyId: string,
  ownerId: string | null,
  asOfDate = new Date(),
) {
  const rules = await tx.commissionRule.findMany({
    where: {
      isActive: true,
      effectiveFrom: { lte: asOfDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
      AND: {
        OR: [
          { propertyId },
          ...(ownerId ? [{ ownerId, propertyId: null }] : []),
          { propertyId: null, ownerId: null },
        ],
      },
    },
    orderBy: [{ effectiveFrom: 'desc' }],
  });

  const propRule = rules.find((r) => r.propertyId === propertyId);
  if (propRule) return propRule;
  const ownerRule = ownerId ? rules.find((r) => r.ownerId === ownerId && !r.propertyId) : undefined;
  if (ownerRule) return ownerRule;
  return rules.find((r) => !r.propertyId && !r.ownerId) ?? null;
}

/**
 * Writes the immutable CommissionSnapshot & append-only FinancialLedgerEntry rows when a booking payment is verified.
 */
export async function recordConfirmedBookingFinancials(
  tx: Prisma.TransactionClient,
  params: {
    bookingId: string;
    paymentId: string;
    gatewayFee: number;
    actorUserId?: string;
  },
) {
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: params.bookingId },
    include: { property: true, priceSnapshot: true },
  });

  const price = booking.priceSnapshot;
  if (!price) throw new Error('Booking price snapshot missing');

  const rule = await resolveCommissionRule(tx, booking.propertyId, booking.property.ownerId);
  const ownershipType = booking.property.ownershipType;
  const accountScope: AccountScope = ownershipType === 'BRINDHAVAN_OWNED' ? 'BRINDHAVAN_OWNED' : 'THIRD_PARTY';

  const result = computeCommission({
    ownershipType,
    roomSubtotal: Number(price.roomSubtotal),
    extrasSubtotal: Number(price.extrasSubtotal),
    discountAmount: Number(price.discountAmount),
    taxAmount: Number(price.taxAmount),
    gatewayFeeAmount: params.gatewayFee,
    commissionType: rule?.commissionType ?? 'PERCENTAGE',
    rateValue: rule ? Number(rule.rateValue) : 0,
    basis: rule?.basis ?? 'PRE_TAX_AFTER_DISCOUNT',
    applyToEventExtras: rule?.applyToEventExtras ?? false,
    gatewayFeeBearer: rule?.gatewayFeeBearer ?? 'BRINDHAVAN',
  });

  await tx.commissionSnapshot.upsert({
    where: { bookingId: booking.id },
    update: {},
    create: {
      bookingId: booking.id,
      ruleId: rule?.id ?? null,
      ownershipType,
      grossAmount: Number(price.roomSubtotal) + Number(price.extrasSubtotal),
      discountAmount: Number(price.discountAmount),
      taxAmount: Number(price.taxAmount),
      commissionBasisAmt: result.commissionBasisAmount,
      commissionType: rule?.commissionType ?? 'PERCENTAGE',
      commissionRate: rule ? Number(rule.rateValue) : 0,
      commissionAmount: result.commissionAmount,
      gatewayFeeAmount: params.gatewayFee,
      gatewayFeeBearer: rule?.gatewayFeeBearer ?? 'BRINDHAVAN',
      ownerNetPayable: result.ownerNetPayable,
      currency: price.currency,
    },
  });

  // Append-only ledger postings
  await postLedgerEntry(tx, {
    accountScope,
    entryType: 'GROSS_BOOKING',
    amount: Number(price.roomSubtotal) + Number(price.extrasSubtotal),
    currency: price.currency,
    description: `Gross booking ${booking.bookingCode}`,
    ownerId: booking.property.ownerId,
    propertyId: booking.propertyId,
    bookingId: booking.id,
    paymentId: params.paymentId,
    createdById: params.actorUserId,
  });

  if (Number(price.discountAmount) > 0) {
    await postLedgerEntry(tx, {
      accountScope,
      entryType: 'DISCOUNT',
      amount: -Number(price.discountAmount),
      currency: price.currency,
      description: `Member discount on ${booking.bookingCode}`,
      ownerId: booking.property.ownerId,
      propertyId: booking.propertyId,
      bookingId: booking.id,
      paymentId: params.paymentId,
    });
  }

  if (Number(price.taxAmount) > 0) {
    await postLedgerEntry(tx, {
      accountScope,
      entryType: 'TAX',
      amount: Number(price.taxAmount),
      currency: price.currency,
      description: `Tax on ${booking.bookingCode}`,
      ownerId: booking.property.ownerId,
      propertyId: booking.propertyId,
      bookingId: booking.id,
      paymentId: params.paymentId,
    });
  }

  if (ownershipType === 'THIRD_PARTY') {
    await postLedgerEntry(tx, {
      accountScope,
      entryType: 'COMMISSION',
      amount: result.commissionAmount,
      currency: price.currency,
      description: `Brindhavan commission on ${booking.bookingCode}`,
      ownerId: booking.property.ownerId,
      propertyId: booking.propertyId,
      bookingId: booking.id,
      paymentId: params.paymentId,
    });
    await postLedgerEntry(tx, {
      accountScope,
      entryType: 'OWNER_PAYABLE',
      amount: result.ownerNetPayable,
      currency: price.currency,
      description: `Owner net payable on ${booking.bookingCode}`,
      ownerId: booking.property.ownerId,
      propertyId: booking.propertyId,
      bookingId: booking.id,
      paymentId: params.paymentId,
    });
  }

  if (params.gatewayFee > 0) {
    await postLedgerEntry(tx, {
      accountScope,
      entryType: 'GATEWAY_FEE',
      amount: -params.gatewayFee,
      currency: price.currency,
      description: `Payment gateway fee on ${booking.bookingCode}`,
      ownerId: booking.property.ownerId,
      propertyId: booking.propertyId,
      bookingId: booking.id,
      paymentId: params.paymentId,
    });
  }

  return result;
}
