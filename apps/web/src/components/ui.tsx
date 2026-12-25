import type { ReactNode } from 'react';
import { Loader2, AlertCircle, Inbox } from 'lucide-react';

export function formatMoney(amount: number | string | null | undefined, currency = 'INR') {
  const num = Number(amount ?? 0);
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }).format(num);
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    CONFIRMED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    PUBLISHED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    APPROVED: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    PAID: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    SUCCESS: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    COMPLETED: 'bg-slate-100 text-slate-700 border-slate-200',
    CHECKED_IN: 'bg-teal-50 text-teal-800 border-teal-200',
    PAYMENT_PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
    PENDING: 'bg-amber-50 text-amber-800 border-amber-200',
    PENDING_APPROVAL: 'bg-amber-50 text-amber-800 border-amber-200',
    REQUESTED: 'bg-amber-50 text-amber-800 border-amber-200',
    QUOTATION_SENT: 'bg-sky-50 text-sky-800 border-sky-200',
    CANCELLED: 'bg-rose-50 text-rose-800 border-rose-200',
    REJECTED: 'bg-rose-50 text-rose-800 border-rose-200',
    SUSPENDED: 'bg-rose-50 text-rose-800 border-rose-200',
    EXPIRED: 'bg-stone-100 text-stone-600 border-stone-300',
    FAILED: 'bg-rose-50 text-rose-800 border-rose-200',
    REFUNDED: 'bg-purple-50 text-purple-800 border-purple-200',
  };
  const cls = map[status] || 'bg-stone-100 text-stone-700 border-stone-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium tracking-wide ${cls}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function LoadingState({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 text-stone-500">
      <Loader2 className="h-6 w-6 animate-spin text-forest" />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-stone-300 bg-linen/50 px-6 py-12 text-center">
      <Inbox className="mb-3 h-8 w-8 text-stone-400" />
      <h4 className="font-serif text-lg font-medium text-forest">{title}</h4>
      <p className="mt-1 max-w-md text-sm text-stone-600">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function BrandLogo({ inverted = false }: { inverted?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className={`flex h-9 w-9 items-center justify-center rounded-lg border ${inverted ? 'border-brass/60 bg-forest-dark text-brass-light' : 'border-forest/20 bg-forest text-brass-light'}`}>
        <span className="font-serif text-lg font-semibold leading-none">B</span>
      </div>
      <div className="flex flex-col">
        <span className={`font-serif text-lg font-semibold tracking-wide leading-tight ${inverted ? 'text-white' : 'text-forest'}`}>
          Brindhavan
        </span>
        <span className={`text-[10px] uppercase tracking-[0.18em] ${inverted ? 'text-stone-300' : 'text-stone-500'}`}>
          Members Sanctuary
        </span>
      </div>
    </div>
  );
}
