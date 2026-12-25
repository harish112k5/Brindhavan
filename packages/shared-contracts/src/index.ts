import { z } from 'zod';

// =============================================================================
// Brindhavan Shared Contracts — Enums, DTO Schemas & Constants
// Supports Membership, Dual-Supply Properties, Events, Owners & Investors.
// =============================================================================

export const ROLES = {
  MEMBER: 'MEMBER',
  ADMIN: 'ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
  PROPERTY_MANAGER: 'PROPERTY_MANAGER',
  OWNER: 'OWNER',
  OWNER_STAFF: 'OWNER_STAFF',
  BOOKING_STAFF: 'BOOKING_STAFF',
  INVESTOR: 'INVESTOR',
} as const;

export type RoleCode = (typeof ROLES)[keyof typeof ROLES];

export const OWNERSHIP_TYPES = {
  BRINDHAVAN_OWNED: 'BRINDHAVAN_OWNED',
  THIRD_PARTY: 'THIRD_PARTY',
} as const;
export type OwnershipType = (typeof OWNERSHIP_TYPES)[keyof typeof OWNERSHIP_TYPES];

export const OWNER_STATUSES = [
  'DRAFT',
  'KYC_PENDING',
  'PENDING',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
] as const;
export type OwnerStatus = (typeof OWNER_STATUSES)[number];

export const PROPERTY_STATUSES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
  'REJECTED',
  'SUSPENDED',
  'UNPUBLISHED',
  'ARCHIVED',
] as const;
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];

export const ROOM_OPERATIONAL_STATUSES = [
  'AVAILABLE',
  'OCCUPIED',
  'RESERVED',
  'HELD',
  'CLEANING',
  'MAINTENANCE',
  'BLOCKED',
] as const;
export type RoomOperationalStatus = (typeof ROOM_OPERATIONAL_STATUSES)[number];

export const MEMBERSHIP_STATUSES = [
  'PENDING_PAYMENT',
  'ACTIVE',
  'EXPIRED',
  'SUSPENDED',
  'CANCELLED',
] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const BOOKING_TYPES = [
  'NORMAL_ROOM',
  'MULTIPLE_ROOM',
  'VILLA',
  'BULK_ROOM',
  'ENTIRE_PROPERTY',
  'SPECIAL_REQUEST',
  'EVENT',
] as const;
export type BookingType = (typeof BOOKING_TYPES)[keyof typeof BOOKING_TYPES];

export const BOOKING_STATUSES = [
  'REQUESTED',
  'UNDER_REVIEW',
  'OWNER_REVIEW',
  'APPROVED',
  'REJECTED',
  'QUOTATION_SENT',
  'CUSTOMER_ACCEPTED',
  'PAYMENT_PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
  'NO_SHOW',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'INITIATED',
  'PENDING',
  'SUCCESS',
  'FAILED',
  'CANCELLED',
  'REFUND_PENDING',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_PURPOSES = [
  'MEMBERSHIP_PURCHASE',
  'MEMBERSHIP_RENEWAL',
  'BOOKING_FULL',
  'EVENT_ADVANCE',
  'EVENT_BALANCE',
  'ADDITIONAL_SERVICE',
  'INVESTMENT_PRINCIPAL',
  'INVESTMENT_INTEREST',
  'INVESTMENT_REPAYMENT',
] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

export const SUPPORT_TICKET_STATUSES = [
  'OPEN',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_CUSTOMER',
  'RESOLVED',
  'CLOSED',
] as const;
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number];

export const COMMISSION_BASES = [
  'PRE_TAX_AFTER_DISCOUNT',
  'GROSS_PRE_TAX',
  'TAX_INCLUSIVE',
] as const;
export type CommissionBasis = (typeof COMMISSION_BASES)[number];

export const GATEWAY_FEE_BEARERS = ['BRINDHAVAN', 'OWNER', 'SPLIT'] as const;
export type GatewayFeeBearer = (typeof GATEWAY_FEE_BEARERS)[number];

// --- Common Validation Schemas ---
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.string().max(64).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
  search: z.string().max(120).optional(),
});

// --- Auth Schemas ---
export const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone: z.string().trim().min(7).max(20),
  password: z
    .string()
    .min(8)
    .max(128)
    .regex(/[A-Z]/, 'Must include an uppercase letter')
    .regex(/[a-z]/, 'Must include a lowercase letter')
    .regex(/[0-9]/, 'Must include a number'),
});

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(160).optional(),
    email: z.string().trim().email().optional(),
    password: z.string().min(1),
  })
  .refine((d) => Boolean(d.identifier || d.email), {
    message: 'Enter your email, mobile number, or Member/Investor ID',
    path: ['identifier'],
  });

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(10),
});

export const sendOtpSchema = z.object({
  channel: z.enum(['EMAIL', 'SMS']),
  destination: z.string().trim().min(5).max(160),
  purpose: z.enum(['REGISTER', 'LOGIN', 'VERIFY_PHONE', 'VERIFY_EMAIL', 'RESET_PASSWORD']),
});

export const verifyOtpSchema = z.object({
  channel: z.enum(['EMAIL', 'SMS']),
  destination: z.string().trim().min(5).max(160),
  purpose: z.enum(['REGISTER', 'LOGIN', 'VERIFY_PHONE', 'VERIFY_EMAIL', 'RESET_PASSWORD']),
  code: z.string().regex(/^\d{6}$/, 'OTP must be 6 digits'),
});

// --- Booking Schemas ---
export const guestDetailSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  age: z.number().int().min(0).max(120).optional(),
  relation: z.string().max(60).optional(),
  idType: z.string().max(40).optional(),
  idLast4: z.string().max(10).optional(),
});

export const createInstantBookingSchema = z.object({
  propertyId: z.string().uuid(),
  checkInDate: isoDateSchema,
  checkOutDate: isoDateSchema,
  bookingType: z.enum(['NORMAL_ROOM', 'MULTIPLE_ROOM', 'VILLA', 'ENTIRE_PROPERTY']).default('NORMAL_ROOM'),
  items: z
    .array(
      z.object({
        roomTypeId: z.string().uuid(),
        roomCount: z.number().int().min(1).max(50),
        adults: z.number().int().min(1).max(100),
        children: z.number().int().min(0).max(100).default(0),
      }),
    )
    .default([]),
  guests: z.array(guestDetailSchema).default([]),
  promoCode: z.string().trim().max(40).optional(),
  specialNotes: z.string().max(1000).optional(),
  acceptedPolicyVersionId: z.string().uuid().optional(),
  acceptPolicy: z.boolean().refine((v) => v === true, 'You must accept the applicable cancellation policy'),
});

export const createSpecialRequestSchema = z.object({
  propertyId: z.string().uuid(),
  checkInDate: isoDateSchema,
  checkOutDate: isoDateSchema,
  requestType: z.enum(['BULK_ROOM', 'ENTIRE_PROPERTY', 'CUSTOM_ARRANGEMENT', 'PLAN_LIMIT_OVERRIDE', 'SPECIAL_SERVICE', 'EVENT_ACCOMMODATION']),
  requestedRooms: z.number().int().min(1).max(500).optional(),
  expectedGuests: z.number().int().min(1).max(5000),
  preferredRoomTypes: z.string().max(500).optional(),
  requirements: z.string().trim().min(10).max(2000),
  budgetRange: z.string().max(120).optional(),
});

export const createEventRequestSchema = z.object({
  propertyId: z.string().uuid(),
  eventType: z.enum([
    'BEACH_PARTY',
    'WEDDING',
    'RECEPTION',
    'TRADITIONAL_FUNCTION',
    'TEMPLE_EVENT',
    'PRIVATE_PARTY',
    'GROUP_CELEBRATION',
    'OTHER',
  ]),
  eventDate: isoDateSchema,
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  expectedGuests: z.number().int().min(1).max(10000),
  accommodationRequired: z.boolean().default(false),
  requestedRooms: z.number().int().min(0).max(500).default(0),
  checkInDate: isoDateSchema.optional(),
  checkOutDate: isoDateSchema.optional(),
  cateringRequired: z.boolean().default(false),
  decorationRequired: z.boolean().default(false),
  specialFacilities: z.string().max(1000).optional(),
  budgetMin: z.number().nonnegative().optional(),
  budgetMax: z.number().nonnegative().optional(),
  instructions: z.string().max(2000).optional(),
});

// --- Support / Callback ---
export const callbackRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20),
  email: z.string().trim().email().optional(),
  topic: z.string().trim().min(2).max(120),
  message: z.string().max(1000).optional(),
  preferredTime: z.string().max(120).optional(),
});

// --- Standard API Response Envelope ---
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}
