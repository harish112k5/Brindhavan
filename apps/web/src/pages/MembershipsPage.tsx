import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Check, ShieldCheck, CreditCard } from 'lucide-react';
import type { RootState } from '../store';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner, formatMoney, LoadingState } from '../components/ui';

interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  price: string;
  currency: string;
  durationDays: number;
  bookingDiscountPercent: string;
  advanceBookingWindowDays: number;
  maxRoomsPerBooking: number;
  allowSpecialBooking: boolean;
  allowEventBooking: boolean;
  allowEntireProperty: boolean;
  isSampleData: boolean;
  benefits: { id: string; label: string }[];
}

interface PendingCheckout {
  plan: Plan;
  purchaseCode: string;
  baseAmount: number;
  taxAmount: number;
  totalAmount: number;
  paymentId: string;
  providerOrderId: string;
  currency: string;
  mode: string;
}

export function MembershipsPage() {
  const user = useSelector((s: RootState) => s.auth.user);
  const navigate = useNavigate();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [activeMembership, setActiveMembership] = useState<{
    membershipNumber: string;
    expiresAt: string;
    purchase?: { snapshot?: { planName: string; bookingDiscountPercent: string; maxRoomsPerBooking: number } };
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [checkout, setCheckout] = useState<PendingCheckout | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const reqs: Promise<unknown>[] = [
      api.get('/membership/plans').then((r) => setPlans(r.data.data ?? [])),
    ];
    if (user) {
      reqs.push(
        api
          .get('/membership/me')
          .then((r) => setActiveMembership(r.data.data))
          .catch(() => {}),
      );
    }
    Promise.all(reqs)
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [user]);

  const startPurchase = async (plan: Plan) => {
    if (!user) return navigate('/register');
    setBusyId(plan.id);
    setError('');
    setNotice('');
    try {
      const purchaseRes = await api.post('/membership/purchase', { planId: plan.id });
      const purchase = purchaseRes.data.data;
      const payRes = await api.post('/payments/initiate', {
        purpose: 'MEMBERSHIP_PURCHASE',
        membershipPurchaseId: purchase.id,
      });
      const { payment, checkout: co } = payRes.data.data;
      setCheckout({
        plan,
        purchaseCode: purchase.purchaseCode,
        baseAmount: Number(purchase.amount),
        taxAmount: Number(purchase.taxAmount),
        totalAmount: Number(purchase.totalAmount),
        paymentId: payment.id,
        providerOrderId: payment.providerOrderId,
        currency: payment.currency,
        mode: co.mode,
      });
    } catch (e) {
      setError(extractErrorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const confirmSandboxPayment = async () => {
    if (!checkout) return;
    setConfirming(true);
    setError('');
    try {
      await api.post('/payments/sandbox/simulate-webhook', {
        paymentId: checkout.paymentId,
        outcome: 'SUCCEEDED',
      });
      setCheckout(null);
      // Immediately show available properties & rooms tailored to the newly activated plan!
      navigate('/properties?planActivated=true');
    } catch (e) {
      setError(extractErrorMessage(e));
      setConfirming(false);
    }
  };

  if (loading) return <LoadingState label="Loading membership plans..." />;

  const activeSnap = activeMembership?.purchase?.snapshot;

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-2xl text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-linen px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-brass-dark">
          <ShieldCheck className="h-3.5 w-3.5" /> Non-Transferable Individual Membership
        </span>
        <h1 className="mt-3 font-serif text-4xl font-semibold text-forest">Choose Your Brindhavan Membership</h1>
        <p className="mt-3 text-sm text-stone-600">
          Every plan belongs to one individual account. Purchased terms are permanently snapshotted at checkout and never retroactively altered.
        </p>
      </div>

      {activeMembership && activeSnap && (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 px-6 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-800">Active Individual Membership</p>
            <p className="mt-0.5 font-serif text-xl font-medium text-forest">
              {activeSnap.planName} · <span className="font-mono text-sm">{activeMembership.membershipNumber}</span>
            </p>
            <p className="text-xs text-stone-600">
              {activeSnap.bookingDiscountPercent}% member discount · Up to {activeSnap.maxRoomsPerBooking} rooms per booking · Valid until{' '}
              {activeMembership.expiresAt.slice(0, 10)}
            </p>
          </div>
          <Link to="/properties" className="btn-primary py-2 text-xs">
            View Eligible Rooms &amp; Stays →
          </Link>
        </div>
      )}

      {error && <div className="mt-6"><ErrorBanner message={error} /></div>}
      {notice && <div className="mt-6 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">{notice}</div>}

      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        {plans.map((plan) => (
          <div key={plan.id} className="card-surface flex flex-col p-7">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-serif text-2xl font-medium text-forest">{plan.name}</h2>
              {plan.isSampleData && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">Sample</span>
              )}
            </div>
            <p className="mt-2 text-sm text-stone-600">{plan.description}</p>
            <div className="mt-5 flex items-baseline gap-1.5">
              <span className="font-serif text-4xl font-semibold text-forest">{formatMoney(plan.price, plan.currency)}</span>
              <span className="text-xs text-stone-500">/ {plan.durationDays} days + tax</span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2 rounded-lg bg-linen p-3 text-xs text-stone-700">
              <div><span className="text-stone-500">Discount:</span> <strong>{plan.bookingDiscountPercent}%</strong></div>
              <div><span className="text-stone-500">Window:</span> <strong>{plan.advanceBookingWindowDays} days</strong></div>
              <div><span className="text-stone-500">Max rooms:</span> <strong>{plan.maxRoomsPerBooking}</strong></div>
              <div><span className="text-stone-500">Events:</span> <strong>{plan.allowEventBooking ? 'Yes' : 'No'}</strong></div>
              <div><span className="text-stone-500">Special req:</span> <strong>{plan.allowSpecialBooking ? 'Yes' : 'No'}</strong></div>
              <div><span className="text-stone-500">Whole prop:</span> <strong>{plan.allowEntireProperty ? 'Yes' : 'No'}</strong></div>
            </div>

            <ul className="mt-5 flex-1 space-y-2.5 text-sm text-stone-700">
              {plan.benefits.map((b) => (
                <li key={b.id} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-brass-dark" />
                  <span>{b.label}</span>
                </li>
              ))}
            </ul>
            <button onClick={() => startPurchase(plan)} disabled={busyId === plan.id} className="btn-primary mt-7 w-full">
              {busyId === plan.id ? 'Creating order...' : activeMembership ? 'Renew / Upgrade Plan' : user ? 'Select & Activate Plan' : 'Register & Join'}
            </button>
          </div>
        ))}
      </div>

      {/* Branded Checkout Modal (replaces raw browser confirm popup) */}
      {checkout && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4">
          <div className="card-surface max-h-[90vh] w-full max-w-md overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-forest text-brass-light">
                <CreditCard className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brass-dark">
                  {checkout.mode === 'SANDBOX' ? 'Development Mode — Test Payment' : 'Secure Checkout'}
                </p>
                <h2 className="font-serif text-xl font-semibold text-forest">{checkout.plan.name}</h2>
              </div>
            </div>

            <div className="mt-5 space-y-2 rounded-lg bg-linen p-4 text-sm">
              <div className="flex justify-between text-stone-600">
                <span>Order Ref</span>
                <span className="font-mono text-xs text-stone-800">{checkout.providerOrderId}</span>
              </div>
              <div className="flex justify-between">
                <span>Plan Fee</span>
                <span>{formatMoney(checkout.baseAmount, checkout.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Tax (GST)</span>
                <span>{formatMoney(checkout.taxAmount, checkout.currency)}</span>
              </div>
              <div className="flex justify-between border-t border-stone-300 pt-2 font-semibold text-forest">
                <span>Total Payable</span>
                <span>{formatMoney(checkout.totalAmount, checkout.currency)}</span>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-stone-600">
              In development mode, clicking <strong>Complete Test Payment</strong> sends a real HMAC-SHA256 signed webhook to verify &amp; activate your membership, then lists all eligible rooms with your <strong>{checkout.plan.bookingDiscountPercent}% member discount</strong>.
            </p>

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={confirming}
                onClick={() => {
                  setCheckout(null);
                  setNotice(`Order ${checkout.providerOrderId} kept pending. Complete payment whenever ready.`);
                }}
                className="btn-outline py-2 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirming}
                onClick={confirmSandboxPayment}
                className="btn-primary py-2 text-xs"
              >
                {confirming ? 'Verifying webhook...' : 'Complete Test Payment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
