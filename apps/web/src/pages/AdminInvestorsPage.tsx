import { useEffect, useState } from 'react';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner, formatMoney, LoadingState, StatusBadge } from '../components/ui';
import { AssignMembershipModal, type AssignTargetUser } from '../components/AssignMembershipModal';
import { InterestCalculator } from '../components/InterestCalculator';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function AdminInvestorsPage() {
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [investors, setInvestors] = useState<Array<Record<string, unknown>>>([]);
  const [plans, setPlans] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [assignTarget, setAssignTarget] = useState<AssignTargetUser | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const load = () =>
    Promise.all([
      api.get('/admin/investors/summary').then((r) => setSummary(r.data.data)),
      api.get('/admin/investors').then((r) => setInvestors(r.data.data ?? [])),
      api.get('/admin/investment-plans').then((r) => setPlans(r.data.data ?? [])),
    ])
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));

  useEffect(() => {
    void load();
  }, []);

  const verifyInvestor = (inv: Record<string, unknown>, status: string) => {
    const id = String(inv.id);
    const name = String((inv.user as { fullName: string }).fullName);
    const needsReason = ['REJECTED', 'CHANGES_REQUESTED', 'SUSPENDED'].includes(status);
    setConfirmReq({
      title: `${status === 'APPROVED' ? 'Approve / Unlock' : status === 'SUSPENDED' ? 'Lock' : status} Investor: ${name}`,
      description:
        status === 'APPROVED'
          ? 'Approved investors can access the Investor Portal, plans, and live interest date calculator while the portal is enabled.'
          : 'This investor will be immediately blocked from viewing the Investor Portal and notified of the reason.',
      confirmLabel: status === 'APPROVED' ? 'Confirm Approval' : `Confirm ${status}`,
      variant: status === 'APPROVED' ? 'primary' : 'danger',
      fields: needsReason
        ? [{ key: 'reason', label: 'Reason (shown to investor)', type: 'textarea', required: true, placeholder: 'Explain why access is locked or rejected...' }]
        : undefined,
      onConfirm: async (vals) => {
        await api.post(`/admin/investors/${id}/verify`, { status, reason: vals.reason || undefined });
        setMsg(`Investor "${name}" status updated to ${status}.`);
        await load();
      },
    });
  };

  const togglePortal = (enable: boolean) => {
    setConfirmReq({
      title: enable ? 'Unlock / Resume Entire Investor Portal' : 'Lock / Pause Entire Investor Portal',
      description: enable
        ? 'Approved investors will regain access to their dashboard, investment plans, and interest calculator.'
        : 'All non-Admin investors will be immediately blocked from viewing the Investor Portal until resumed.',
      confirmLabel: enable ? 'Confirm Resume Portal' : 'Confirm Lock Portal',
      variant: enable ? 'primary' : 'danger',
      onConfirm: async () => {
        await api.post('/admin/investors/portal-status', { investmentModuleEnabled: enable });
        setMsg(`Investor Portal ${enable ? 'RESUMED' : 'LOCKED / STOPPED'}.`);
        await load();
      },
    });
  };

  const openCreateInvestor = () => {
    setConfirmReq({
      title: 'Create Investor Credentials',
      description: 'Only Admin can create Investor accounts. Share the email/phone, generated Investor ID, and temporary password securely.',
      confirmLabel: 'Confirm Create Investor',
      fields: [
        { key: 'fullName', label: 'Investor Full Name', type: 'text', required: true },
        { key: 'email', label: 'Email Address', type: 'text', required: true },
        { key: 'phone', label: 'Mobile Number', type: 'text', placeholder: '+91...', required: true },
        { key: 'password', label: 'Temporary Password (8+ chars, A-Z, a-z, 0-9)', type: 'text', placeholder: 'Investor@1234', required: true },
        { key: 'address', label: 'Address', type: 'textarea', required: true },
        { key: 'taxIdentifier', label: 'PAN / Tax ID (optional)', type: 'text' },
        { key: 'nomineeName', label: 'Nominee Name (optional)', type: 'text' },
        { key: 'bankName', label: 'Bank Name (optional)', type: 'text' },
      ],
      onConfirm: async (vals) => {
        const res = await api.post('/admin/investors/create', {
          fullName: vals.fullName.trim(),
          email: vals.email.trim(),
          phone: vals.phone.trim(),
          password: vals.password,
          address: vals.address.trim(),
          taxIdentifier: vals.taxIdentifier?.trim() || undefined,
          nomineeName: vals.nomineeName?.trim() || undefined,
          bankName: vals.bankName?.trim() || undefined,
          approveImmediately: true,
        });
        setMsg(`Created Investor ${res.data.data.investorCode} for ${vals.fullName.trim()} (${vals.email.trim()} / ${vals.phone.trim()}).`);
        await load();
      },
    });
  };

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-forest">Investors &amp; Investment Governance</h1>
          <p className="mt-1 text-sm text-stone-600">Only Admin-created &amp; APPROVED investors can view the Investor Portal when enabled. Principal is tracked under INVESTMENT_CAPITAL.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={openCreateInvestor} className="btn-primary py-2 text-xs">+ Create Investor Credentials</button>
          <button
            onClick={() => togglePortal(summary?.portalEnabled === false)}
            className={summary?.portalEnabled !== false ? 'btn-outline border-rose-300 py-2 text-xs text-rose-700' : 'btn-primary py-2 text-xs'}
          >
            {summary?.portalEnabled !== false ? 'Lock / Pause Entire Investor Portal' : 'Unlock / Resume Investor Portal'}
          </button>
        </div>
      </div>
      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-4"><p className="text-xs uppercase text-stone-500">Registered Investors</p><p className="mt-1 font-serif text-2xl font-semibold text-forest">{Number(summary?.totalInvestors ?? 0)}</p></div>
        <div className="card-surface p-4"><p className="text-xs uppercase text-stone-500">Pending KYC</p><p className="mt-1 font-serif text-2xl font-semibold text-amber-700">{Number(summary?.pendingKyc ?? 0)}</p></div>
        <div className="card-surface p-4"><p className="text-xs uppercase text-stone-500">Total Principal</p><p className="mt-1 font-serif text-2xl font-semibold text-forest">{formatMoney(Number(summary?.totalPrincipal ?? 0))}</p></div>
        <div className="card-surface p-4"><p className="text-xs uppercase text-stone-500">Interest Paid / Due</p><p className="mt-1 font-serif text-xl font-semibold text-brass-dark">{formatMoney(Number(summary?.interestPaid ?? 0))} / {formatMoney(Number(summary?.interestDue ?? 0))}</p></div>
      </div>

      <section className="space-y-3">
        <h2 className="font-serif text-2xl font-medium text-forest">Investor KYC Queue</h2>
        {investors.map((inv) => {
          const u = inv.user as { id?: string; fullName: string; email: string; phone?: string | null; memberships?: Array<{ membershipNumber: string }> };
          const activeMem = u.memberships?.[0]?.membershipNumber;
          return (
            <div key={String(inv.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <p className="font-mono text-xs text-stone-500">{String(inv.investorCode)}</p>
                <p className="font-medium text-forest">{u.fullName} ({u.email}{u.phone ? ` · ${u.phone}` : ''})</p>
                <p className="text-xs text-stone-500">Bank: {String(inv.bankName ?? '—')} •••• {String(inv.bankAccountLast4 ?? '')}</p>
                {activeMem && <p className="mt-1 font-mono text-[11px] font-semibold text-emerald-800">Member ID: {activeMem}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={String(inv.status)} />
                {u.id && (
                  <button
                    onClick={() =>
                      setAssignTarget({
                        userId: u.id!,
                        fullName: u.fullName,
                        email: u.email,
                        roleLabel: 'Investor',
                      })
                    }
                    className="btn-outline py-1 text-xs"
                  >
                    {activeMem ? 'Change Membership' : 'Grant Membership'}
                  </button>
                )}
                <button onClick={() => verifyInvestor(inv, 'APPROVED')} className="btn-primary py-1 text-xs">Approve / Unlock</button>
                <button onClick={() => verifyInvestor(inv, 'SUSPENDED')} className="btn-outline border-amber-300 py-1 text-xs text-amber-800">Lock</button>
                <button onClick={() => verifyInvestor(inv, 'CHANGES_REQUESTED')} className="btn-outline py-1 text-xs">Changes</button>
                <button onClick={() => verifyInvestor(inv, 'REJECTED')} className="btn-outline py-1 text-xs text-rose-700">Reject</button>
              </div>
            </div>
          );
        })}
      </section>

      <InterestCalculator
        title="Admin Interest & Payout Schedule Preview"
        plans={plans.map((p) => ({
          id: String(p.id),
          name: String(p.name),
          annualRatePercent: p.annualRatePercent as string | number,
          durationMonths: Number(p.durationMonths),
          paymentFrequency: String(p.paymentFrequency),
          minAmount: p.minAmount as string | number,
          maxAmount: p.maxAmount as string | number,
        }))}
      />

      <section className="space-y-3">
        <h2 className="font-serif text-2xl font-medium text-forest">Investment Plans</h2>
        {plans.map((p) => (
          <div key={String(p.id)} className="card-surface flex flex-wrap items-center justify-between gap-4 p-4">
            <div>
              <h3 className="font-serif text-lg font-medium text-forest">{String(p.name)}</h3>
              <p className="text-xs text-stone-600">
                {String(p.annualRatePercent)}% p.a. ({String(p.calculationMethod)}) · {String(p.durationMonths)} months · {String(p.paymentFrequency)} · {formatMoney(p.minAmount as string)}–{formatMoney(p.maxAmount as string)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {Boolean(p.isSampleData) && <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">Sample</span>}
              <StatusBadge status={String(p.status)} />
            </div>
          </div>
        ))}
      </section>

      {assignTarget && (
        <AssignMembershipModal
          target={assignTarget}
          onClose={() => setAssignTarget(null)}
          onAssigned={(membershipNumber, planName) => {
            setMsg(`Granted ${planName} (${membershipNumber}) to Investor ${assignTarget.fullName}.`);
            setAssignTarget(null);
            void load();
          }}
        />
      )}
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
