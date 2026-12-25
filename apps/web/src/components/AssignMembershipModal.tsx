import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner, formatMoney } from './ui';

interface PlanOption {
  id: string;
  name: string;
  code: string;
  price: string;
  currency: string;
  durationDays: number;
  bookingDiscountPercent: string;
  isActive: boolean;
}

export interface AssignTargetUser {
  userId: string;
  fullName: string;
  email: string;
  roleLabel?: string;
}

export function AssignMembershipModal({
  target,
  onClose,
  onAssigned,
}: {
  target: AssignTargetUser;
  onClose: () => void;
  onAssigned: (membershipNumber: string, planName: string) => void;
}) {
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [planId, setPlanId] = useState('');
  const [durationDays, setDurationDays] = useState('');
  const [isComplimentary, setIsComplimentary] = useState(true);
  const [reason, setReason] = useState('Admin granted membership benefit for partner booking access');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get('/admin/membership-plans')
      .then((r) => {
        const list = ((r.data.data ?? []) as PlanOption[]).filter((p) => p.isActive);
        setPlans(list);
        if (list[0]) setPlanId(list[0].id);
      })
      .catch((e) => setError(extractErrorMessage(e)));
  }, []);

  const selectedPlan = plans.find((p) => p.id === planId);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const payload: Record<string, unknown> = {
        userId: target.userId,
        planId,
        isComplimentary,
        reason: reason.trim(),
      };
      if (durationDays.trim()) payload.durationDays = Number(durationDays);
      const r = await api.post('/admin/memberships/assign', payload);
      onAssigned(String(r.data.data.membershipNumber), selectedPlan?.name ?? 'Membership');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4">
      <div className="card-surface max-h-[90vh] w-full max-w-md overflow-y-auto p-5 sm:p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest text-brass-light">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brass-dark">
              Assign Individual Membership
            </p>
            <h2 className="font-serif text-xl font-semibold text-forest">{target.fullName}</h2>
            <p className="text-xs text-stone-500">
              {target.email} {target.roleLabel ? `· ${target.roleLabel}` : ''}
            </p>
          </div>
        </div>

        {error && <div className="mt-4"><ErrorBanner message={error} /></div>}

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Membership Plan</label>
            <select
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
              className="input-field"
              required
            >
              {plans.length === 0 && <option value="">Loading plans...</option>}
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatMoney(p.price, p.currency)} ({p.bookingDiscountPercent}% off, {p.durationDays}d)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">
              Duration Override (days, optional)
            </label>
            <input
              type="number"
              min={1}
              max={3650}
              value={durationDays}
              onChange={(e) => setDurationDays(e.target.value)}
              placeholder={selectedPlan ? `Default: ${selectedPlan.durationDays} days` : 'Plan default'}
              className="input-field"
            />
          </div>

          <label className="flex items-start gap-2.5 rounded-lg bg-linen p-3 text-xs text-stone-700">
            <input
              type="checkbox"
              checked={isComplimentary}
              onChange={(e) => setIsComplimentary(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <strong>Complimentary Offer (₹0 charged)</strong> — Preserves existing Owner/Investor roles and adds{' '}
              <code>MEMBER</code> access so they can log in with their ID/phone and book rooms at other locations.
            </span>
          </label>

          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Audit Reason</label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              minLength={3}
              maxLength={400}
              className="input-field"
              required
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button type="button" onClick={onClose} disabled={busy} className="btn-outline py-2 text-xs">
              Cancel
            </button>
            <button type="submit" disabled={busy || !planId} className="btn-primary py-2 text-xs">
              {busy ? 'Assigning...' : 'Grant Membership'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
