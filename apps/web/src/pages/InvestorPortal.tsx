import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { InterestCalculator } from '../components/InterestCalculator';

export function InvestorRegisterPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16">
      <div className="card-surface space-y-4 p-8 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Admin-Managed Investor Onboarding</p>
        <h1 className="font-serif text-3xl font-semibold text-forest">Investor Credentials Are Issued by Admin</h1>
        <p className="text-sm leading-relaxed text-stone-600">
          Public self-registration for Investors is disabled. A Brindhavan Administrator creates and approves every Investor account
          (name, email, phone, temporary password, and Investor ID). Once issued, sign in to update your profile, change your password,
          and view approved investment schedules.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link to="/support" className="btn-primary">Request Investor Onboarding</Link>
          <Link to="/login" className="btn-outline">Sign In with Admin-Issued ID</Link>
        </div>
      </div>
    </div>
  );
}

export function InvestorDashboardPage() {
  const [data, setData] = useState<{
    investor: { investorCode: string; status: string; rejectionReason?: string; bankName?: string; bankAccountLast4?: string };
    collectionEnabled: boolean;
    summary: Record<string, number>;
    upcomingInterest: Array<{ id: string; investmentCode: string; dueDate: string; scheduledAmount: string; status: string }>;
    investments: Array<{ id: string; investmentCode: string; principalAmount: string; totalInterestProj: string; interestPaidTotal: string; status: string; plan: { name: string } }>;
  } | null>(null);
  const [plans, setPlans] = useState<Array<{ id: string; name: string; annualRatePercent: string; durationMonths: number; paymentFrequency: string; minAmount: string; maxAmount: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      api.get('/investors/dashboard').then((r) => setData(r.data.data)),
      api.get('/investors/plans').then((r) => setPlans(r.data.data?.plans ?? [])).catch(() => {}),
    ])
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingState label="Loading investor portfolio..." />;
  if (error || !data) {
    return (
      <div className="card-surface mx-auto max-w-xl p-8 text-center">
        <h1 className="font-serif text-2xl font-semibold text-forest">Investor Portal Restricted</h1>
        <p className="mt-3 text-sm text-stone-600">{error || 'Investor profile not found or awaiting Admin approval.'}</p>
        <p className="mt-2 text-xs text-stone-500">Only Admin-approved investors can view investment plans and the interest calculator while the Investor Portal is enabled.</p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-stone-500">{data.investor.investorCode}</p>
          <h1 className="font-serif text-3xl font-semibold text-forest">Investor Dashboard</h1>
        </div>
        <StatusBadge status={data.investor.status} />
      </div>

      {!data.collectionEnabled && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Live collection disabled:</strong> Real-money investment applications are paused pending legal review. Existing agreements and schedules remain visible.
        </div>
      )}

      {data.investor.rejectionReason && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          Verification Note: {data.investor.rejectionReason}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Total Invested Principal</p>
          <p className="mt-2 font-serif text-2xl font-semibold text-forest">{formatMoney(data.summary.totalInvestedPrincipal)}</p>
        </div>
        <div className="card-surface p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Projected Interest (Simple)</p>
          <p className="mt-2 font-serif text-2xl font-semibold text-brass-dark">{formatMoney(data.summary.projectedInterest)}</p>
        </div>
        <div className="card-surface p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Interest Received</p>
          <p className="mt-2 font-serif text-2xl font-semibold text-emerald-800">{formatMoney(data.summary.interestReceived)}</p>
        </div>
        <div className="card-surface p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">Outstanding Principal</p>
          <p className="mt-2 font-serif text-2xl font-semibold text-forest">{formatMoney(data.summary.outstandingPrincipal)}</p>
        </div>
      </div>

      <InterestCalculator
        plans={plans}
        title="Calculate Your Interest & Payout Dates"
      />

      <section>
        <h2 className="mb-3 font-serif text-2xl font-medium text-forest">My Investments</h2>
        {data.investments.length === 0 ? (
          <EmptyState title="No investments yet" description="Active investment plans appear here once live collection is enabled and your KYC is approved." />
        ) : (
          <div className="space-y-3">
            {data.investments.map((inv) => (
              <div key={inv.id} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-mono text-xs text-stone-500">{inv.investmentCode}</p>
                  <p className="font-medium text-forest">{inv.plan.name}</p>
                  <p className="text-xs text-stone-600">Principal {formatMoney(inv.principalAmount)} · Projected Interest {formatMoney(inv.totalInterestProj)}</p>
                </div>
                <StatusBadge status={inv.status} />
              </div>
            ))}
          </div>
        )}
      </section>

      {data.upcomingInterest.length > 0 && (
        <section>
          <h2 className="mb-3 font-serif text-2xl font-medium text-forest">Upcoming Interest Schedule</h2>
          <div className="space-y-2">
            {data.upcomingInterest.map((s) => (
              <div key={s.id} className="card-surface flex items-center justify-between p-3.5 text-sm">
                <span>{s.investmentCode} · Due {s.dueDate.slice(0, 10)}</span>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-forest">{formatMoney(s.scheduledAmount)}</span>
                  <StatusBadge status={s.status} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
