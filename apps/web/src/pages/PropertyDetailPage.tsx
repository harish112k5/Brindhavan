import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { MapPin, Users, ShieldCheck } from 'lucide-react';
import type { RootState } from '../store';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner, formatMoney, LoadingState } from '../components/ui';
import { ConfirmActionModal, type ConfirmRequest } from '../components/ConfirmActionModal';
import { AvailabilityMonthCalendar } from '../components/AvailabilityMonthCalendar';

interface RoomType {
  id: string;
  name: string;
  category: string;
  sizeSqFt?: number | null;
  description: string;
  bedConfiguration: string;
  maxOccupancy: number;
  basePrice: string;
  weekendPrice?: string | null;
  currency: string;
  images?: { url: string; caption?: string }[];
  _count?: { rooms: number };
}

interface PropertyDetail {
  id: string;
  name: string;
  city: string;
  state: string;
  addressLine1: string;
  ownershipType: string;
  description: string;
  maxGuests: number;
  checkInTime: string;
  checkOutTime: string;
  supportsEvents: boolean;
  supportsEntireProperty: boolean;
  images: { id: string; url: string; caption?: string }[];
  amenities: { amenity: { id: string; name: string } }[];
  policies: { policyVersion: { id: string; title: string; summary: string } }[];
  roomTypes: RoomType[];
  reviews: { id: string; rating: number; comment: string; user: { fullName: string } }[];
}

export function PropertyDetailPage() {
  const { idOrSlug } = useParams();
  const navigate = useNavigate();
  const user = useSelector((s: RootState) => s.auth.user);
  const [property, setProperty] = useState<PropertyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState('');
  const [roomsNeeded, setRoomsNeeded] = useState(1);
  const [roomSelections, setRoomSelections] = useState<Record<string, { roomCount: number; adults: number; children: number }>>({});
  const [maxRoomsAllowed, setMaxRoomsAllowed] = useState<number | null>(null);
  const [availability, setAvailability] = useState<{ roomTypeId: string; availableUnits: number }[] | null>(null);
  const [promoCode, setPromoCode] = useState('');
  const [quote, setQuote] = useState<{
    roomTypeName: string;
    roomCount: number;
    nights: number;
    roomSubtotal: number;
    membershipDiscount: number;
    campaignDiscount: number;
    appliedPromoCode: string | null;
    discountMode: string;
    taxAmount: number;
    totalAmount: number;
    currency: string;
  } | null>(null);
  const [bookingMsg, setBookingMsg] = useState('');
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    api
      .get(`/properties/${idOrSlug}`)
      .then((r) => setProperty(r.data.data))
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  }, [idOrSlug]);

  useEffect(() => {
    if (!user) {
      setMaxRoomsAllowed(null);
      return;
    }
    api
      .get('/membership/me')
      .then((r) => {
        const limit = r.data.data?.purchase?.snapshot?.maxRoomsPerBooking;
        setMaxRoomsAllowed(limit ? Number(limit) : null);
      })
      .catch(() => setMaxRoomsAllowed(null));
  }, [user]);

  const getSel = (rt: RoomType) => {
    const existing = roomSelections[rt.id];
    const roomCount = existing?.roomCount ?? roomsNeeded;
    const maxGuests = rt.maxOccupancy * roomCount;
    const adults = Math.min(existing?.adults ?? Math.min(2 * roomCount, maxGuests), maxGuests);
    const children = Math.min(existing?.children ?? 0, Math.max(0, maxGuests - adults));
    return { roomCount, adults, children };
  };

  const updateSel = (rt: RoomType, patch: Partial<{ roomCount: number; adults: number; children: number }>) => {
    const cur = getSel(rt);
    const nextCount = Math.max(1, patch.roomCount ?? cur.roomCount);
    const maxGuests = rt.maxOccupancy * nextCount;
    const nextAdults = Math.max(1, Math.min(patch.adults ?? (patch.roomCount ? Math.max(cur.adults, Math.min(2 * nextCount, maxGuests)) : cur.adults), maxGuests));
    const nextChildren = Math.max(0, Math.min(patch.children ?? cur.children, Math.max(0, maxGuests - nextAdults)));
    setRoomSelections((prev) => ({
      ...prev,
      [rt.id]: { roomCount: nextCount, adults: nextAdults, children: nextChildren },
    }));
    setQuote(null);
  };

  useEffect(() => {
    if (!property || !checkIn || !checkOut || checkOut <= checkIn) {
      setAvailability(null);
      return;
    }
    api
      .get(`/properties/${property.id}/availability?checkIn=${checkIn}&checkOut=${checkOut}`)
      .then((r) => setAvailability(r.data.data.roomTypes))
      .catch(() => {});
  }, [property, checkIn, checkOut]);

  const previewPrice = async (rt: RoomType) => {
    if (!user) return navigate('/login');
    if (!checkIn || !checkOut) {
      setError('Please select check-in and check-out dates first.');
      return;
    }
    const sel = getSel(rt);
    setError('');
    try {
      const res = await api.post('/bookings/quote-preview', {
        propertyId: property!.id,
        checkInDate: checkIn,
        checkOutDate: checkOut,
        items: [{ roomTypeId: rt.id, roomCount: sel.roomCount }],
        ...(promoCode.trim() ? { promoCode: promoCode.trim().toUpperCase() } : {}),
      });
      setQuote({ roomTypeName: rt.name, roomCount: sel.roomCount, ...res.data.data });
    } catch (e) {
      setQuote(null);
      setError(extractErrorMessage(e));
    }
  };

  const handleBookNow = (rt: RoomType) => {
    if (!user) return navigate('/login');
    if (!checkIn || !checkOut) {
      setError('Please select check-in and check-out dates first.');
      return;
    }
    const sel = getSel(rt);
    if (maxRoomsAllowed !== null && sel.roomCount > maxRoomsAllowed) {
      setError(`Your membership plan allows up to ${maxRoomsAllowed} room(s) per instant booking. Submit a Special Request for ${sel.roomCount} rooms.`);
      return;
    }
    setError('');
    setBookingMsg('');
    const nightsCount = Math.round(
      (new Date(`${checkOut}T00:00:00Z`).getTime() - new Date(`${checkIn}T00:00:00Z`).getTime()) / 86400000,
    );
    const bookingType = sel.roomCount > 1 ? 'MULTIPLE_ROOM' : rt.category === 'VILLA' ? 'VILLA' : 'NORMAL_ROOM';
    setConfirmReq({
      title: `Confirm ${sel.roomCount} Room${sel.roomCount === 1 ? '' : 's'} × ${nightsCount} Night${nightsCount === 1 ? '' : 's'}: ${rt.name}`,
      description: `Reserve ${sel.roomCount} room${sel.roomCount === 1 ? '' : 's'} (${sel.adults} adult${sel.adults === 1 ? '' : 's'}${sel.children ? `, ${sel.children} child${sel.children === 1 ? '' : 'ren'}` : ''}) at ${property!.name} for ${nightsCount} continuous night${nightsCount === 1 ? '' : 's'} (Check-in ${checkIn} → Check-out ${checkOut})${promoCode.trim() ? ` with promo code ${promoCode.trim().toUpperCase()}` : ''}? All rooms lock together in one booking.`,
      confirmLabel: `Confirm & Reserve ${sel.roomCount} Room${sel.roomCount === 1 ? '' : 's'}`,
      onConfirm: async () => {
        const res = await api.post('/bookings', {
          propertyId: property!.id,
          checkInDate: checkIn,
          checkOutDate: checkOut,
          bookingType,
          items: [{ roomTypeId: rt.id, roomCount: sel.roomCount, adults: sel.adults, children: sel.children }],
          ...(promoCode.trim() ? { promoCode: promoCode.trim().toUpperCase() } : {}),
          acceptPolicy: true,
        });
        const booking = res.data.data;
        setBookingMsg(`Temporary inventory hold created (${booking.bookingCode}) for ${sel.roomCount} room(s) × ${nightsCount} night(s). Complete verified payment from your bookings dashboard before expiry.`);
        setTimeout(() => navigate('/dashboard/bookings'), 900);
      },
    });
  };

  if (loading) return <LoadingState />;
  if (!property) return <div className="mx-auto max-w-4xl px-4 py-12"><ErrorBanner message={error || 'Property not found'} /></div>;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">
            {property.ownershipType === 'BRINDHAVAN_OWNED' ? 'Brindhavan-Owned Retreat' : 'Verified Partner Property'}
          </span>
          <h1 className="mt-1 font-serif text-4xl font-semibold text-forest">{property.name}</h1>
          <p className="mt-2 flex items-center gap-4 text-sm text-stone-600">
            <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" /> {property.addressLine1}, {property.city}, {property.state}</span>
            <span className="inline-flex items-center gap-1"><Users className="h-4 w-4" /> Up to {property.maxGuests} guests</span>
          </p>
        </div>
        {!user && (
          <Link to="/memberships" className="btn-brass gap-2">
            <ShieldCheck className="h-4 w-4" /> Membership Required to Book
          </Link>
        )}
      </div>

      {/* Gallery */}
      <div className="grid gap-3 md:grid-cols-3">
        {property.images.map((img, i) => (
          <img
            key={img.id}
            src={img.url}
            alt={img.caption || property.name}
            className={`w-full rounded-xl object-cover ${i === 0 ? 'h-56 sm:h-80 md:col-span-2' : 'h-48 sm:h-80'}`}
          />
        ))}
      </div>

      {error && <div className="mt-6"><ErrorBanner message={error} /></div>}
      {bookingMsg && <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{bookingMsg}</div>}

      <div className="mt-10 grid gap-10 lg:grid-cols-3">
        <div className="space-y-8 lg:col-span-2">
          <section>
            <h2 className="font-serif text-2xl font-medium text-forest">About this Sanctuary</h2>
            <p className="mt-3 leading-relaxed text-stone-700">{property.description}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {property.amenities.map(({ amenity }) => (
                <span key={amenity.id} className="rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-medium text-stone-700">
                  {amenity.name}
                </span>
              ))}
            </div>
          </section>

          <section>
            <h2 className="font-serif text-2xl font-medium text-forest">Room Types &amp; Instant Booking</h2>
            <div className="mt-4 space-y-4">
              {property.roomTypes.map((rt) => {
                const avail = availability?.find((a) => a.roomTypeId === rt.id);
                const sel = getSel(rt);
                const maxUnits = avail !== undefined ? avail.availableUnits : rt._count?.rooms ?? 10;
                const exceedsAvail = avail !== undefined && sel.roomCount > avail.availableUnits;
                const exceedsPlan = maxRoomsAllowed !== null && sel.roomCount > maxRoomsAllowed;
                return (
                  <div key={rt.id} className="card-surface space-y-4 p-5">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                      <div className="flex items-start gap-4">
                        {rt.images?.[0]?.url && (
                          <img src={rt.images[0].url} alt={rt.name} className="h-24 w-32 shrink-0 rounded-lg object-cover" />
                        )}
                        <div>
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-brass-dark">{rt.category}{rt.sizeSqFt ? ` · ${rt.sizeSqFt} sq.ft` : ''}</span>
                          <h3 className="font-serif text-xl font-medium text-forest">{rt.name}</h3>
                          <p className="mt-1 text-sm text-stone-600">{rt.description}</p>
                          <p className="mt-2 text-xs text-stone-500">
                            {rt.bedConfiguration} · Up to {rt.maxOccupancy} guests / room
                            {avail !== undefined && ` · ${avail.availableUnits} available`}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-left sm:text-right">
                        <p className="font-serif text-2xl font-semibold text-forest">{formatMoney(rt.basePrice, rt.currency)}</p>
                        <p className="text-xs text-stone-500">per room / night (excl. tax &amp; discount)</p>
                      </div>
                    </div>

                    {/* Multi-room & Guest controls */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-linen/60 px-4 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-stone-700">Rooms</span>
                          <button
                            type="button"
                            disabled={sel.roomCount <= 1}
                            onClick={() => updateSel(rt, { roomCount: sel.roomCount - 1 })}
                            className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="w-5 text-center font-semibold text-forest">{sel.roomCount}</span>
                          <button
                            type="button"
                            disabled={avail !== undefined && sel.roomCount >= Math.max(1, maxUnits)}
                            onClick={() => updateSel(rt, { roomCount: sel.roomCount + 1 })}
                            className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-medium text-stone-700">Adults</span>
                          <button
                            type="button"
                            disabled={sel.adults <= 1}
                            onClick={() => updateSel(rt, { adults: sel.adults - 1 })}
                            className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="w-5 text-center font-semibold text-forest">{sel.adults}</span>
                          <button
                            type="button"
                            disabled={sel.adults + sel.children >= rt.maxOccupancy * sel.roomCount}
                            onClick={() => updateSel(rt, { adults: sel.adults + 1 })}
                            className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="font-medium text-stone-700">Children</span>
                          <button
                            type="button"
                            disabled={sel.children <= 0}
                            onClick={() => updateSel(rt, { children: sel.children - 1 })}
                            className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="w-5 text-center font-semibold text-forest">{sel.children}</span>
                          <button
                            type="button"
                            disabled={sel.adults + sel.children >= rt.maxOccupancy * sel.roomCount}
                            onClick={() => updateSel(rt, { children: sel.children + 1 })}
                            className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {user && (
                          <button
                            type="button"
                            onClick={() => previewPrice(rt)}
                            disabled={exceedsAvail}
                            className="btn-outline py-1.5 text-xs disabled:opacity-40"
                          >
                            Preview Price
                          </button>
                        )}
                        <button
                          onClick={() => handleBookNow(rt)}
                          className="btn-primary py-1.5 text-xs"
                          disabled={avail !== undefined && (avail.availableUnits === 0 || exceedsAvail)}
                        >
                          {avail?.availableUnits === 0
                            ? 'Sold Out'
                            : exceedsAvail
                              ? `Only ${avail.availableUnits} Free`
                              : user
                                ? `Book ${sel.roomCount} Room${sel.roomCount === 1 ? '' : 's'}`
                                : 'Sign In to Book'}
                        </button>
                      </div>
                    </div>

                    {exceedsPlan && (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        Your membership plan allows up to <strong>{maxRoomsAllowed}</strong> room(s) per instant booking.{' '}
                        <Link to="/dashboard/special-requests" className="font-semibold underline">Submit a Special Request</Link> or{' '}
                        <Link to="/memberships" className="font-semibold underline">Upgrade Plan</Link>.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {property.reviews.length > 0 && (
            <section>
              <h2 className="font-serif text-2xl font-medium text-forest">Verified Member Reviews</h2>
              <div className="mt-4 space-y-3">
                {property.reviews.map((rev) => (
                  <div key={rev.id} className="card-surface p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-forest">{rev.user.fullName}</span>
                      <span className="text-xs font-semibold text-brass-dark">{'★'.repeat(rev.rating)} · Verified Stay</span>
                    </div>
                    <p className="mt-1.5 text-sm text-stone-600">{rev.comment}</p>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* BookMyShow-style Monthly Slot Calendar Sidebar */}
        <aside className="space-y-6">
          <div className="card-surface p-5">
            <AvailabilityMonthCalendar
              propertyId={property.id}
              roomTypes={property.roomTypes.map((rt) => ({ id: rt.id, name: rt.name }))}
              selectedRoomTypeId={selectedRoomTypeId}
              onSelectRoomType={(rtId) => setSelectedRoomTypeId(rtId)}
              checkIn={checkIn}
              checkOut={checkOut}
              onChangeRange={(ci, co) => {
                setCheckIn(ci);
                setCheckOut(co);
                setQuote(null);
              }}
              checkInTime={property.checkInTime}
              checkOutTime={property.checkOutTime}
              minRoomsNeeded={roomsNeeded}
              onChangeRoomsNeeded={(count) => {
                setRoomsNeeded(count);
                setRoomSelections({});
                setQuote(null);
              }}
            />
            <div className="mt-4">
              <label className="mb-1 block text-xs font-medium text-stone-600">Promo / Seasonal Code (optional)</label>
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                placeholder="e.g. FESTIVE10"
                className="input-field font-mono text-xs uppercase"
              />
            </div>
            {quote && (
              <div className="mt-4 space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-stone-700">
                <p className="font-semibold text-forest">
                  {quote.roomTypeName} · {quote.roomCount} room{quote.roomCount === 1 ? '' : 's'} × {quote.nights} night{quote.nights === 1 ? '' : 's'}
                </p>
                <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(quote.roomSubtotal, quote.currency)}</span></div>
                {quote.membershipDiscount > 0 && (
                  <div className="flex justify-between text-emerald-800"><span>Member Discount</span><span>-{formatMoney(quote.membershipDiscount, quote.currency)}</span></div>
                )}
                {quote.campaignDiscount > 0 && (
                  <div className="flex justify-between text-emerald-800"><span>Promo {quote.appliedPromoCode}</span><span>-{formatMoney(quote.campaignDiscount, quote.currency)}</span></div>
                )}
                <div className="flex justify-between"><span>Tax</span><span>{formatMoney(quote.taxAmount, quote.currency)}</span></div>
                <div className="flex justify-between border-t border-emerald-200 pt-1.5 font-semibold text-forest">
                  <span>Total Payable</span><span>{formatMoney(quote.totalAmount, quote.currency)}</span>
                </div>
              </div>
            )}
            <div className="mt-5 rounded-lg bg-linen p-3.5 text-xs text-stone-600">
              An active individual membership is required before placing a hold or completing any booking.
            </div>
          </div>

          {property.policies.length > 0 && (
            <div className="card-surface p-5">
              <h4 className="font-serif text-lg font-medium text-forest">Cancellation Policies</h4>
              <ul className="mt-3 space-y-2 text-xs text-stone-600">
                {property.policies.map((p) => (
                  <li key={p.policyVersion.id}>
                    <span className="font-semibold text-stone-800">{p.policyVersion.title}:</span> {p.policyVersion.summary}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
      <ConfirmActionModal request={confirmReq} onClose={() => setConfirmReq(null)} />
    </div>
  );
}
