import { roundMoney } from './pricing.js';

export type InterestFrequencyType = 'MONTHLY' | 'QUARTERLY' | 'SEMI_ANNUAL' | 'ANNUAL' | 'AT_MATURITY';

export interface SimpleInterestInput {
  principal: number;
  annualRatePercent: number;
  durationMonths: number;
}

/**
 * Simple interest formula (strictly no compound interest unless explicitly approved):
 *   Interest = Principal × (AnnualRate / 100) × (DurationMonths / 12)
 */
export function computeSimpleInterest(input: SimpleInterestInput): number {
  if (input.principal <= 0 || input.annualRatePercent < 0 || input.durationMonths <= 0) {
    return 0;
  }
  const years = input.durationMonths / 12;
  return roundMoney(input.principal * (input.annualRatePercent / 100) * years);
}

export interface InterestInstallment {
  installmentNo: number;
  dueDate: Date;
  scheduledAmount: number;
}

function addMonthsUtc(date: Date, months: number): Date {
  const copy = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  copy.setUTCMonth(copy.getUTCMonth() + months);
  return copy;
}

/**
 * Generates an immutable simple-interest payment schedule across the investment term.
 * Handles partial trailing periods and ensures total scheduled equals total projected interest exactly.
 */
export function generateInterestSchedule(params: {
  principal: number;
  annualRatePercent: number;
  durationMonths: number;
  frequency: InterestFrequencyType;
  startsAt: Date;
}): { totalInterest: number; maturityDate: Date; installments: InterestInstallment[] } {
  const totalInterest = computeSimpleInterest({
    principal: params.principal,
    annualRatePercent: params.annualRatePercent,
    durationMonths: params.durationMonths,
  });
  const maturityDate = addMonthsUtc(params.startsAt, params.durationMonths);

  const stepMonths =
    params.frequency === 'MONTHLY'
      ? 1
      : params.frequency === 'QUARTERLY'
        ? 3
        : params.frequency === 'SEMI_ANNUAL'
          ? 6
          : params.frequency === 'ANNUAL'
            ? 12
            : params.durationMonths;

  const dueDates: Date[] = [];
  let cursor = stepMonths;
  while (cursor < params.durationMonths) {
    dueDates.push(addMonthsUtc(params.startsAt, cursor));
    cursor += stepMonths;
  }
  dueDates.push(maturityDate);

  const installments: InterestInstallment[] = [];
  let allocated = 0;
  let elapsedMonths = 0;

  for (let i = 0; i < dueDates.length; i++) {
    const isLast = i === dueDates.length - 1;
    const periodMonths = isLast ? params.durationMonths - elapsedMonths : stepMonths;
    elapsedMonths += periodMonths;

    const amount = isLast
      ? roundMoney(totalInterest - allocated)
      : roundMoney((totalInterest * periodMonths) / params.durationMonths);
    allocated = roundMoney(allocated + amount);

    installments.push({
      installmentNo: i + 1,
      dueDate: dueDates[i],
      scheduledAmount: amount,
    });
  }

  return { totalInterest, maturityDate, installments };
}
