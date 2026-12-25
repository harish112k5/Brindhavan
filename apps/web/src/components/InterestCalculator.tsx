import { useEffect, useState } from 'react';
import { Calculator } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner, formatMoney } from './ui';

interface PlanLite {
  id: string;
  name: string;
  annualRatePercent: string | number;
  durationMonths: number;
  paymentFrequency: string;
  minAmount: string | number;
  maxAmount: string | number;
  currency?: string;
}

interface CalcResult {
  principalAmount: number;
  annualRatePercent: number;
  durationMonths: number;
  paymentFrequency: string;
  startDate: string;
  maturityDate: string;
  totalInterest: number;
  totalMaturityAmount: number;
  outOfRange: boolean;
  schedule: { installmentNo: number; dueDate: string; scheduledAmount: number }[];
  plan: { name: string; minAmount: number; maxAmount: number; currency: string } | null;
}

export function InterestCalculator({ plans, title = 'Interest & Payout Date Calculator' }: { plans: PlanLite[]; title?: string }) {
  const [selectedPlanId, setSelectedPlanId] = useState(plans[0]?.id ?? '');
  const [principalAmount, setPrincipalAmount] = useState(String(plans[0]?.minAmount ?? 100000));
  const [annualRatePercent, setAnnualRatePercent] = useState('10');
  const [durationMonths, setDurationMonths] = useState('12');
  const [paymentFrequency, setPaymentFrequency] = useState('MONTHLY');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [result, setResult] = useState<CalcResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const runCalc = async (overrideAmount?: string, overridePlan?: string, overrideStart?: string) => {
    const amt = Number(overrideAmount ?? principalAmount);
    if (!amt || amt <= 0 || Number.isNaN(amt)) {
      setResult(null);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const pid = overridePlan !== undefined ? overridePlan : selectedPlanId;
      const body: Record<string, unknown> = {
        principalAmount: amt,
        startDate: overrideStart ?? startDate,
      };
      if (pid) {
        body.planId = pid;
      } else {
        body.annualRatePercent = Number(annualRatePercent);
        body.durationMonths = Number(durationMonths);
        body.paymentFrequency = paymentFrequency;
      }
      const r = await api.post('/investors/calculator', body);
      setResult(r.data.data);
    } catch (e) {
      setError(extractErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void runCalc();
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [principalAmount, selectedPlanId, startDate, annualRatePercent, durationMonths, paymentFrequency]);

  return (
    <div className="card-surface space-y-5 p-6">
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-forest text-brass-light">
          <Calculator className="h-4 w-4" />
        </div>
        <div>
          <h2 className="font-serif text-xl font-semibold text-forest">{title}</h2>
          <p className="text-xs text-stone-500">Type an amount to preview projected simple-interest payout dates (server-calculated).</p>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Plan (or Custom)</label>
          <select
            value={selectedPlanId}
            onChange={(e) => setSelectedPlanId(e.target.value)}
            className="input-field"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.annualRatePercent}% · {p.durationMonths}m)
              </option>
            ))}
            <option value="">Custom Terms</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Investment Amount (₹)</label>
          <input
            type="number"
            min={1}
            value={principalAmount}
            onChange={(e) => setPrincipalAmount(e.target.value)}
            placeholder="e.g. 100000"
            className="input-field"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-stone-700">Start Date</label>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="input-field" />
        </div>
        {!selectedPlanId && (
          <>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Annual Rate (%)</label>
              <input type="number" step="0.1" min={0} max={100} value={annualRatePercent} onChange={(e) => setAnnualRatePercent(e.target.value)} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Duration (months)</label>
              <input type="number" min={1} max={240} value={durationMonths} onChange={(e) => setDurationMonths(e.target.value)} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Payout Frequency</label>
              <select value={paymentFrequency} onChange={(e) => setPaymentFrequency(e.target.value)} className="input-field">
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="SEMI_ANNUAL">Semi-Annual</option>
                <option value="ANNUAL">Annual</option>
                <option value="AT_MATURITY">At Maturity</option>
              </select>
            </div>
          </>
        )}
      </div>

      {busy && <p className="text-xs text-stone-500">Calculating exact interest dates...</p>}

      {result && (
        <div className="space-y-4">
          {result.outOfRange && result.plan && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Amount is outside this plan&apos;s allowed range ({formatMoney(result.plan.minAmount)} – {formatMoney(result.plan.maxAmount)}). Showing illustrative projection only.
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg bg-linen p-3">
              <p className="text-[10px] font-semibold uppercase text-stone-500">Principal</p>
              <p className="mt-1 font-serif text-xl font-semibold text-forest">{formatMoney(result.principalAmount)}</p>
            </div>
            <div className="rounded-lg bg-linen p-3">
              <p className="text-[10px] font-semibold uppercase text-stone-500">Projected Interest ({result.annualRatePercent}% p.a.)</p>
              <p className="mt-1 font-serif text-xl font-semibold text-brass-dark">{formatMoney(result.totalInterest)}</p>
            </div>
            <div className="rounded-lg bg-linen p-3">
              <p className="text-[10px] font-semibold uppercase text-stone-500">Principal + Interest</p>
              <p className="mt-1 font-serif text-xl font-semibold text-emerald-800">{formatMoney(result.totalMaturityAmount)}</p>
            </div>
            <div className="rounded-lg bg-linen p-3">
              <p className="text-[10px] font-semibold uppercase text-stone-500">Maturity Date</p>
              <p className="mt-1 font-mono text-sm font-semibold text-forest">{result.maturityDate}</p>
            </div>
          </div>

          <div className="max-h-60 overflow-y-auto rounded-lg border border-stone-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-stone-200 bg-linen uppercase text-stone-600">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Interest Payout Date</th>
                  <th className="px-3 py-2 text-right">Scheduled Interest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {result.schedule.map((row) => (
                  <tr key={row.installmentNo}>
                    <td className="px-3 py-1.5 text-stone-500">{row.installmentNo}</td>
                    <td className="px-3 py-1.5 font-mono text-forest">{row.dueDate}</td>
                    <td className="px-3 py-1.5 text-right font-semibold text-forest">{formatMoney(row.scheduledAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-stone-500">
            * Simple interest projection only — not a guaranteed return. Principal repayment date: <span className="font-mono">{result.maturityDate}</span>.
          </p>
        </div>
      )}
    </div>
  );
}
