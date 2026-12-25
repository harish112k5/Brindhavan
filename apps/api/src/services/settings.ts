import { prisma } from '../config/db.js';
import { env } from '../config/env.js';

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = await prisma.systemSetting.findUnique({ where: { key } });
    if (!row) return fallback;
    return row.valueJson as T;
  } catch {
    return fallback;
  }
}

export async function getBusinessDefaults() {
  const [holdMinutes, taxRatePercent, defaultCurrency, eventAdvancePercent, quoteValidityDays, stackRenewal, allowOwnerSelfBooking, adminQuoteThreshold] =
    await Promise.all([
      getSetting<number>('INVENTORY_HOLD_DURATION_MINUTES', env.INVENTORY_HOLD_DURATION_MINUTES),
      getSetting<number>('DEFAULT_TAX_RATE_PERCENT', 12),
      getSetting<string>('DEFAULT_CURRENCY', env.DEFAULT_CURRENCY),
      getSetting<number>('DEFAULT_EVENT_ADVANCE_PERCENT', 30),
      getSetting<number>('DEFAULT_QUOTATION_VALIDITY_DAYS', 7),
      getSetting<boolean>('MEMBERSHIP_STACK_RENEWAL', true),
      getSetting<boolean>('ALLOW_OWNER_SELF_BOOKING', false),
      getSetting<number>('ADMIN_QUOTATION_APPROVAL_THRESHOLD', 0),
    ]);

  return {
    holdMinutes,
    taxRatePercent,
    defaultCurrency,
    eventAdvancePercent,
    quoteValidityDays,
    stackRenewal,
    allowOwnerSelfBooking,
    adminQuoteThreshold,
  };
}
