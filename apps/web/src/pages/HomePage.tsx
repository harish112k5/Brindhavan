import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, ShieldCheck, CalendarCheck2, Sparkles, Building2, Check, ArrowRight } from 'lucide-react';
import { api } from '../services/api';
import { formatMoney } from '../components/ui';

interface PropertySummary {
  id: string;
  slug: string;
  name: string;
  city: string;
  state: string;
  ownershipType: string;
  shortDescription?: string;
  startingPrice?: number | null;
  images: { url: string; caption?: string }[];
  category: { name: string };
}

interface MembershipPlan {
  id: string;
  name: string;
  description: string;
  price: string;
  currency: string;
  durationDays: number;
  bookingDiscountPercent: string;
  isSampleData?: boolean;
  benefits: { id: string; label: string }[];
}

export function HomePage() {
  const navigate = useNavigate();
  const [city, setCity] = useState('');
  const [guests, setGuests] = useState('2');
  const [featured, setFeatured] = useState<PropertySummary[]>([]);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);

  useEffect(() => {
    api.get('/properties?featured=true&limit=6').then((r) => setFeatured(r.data.data ?? [])).catch(() => {});
    api.get('/membership/plans').then((r) => setPlans(r.data.data ?? [])).catch(() => {});
  }, []);

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();
    if (city.trim()) params.set('city', city.trim());
    if (guests) params.set('guests', guests);
    navigate(`/properties?${params.toString()}`);
  };

  return (
    <div>
      {/* Hero */}
      <section className="relative overflow-hidden bg-forest text-white">
        <img
          src="https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1800&q=80"
          alt="Brindhavan Coastal Sanctuary"
          className="absolute inset-0 h-full w-full object-cover opacity-30"
        />
        <div className="relative mx-auto max-w-7xl px-4 py-24 sm:px-6 lg:px-8 lg:py-32">
          <div className="max-w-2xl">
            <span className="inline-block rounded-full border border-brass-light/50 bg-forest-dark/60 px-3.5 py-1 text-xs font-medium uppercase tracking-[0.18em] text-brass-light">
              Private Individual Membership Hospitality
            </span>
            <h1 className="mt-5 font-serif text-4xl font-semibold leading-tight tracking-tight sm:text-5xl lg:text-6xl">
              Curated Resorts, Villas &amp; Celebrations Across India
            </h1>
            <p className="mt-5 text-base leading-relaxed text-stone-200 sm:text-lg">
              One personal membership unlocks instant room confirmations at Brindhavan-owned retreats, verified partner estates, and bespoke event venues.
            </p>
          </div>

          <form
            onSubmit={onSearch}
            className="mt-10 grid max-w-4xl gap-3 rounded-xl border border-stone-200 bg-white p-3 text-slate-800 shadow-lg sm:grid-cols-4"
          >
            <div className="sm:col-span-2">
              <label className="mb-1 block px-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                Destination
              </label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Chennai, Mahabalipuram, Goa..."
                className="input-field border-0 bg-linen/60"
              />
            </div>
            <div>
              <label className="mb-1 block px-1 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                Guests
              </label>
              <input
                type="number"
                min={1}
                value={guests}
                onChange={(e) => setGuests(e.target.value)}
                className="input-field border-0 bg-linen/60"
              />
            </div>
            <div className="flex items-end">
              <button type="submit" className="btn-primary h-[42px] w-full gap-2">
                <Search className="h-4 w-4" /> Explore Stays
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Why Choose Brindhavan */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { icon: ShieldCheck, title: 'Individual Membership', desc: 'Bound strictly to your account—no sharing, no transfer, verified server-side on every stay.' },
            { icon: CalendarCheck2, title: 'Instant Room Booking', desc: 'Normal rooms lock physical inventory immediately and confirm on verified payment webhook.' },
            { icon: Building2, title: 'Verified Dual Supply', desc: 'Stay across Brindhavan-owned flagship resorts and Admin-approved third-party estates.' },
            { icon: Sparkles, title: 'Curated Events', desc: 'Weddings, beach parties, temple events, and receptions with versioned transparent quotations.' },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="card-surface p-6">
                <Icon className="h-6 w-6 text-brass-dark" />
                <h3 className="mt-4 font-serif text-lg font-medium text-forest">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-600">{item.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Featured Properties */}
      <section className="bg-linen/60 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Signature Collection</p>
              <h2 className="mt-2 font-serif text-3xl font-semibold text-forest">Featured Properties</h2>
            </div>
            <Link to="/properties" className="inline-flex items-center gap-1.5 text-sm font-medium text-forest hover:underline">
              View All <ArrowRight className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {featured.map((prop) => (
              <Link key={prop.id} to={`/properties/${prop.slug}`} className="card-surface group overflow-hidden transition hover:shadow-md">
                <div className="relative h-52 overflow-hidden bg-stone-200">
                  {prop.images[0]?.url && (
                    <img
                      src={prop.images[0].url}
                      alt={prop.name}
                      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                  )}
                  <span className="absolute left-3 top-3 rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-medium text-forest">
                    {prop.ownershipType === 'BRINDHAVAN_OWNED' ? 'Brindhavan Flagship' : 'Verified Partner'}
                  </span>
                </div>
                <div className="p-5">
                  <p className="text-xs uppercase tracking-wider text-stone-500">{prop.category.name} · {prop.city}</p>
                  <h3 className="mt-1 font-serif text-xl font-medium text-forest">{prop.name}</h3>
                  <p className="mt-2 line-clamp-2 text-sm text-stone-600">{prop.shortDescription}</p>
                  <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3">
                    <span className="text-sm font-semibold text-forest">
                      {prop.startingPrice ? `From ${formatMoney(prop.startingPrice)} / night` : 'Request Quote'}
                    </span>
                    <span className="text-xs font-medium text-brass-dark">View Stay →</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
          {featured.length === 0 && (
            <p className="mt-6 text-sm text-stone-500">Connect the API and run the development seed to preview featured properties.</p>
          )}
        </div>
      </section>

      {/* Three Membership Plans */}
      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">Individual Access</p>
          <h2 className="mt-2 font-serif text-3xl font-semibold text-forest">Membership Plans</h2>
          <p className="mt-3 text-sm text-stone-600">
            Every membership belongs exclusively to one individual account and unlocks instant booking privileges across the platform.
          </p>
        </div>

        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {plans.map((plan) => (
            <div key={plan.id} className="card-surface flex flex-col p-7">
              <div className="flex items-start justify-between">
                <h3 className="font-serif text-2xl font-medium text-forest">{plan.name}</h3>
                {plan.isSampleData && (
                  <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-800">Sample</span>
                )}
              </div>
              <p className="mt-2 text-sm text-stone-600">{plan.description}</p>
              <div className="mt-5 flex items-baseline gap-1.5">
                <span className="font-serif text-3xl font-semibold text-forest">{formatMoney(plan.price, plan.currency)}</span>
                <span className="text-xs text-stone-500">/ {plan.durationDays} days</span>
              </div>
              <ul className="mt-6 flex-1 space-y-2.5 text-sm text-stone-700">
                {plan.benefits.map((b) => (
                  <li key={b.id} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-brass-dark" />
                    <span>{b.label}</span>
                  </li>
                ))}
              </ul>
              <Link to="/memberships" className="btn-primary mt-7 w-full">
                Compare &amp; Join
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Event Banner */}
      <section className="mx-auto mb-20 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl bg-forest px-8 py-12 text-white md:flex-row md:items-center lg:px-14">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-light">Celebrations &amp; Gatherings</p>
            <h2 className="mt-2 font-serif text-3xl font-semibold">Host Weddings, Beach Parties &amp; Traditional Functions</h2>
            <p className="mt-3 text-sm leading-relaxed text-stone-200">
              Submit your event brief and receive transparent, versioned quotations covering venue, rooms, catering, and décor.
            </p>
          </div>
          <Link to="/events" className="btn-brass shrink-0">
            Plan an Event
          </Link>
        </div>
      </section>
    </div>
  );
}
