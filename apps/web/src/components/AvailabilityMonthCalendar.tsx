import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { api, extractErrorMessage } from '../services/api';
import { ErrorBanner } from './ui';

interface DaySlot {
  date: string;
  day: number;
  totalUnits: number;
  bookedUnits: number;
  availableUnits: number;
  status: 'PAST' | 'FULL' | 'LIMITED' | 'AVAILABLE';
}

interface RoomTypeLite {
  id: string;
  name: string;
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatShortDay(iso: string): string {
  return new Date(`${iso}T00:00:00.000Z`).toLocaleString('en-US', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

function expandNightIsoList(ci: string, co: string): string[] {
  const out: string[] = [];
  if (!ci || !co || co <= ci) return out;
  let cur = ci;
  while (cur < co && out.length < 365) {
    out.push(cur);
    cur = addDaysIso(cur, 1);
  }
  return out;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const QUICK_NIGHTS = [1, 2, 3, 5, 7];

export function AvailabilityMonthCalendar({
  propertyId,
  roomTypes,
  selectedRoomTypeId,
  onSelectRoomType,
  checkIn,
  checkOut,
  onChangeRange,
  checkInTime,
  checkOutTime,
  minRoomsNeeded = 1,
  onChangeRoomsNeeded,
}: {
  propertyId: string;
  roomTypes: RoomTypeLite[];
  selectedRoomTypeId: string;
  onSelectRoomType: (roomTypeId: string) => void;
  checkIn: string;
  checkOut: string;
  onChangeRange: (ci: string, co: string) => void;
  checkInTime: string;
  checkOutTime: string;
  minRoomsNeeded?: number;
  onChangeRoomsNeeded?: (count: number) => void;
}) {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [days, setDays] = useState<DaySlot[]>([]);
  const [daysCache, setDaysCache] = useState<Record<string, DaySlot>>({});
  const [firstDow, setFirstDow] = useState(0);
  const [totalUnits, setTotalUnits] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');

  const loadMonth = (m: string, rtId: string) => {
    setLoading(true);
    setError('');
    const qs = new URLSearchParams({ month: m });
    if (rtId) qs.set('roomTypeId', rtId);
    api
      .get(`/properties/${propertyId}/availability-calendar?${qs.toString()}`)
      .then((r) => {
        const list = (r.data.data.days ?? []) as DaySlot[];
        setDays(list);
        setDaysCache((prev) => {
          const next = { ...prev };
          for (const d of list) next[d.date] = d;
          return next;
        });
        setFirstDow(Number(r.data.data.firstDayOfWeek ?? 0));
        setTotalUnits(Number(r.data.data.totalUnits ?? 0));
      })
      .catch((e) => setError(extractErrorMessage(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    setDaysCache({});
  }, [propertyId, selectedRoomTypeId]);

  useEffect(() => {
    loadMonth(month, selectedRoomTypeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, month, selectedRoomTypeId]);

  const isInsufficient = (slot: DaySlot | undefined): boolean => {
    if (!slot) return false;
    return slot.status === 'FULL' || slot.availableUnits < minRoomsNeeded;
  };

  const hasBookedNightInRange = (startIso: string, endExclusiveIso: string): boolean => {
    const list = expandNightIsoList(startIso, endExclusiveIso);
    return list.some((iso) => isInsufficient(daysCache[iso]));
  };

  /**
   * BookMyShow-style inclusive night selection!
   * Example for 3 continuous days (29, 30, 31):
   *   - Tap 29 -> selects night 29 (checkIn=29, checkOut=30)
   *   - Tap 30 -> selects 29, 30 (checkIn=29, checkOut=31)
   *   - Tap 31 -> selects 29, 30, 31 (checkIn=29, checkOut=Jan 1)
   *   - OR tap 29 then 31 directly -> selects 29, 30, 31 (checkIn=29, checkOut=Jan 1)!
   */
  const handleDayClick = (slot: DaySlot) => {
    if (slot.status === 'PAST' || isInsufficient(slot)) return;
    setHint('');

    // No active selection yet -> select this single night
    if (!checkIn || !checkOut) {
      onChangeRange(slot.date, addDaysIso(slot.date, 1));
      setHint('Tap any later green date (or use 2N / 3N buttons) to add continuous nights.');
      return;
    }

    const lastSelectedNight = addDaysIso(checkOut, -1);

    // Clicking the only selected night clears it
    if (slot.date === checkIn && slot.date === lastSelectedNight) {
      onChangeRange('', '');
      return;
    }

    // Clicking the last night trims 1 night off the end
    if (slot.date === lastSelectedNight) {
      onChangeRange(checkIn, slot.date);
      return;
    }

    // Clicking the first night trims 1 night off the start
    if (slot.date === checkIn) {
      onChangeRange(addDaysIso(checkIn, 1), checkOut);
      return;
    }

    // Extending forward (tap 29 -> 30 -> 31, OR jump 29 -> 31!) — inclusive of clicked night!
    if (slot.date > lastSelectedNight) {
      const nextCheckOut = addDaysIso(slot.date, 1);
      if (hasBookedNightInRange(checkIn, nextCheckOut)) {
        onChangeRange(slot.date, nextCheckOut);
        setHint('A booked night sits between your dates, so we started a new selection on this date.');
        return;
      }
      onChangeRange(checkIn, nextCheckOut);
      return;
    }

    // Extending backward (clicked earlier date than checkIn) — inclusive!
    if (slot.date < checkIn) {
      if (hasBookedNightInRange(slot.date, checkOut)) {
        onChangeRange(slot.date, addDaysIso(slot.date, 1));
        setHint('A booked night sits between your dates, so we started a new selection on this date.');
        return;
      }
      onChangeRange(slot.date, checkOut);
      return;
    }

    // Clicking inside an already-selected multi-night range trims end to this night (inclusive)
    onChangeRange(checkIn, addDaysIso(slot.date, 1));
  };

  const applyQuickNights = (count: number) => {
    setHint('');
    const startIso = checkIn || days.find((d) => d.status !== 'PAST' && !isInsufficient(d))?.date;
    if (!startIso) {
      setHint(`No dates with ${minRoomsNeeded} open room(s) found in this month.`);
      return;
    }
    const endIso = addDaysIso(startIso, count);
    if (hasBookedNightInRange(startIso, endIso)) {
      setHint(`Cannot select ${count} continuous nights for ${minRoomsNeeded} room(s) from ${formatShortDay(startIso)}.`);
      return;
    }
    onChangeRange(startIso, endIso);
  };

  const currentMonthIso = new Date().toISOString().slice(0, 7);
  const canGoPrev = month > currentMonthIso;
  const selectedNights = expandNightIsoList(checkIn, checkOut);
  const nights = selectedNights.length;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="flex items-center gap-2 font-serif text-xl font-medium text-forest">
          <CalendarDays className="h-5 w-5 text-brass-dark" /> Live Availability Calendar
        </h3>
        <p className="mt-0.5 text-xs text-stone-500">
          Check-in {checkInTime} · Check-out {checkOutTime} · {totalUnits} active room{totalUnits === 1 ? '' : 's'}
        </p>
      </div>

      {/* Room type filter pills */}
      {roomTypes.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onSelectRoomType('')}
            className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
              selectedRoomTypeId === ''
                ? 'bg-forest text-white'
                : 'border border-stone-300 bg-white text-stone-700 hover:bg-linen'
            }`}
          >
            All Rooms
          </button>
          {roomTypes.map((rt) => (
            <button
              key={rt.id}
              type="button"
              onClick={() => onSelectRoomType(rt.id)}
              className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                selectedRoomTypeId === rt.id
                  ? 'bg-forest text-white'
                  : 'border border-stone-300 bg-white text-stone-700 hover:bg-linen'
              }`}
            >
              {rt.name}
            </button>
          ))}
        </div>
      )}

      {/* Rooms needed filter (when provided by booking page) */}
      {onChangeRoomsNeeded && (
        <div className="flex items-center justify-between rounded-lg border border-stone-200 bg-linen/70 px-3 py-2 text-xs">
          <span className="font-medium text-stone-700">Rooms needed</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={minRoomsNeeded <= 1}
              onClick={() => onChangeRoomsNeeded(Math.max(1, minRoomsNeeded - 1))}
              className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest hover:bg-stone-50 disabled:opacity-40"
              aria-label="Decrease rooms needed"
            >
              −
            </button>
            <span className="w-5 text-center font-semibold text-forest">{minRoomsNeeded}</span>
            <button
              type="button"
              disabled={minRoomsNeeded >= Math.max(1, totalUnits)}
              onClick={() => onChangeRoomsNeeded(minRoomsNeeded + 1)}
              className="flex h-6 w-6 items-center justify-center rounded border border-stone-300 bg-white font-bold text-forest hover:bg-stone-50 disabled:opacity-40"
              aria-label="Increase rooms needed"
            >
              +
            </button>
          </div>
        </div>
      )}

      {/* Quick continuous stay selector */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] font-medium text-stone-500">Quick Stay:</span>
        {QUICK_NIGHTS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => applyQuickNights(n)}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              nights === n
                ? 'bg-brass text-forest shadow-sm'
                : 'border border-stone-300 bg-white text-stone-700 hover:bg-linen'
            }`}
          >
            {n}N
          </button>
        ))}
      </div>

      {/* Month header */}
      <div className="flex items-center justify-between rounded-lg bg-linen px-3 py-2">
        <button
          type="button"
          disabled={!canGoPrev}
          onClick={() => setMonth(shiftMonth(month, -1))}
          className="rounded p-1 text-forest hover:bg-white disabled:opacity-30"
          aria-label="Previous month"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="font-serif text-base font-semibold text-forest">{formatMonthLabel(month)}</span>
        <button
          type="button"
          onClick={() => setMonth(shiftMonth(month, 1))}
          className="rounded p-1 text-forest hover:bg-white"
          aria-label="Next month"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* BookMyShow-style color legend */}
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-stone-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-emerald-400 bg-emerald-100" /> All Free
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-amber-400 bg-amber-100" /> Partially Booked
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded border border-rose-300 bg-rose-100" /> Full
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-3 w-3 rounded bg-forest" /> Selected Night
        </span>
      </div>

      {error && <ErrorBanner message={error} />}

      {/* Weekday headers + Slot grid */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((wd) => (
          <div key={wd} className="pb-1 text-[10px] font-semibold uppercase text-stone-500">
            {wd}
          </div>
        ))}

        {loading
          ? Array.from({ length: 28 }).map((_, i) => (
              <div key={i} className="h-12 animate-pulse rounded-lg bg-stone-100" />
            ))
          : (
            <>
              {Array.from({ length: firstDow }).map((_, idx) => (
                <div key={`pad-${idx}`} />
              ))}
              {days.map((slot) => {
                const isSelectedNight = Boolean(checkIn && checkOut && slot.date >= checkIn && slot.date < checkOut);
                const notEnough = slot.status !== 'PAST' && isInsufficient(slot);

                let style = 'border-stone-200 bg-stone-100 text-stone-400 cursor-not-allowed';
                if (isSelectedNight) {
                  style = 'border-forest bg-forest text-white shadow-sm ring-1 ring-brass cursor-pointer';
                } else if (notEnough) {
                  style = 'border-rose-300 bg-rose-100 text-rose-700 line-through cursor-not-allowed';
                } else if (slot.status === 'AVAILABLE') {
                  style = 'border-emerald-400 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 cursor-pointer';
                } else if (slot.status === 'LIMITED') {
                  style = 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 cursor-pointer';
                }

                const disabled = slot.status === 'PAST' || notEnough;

                return (
                  <button
                    key={slot.date}
                    type="button"
                    disabled={disabled && !isSelectedNight}
                    onClick={() => handleDayClick(slot)}
                    className={`flex h-11 min-w-0 flex-col items-center justify-center rounded-lg border px-0.5 text-xs transition sm:h-12 ${style}`}
                    title={
                      slot.status === 'PAST'
                        ? 'Past date'
                        : slot.status === 'FULL'
                          ? `${slot.date}: Fully booked (${slot.bookedUnits}/${slot.totalUnits} booked)`
                          : notEnough
                            ? `${slot.date}: Only ${slot.availableUnits} free (need ${minRoomsNeeded})`
                            : `${slot.date}: ${slot.availableUnits} available, ${slot.bookedUnits} booked (of ${slot.totalUnits} rooms)`
                    }
                  >
                    <span className="font-semibold leading-none">{slot.day}</span>
                    <span className={`mt-1 max-w-full truncate text-[8px] leading-none sm:text-[9px] ${isSelectedNight ? 'text-brass-light' : 'opacity-90'}`}>
                      {isSelectedNight
                        ? '✓ Book'
                        : slot.status === 'PAST'
                          ? '—'
                          : slot.status === 'FULL'
                            ? 'Full'
                            : notEnough
                              ? `${slot.availableUnits} only`
                              : slot.bookedUnits > 0
                                ? `${slot.availableUnits}/${slot.totalUnits} free`
                                : `${slot.availableUnits} free`}
                    </span>
                  </button>
                );
              })}
            </>
          )}
      </div>

      {/* Live selected range summary */}
      {nights > 0 ? (
        <div className="space-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
          <div className="flex items-center justify-between gap-2">
            <strong>
              {nights} Night{nights === 1 ? '' : 's'} Selected
            </strong>
            <button
              type="button"
              onClick={() => {
                onChangeRange('', '');
                setHint('');
              }}
              className="font-semibold text-forest hover:underline"
            >
              Clear
            </button>
          </div>
          <p className="text-[11px] text-emerald-800">
            Dates: {selectedNights.slice(0, 5).map(formatShortDay).join(', ')}
            {selectedNights.length > 5 ? ` +${selectedNights.length - 5} more` : ''}
          </p>
          <p className="font-mono text-[10px] text-stone-600">
            Check-in {checkIn} → Check-out {checkOut}
          </p>
        </div>
      ) : (
        <p className="text-center text-xs text-stone-500">
          Tap <strong>green</strong> date slots (e.g. <strong>29</strong> then <strong>31</strong>) to book continuous nights in one click.
        </p>
      )}
      {hint && <p className="text-[11px] text-amber-800">{hint}</p>}
    </div>
  );
}
