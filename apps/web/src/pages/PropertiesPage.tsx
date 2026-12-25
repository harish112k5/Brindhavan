import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Check, ShieldCheck, BedDouble } from 'lucide-react';
import type { RootState } from '../store';
import { api, extractErrorMessage } from '../services/api';
import { EmptyState, ErrorBanner, formatMoney, LoadingState } from '../components/ui';

interface RoomTypeSummary {
  id: string;
  name: string;
  category: string;
  sizeSqFt?: number | null;
  basePrice: string;
  weekendPrice?: string | null;
  maxOccupancy: number;
  currency: string;
  instantBookable: boolean;
  images?: { url: string; caption?: string }[];
  _count?: { rooms: number };
}

interface PropertyItem {
  id: string;
  slug: string;
  name: string;
  city: string;
  state: string;
  ownershipType: string;
  shortDescription?: string;
  startingPrice?: number | null;
  avgRating?: number | null;
  reviewCount?: number;
  supportsEvents: boolean;
  supportsEntireProperty: boolean;
  category: { slug: string; name: string };
  images: { url: string }[];
  roomTypes: RoomTypeSummary[];
}

interface MembershipSnapshot {
  planName: string;
  bookingDiscountPercent: string;
  advanceBookingWindowDays: number;
  maxRoomsPerBooking: number;
  allowSpecialBooking: boolean;
  allowEventBooking: boolean;
  allowEntireProperty: boolean;
}

export function PropertiesPage() {
  const user = useSelector((s: RootState) => s.auth.user);
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<PropertyItem[]>([]);
  const [membership, setMembership] = useState<{ membershipNumber: string; expiresAt: string; snapshot: MembershipSnapshot } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [city, setCity] = useState(searchParams.get('city') ?? '');
  const [ownershipType, setOwnershipType] = useState(searchParams.get('ownershipType') ?? '');
  const [supportsEvents, setSupportsEvents] = useState(searchParams.get('supportsEvents') === 'true');
  const planActivated = searchParams.get('planActivated') === 'true';

  useEffect(() => {
    setLoading(true);
    setError('');
    const reqs: Promise<unknown>[] = [
      api.get(`/properties?${searchParams.toString()}`).then((r) => setItems(r.data.data ?? [])),
    ];
    if (user) {
      reqs.push(
        api
          .get('/membership/me')
          .then((r) => {
            const m = r.data.data;
            const snap = m?.purchase?.snapshot as MembershipSnapshot | undefined;
            if (m?.status === 'ACTIVE' && snap) {
              setMembership({ membershipNumber: m.membershipNumber, expiresAt: m.expiresAt, snapshot: snap });
            } else {
              setMembership(null);
            }
          })
          .catch(() => setMembership(null)),
      );
    }
    Promise.all(reqs)
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [searchParams, user]);

  const applyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    const p = new URLSearchParams();
    if (city.trim()) p.set('city', city.trim());
    if (ownershipType) p.set('ownershipType', ownershipType);
    if (supportsEvents) p.set('supportsEvents', 'true');
    setSearchParams(p);
  };

  const discountPct = membership ? Number(membership.snapshot.bookingDiscountPercent) : 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Discover</p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-forest">
          {membership ? 'Available Properties & Rooms for Your Membership' : 'Published Properties'}
        </h1>
      </div>

      {/* Personalized Active Membership Banner */}
      {membership ? (
        <div className={`mb-8 rounded-xl border p-5 ${planActivated ? 'border-emerald-300 bg-emerald-50' : 'border-forest/20 bg-forest text-white'}`}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className={`inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider ${planActivated ? 'text-emerald-800' : 'text-brass-light'}`}>
                <ShieldCheck className="h-4 w-4" />
                {planActivated ? 'Membership Activated — Welcome!' : 'Active Individual Membership'}
              </p>
              <h2 className={`mt-1 font-serif text-2xl font-semibold ${planActivated ? 'text-forest' : 'text-white'}`}>
                {membership.snapshot.planName} · <span className="font-mono text-sm">{membership.membershipNumber}</span>
              </h2>
            </div>
            <div className={`flex flex-wrap gap-2 text-xs font-medium ${planActivated ? 'text-emerald-900' : 'text-stone-200'}`}>
              <span className={`rounded-full px-3 py-1 ${planActivated ? 'bg-white' : 'bg-white/10'}`}>{discountPct}% Member Discount</span>
              <span className={`rounded-full px-3 py-1 ${planActivated ? 'bg-white' : 'bg-white/10'}`}>Max {membership.snapshot.maxRoomsPerBooking} Rooms</span>
              <span className={`rounded-full px-3 py-1 ${planActivated ? 'bg-white' : 'bg-white/10'}`}>{membership.snapshot.advanceBookingWindowDays}-Day Window</span>
              {membership.snapshot.allowEventBooking && (
                <span className={`rounded-full px-3 py-1 ${planActivated ? 'bg-white' : 'bg-white/10'}`}>Events Eligible</span>
              )}
              {membership.snapshot.allowEntireProperty && (
                <span className={`rounded-full px-3 py-1 ${planActivated ? 'bg-white' : 'bg-white/10'}`}>Entire Property Eligible</span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          <span>Previewing indicative public rates. Activate an individual membership to unlock member discounts and instant room booking.</span>
          <Link to="/memberships" className="btn-primary py-1.5 text-xs">Choose a Membership Plan</Link>
        </div>
      )}

      <form onSubmit={applyFilters} className="card-surface mb-8 grid gap-4 p-4 sm:grid-cols-4">
        <input
          value={city}
          onChange={(e) => setCity(e.target.value)}
          placeholder="Search city..."
          className="input-field"
        />
        <select value={ownershipType} onChange={(e) => setOwnershipType(e.target.value)} className="input-field">
          <option value="">All Ownership Types</option>
          <option value="BRINDHAVAN_OWNED">Brindhavan-Owned</option>
          <option value="THIRD_PARTY">Verified Partner</option>
        </select>
        <label className="flex items-center gap-2 px-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={supportsEvents}
            onChange={(e) => setSupportsEvents(e.target.checked)}
            className="h-4 w-4 rounded border-stone-300 text-forest focus:ring-forest"
          />
          Event Venue Capable
        </label>
        <button type="submit" className="btn-primary">Apply Filters</button>
      </form>

      {error && <ErrorBanner message={error} />}
      {loading ? (
        <LoadingState label="Loading eligible properties & rooms..." />
      ) : items.length === 0 ? (
        <EmptyState title="No matching properties" description="Try adjusting your destination or filter criteria." />
      ) : (
        <div className="space-y-6">
          {items.map((prop) => (
            <div key={prop.id} className="card-surface overflow-hidden">
              <div className="grid md:grid-cols-3">
                <div className="relative h-60 bg-stone-200 md:h-auto">
                  {prop.images[0]?.url && (
                    <img src={prop.images[0].url} alt={prop.name} className="h-full w-full object-cover" />
                  )}
                  <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-medium text-forest">
                    {prop.ownershipType === 'BRINDHAVAN_OWNED' ? 'Brindhavan-Owned' : 'Partner Property'}
                  </span>
                </div>

                <div className="flex flex-col p-6 md:col-span-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-stone-500">{prop.category.name} · {prop.city}, {prop.state}</p>
                      <h2 className="mt-1 font-serif text-2xl font-medium text-forest">{prop.name}</h2>
                      <p className="mt-1.5 text-sm text-stone-600">{prop.shortDescription}</p>
                    </div>
                    {prop.avgRating && (
                      <span className="rounded-full bg-linen px-3 py-1 text-xs font-semibold text-brass-dark">
                        ★ {prop.avgRating} ({prop.reviewCount})
                      </span>
                    )}
                  </div>

                  {/* Available Room Types Tailored to Plan */}
                  <div className="mt-5 space-y-2.5">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                      <BedDouble className="h-3.5 w-3.5" /> Available Room Types
                    </p>
                    {prop.roomTypes.map((rt) => {
                      const base = Number(rt.basePrice);
                      const memberPrice = discountPct > 0 ? Math.round(base * (1 - discountPct / 100)) : base;
                      const unitCount = rt._count?.rooms ?? 0;
                      const eligible = !!membership && rt.instantBookable && unitCount > 0;
                      return (
                        <div key={rt.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-linen/50 px-4 py-3">
                          <div className="flex items-center gap-3">
                            {rt.images?.[0]?.url && (
                              <img src={rt.images[0].url} alt={rt.name} className="h-12 w-16 rounded object-cover" />
                            )}
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-forest">{rt.name}</span>
                                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase text-stone-600">{rt.category}</span>
                                {eligible && (
                                  <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                    <Check className="h-2.5 w-2.5" /> Included in your plan
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-stone-500">
                                {rt.sizeSqFt ? `${rt.sizeSqFt} sq.ft · ` : ''}Up to {rt.maxOccupancy} guests · {unitCount} room{unitCount === 1 ? '' : 's'} in inventory
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            {discountPct > 0 ? (
                              <div>
                                <span className="mr-2 text-xs text-stone-400 line-through">{formatMoney(base, rt.currency)}</span>
                                <span className="font-serif text-lg font-semibold text-forest">{formatMoney(memberPrice, rt.currency)}</span>
                                <span className="text-xs text-stone-500"> / night</span>
                              </div>
                            ) : (
                              <span className="font-serif text-lg font-semibold text-forest">{formatMoney(base, rt.currency)} <span className="font-sans text-xs font-normal text-stone-500">/ night</span></span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Plan Privileges & CTA */}
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
                    <div className="flex flex-wrap gap-2 text-[11px]">
                      {prop.supportsEvents && (
                        <span className={`rounded-full px-2.5 py-0.5 font-medium ${membership?.snapshot.allowEventBooking ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-500'}`}>
                          {membership?.snapshot.allowEventBooking ? 'Events Allowed' : 'Events: Upgrade Plan'}
                        </span>
                      )}
                      {prop.supportsEntireProperty && (
                        <span className={`rounded-full px-2.5 py-0.5 font-medium ${membership?.snapshot.allowEntireProperty ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-500'}`}>
                          {membership?.snapshot.allowEntireProperty ? 'Entire Property Allowed' : 'Entire Property: Upgrade Plan'}
                        </span>
                      )}
                    </div>
                    <Link to={`/properties/${prop.slug}`} className="btn-primary py-2 text-xs">
                      Check Dates &amp; Book →
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
