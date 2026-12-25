import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Check, Upload, Plus, Trash2, Building2, BedDouble, Image as ImageIcon } from 'lucide-react';
import type { RootState } from '../store';
import { api, extractErrorMessage, getStoredTokens } from '../services/api';
import { ErrorBanner, formatMoney } from '../components/ui';

interface RoomDraft {
  key: string;
  name: string;
  category: 'ROOM' | 'SUITE' | 'VILLA' | 'COTTAGE';
  description: string;
  sizeSqFt: string;
  bedConfiguration: string;
  maxAdults: number;
  maxChildren: number;
  basePrice: string;
  weekendPrice: string;
  extraBedSupported: boolean;
  extraBedPrice: string;
  roomNumbers: string;
  photoUrl: string;
  uploadingPhoto?: boolean;
}

const STEPS = [
  '1. Building & Front Photo',
  '2. Location & Timing',
  '3. Rooms (Size, Rate & Photo)',
  '4. Review & Save',
];

function createEmptyRoom(index: number): RoomDraft {
  return {
    key: `${Date.now()}_${index}`,
    name: index === 1 ? 'Standard Room' : index === 2 ? 'Deluxe Room' : `Room Type ${index}`,
    category: 'ROOM',
    description: '',
    sizeSqFt: index === 1 ? '280' : '420',
    bedConfiguration: index === 1 ? '1 Queen Bed' : '1 King Bed',
    maxAdults: 2,
    maxChildren: 1,
    basePrice: index === 1 ? '3500' : '5500',
    weekendPrice: index === 1 ? '4200' : '6500',
    extraBedSupported: false,
    extraBedPrice: '',
    roomNumbers: index === 1 ? '101, 102' : `20${index - 1}`,
    photoUrl: '',
  };
}

async function uploadImageFile(file: File): Promise<string> {
  const { accessToken } = getStoredTokens();
  const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';
  const res = await fetch(`${baseUrl}/uploads/local-image`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type,
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
    body: file,
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message || 'Image upload failed');
  }
  return json.data.url as string;
}

export function OwnerPropertyWizard({ mode = 'OWNER' }: { mode?: 'OWNER' | 'ADMIN' }) {
  const navigate = useNavigate();
  const user = useSelector((s: RootState) => s.auth.user);
  const isAdminMode = mode === 'ADMIN' || (user?.roles.includes('ADMIN') || user?.roles.includes('SUPER_ADMIN'));

  const [step, setStep] = useState(0);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);

  // Step 1: Front building photo + property identity
  const [coverUrl, setCoverUrl] = useState('');
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [form, setForm] = useState({
    name: '',
    categoryId: '',
    ownershipType: isAdminMode && mode === 'ADMIN' ? 'BRINDHAVAN_OWNED' : 'THIRD_PARTY',
    shortDescription: '',
    description: '',
    addressLine1: '',
    area: '',
    city: '',
    state: '',
    postalCode: '',
    checkInTime: '14:00',
    checkOutTime: '11:00',
    maxGuests: 10,
    houseRules: '',
    supportsEvents: false,
    supportsEntireProperty: false,
  });

  // Step 3: Multiple rooms — each with its own size, rate, bed config, photo, and physical door numbers!
  const [rooms, setRooms] = useState<RoomDraft[]>([createEmptyRoom(1)]);

  useEffect(() => {
    api
      .get('/properties/meta/catalog')
      .then((r) => {
        const cats = r.data.data?.categories ?? [];
        setCategories(cats);
        if (cats[0]) setForm((f) => ({ ...f, categoryId: cats[0].id }));
      })
      .catch(() => {});
  }, []);

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingCover(true);
    try {
      const url = await uploadImageFile(file);
      setCoverUrl(url);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setUploadingGallery(true);
    try {
      const url = await uploadImageFile(file);
      setGalleryUrls((prev) => [...prev, url]);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setUploadingGallery(false);
      e.target.value = '';
    }
  };

  const updateRoom = (key: string, patch: Partial<RoomDraft>) => {
    setRooms((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const handleRoomPhotoUpload = async (key: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    updateRoom(key, { uploadingPhoto: true });
    try {
      const url = await uploadImageFile(file);
      updateRoom(key, { photoUrl: url, uploadingPhoto: false });
    } catch (err) {
      setError(extractErrorMessage(err));
      updateRoom(key, { uploadingPhoto: false });
    } finally {
      e.target.value = '';
    }
  };

  const validateStep = (targetStep: number): boolean => {
    setError('');
    if (targetStep >= 1) {
      if (!form.name.trim() || form.name.trim().length < 3) {
        setError('Please enter a property name (at least 3 characters).');
        return false;
      }
      if (!form.description.trim() || form.description.trim().length < 20) {
        setError('Please enter a property description (at least 20 characters).');
        return false;
      }
      if (!coverUrl.trim()) {
        setError('Please upload or paste a Front Building Photo before continuing.');
        return false;
      }
    }
    if (targetStep >= 2) {
      if (!form.addressLine1.trim() || !form.city.trim() || !form.state.trim()) {
        setError('Please complete the address, city, and state.');
        return false;
      }
    }
    if (targetStep >= 3) {
      if (rooms.length === 0) {
        setError('Attach at least one room to this property.');
        return false;
      }
      for (const rm of rooms) {
        if (!rm.name.trim()) {
          setError('Every room must have a name.');
          return false;
        }
        if (!rm.sizeSqFt || Number(rm.sizeSqFt) <= 0) {
          setError(`Please enter the room size (sq.ft) for "${rm.name}".`);
          return false;
        }
        if (!rm.basePrice || Number(rm.basePrice) <= 0) {
          setError(`Please enter a valid nightly rate for "${rm.name}".`);
          return false;
        }
        if (!rm.roomNumbers.split(',').map((s) => s.trim()).filter(Boolean).length) {
          setError(`Please enter at least one physical room number (e.g., 101) for "${rm.name}".`);
          return false;
        }
      }
    }
    return true;
  };

  const saveProperty = async (publishOrSubmit: boolean) => {
    if (!validateStep(3)) return;
    setError('');
    setBusy(true);
    try {
      // 1. Create Property
      const res = await api.post('/properties', {
        name: form.name.trim(),
        categoryId: form.categoryId,
        ownershipType: mode === 'ADMIN' ? 'BRINDHAVAN_OWNED' : 'THIRD_PARTY',
        shortDescription: form.shortDescription.trim() || undefined,
        description: form.description.trim(),
        addressLine1: form.addressLine1.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        postalCode: form.postalCode.trim() || undefined,
        checkInTime: form.checkInTime,
        checkOutTime: form.checkOutTime,
        maxGuests: Number(form.maxGuests),
        houseRules: form.houseRules.trim() || undefined,
        supportsEvents: form.supportsEvents,
        supportsEntireProperty: form.supportsEntireProperty,
      });
      const propertyId = res.data.data.id as string;

      // 2. Attach Front Building Photo (Cover image)
      if (coverUrl.trim()) {
        await api.post(`/properties/${propertyId}/images`, {
          url: coverUrl.trim(),
          caption: 'Front Building View',
          isCover: true,
        });
      }
      // 3. Attach optional building gallery photos
      for (const gUrl of galleryUrls) {
        await api.post(`/properties/${propertyId}/images`, {
          url: gUrl,
          caption: 'Building Gallery',
          isCover: false,
        });
      }

      // 4. Attach each Room Type (different size, rate, occupancy, photo, and physical doors!)
      for (const rm of rooms) {
        const rtRes = await api.post(`/properties/${propertyId}/room-types`, {
          name: rm.name.trim(),
          category: rm.category,
          description: rm.description.trim() || `${rm.name.trim()} (${rm.sizeSqFt} sq.ft) with ${rm.bedConfiguration}.`,
          bedConfiguration: rm.bedConfiguration.trim() || '1 King Bed',
          maxAdults: Number(rm.maxAdults),
          maxChildren: Number(rm.maxChildren),
          maxOccupancy: Number(rm.maxAdults) + Number(rm.maxChildren),
          sizeSqFt: Number(rm.sizeSqFt),
          basePrice: Number(rm.basePrice),
          weekendPrice: rm.weekendPrice ? Number(rm.weekendPrice) : undefined,
          extraBedSupported: rm.extraBedSupported,
          extraBedPrice: rm.extraBedSupported && rm.extraBedPrice ? Number(rm.extraBedPrice) : undefined,
        });
        const roomTypeId = rtRes.data.data.id as string;

        if (rm.photoUrl.trim()) {
          await api.post(`/properties/${propertyId}/room-types/${roomTypeId}/images`, {
            url: rm.photoUrl.trim(),
            caption: rm.name.trim(),
          });
        }

        const unitNums = rm.roomNumbers.split(',').map((s) => s.trim()).filter(Boolean);
        for (const roomNumber of unitNums) {
          await api.post(`/properties/${propertyId}/rooms`, { roomTypeId, roomNumber });
        }
      }

      // 5. Submit for approval (Owner) OR Publish immediately (Admin)
      if (publishOrSubmit) {
        if (mode === 'ADMIN') {
          await api.post(`/admin/properties/${propertyId}/approve`, { status: 'PUBLISHED' });
        } else {
          await api.post(`/properties/${propertyId}/submit-approval`);
        }
      }

      navigate(mode === 'ADMIN' ? '/admin/properties' : '/owner');
    } catch (e) {
      setError(extractErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brass-dark">
          {mode === 'ADMIN' ? 'Brindhavan-Owned Property' : 'Third-Party Property Onboarding'}
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-forest">
          Add Property — Front Photo &amp; Multiple Rooms
        </h1>
        <p className="mt-1 text-sm text-stone-600">
          Step 1: Upload the front building photo. Step 3: Attach as many rooms as you have — each with its own size (sq.ft), nightly rate, photo, and room numbers.
        </p>
      </div>

      {/* Stepper */}
      <div className="flex flex-wrap gap-2">
        {STEPS.map((label, idx) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              if (idx <= step || validateStep(idx)) setStep(idx);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
              idx === step
                ? 'bg-forest text-white'
                : idx < step
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'border border-stone-200 bg-white text-stone-500'
            }`}
          >
            {idx < step && <Check className="h-3 w-3" />}
            {label}
          </button>
        ))}
      </div>

      {error && <ErrorBanner message={error} />}

      <div className="card-surface p-6">
        {/* STEP 1: Front Building Photo & Basic Property Details */}
        {step === 0 && (
          <div className="space-y-6">
            <div className="rounded-xl border-2 border-dashed border-forest/25 bg-linen/60 p-5">
              <div className="flex flex-wrap items-center gap-5">
                <div className="flex h-36 w-52 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-200 bg-white">
                  {coverUrl ? (
                    <img src={coverUrl} alt="Front building preview" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-stone-400">
                      <Building2 className="h-8 w-8" />
                      <span className="text-[11px]">Front Building Photo</span>
                    </div>
                  )}
                </div>
                <div className="flex-1 space-y-2.5">
                  <h3 className="font-serif text-lg font-medium text-forest">Front Building / Exterior Photo *</h3>
                  <p className="text-xs text-stone-600">Upload a clear front view of your building/resort (JPEG, PNG, WebP — max 5 MB), or paste an image URL.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="btn-primary cursor-pointer gap-2 py-2 text-xs">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingCover ? 'Uploading...' : coverUrl ? 'Change Front Photo' : 'Upload Photo'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleCoverUpload} />
                    </label>
                    <input
                      value={coverUrl}
                      onChange={(e) => setCoverUrl(e.target.value)}
                      placeholder="...or paste https:// image URL"
                      className="input-field max-w-xs py-2 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Optional additional building gallery photos */}
              <div className="mt-4 border-t border-stone-200 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-stone-600">Extra Exterior / Lobby / Pool Photos (optional)</span>
                  <label className="btn-outline cursor-pointer gap-1.5 py-1 text-xs">
                    <Plus className="h-3 w-3" /> {uploadingGallery ? 'Uploading...' : 'Add Gallery Photo'}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleGalleryUpload} />
                  </label>
                </div>
                {galleryUrls.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {galleryUrls.map((u, i) => (
                      <div key={u + i} className="relative h-16 w-24 overflow-hidden rounded border border-stone-200">
                        <img src={u} alt="Gallery" className="h-full w-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setGalleryUrls((prev) => prev.filter((_, idx) => idx !== i))}
                          className="absolute right-0.5 top-0.5 rounded bg-black/60 p-0.5 text-white"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Property Name *</label>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g., Brindhavan Sea View Residency" className="input-field" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-stone-700">Category *</label>
                <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className="input-field">
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">Short Tagline</label>
                <input value={form.shortDescription} onChange={(e) => setForm({ ...form, shortDescription: e.target.value })} placeholder="Short one-line highlight for search cards" className="input-field" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-stone-700">Full Description (min 20 chars) *</label>
                <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Describe your building, surroundings, dining, and stay experience..." className="input-field" />
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Location & Timing */}
        {step === 1 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-700">Complete Street Address *</label>
              <input value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">City *</label>
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">State *</label>
              <input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Pincode</label>
              <input value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Total Property Max Guests</label>
              <input type="number" min={1} value={form.maxGuests} onChange={(e) => setForm({ ...form, maxGuests: Number(e.target.value) })} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Check-in Time</label>
              <input type="time" value={form.checkInTime} onChange={(e) => setForm({ ...form, checkInTime: e.target.value })} className="input-field" />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-stone-700">Check-out Time</label>
              <input type="time" value={form.checkOutTime} onChange={(e) => setForm({ ...form, checkOutTime: e.target.value })} className="input-field" />
            </div>
            <div className="flex flex-wrap items-center gap-6 pt-2 text-sm text-stone-700 sm:col-span-2">
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.supportsEvents} onChange={(e) => setForm({ ...form, supportsEvents: e.target.checked })} /> Supports Events &amp; Functions</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={form.supportsEntireProperty} onChange={(e) => setForm({ ...form, supportsEntireProperty: e.target.checked })} /> Allows Entire-Property Booking</label>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-stone-700">House Rules (optional)</label>
              <textarea rows={2} value={form.houseRules} onChange={(e) => setForm({ ...form, houseRules: e.target.value })} className="input-field" />
            </div>
          </div>
        )}

        {/* STEP 3: Multiple Rooms — Each With Different Size, Rate, Photo & Physical Room Numbers! */}
        {step === 2 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 font-serif text-xl font-medium text-forest">
                  <BedDouble className="h-5 w-5 text-brass-dark" /> Attached Rooms ({rooms.length})
                </h3>
                <p className="text-xs text-stone-600">
                  Add a separate card for each room size or rate (e.g., Standard 280 sq.ft ₹3,500, Deluxe 420 sq.ft ₹5,500, Family Suite 700 sq.ft ₹9,000).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRooms((prev) => [...prev, createEmptyRoom(prev.length + 1)])}
                className="btn-brass gap-1.5 py-2 text-xs"
              >
                <Plus className="h-4 w-4" /> Add Another Room
              </button>
            </div>

            {rooms.map((rm, idx) => (
              <div key={rm.key} className="rounded-xl border border-stone-200 bg-linen/40 p-5">
                <div className="mb-4 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-forest">
                    Room #{idx + 1}: {rm.name || 'Untitled Room'}
                  </span>
                  {rooms.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setRooms((prev) => prev.filter((x) => x.key !== rm.key))}
                      className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove Room
                    </button>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-4">
                  {/* Room photo thumbnail & uploader */}
                  <div className="space-y-2 sm:col-span-1">
                    <div className="flex h-28 w-full items-center justify-center overflow-hidden rounded-lg border border-stone-200 bg-white">
                      {rm.photoUrl ? (
                        <img src={rm.photoUrl} alt={rm.name} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex flex-col items-center text-stone-400">
                          <ImageIcon className="h-6 w-6" />
                          <span className="text-[10px]">Room Photo</span>
                        </div>
                      )}
                    </div>
                    <label className="btn-outline w-full cursor-pointer gap-1 py-1.5 text-[11px]">
                      <Upload className="h-3 w-3" /> {rm.uploadingPhoto ? 'Uploading...' : 'Upload Room Photo'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => handleRoomPhotoUpload(rm.key, e)} />
                    </label>
                    <input
                      value={rm.photoUrl}
                      onChange={(e) => updateRoom(rm.key, { photoUrl: e.target.value })}
                      placeholder="or image URL"
                      className="input-field py-1.5 text-[11px]"
                    />
                  </div>

                  {/* Room specs: name, category, size sq.ft, rate, weekend rate, occupancy, doors */}
                  <div className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Room Name *</label>
                      <input value={rm.name} onChange={(e) => updateRoom(rm.key, { name: e.target.value })} placeholder="e.g., Balcony Deluxe Room" className="input-field py-2 text-xs" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Category</label>
                      <select value={rm.category} onChange={(e) => updateRoom(rm.key, { category: e.target.value as RoomDraft['category'] })} className="input-field py-2 text-xs">
                        <option value="ROOM">Room</option>
                        <option value="SUITE">Suite</option>
                        <option value="VILLA">Villa</option>
                        <option value="COTTAGE">Cottage</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Size (sq.ft) *</label>
                      <input type="number" min={50} value={rm.sizeSqFt} onChange={(e) => updateRoom(rm.key, { sizeSqFt: e.target.value })} placeholder="e.g., 420" className="input-field py-2 text-xs" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Base Rate / Night (₹) *</label>
                      <input type="number" min={100} value={rm.basePrice} onChange={(e) => updateRoom(rm.key, { basePrice: e.target.value })} className="input-field py-2 text-xs" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Weekend Rate / Night (₹)</label>
                      <input type="number" min={0} value={rm.weekendPrice} onChange={(e) => updateRoom(rm.key, { weekendPrice: e.target.value })} className="input-field py-2 text-xs" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Bed Configuration</label>
                      <input value={rm.bedConfiguration} onChange={(e) => updateRoom(rm.key, { bedConfiguration: e.target.value })} placeholder="1 King Bed" className="input-field py-2 text-xs" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Max Adults / Children</label>
                      <div className="flex gap-2">
                        <input type="number" min={1} value={rm.maxAdults} onChange={(e) => updateRoom(rm.key, { maxAdults: Number(e.target.value) })} className="input-field py-2 text-xs" title="Adults" />
                        <input type="number" min={0} value={rm.maxChildren} onChange={(e) => updateRoom(rm.key, { maxChildren: Number(e.target.value) })} className="input-field py-2 text-xs" title="Children" />
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-stone-700">Room Numbers (doors) *</label>
                      <input value={rm.roomNumbers} onChange={(e) => updateRoom(rm.key, { roomNumbers: e.target.value })} placeholder="101, 102" className="input-field py-2 text-xs" />
                    </div>
                    <div className="sm:col-span-3">
                      <input value={rm.description} onChange={(e) => updateRoom(rm.key, { description: e.target.value })} placeholder="Optional room notes (sea view, balcony, bathtub, etc.)" className="input-field py-2 text-xs" />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* STEP 4: Full Visual Preview & Save */}
        {step === 3 && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-5 rounded-xl border border-stone-200 bg-linen/50 p-4">
              {coverUrl && <img src={coverUrl} alt="Front building" className="h-32 w-48 rounded-lg object-cover" />}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brass-dark">
                  {mode === 'ADMIN' ? 'BRINDHAVAN-OWNED' : 'THIRD-PARTY PARTNER'}
                </p>
                <h3 className="font-serif text-2xl font-semibold text-forest">{form.name}</h3>
                <p className="text-sm text-stone-600">{form.addressLine1}, {form.city}, {form.state}</p>
                <p className="mt-1 text-xs text-stone-500">
                  Check-in {form.checkInTime} · Check-out {form.checkOutTime} · Gallery photos: {galleryUrls.length}
                </p>
              </div>
            </div>

            <div>
              <h4 className="mb-2 font-serif text-lg font-medium text-forest">Attached Rooms ({rooms.length})</h4>
              <div className="grid gap-3 md:grid-cols-2">
                {rooms.map((rm) => (
                  <div key={rm.key} className="flex items-center gap-3 rounded-lg border border-stone-200 bg-white p-3">
                    {rm.photoUrl ? (
                      <img src={rm.photoUrl} alt={rm.name} className="h-16 w-20 rounded object-cover" />
                    ) : (
                      <div className="flex h-16 w-20 items-center justify-center rounded bg-linen text-stone-400">
                        <BedDouble className="h-5 w-5" />
                      </div>
                    )}
                    <div className="flex-1 text-xs">
                      <p className="font-semibold text-forest">{rm.name} <span className="text-stone-400">({rm.category})</span></p>
                      <p className="text-stone-600">{rm.sizeSqFt} sq.ft · {rm.bedConfiguration} · Max {rm.maxAdults + rm.maxChildren}</p>
                      <p className="font-medium text-brass-dark">
                        {formatMoney(rm.basePrice)}/night {rm.weekendPrice ? `· Weekend ${formatMoney(rm.weekendPrice)}` : ''} · Doors: {rm.roomNumbers}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
          <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} className="btn-outline py-2 text-xs">
            Previous
          </button>
          <div className="flex flex-wrap gap-2">
            {step === 3 ? (
              <>
                <button type="button" disabled={busy} onClick={() => saveProperty(false)} className="btn-outline py-2 text-xs">
                  Save as Draft
                </button>
                <button type="button" disabled={busy} onClick={() => saveProperty(true)} className="btn-primary py-2 text-xs">
                  {busy ? 'Saving...' : mode === 'ADMIN' ? 'Save & Publish Now' : 'Submit for Admin Approval'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (validateStep(step + 1)) setStep((s) => s + 1);
                }}
                className="btn-primary py-2 text-xs"
              >
                Next Step
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
