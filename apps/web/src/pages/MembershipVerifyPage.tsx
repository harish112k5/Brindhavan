import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api';
import { LoadingState, StatusBadge } from '../components/ui';

export function MembershipVerifyPage() {
  const { codeOrToken } = useParams();
  const [result, setResult] = useState<{
    valid: boolean;
    membershipNumber: string;
    planName: string;
    status: string;
    expiresAt: string;
    holderDisplay: string;
    nonTransferable: boolean;
  } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get(`/membership/verify/${encodeURIComponent(codeOrToken ?? '')}`)
      .then((r) => setResult(r.data.data))
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [codeOrToken]);

  if (loading) return <LoadingState label="Verifying membership..." />;

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-14">
      <div className="card-surface w-full p-8 text-center">
        {result && result.valid ? (
          <>
            <ShieldCheck className="mx-auto h-12 w-12 text-emerald-700" />
            <h1 className="mt-3 font-serif text-3xl font-semibold text-forest">Valid Membership</h1>
            <p className="mt-1 font-mono text-sm text-stone-600">{result.membershipNumber}</p>
            <div className="mt-5 space-y-2 rounded-xl bg-linen p-4 text-left text-sm text-stone-700">
              <div className="flex justify-between"><span>Holder (masked)</span><strong>{result.holderDisplay}</strong></div>
              <div className="flex justify-between"><span>Plan</span><strong>{result.planName}</strong></div>
              <div className="flex justify-between"><span>Status</span><StatusBadge status={result.status} /></div>
              <div className="flex justify-between"><span>Valid Until</span><strong>{result.expiresAt.slice(0, 10)}</strong></div>
            </div>
            <p className="mt-4 text-xs text-stone-500">
              Individual non-transferable membership. Front desk must verify matching photo ID.
            </p>
          </>
        ) : (
          <>
            <ShieldAlert className="mx-auto h-12 w-12 text-rose-700" />
            <h1 className="mt-3 font-serif text-2xl font-semibold text-rose-800">Invalid or Expired</h1>
            <p className="mt-2 text-sm text-stone-600">{error || 'This membership is not currently active.'}</p>
          </>
        )}
      </div>
    </div>
  );
}
