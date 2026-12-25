import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { extractErrorMessage } from '../services/api';
import { ErrorBanner } from './ui';

export interface ConfirmField {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'textarea' | 'select';
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: string;
  options?: { value: string; label: string }[];
}

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: 'primary' | 'danger' | 'warning';
  fields?: ConfirmField[];
  onConfirm: (values: Record<string, string>) => Promise<void>;
}

export function ConfirmActionModal({
  request,
  onClose,
}: {
  request: ConfirmRequest | null;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!request) return;
    const init: Record<string, string> = {};
    for (const f of request.fields ?? []) {
      init[f.key] = f.defaultValue ?? (f.type === 'select' ? f.options?.[0]?.value ?? '' : '');
    }
    setValues(init);
    setError('');
    setBusy(false);
  }, [request]);

  if (!request) return null;

  const isDanger = request.variant === 'danger';
  const isWarning = request.variant === 'warning';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    for (const f of request.fields ?? []) {
      const val = (values[f.key] ?? '').trim();
      if (f.required && !val) {
        setError(`${f.label} is required.`);
        return;
      }
      if (f.type === 'number' && val) {
        const num = Number(val);
        if (Number.isNaN(num)) {
          setError(`${f.label} must be a valid number.`);
          return;
        }
        if (f.min !== undefined && num < f.min) {
          setError(`${f.label} must be at least ${f.min}.`);
          return;
        }
        if (f.max !== undefined && num > f.max) {
          setError(`${f.label} must be at most ${f.max}.`);
          return;
        }
      }
    }

    setBusy(true);
    try {
      await request.onConfirm(values);
      onClose();
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <form onSubmit={handleSubmit} className="card-surface max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
              isDanger
                ? 'bg-rose-100 text-rose-700'
                : isWarning
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-forest text-brass-light'
            }`}
          >
            {isDanger || isWarning ? <AlertTriangle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
              Confirm Action
            </p>
            <h2 className="font-serif text-xl font-semibold text-forest">{request.title}</h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">{request.description}</p>
          </div>
        </div>

        {error && <ErrorBanner message={error} />}

        {(request.fields ?? []).length > 0 && (
          <div className="space-y-3">
            {request.fields!.map((f) => (
              <div key={f.key}>
                <label className="mb-1 block text-xs font-medium text-stone-700">
                  {f.label} {f.required && <span className="text-rose-600">*</span>}
                </label>
                {f.type === 'textarea' ? (
                  <textarea
                    rows={2}
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    placeholder={f.placeholder}
                    className="input-field text-sm"
                    required={f.required}
                  />
                ) : f.type === 'select' ? (
                  <select
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    className="input-field text-sm"
                    required={f.required}
                  >
                    {(f.options ?? []).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type={f.type ?? 'text'}
                    min={f.min}
                    max={f.max}
                    step={f.step}
                    value={values[f.key] ?? ''}
                    onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    placeholder={f.placeholder}
                    className="input-field text-sm"
                    required={f.required}
                  />
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex justify-end gap-2.5 pt-2">
          <button type="button" disabled={busy} onClick={onClose} className="btn-outline py-2 text-xs">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className={
              isDanger
                ? 'inline-flex items-center justify-center rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50'
                : 'btn-primary py-2 text-xs'
            }
          >
            {busy ? 'Submitting...' : request.confirmLabel ?? 'Confirm & Submit'}
          </button>
        </div>
      </form>
    </div>
  );
}
