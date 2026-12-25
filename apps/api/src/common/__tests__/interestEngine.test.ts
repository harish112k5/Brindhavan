import { describe, it, expect } from 'vitest';
import { computeSimpleInterest, generateInterestSchedule } from '../interest.js';

describe('Simple Interest Calculation Engine', () => {
  it('computes annual simple interest accurately (₹1,00,000 @ 10% for 12m = ₹10,000)', () => {
    expect(computeSimpleInterest({ principal: 100000, annualRatePercent: 10, durationMonths: 12 })).toBe(10000);
  });

  it('handles partial-year durations accurately (6 months)', () => {
    expect(computeSimpleInterest({ principal: 100000, annualRatePercent: 12, durationMonths: 6 })).toBe(6000);
  });

  it('generates monthly schedule summing EXACTLY to total projected interest', () => {
    const res = generateInterestSchedule({
      principal: 100000,
      annualRatePercent: 10,
      durationMonths: 12,
      frequency: 'MONTHLY',
      startsAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(res.totalInterest).toBe(10000);
    expect(res.installments.length).toBe(12);
    const sum = Math.round(res.installments.reduce((a, b) => a + b.scheduledAmount, 0) * 100) / 100;
    expect(sum).toBe(10000);
    expect(res.maturityDate.toISOString().slice(0, 10)).toBe('2027-01-01');
  });

  it('handles partial trailing periods with quarterly frequency over 10 months', () => {
    const res = generateInterestSchedule({
      principal: 120000,
      annualRatePercent: 10,
      durationMonths: 10,
      frequency: 'QUARTERLY',
      startsAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    expect(res.installments.length).toBe(4); // 3m, 6m, 9m, 10m
    const sum = Math.round(res.installments.reduce((a, b) => a + b.scheduledAmount, 0) * 100) / 100;
    expect(sum).toBe(res.totalInterest);
  });
});
