import { useState } from 'react';
import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { Menu, X } from 'lucide-react';
import type { RootState, AppDispatch } from '../store';
import { logoutUser } from '../store/authSlice';
import { BrandLogo } from '../components/ui';
import { useLanguage } from '../i18n/LanguageContext';

export function PublicLayout() {
  const user = useSelector((s: RootState) => s.auth.user);
  const { lang, toggleLang, t } = useLanguage();
  const dispatch = useDispatch<AppDispatch>();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleDashboard = () => {
    setMenuOpen(false);
    if (!user) return navigate('/login');
    if (user.roles.includes('ADMIN') || user.roles.includes('SUPER_ADMIN')) return navigate('/admin');
    if (user.roles.includes('OWNER')) return navigate('/owner');
    if (user.roles.includes('INVESTOR')) return navigate('/investor');
    if (user.roles.includes('PROPERTY_MANAGER') || user.roles.includes('OWNER_STAFF')) return navigate('/ops');
    if (user.roles.includes('BOOKING_STAFF')) return navigate('/staff');
    return navigate('/dashboard');
  };

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-ivory">
      <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-ivory/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:px-6 lg:px-8">
          <Link to="/" onClick={() => setMenuOpen(false)} className="min-w-0 shrink">
            <BrandLogo />
          </Link>
          <nav className="hidden items-center gap-5 whitespace-nowrap text-sm font-medium text-stone-700 lg:flex">
            <Link to="/properties" className="transition hover:text-forest">{t('nav.stays')}</Link>
            <Link to="/memberships" className="transition hover:text-forest">{t('nav.membership')}</Link>
            <Link to="/events" className="transition hover:text-forest">{t('nav.events')}</Link>
            <Link to="/owner/register" className="transition hover:text-forest">{t('nav.listProperty')}</Link>
            <Link to="/investor/register" className="transition hover:text-forest">{t('nav.investors')}</Link>
            <Link to="/support" className="transition hover:text-forest">{t('nav.support')}</Link>
          </nav>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={toggleLang}
              className="rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-forest transition hover:bg-linen"
              title="Switch English / Tamil"
            >
              {lang === 'en' ? 'தமிழ்' : 'EN'}
            </button>
            <div className="hidden items-center gap-3 whitespace-nowrap lg:flex">
              {user ? (
                <>
                  <button onClick={handleDashboard} className="btn-outline py-2">
                    {t('nav.dashboard')}
                  </button>
                  <button
                    onClick={async () => {
                      await dispatch(logoutUser());
                      navigate('/');
                    }}
                    className="text-sm font-medium text-stone-600 hover:text-forest"
                  >
                    {t('nav.signOut')}
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" className="text-sm font-medium text-forest hover:underline">
                    {t('nav.signIn')}
                  </Link>
                  <Link to="/register" className="btn-primary py-2">
                    {t('nav.join')}
                  </Link>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-stone-300 bg-white text-forest lg:hidden"
              aria-label="Toggle navigation menu"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {menuOpen && (
          <div className="border-t border-stone-200 bg-ivory px-4 py-4 shadow-md lg:hidden">
            <nav className="flex flex-col space-y-1 text-sm font-medium text-stone-800">
              <Link to="/properties" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 hover:bg-linen">{t('nav.stays')}</Link>
              <Link to="/memberships" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 hover:bg-linen">{t('nav.membership')}</Link>
              <Link to="/events" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 hover:bg-linen">{t('nav.events')}</Link>
              <Link to="/owner/register" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 hover:bg-linen">{t('nav.listProperty')}</Link>
              <Link to="/investor/register" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 hover:bg-linen">{t('nav.investors')}</Link>
              <Link to="/support" onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-2.5 hover:bg-linen">{t('nav.support')}</Link>
            </nav>
            <div className="mt-3 flex flex-col gap-2 border-t border-stone-200 pt-3">
              {user ? (
                <>
                  <button onClick={handleDashboard} className="btn-primary w-full py-2.5">
                    {t('nav.dashboard')}
                  </button>
                  <button
                    onClick={async () => {
                      setMenuOpen(false);
                      await dispatch(logoutUser());
                      navigate('/');
                    }}
                    className="btn-outline w-full py-2.5 text-rose-700"
                  >
                    {t('nav.signOut')}
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" onClick={() => setMenuOpen(false)} className="btn-outline w-full py-2.5">
                    {t('nav.signIn')}
                  </Link>
                  <Link to="/register" onClick={() => setMenuOpen(false)} className="btn-primary w-full py-2.5">
                    {t('nav.join')}
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-stone-200 bg-forest text-stone-200">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4 lg:px-8">
          <div>
            <BrandLogo inverted />
            <p className="mt-4 text-sm leading-relaxed text-stone-300">
              A private, individual membership hospitality platform uniting Brindhavan-owned resorts, verified partner estates, and curated celebrations.
            </p>
          </div>
          <div>
            <h4 className="font-serif text-base font-medium text-white">Explore</h4>
            <ul className="mt-3 space-y-2 text-sm text-stone-300">
              <li><Link to="/properties" className="hover:text-white">Browse Stays</Link></li>
              <li><Link to="/memberships" className="hover:text-white">Membership Plans</Link></li>
              <li><Link to="/events" className="hover:text-white">Event Bookings</Link></li>
              <li><Link to="/owner/register" className="hover:text-white">Partner as Owner</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="font-serif text-base font-medium text-white">Member Policy</h4>
            <ul className="mt-3 space-y-2 text-sm text-stone-300">
              <li>Individual membership only</li>
              <li>Non-transferable &amp; non-shareable</li>
              <li>Instant room booking confirmation</li>
              <li>Verified payment protection</li>
            </ul>
          </div>
          <div>
            <h4 className="font-serif text-base font-medium text-white">Support</h4>
            <ul className="mt-3 space-y-2 text-sm text-stone-300">
              <li><Link to="/support" className="hover:text-white">Request a Callback</Link></li>
              <li>concierge@brindhavan.example</li>
              <li>Mon–Sun, 08:00 – 22:00 IST</li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 py-5 text-center text-xs text-stone-400">
          © {new Date().getFullYear()} Brindhavan Hospitality Platform. All rights reserved.
        </div>
      </footer>
    </div>
  );
}
