import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { EmptyState, formatMoney, LoadingState } from '../components/ui';

export function AdminLedgerPage() {
  const [entries, setEntries] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/admin/ledger').then((r) => setEntries(r.data.data ?? [])).finally(() => setLoading(false));
  }, []);

  const downloadCsv = async () => {
    const res = await api.get('/admin/reports/ledger.csv', { responseType: 'blob' });
    const url = URL.createObjectURL(new Blob([res.data], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'brindhavan-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingState label="Loading append-only ledger..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-forest">Append-Only Financial Ledger</h1>
          <p className="mt-1 text-sm text-stone-600">Immutable accounting entries separating membership fees, Brindhavan-owned revenue, and third-party owner payables.</p>
        </div>
        <button onClick={downloadCsv} className="btn-outline py-2 text-xs">Download CSV</button>
      </div>

      {entries.length === 0 ? (
        <EmptyState title="No ledger entries yet" description="Verified membership activations, confirmed bookings, refunds, and payouts post immutable rows here." />
      ) : (
        <div className="card-surface overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 bg-linen text-xs uppercase text-stone-600">
              <tr>
                <th className="px-4 py-3">Entry</th>
                <th className="px-4 py-3">Scope</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {entries.map((e) => {
                const amt = Number(e.amount ?? 0);
                return (
                  <tr key={String(e.id)}>
                    <td className="px-4 py-2.5 font-mono text-xs text-stone-500">{String(e.entryNumber)}</td>
                    <td className="px-4 py-2.5 text-xs">{String(e.accountScope).replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2.5 text-xs font-medium text-forest">{String(e.entryType).replace(/_/g, ' ')}</td>
                    <td className={`px-4 py-2.5 text-right font-mono text-xs font-semibold ${amt < 0 ? 'text-rose-700' : 'text-emerald-800'}`}>
                      {formatMoney(amt, String(e.currency))}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-stone-600">{String(e.description)}</td>
                    <td className="px-4 py-2.5 text-xs text-stone-500">{new Date(String(e.createdAt)).toLocaleString()}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
