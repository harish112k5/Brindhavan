import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Check } from 'lucide-react';
import type { AppDispatch, RootState } from '../store';
import { fetchCurrentUser, loginUser, registerUser } from '../store/authSlice';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner } from '../components/ui';

export function LoginPage() {
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await dispatch(loginUser({ identifier: identifier.trim(), password })).unwrap();
      if (user.roles.includes('ADMIN') || user.roles.includes('SUPER_ADMIN')) navigate('/admin');
      else if (user.roles.includes('OWNER')) navigate('/owner');
      else if (user.roles.includes('INVESTOR')) navigate('/investor');
      else if (user.roles.includes('PROPERTY_MANAGER') || user.roles.includes('OWNER_STAFF')) navigate('/ops');
      else if (user.roles.includes('BOOKING_STAFF')) navigate('/staff');
      else navigate('/dashboard');
    } catch (err) {
      setError(typeof err === 'string' ? err : extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-14">
      <div className="card-surface w-full p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Welcome Back</p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-forest">Sign In</h1>
        <p className="mt-2 text-sm text-stone-600">Access your individual membership, bookings, or partner portal.</p>

        {error && <div className="mt-5"><ErrorBanner message={error} /></div>}

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Email, Phone Number, or Member / Investor ID</label>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="email, +919000000004, BRV-SAMPLE-10001, or INV-SAMPLE-0001"
              className="input-field"
              autoComplete="username"
              required
            />
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-xs font-medium text-stone-700">Password</label>
              <Link to="/forgot-password" className="text-xs font-medium text-brass-dark hover:underline">Forgot password?</Link>
            </div>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field" required />
          </div>
          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-stone-600">
          New to Brindhavan?{' '}
          <Link to="/register" className="font-medium text-forest hover:underline">Create an Account</Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const checks = [
    { label: 'At least 8 characters', ok: form.password.length >= 8 },
    { label: 'One uppercase letter (A-Z)', ok: /[A-Z]/.test(form.password) },
    { label: 'One lowercase letter (a-z)', ok: /[a-z]/.test(form.password) },
    { label: 'One number (0-9)', ok: /[0-9]/.test(form.password) },
  ];

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!checks.every((c) => c.ok)) {
      setError('Please meet all password requirements below.');
      return;
    }

    setBusy(true);
    try {
      await dispatch(
        registerUser({
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password,
        }),
      ).unwrap();
      navigate('/verify-otp');
    } catch (err) {
      setError(typeof err === 'string' ? err : extractErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-14">
      <div className="card-surface w-full p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Join Brindhavan</p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-forest">Create Account</h1>
        <p className="mt-2 text-sm text-stone-600">Register your personal account to verify your contact and choose an individual membership.</p>

        {error && <div className="mt-5"><ErrorBanner message={error} /></div>}

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Full Name</label>
            <input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="input-field" minLength={2} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Email Address</label>
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="input-field" required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Mobile Number</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+919876543210" className="input-field" minLength={7} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Password</label>
            <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="input-field" required />
            <ul className="mt-2 grid grid-cols-2 gap-1 text-[11px]">
              {checks.map((c) => (
                <li key={c.label} className={`flex items-center gap-1 ${c.ok ? 'text-emerald-700' : 'text-stone-500'}`}>
                  <Check className={`h-3 w-3 ${c.ok ? 'opacity-100' : 'opacity-30'}`} />
                  {c.label}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Confirm Password</label>
            <input type="password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} className="input-field" required />
          </div>
          <button type="submit" disabled={busy} className="btn-primary w-full">
            {busy ? 'Creating account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-stone-600">
          Already registered? <Link to="/login" className="font-medium text-forest hover:underline">Sign In</Link>
        </p>
      </div>
    </div>
  );
}

export function VerifyOtpPage() {
  const user = useSelector((s: RootState) => s.auth.user);
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [emailCode, setEmailCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  if (!user) {
    return (
      <div className="mx-auto max-w-md px-4 py-16 text-center">
        <p className="text-sm text-stone-600">Please sign in to verify your email or mobile number.</p>
        <Link to="/login" className="btn-primary mt-4">Sign In</Link>
      </div>
    );
  }

  const sendOtp = async (channel: 'EMAIL' | 'SMS') => {
    setError('');
    setStatus('');
    try {
      await api.post('/auth/send-otp', {
        channel,
        destination: channel === 'EMAIL' ? user.email : user.phone,
        purpose: channel === 'EMAIL' ? 'VERIFY_EMAIL' : 'VERIFY_PHONE',
      });
      setStatus(`6-digit OTP sent via ${channel}. (Development mode code: 123456)`);
    } catch (e) {
      setError(extractErrorMessage(e));
    }
  };

  const verifyOtp = async (channel: 'EMAIL' | 'SMS') => {
    setError('');
    setStatus('');
    try {
      await api.post('/auth/verify-otp', {
        channel,
        destination: channel === 'EMAIL' ? user.email : user.phone,
        purpose: channel === 'EMAIL' ? 'VERIFY_EMAIL' : 'VERIFY_PHONE',
        code: channel === 'EMAIL' ? emailCode.trim() : phoneCode.trim(),
      });
      await dispatch(fetchCurrentUser());
      setStatus(`${channel === 'EMAIL' ? 'Email' : 'Mobile number'} verified successfully!`);
    } catch (e) {
      setError(extractErrorMessage(e));
    }
  };

  const emailVerified = Boolean(user.emailVerified || user.emailVerifiedAt);
  const phoneVerified = Boolean(user.phoneVerified || user.phoneVerifiedAt);

  return (
    <div className="mx-auto max-w-lg px-4 py-14">
      <div className="card-surface space-y-6 p-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Step 2 of Registration</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-forest">Verify Your Contact</h1>
          <p className="mt-2 text-sm text-stone-600">Account created for <strong>{user.fullName}</strong>. Verify your email and mobile number below.</p>
        </div>

        {error && <ErrorBanner message={error} />}
        {status && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{status}</div>}

        <div className="space-y-3 rounded-lg bg-linen p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-forest">Email: {user.email}</span>
            {emailVerified && <span className="text-xs font-semibold text-emerald-700">✓ Verified</span>}
          </div>
          {!emailVerified && (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => sendOtp('EMAIL')} className="btn-outline py-1.5 text-xs">Send OTP</button>
              <input value={emailCode} onChange={(e) => setEmailCode(e.target.value)} placeholder="6-digit code" className="input-field w-36 py-1.5 text-xs" maxLength={6} />
              <button type="button" onClick={() => verifyOtp('EMAIL')} className="btn-primary py-1.5 text-xs">Verify</button>
            </div>
          )}
        </div>

        {user.phone && (
          <div className="space-y-3 rounded-lg bg-linen p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-forest">Mobile: {user.phone}</span>
              {phoneVerified && <span className="text-xs font-semibold text-emerald-700">✓ Verified</span>}
            </div>
            {!phoneVerified && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => sendOtp('SMS')} className="btn-outline py-1.5 text-xs">Send OTP</button>
                <input value={phoneCode} onChange={(e) => setPhoneCode(e.target.value)} placeholder="6-digit code" className="input-field w-36 py-1.5 text-xs" maxLength={6} />
                <button type="button" onClick={() => verifyOtp('SMS')} className="btn-primary py-1.5 text-xs">Verify</button>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-3">
          <button onClick={() => navigate('/memberships')} className="btn-primary">
            Continue to Membership Plans
          </button>
        </div>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [step, setStep] = useState<'REQUEST' | 'RESET' | 'DONE'>('REQUEST');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const r = await api.post('/auth/forgot-password', { email });
      setInfo(`${r.data.data.message} (Development mode code: 123456)`);
      setStep('RESET');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  const completeReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/auth/reset-password', { email, code, newPassword });
      setStep('DONE');
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  };

  return (
    <div className="mx-auto flex min-h-[70vh] max-w-md items-center px-4 py-14">
      <div className="card-surface w-full space-y-5 p-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Account Recovery</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-forest">Reset Password</h1>
        </div>
        {error && <ErrorBanner message={error} />}
        {info && <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">{info}</div>}

        {step === 'REQUEST' && (
          <form onSubmit={requestReset} className="space-y-4">
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your registered email" className="input-field" required />
            <button type="submit" className="btn-primary w-full">Send Reset Code</button>
          </form>
        )}
        {step === 'RESET' && (
          <form onSubmit={completeReset} className="space-y-4">
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6-digit reset code" maxLength={6} className="input-field" required />
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password (8+ chars, A-Z, a-z, 0-9)" className="input-field" required />
            <button type="submit" className="btn-primary w-full">Update Password</button>
          </form>
        )}
        {step === 'DONE' && (
          <div className="space-y-4 text-center">
            <p className="text-sm text-emerald-800">Password updated successfully! All previous sessions were revoked.</p>
            <Link to="/login" className="btn-primary w-full">Sign In</Link>
          </div>
        )}
      </div>
    </div>
  );
}

export function OwnerRegisterPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16">
      <div className="card-surface space-y-4 p-8 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Admin-Managed Partner Onboarding</p>
        <h1 className="font-serif text-3xl font-semibold text-forest">Property Owner Credentials Are Issued by Admin</h1>
        <p className="text-sm leading-relaxed text-stone-600">
          For security and property verification, public self-registration for Property Owners is disabled.
          A Brindhavan Administrator will create your Owner login credentials (name, email, phone, and temporary password),
          after which you can sign in, update your profile, change your password, and create up to 2 staff accounts.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link to="/support" className="btn-primary">Request Partner Onboarding</Link>
          <Link to="/login" className="btn-outline">Sign In with Admin-Issued ID</Link>
        </div>
      </div>
    </div>
  );
}
