import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { LogOut, Home, Menu, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppDispatch, RootState } from '../store';
import { logoutUser } from '../store/authSlice';
import { BrandLogo } from '../components/ui';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

export function DashboardLayout({ portalTitle, navItems }: { portalTitle: string; navItems: NavItem[] }) {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch<AppDispatch>();
  const user = useSelector((s: RootState) => s.auth.user);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = async () => {
    setDrawerOpen(false);
    await dispatch(logoutUser());
    navigate('/');
  };

  const renderNav = (onSelect?: () => void) => (
    <>
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5">
        <div>
          <Link to="/" onClick={onSelect}><BrandLogo inverted /></Link>
          <p className="mt-2.5 text-[11px] font-medium uppercase tracking-[0.16em] text-brass-light">{portalTitle}</p>
        </div>
        {onSelect && (
          <button
            type="button"
            onClick={onSelect}
            className="rounded-md p-1.5 text-stone-300 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={onSelect}
              className={`flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition ${
                active ? 'bg-white/15 text-white' : 'text-stone-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-white/10 p-4 text-xs">
        <p className="truncate font-medium text-white">{user?.fullName}</p>
        <p className="truncate text-stone-400">{user?.email}</p>
        <div className="mt-3 flex items-center justify-between gap-2">
          <Link to="/" onClick={onSelect} className="inline-flex items-center gap-1.5 text-stone-300 hover:text-white">
            <Home className="h-3.5 w-3.5" /> Public Site
          </Link>
          <button onClick={handleLogout} className="inline-flex items-center gap-1.5 text-rose-300 hover:text-rose-200">
            <LogOut className="h-3.5 w-3.5" /> Logout
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className="flex min-h-screen overflow-x-hidden bg-linen/40">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-stone-200 bg-forest text-stone-200 lg:flex">
        {renderNav()}
      </aside>

      {/* Mobile Slide-Out Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-forest text-stone-200 shadow-2xl">
            {renderNav(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar with Working Hamburger Menu */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-stone-300 bg-ivory text-forest"
              aria-label="Open portal menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <Link to="/" className="block truncate font-serif text-base font-semibold text-forest">Brindhavan</Link>
              <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-brass-dark">{portalTitle}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
          >
            <LogOut className="h-3.5 w-3.5" /> Logout
          </button>
        </header>

        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
