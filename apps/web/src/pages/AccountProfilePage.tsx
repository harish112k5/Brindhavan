import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { KeyRound, UserCheck } from 'lucide-react';
import type { AppDispatch, RootState } from '../store';
import { fetchCurrentUser } from '../store/authSlice';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner, LoadingState } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';

export function AccountProfilePage() {
  const dispatch = useDispatch<AppDispatch>();
  const user = useSelector((s: RootState) => s.auth.user);
  const [profile, setProfile] = useState({
    fullName: '',
    phone: '',
    addressLine1: '',
    city: '',
    state: '',
    postalCode: '',
  });
  const [pwForm, setPwForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    api
      .get('/auth/me')
      .then((r) => {
        const u = r.data.data;
        setProfile({
          fullName: u.fullName ?? '',
          phone: u.phone ?? '',
          addressLine1: u.profile?.addressLine1 ?? '',
          city: u.profile?.city ?? '',
          state: u.profile?.state ?? '',
          postalCode: u.profile?.postalCode ?? '',
        });
      })
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, []);

  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    setConfirmReq({
      title: 'Confirm Profile Update',
      description: `Update your account profile (Name: "${profile.fullName}", Phone: "${profile.phone}")?`,
      confirmLabel: 'Confirm Save Profile',
      onConfirm: async () => {
        await api.patch('/auth/me', profile);
        await dispatch(fetchCurrentUser());
        setMsg('Profile updated successfully.');
      },
    });
  };

  const changePassword = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setConfirmReq({
      title: 'Confirm Password Change',
      description: 'Update your account password now? Your active login stays valid; other refresh tokens are revoked for security.',
      confirmLabel: 'Confirm Change Password',
      variant: 'warning',
      onConfirm: async () => {
        await api.post('/auth/change-password', {
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        });
        setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
        setMsg('Password changed successfully!');
      },
    });
  };

  if (loading) return <LoadingState label="Loading account settings..." />;

  return (
    <div className="max-w-3xl space-y-8">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-forest">Profile &amp; Security</h1>
        <p className="mt-1 text-sm text-stone-600">
          Signed in as <strong>{user?.email}</strong> · Roles: {user?.roles.join(', ')}
        </p>
      </div>

      {error && <ErrorBanner message={error} />}
      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}

      <form onSubmit={saveProfile} className="card-surface space-y-4 p-6">
        <div className="flex items-center gap-2">
          <UserCheck className="h-5 w-5 text-brass-dark" />
          <h2 className="font-serif text-xl font-semibold text-forest">Personal Details</h2>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Email (Admin-managed)</label>
            <input value={user?.email ?? ''} disabled className="input-field bg-stone-100 text-stone-500" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Full Name</label>
            <input value={profile.fullName} onChange={(e) => setProfile({ ...profile, fullName: e.target.value })} className="input-field" required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Mobile Number (Login ID)</label>
            <input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} className="input-field" required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Address</label>
            <input value={profile.addressLine1} onChange={(e) => setProfile({ ...profile, addressLine1: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">City</label>
            <input value={profile.city} onChange={(e) => setProfile({ ...profile, city: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">State / Pincode</label>
            <div className="flex gap-2">
              <input value={profile.state} onChange={(e) => setProfile({ ...profile, state: e.target.value })} placeholder="State" className="input-field" />
              <input value={profile.postalCode} onChange={(e) => setProfile({ ...profile, postalCode: e.target.value })} placeholder="PIN" className="input-field w-28" />
            </div>
          </div>
        </div>
        <button type="submit" className="btn-primary py-2 text-xs">Save Profile Changes</button>
      </form>

      <form onSubmit={changePassword} className="card-surface space-y-4 p-6">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-brass-dark" />
          <h2 className="font-serif text-xl font-semibold text-forest">Change Password</h2>
        </div>
        <p className="text-xs text-stone-500">Use at least 8 characters with uppercase, lowercase, and a number.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Current Password</label>
            <input
              type="password"
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              className="input-field"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">New Password</label>
            <input
              type="password"
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              className="input-field"
              minLength={8}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-stone-700">Confirm New Password</label>
            <input
              type="password"
              value={pwForm.confirmPassword}
              onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
              className="input-field"
              minLength={8}
              required
            />
          </div>
        </div>
        <button type="submit" className="btn-primary py-2 text-xs">Update Password</button>
      </form>

      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
