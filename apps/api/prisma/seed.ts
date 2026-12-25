import 'dotenv/config';
import { PrismaClient, RoleCode, OwnershipType, PropertyStatus, OwnerStatus, PolicyType, CommissionBasis, GatewayFeeBearer, MembershipStatus } from '@prisma/client';
import argon2 from 'argon2';

// =============================================================================
// Brindhavan Development Seed Data
// WARNING: ALL prices, discounts, tax rates, policies, commission rates, and
// accounts below are SAMPLE DEVELOPMENT DATA ONLY. Never use in production.
// =============================================================================

const prisma = new PrismaClient();

const SAMPLE_PASSWORD = process.env.SEED_SAMPLE_PASSWORD || 'Sample@1234';

async function main() {
  console.log('Seeding Brindhavan SAMPLE development database...');

  // 1. Roles
  const roleDefs: { code: RoleCode; name: string; description: string }[] = [
    { code: 'MEMBER', name: 'Member / Customer', description: 'Individual membership holder who can book properties and events' },
    { code: 'ADMIN', name: 'Brindhavan Admin', description: 'Centralized platform administrator' },
    { code: 'SUPER_ADMIN', name: 'Super Admin', description: 'Critical platform and security governance administrator' },
    { code: 'PROPERTY_MANAGER', name: 'Brindhavan Property Manager', description: 'Manages assigned Brindhavan-owned properties' },
    { code: 'OWNER', name: 'Third-Party Property Owner', description: 'External owner of approved properties' },
    { code: 'OWNER_STAFF', name: 'Owner Staff', description: 'Assigned operational staff at a property' },
    { code: 'BOOKING_STAFF', name: 'Brindhavan Booking Staff', description: 'Handles enquiries, callbacks, special requests, and quotations' },
    { code: 'INVESTOR', name: 'Investor', description: 'Controlled investor account for approved plans (live collection disabled by default)' },
  ];

  const roleMap = new Map<RoleCode, string>();
  for (const r of roleDefs) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description },
      create: r,
    });
    roleMap.set(r.code, role.id);
  }

  // 2. Permissions
  const permDefs = [
    ['membership:manage', 'membership', 'Manage membership plans and records'],
    ['owner:verify', 'owners', 'Verify or suspend third-party owners'],
    ['property:approve', 'properties', 'Approve, reject, or suspend property listings'],
    ['property:manage_own', 'properties', 'Manage owned or assigned properties'],
    ['booking:read_all', 'bookings', 'View all bookings'],
    ['booking:coordinate', 'bookings', 'Review enquiries, special requests, and prepare quotations'],
    ['operations:manage', 'operations', 'Manage check-in, check-out, housekeeping, and maintenance'],
    ['finance:manage', 'finance', 'Configure commissions, taxes, refunds, and settlements'],
    ['audit:read', 'admin', 'View platform audit logs'],
    ['settings:manage', 'admin', 'Configure global system settings'],
    ['support:manage', 'support', 'Handle customer support tickets and callbacks'],
  ] as const;

  const permMap = new Map<string, string>();
  for (const [code, module, description] of permDefs) {
    const p = await prisma.permission.upsert({
      where: { code },
      update: { module, description },
      create: { code, module, description },
    });
    permMap.set(code, p.id);
  }

  const grants: Record<RoleCode, string[]> = {
    SUPER_ADMIN: permDefs.map((p) => p[0]),
    ADMIN: permDefs.map((p) => p[0]),
    PROPERTY_MANAGER: ['property:manage_own', 'operations:manage', 'support:manage'],
    OWNER: ['property:manage_own', 'operations:manage'],
    OWNER_STAFF: ['operations:manage'],
    BOOKING_STAFF: ['booking:coordinate', 'support:manage'],
    MEMBER: [],
    INVESTOR: [],
  };

  for (const [roleCode, codes] of Object.entries(grants) as [RoleCode, string[]][]) {
    const roleId = roleMap.get(roleCode)!;
    for (const c of codes) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId: permMap.get(c)! } },
        update: {},
        create: { roleId, permissionId: permMap.get(c)! },
      });
    }
  }

  // 3. System Settings (all configurable placeholders marked SAMPLE)
  const settings = [
    { key: 'DEFAULT_CURRENCY', valueJson: 'INR', category: 'general', description: 'Platform default ISO currency code' },
    { key: 'INVENTORY_HOLD_DURATION_MINUTES', valueJson: 10, category: 'booking', description: 'Temporary inventory hold duration during checkout' },
    { key: 'DEFAULT_TAX_RATE_PERCENT', valueJson: 12, category: 'finance', description: 'SAMPLE configurable GST/tax percentage placeholder' },
    { key: 'DEFAULT_EVENT_ADVANCE_PERCENT', valueJson: 30, category: 'events', description: 'SAMPLE configurable advance payment percentage for event quotations' },
    { key: 'DEFAULT_QUOTATION_VALIDITY_DAYS', valueJson: 7, category: 'events', description: 'SAMPLE default quotation validity window in days' },
    { key: 'MEMBERSHIP_STACK_RENEWAL', valueJson: true, category: 'membership', description: 'Stack early renewal duration on top of existing expiry' },
    { key: 'MEMBERSHIP_CANCEL_BOOKING_ACTION', valueJson: 'MANUAL_REVIEW', category: 'membership', description: 'Placeholder policy when an active membership is cancelled/suspended with future bookings' },
    { key: 'ALLOW_OWNER_SELF_BOOKING', valueJson: false, category: 'booking', description: 'Whether an owner may book their own third-party property' },
    { key: 'ADMIN_QUOTATION_APPROVAL_THRESHOLD', valueJson: 0, category: 'events', description: 'Amount above which Admin co-approval is required (0 = always)' },
    { key: 'REQUIRE_EMAIL_VERIFICATION', valueJson: false, category: 'auth', description: 'Require email verification before booking/membership purchase' },
    { key: 'REQUIRE_MOBILE_OTP', valueJson: false, category: 'auth', description: 'Require mobile OTP verification during registration' },
    { key: 'investment_module_enabled', valueJson: true, category: 'investment', description: 'Enable or disable the separate Investor portal module' },
    { key: 'investment_collection_enabled', valueJson: false, category: 'investment', description: 'SAFETY FLAG: Keep false until legal structure & operating model are formally approved' },
    { key: 'investor_onboarding_enabled', valueJson: true, category: 'investment', description: 'Allow new investor KYC registration submissions' },
    { key: 'investment_model', valueJson: 'BUSINESS_DEBT', category: 'investment', description: 'Approved investment model placeholder (BUSINESS_DEBT | PROJECT_SPECIFIC)' },
  ];

  for (const s of settings) {
    await prisma.systemSetting.upsert({
      where: { key: s.key },
      update: {},
      create: { ...s, isSampleData: true },
    });
  }

  // 4. Three SAMPLE Membership Plans (configurable via Admin dashboard)
  const plans = [
    {
      code: 'SAMPLE_SILVER',
      name: 'Silver (Sample)',
      description: 'Sample entry-level individual membership for room and weekend stays.',
      price: 4999,
      durationDays: 365,
      bookingDiscountPercent: 5,
      advanceBookingWindowDays: 60,
      maxRoomsPerBooking: 2,
      allowSpecialBooking: false,
      allowEventBooking: false,
      allowEntireProperty: false,
      sortOrder: 1,
      benefits: ['Instant room booking across published properties', 'Sample 5% member discount on stays', 'Up to 2 rooms per booking'],
    },
    {
      code: 'SAMPLE_GOLD',
      name: 'Gold (Sample)',
      description: 'Sample family & group individual membership with villa and special request privileges.',
      price: 12999,
      durationDays: 365,
      bookingDiscountPercent: 10,
      advanceBookingWindowDays: 120,
      maxRoomsPerBooking: 5,
      allowSpecialBooking: true,
      allowEventBooking: true,
      allowEntireProperty: false,
      sortOrder: 2,
      benefits: ['Instant room & villa booking', 'Sample 10% member discount', 'Special requests & event booking access', 'Up to 5 rooms per booking'],
    },
    {
      code: 'SAMPLE_PLATINUM',
      name: 'Platinum (Sample)',
      description: 'Sample premier individual membership with entire-property and event booking privileges.',
      price: 24999,
      durationDays: 365,
      bookingDiscountPercent: 15,
      advanceBookingWindowDays: 180,
      maxRoomsPerBooking: 12,
      allowSpecialBooking: true,
      allowEventBooking: true,
      allowEntireProperty: true,
      sortOrder: 3,
      benefits: ['All Gold privileges', 'Sample 15% member discount', 'Entire-property booking access', 'Priority event & concierge coordination'],
    },
  ];

  const planIds: string[] = [];
  for (const p of plans) {
    const existing = await prisma.membershipPlan.findUnique({ where: { code: p.code } });
    if (!existing) {
      const created = await prisma.membershipPlan.create({
        data: {
          code: p.code,
          name: p.name,
          description: p.description,
          price: p.price,
          currency: 'INR',
          durationDays: p.durationDays,
          bookingDiscountPercent: p.bookingDiscountPercent,
          advanceBookingWindowDays: p.advanceBookingWindowDays,
          maxRoomsPerBooking: p.maxRoomsPerBooking,
          allowSpecialBooking: p.allowSpecialBooking,
          allowEventBooking: p.allowEventBooking,
          allowEntireProperty: p.allowEntireProperty,
          isSampleData: true,
          sortOrder: p.sortOrder,
          benefits: {
            create: p.benefits.map((label, idx) => ({ label, sortOrder: idx })),
          },
        },
      });
      planIds.push(created.id);
    } else {
      planIds.push(existing.id);
    }
  }

  // 5. Configurable SAMPLE Policy Versions
  const policySeeds: { policyType: PolicyType; title: string; summary: string; rulesJson: object }[] = [
    {
      policyType: 'NORMAL_ROOM_CANCELLATION',
      title: 'Standard Room Cancellation (SAMPLE)',
      summary: 'Configurable placeholder cancellation tiers. Replace with legal-approved policy in Admin.',
      rulesJson: {
        tiers: [
          { hoursBeforeCheckIn: 168, refundPercent: 100 },
          { hoursBeforeCheckIn: 72, refundPercent: 50 },
          { hoursBeforeCheckIn: 0, refundPercent: 0 },
        ],
        note: 'SAMPLE placeholder policy',
      },
    },
    {
      policyType: 'EVENT_CANCELLATION',
      title: 'Event Booking Cancellation (SAMPLE)',
      summary: 'Placeholder event cancellation policy. Replace with legal-approved policy in Admin.',
      rulesJson: {
        tiers: [
          { hoursBeforeCheckIn: 720, refundPercent: 80 },
          { hoursBeforeCheckIn: 336, refundPercent: 50 },
          { hoursBeforeCheckIn: 0, refundPercent: 0 },
        ],
        note: 'SAMPLE placeholder policy',
      },
    },
  ];

  const policyMap = new Map<PolicyType, string>();
  for (const ps of policySeeds) {
    const existing = await prisma.policyVersion.findFirst({ where: { policyType: ps.policyType, isActive: true } });
    if (existing) {
      policyMap.set(ps.policyType, existing.id);
    } else {
      const created = await prisma.policyVersion.create({
        data: { ...ps, versionLabel: 'SAMPLE-v1', isSampleData: true, isActive: true },
      });
      policyMap.set(ps.policyType, created.id);
    }
  }

  // 6. Default SAMPLE Commission Rule (configurable)
  const existingRule = await prisma.commissionRule.findFirst({ where: { name: 'Default Platform Commission (SAMPLE)' } });
  if (!existingRule) {
    await prisma.commissionRule.create({
      data: {
        name: 'Default Platform Commission (SAMPLE)',
        commissionType: 'PERCENTAGE',
        rateValue: 15,
        basis: CommissionBasis.PRE_TAX_AFTER_DISCOUNT,
        applyToEventExtras: false,
        gatewayFeeBearer: GatewayFeeBearer.BRINDHAVAN,
        effectiveFrom: new Date('2026-01-01'),
        isSampleData: true,
        isActive: true,
      },
    });
  }

  // 7. Categories & Amenities
  const catDefs = [
    { slug: 'beach-resort', name: 'Beach Resort', description: 'Coastal retreats and seaside event venues' },
    { slug: 'villa', name: 'Private Villa', description: 'Exclusive villas for families and celebrations' },
    { slug: 'heritage-retreat', name: 'Heritage Retreat', description: 'Traditional sanctuaries near cultural and temple hubs' },
    { slug: 'hill-resort', name: 'Hill Resort', description: 'Serene elevated estates and nature stays' },
  ];
  const catMap = new Map<string, string>();
  for (const c of catDefs) {
    const cat = await prisma.propertyCategory.upsert({
      where: { slug: c.slug },
      update: { name: c.name, description: c.description },
      create: c,
    });
    catMap.set(c.slug, cat.id);
  }

  const amenityDefs = [
    { code: 'POOL', name: 'Swimming Pool', icon: 'waves', category: 'Leisure' },
    { code: 'WIFI', name: 'High-Speed Wi-Fi', icon: 'wifi', category: 'Connectivity' },
    { code: 'BEACH_ACCESS', name: 'Private Beach Access', icon: 'umbrella', category: 'Location' },
    { code: 'EVENT_LAWN', name: 'Event Lawn & Stage', icon: 'sparkles', category: 'Events' },
    { code: 'PARKING', name: 'Private Parking', icon: 'car', category: 'Convenience' },
    { code: 'RESTAURANT', name: 'In-House Dining', icon: 'utensils', category: 'Dining' },
    { code: 'AC', name: 'Air Conditioning', icon: 'wind', category: 'Comfort' },
    { code: 'TEMPLE_SHUTTLE', name: 'Temple Shuttle', icon: 'compass', category: 'Services' },
  ];
  const amenityMap = new Map<string, string>();
  for (const a of amenityDefs) {
    const am = await prisma.amenity.upsert({ where: { code: a.code }, update: a, create: a });
    amenityMap.set(a.code, am.id);
  }

  // 8. Sample Users across all roles
  const passwordHash = await argon2.hash(SAMPLE_PASSWORD, { type: argon2.argon2id });

  async function upsertUser(email: string, phone: string, fullName: string, roleCodes: RoleCode[]) {
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: { email, phone, fullName, passwordHash, emailVerifiedAt: new Date(), phoneVerifiedAt: new Date() },
    });
    for (const rc of roleCodes) {
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: roleMap.get(rc)! } },
        update: {},
        create: { userId: user.id, roleId: roleMap.get(rc)! },
      });
    }
    return user;
  }

  const adminUser = await upsertUser('admin@brindhavan.local', '+919000000001', 'Brindhavan Admin', ['ADMIN']);
  await upsertUser('superadmin@brindhavan.local', '+919000000007', 'Brindhavan Super Admin', ['SUPER_ADMIN', 'ADMIN']);
  const managerUser = await upsertUser('manager@brindhavan.local', '+919000000002', 'Meera Nair (Manager)', ['PROPERTY_MANAGER']);
  await upsertUser('staff@brindhavan.local', '+919000000003', 'Karthik Rao (Booking Staff)', ['BOOKING_STAFF']);
  const ownerUser = await upsertUser('owner@brindhavan.local', '+919000000004', 'Ananya Estates Owner', ['OWNER']);
  const ownerStaffUser = await upsertUser('ownerstaff@brindhavan.local', '+919000000005', 'Ramesh Desk Staff', ['OWNER_STAFF']);
  const memberUser = await upsertUser('member@brindhavan.local', '+919000000006', 'Arjun Menon (Sample Member)', ['MEMBER']);
  const investorUser = await upsertUser('investor@brindhavan.local', '+919000000008', 'Priya Iyer (Sample Investor)', ['INVESTOR']);

  await prisma.investor.upsert({
    where: { userId: investorUser.id },
    update: {},
    create: {
      userId: investorUser.id,
      investorCode: 'INV-SAMPLE-0001',
      address: '10 Cathedral Road, Chennai',
      bankName: 'Sample Bank',
      bankAccountLast4: '4321',
      agreementVersion: 'v1.0',
      agreementAcceptedAt: new Date(),
      status: OwnerStatus.APPROVED,
      verifiedAt: new Date(),
      verifiedById: adminUser.id,
    },
  });

  await prisma.investmentPlan.upsert({
    where: { code: 'SAMPLE_ANNUAL_NOTE' },
    update: {},
    create: {
      code: 'SAMPLE_ANNUAL_NOTE',
      name: 'Annual Growth Note (SAMPLE DRAFT)',
      description: 'Sample draft plan for testing only. Live investment collection is DISABLED by default pending legal review.',
      investmentModel: 'BUSINESS_DEBT',
      minAmount: 50000,
      maxAmount: 500000,
      durationMonths: 12,
      annualRatePercent: 10,
      calculationMethod: 'SIMPLE',
      paymentFrequency: 'MONTHLY',
      earlyWithdrawalTerms: 'SAMPLE placeholder terms — replace with legal-approved agreement.',
      applicableDeductions: 'Subject to applicable statutory deductions.',
      status: 'DRAFT',
      isSampleData: true,
    },
  });

  // Grant sample active Platinum membership to demo member
  const existingMembership = await prisma.membership.findFirst({ where: { userId: memberUser.id } });
  if (!existingMembership && planIds[2]) {
    const purchase = await prisma.membershipPurchase.create({
      data: {
        purchaseCode: 'MP-SAMPLE-0001',
        userId: memberUser.id,
        planId: planIds[2],
        status: MembershipStatus.ACTIVE,
        amount: 24999,
        taxAmount: 0,
        totalAmount: 24999,
        currency: 'INR',
        snapshot: {
          create: {
            planCode: 'SAMPLE_PLATINUM',
            planName: 'Platinum (Sample)',
            price: 24999,
            currency: 'INR',
            durationDays: 365,
            bookingDiscountPercent: 15,
            advanceBookingWindowDays: 180,
            maxRoomsPerBooking: 12,
            allowSpecialBooking: true,
            allowEventBooking: true,
            allowEntireProperty: true,
            benefitsJson: ['All Gold privileges', 'Sample 15% member discount', 'Entire-property booking access'],
          },
        },
      },
    });
    const expires = new Date();
    expires.setDate(expires.getDate() + 365);
    await prisma.membership.create({
      data: {
        membershipNumber: 'BRV-SAMPLE-10001',
        userId: memberUser.id,
        purchaseId: purchase.id,
        status: MembershipStatus.ACTIVE,
        startsAt: new Date(),
        expiresAt: expires,
      },
    });
  }

  // Approved Third-Party Owner
  const owner = await prisma.owner.upsert({
    where: { userId: ownerUser.id },
    update: {},
    create: {
      userId: ownerUser.id,
      ownerType: 'COMPANY',
      businessName: 'Ananya Coastal Retreats Pvt Ltd (SAMPLE)',
      address: 'ECR Road, Mahabalipuram, Tamil Nadu',
      status: OwnerStatus.APPROVED,
      verifiedAt: new Date(),
      verifiedById: adminUser.id,
    },
  });

  // 9. Sample Brindhavan-Owned Property
  const prop1Slug = 'brindhavan-palm-cove-resort';
  let prop1 = await prisma.property.findUnique({ where: { slug: prop1Slug } });
  if (!prop1) {
    prop1 = await prisma.property.create({
      data: {
        slug: prop1Slug,
        name: 'Brindhavan Palm Cove Resort',
        ownershipType: OwnershipType.BRINDHAVAN_OWNED,
        categoryId: catMap.get('beach-resort')!,
        shortDescription: 'Brindhavan flagship coastal sanctuary ideal for member retreats, weddings, and beach celebrations.',
        description: 'Set along tranquil golden sands, Brindhavan Palm Cove Resort combines serene luxury suites, private sea-view cottages, curated South Indian dining, and an expansive oceanfront lawn tailored for weddings, receptions, and traditional functions.',
        addressLine1: '18 Shoreline Promenade, Kovalam',
        city: 'Chennai',
        state: 'Tamil Nadu',
        postalCode: '603112',
        latitude: 12.7897,
        longitude: 80.2535,
        maxGuests: 120,
        supportsEvents: true,
        supportsEntireProperty: true,
        entirePropertyRequiresApproval: true,
        isFeatured: true,
        isSampleData: true,
        status: PropertyStatus.PUBLISHED,
        approvedAt: new Date(),
        publishedAt: new Date(),
        images: {
          create: [
            { url: 'https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=1200&q=80', caption: 'Resort Infinity Pool', isCover: true, sortOrder: 0 },
            { url: 'https://images.unsplash.com/photo-1582719508461-905c673771fd?auto=format&fit=crop&w=1200&q=80', caption: 'Oceanfront Courtyard', sortOrder: 1 },
          ],
        },
        amenities: {
          create: ['POOL', 'WIFI', 'BEACH_ACCESS', 'EVENT_LAWN', 'PARKING', 'RESTAURANT', 'AC'].map((c) => ({ amenityId: amenityMap.get(c)! })),
        },
        managers: { create: [{ userId: managerUser.id }] },
        policies: {
          create: [
            { policyType: 'NORMAL_ROOM_CANCELLATION', policyVersionId: policyMap.get('NORMAL_ROOM_CANCELLATION')! },
            { policyType: 'EVENT_CANCELLATION', policyVersionId: policyMap.get('EVENT_CANCELLATION')! },
          ],
        },
      },
    });

    const rt1 = await prisma.roomType.create({
      data: {
        propertyId: prop1.id,
        name: 'Sea Breeze Deluxe Room',
        category: 'ROOM',
        description: 'Bright coastal room with private balcony, rain shower, and garden-to-sea views.',
        bedConfiguration: '1 King Bed',
        maxAdults: 2,
        maxChildren: 1,
        maxOccupancy: 3,
        sizeSqFt: 420,
        basePrice: 6500,
        weekendPrice: 7900,
        currency: 'INR',
      },
    });
    const rt2 = await prisma.roomType.create({
      data: {
        propertyId: prop1.id,
        name: 'Oceanfront Suite Villa',
        category: 'VILLA',
        description: 'Spacious two-bedroom private villa steps from the beach with plunge pool.',
        bedConfiguration: '2 King Beds',
        maxAdults: 4,
        maxChildren: 2,
        maxOccupancy: 6,
        sizeSqFt: 1150,
        basePrice: 14500,
        weekendPrice: 17500,
        currency: 'INR',
      },
    });

    await prisma.room.createMany({
      data: [
        { propertyId: prop1.id, roomTypeId: rt1.id, roomNumber: '101', floor: '1' },
        { propertyId: prop1.id, roomTypeId: rt1.id, roomNumber: '102', floor: '1' },
        { propertyId: prop1.id, roomTypeId: rt1.id, roomNumber: '103', floor: '1' },
        { propertyId: prop1.id, roomTypeId: rt2.id, roomNumber: 'V-01', floor: 'G' },
        { propertyId: prop1.id, roomTypeId: rt2.id, roomNumber: 'V-02', floor: 'G' },
      ],
    });
  }

  // 10. Sample Third-Party Property
  const prop2Slug = 'ananya-heritage-courtyard';
  let prop2 = await prisma.property.findUnique({ where: { slug: prop2Slug } });
  if (!prop2) {
    prop2 = await prisma.property.create({
      data: {
        slug: prop2Slug,
        name: 'Ananya Heritage Courtyard',
        ownershipType: OwnershipType.THIRD_PARTY,
        ownerId: owner.id,
        categoryId: catMap.get('heritage-retreat')!,
        shortDescription: 'Third-party partner heritage estate near historic temples with serene courtyard suites.',
        description: 'An intimate partner-owned property blending traditional carved timber architecture with contemporary comfort—ideal for temple visits, family gatherings, and quiet celebrations.',
        addressLine1: '42 Temple Avenue, Mahabalipuram',
        city: 'Mahabalipuram',
        state: 'Tamil Nadu',
        postalCode: '603104',
        latitude: 12.6208,
        longitude: 80.1945,
        maxGuests: 30,
        supportsEvents: true,
        supportsEntireProperty: true,
        entirePropertyRequiresApproval: true,
        isFeatured: true,
        isSampleData: true,
        status: PropertyStatus.PUBLISHED,
        approvedAt: new Date(),
        publishedAt: new Date(),
        images: {
          create: [
            { url: 'https://images.unsplash.com/photo-1566073771259-6a8506099945?auto=format&fit=crop&w=1200&q=80', caption: 'Courtyard Residence', isCover: true, sortOrder: 0 },
          ],
        },
        amenities: {
          create: ['WIFI', 'PARKING', 'RESTAURANT', 'AC', 'TEMPLE_SHUTTLE'].map((c) => ({ amenityId: amenityMap.get(c)! })),
        },
        staff: { create: [{ userId: ownerStaffUser.id, title: 'Front Desk' }] },
        policies: {
          create: [
            { policyType: 'NORMAL_ROOM_CANCELLATION', policyVersionId: policyMap.get('NORMAL_ROOM_CANCELLATION')! },
          ],
        },
      },
    });

    const rt3 = await prisma.roomType.create({
      data: {
        propertyId: prop2.id,
        name: 'Courtyard Heritage Suite',
        category: 'SUITE',
        description: 'Handcrafted teak suite opening onto a lotus courtyard.',
        bedConfiguration: '1 King Bed',
        maxAdults: 2,
        maxChildren: 2,
        maxOccupancy: 4,
        sizeSqFt: 540,
        basePrice: 8200,
        weekendPrice: 9500,
        currency: 'INR',
      },
    });

    await prisma.room.createMany({
      data: [
        { propertyId: prop2.id, roomTypeId: rt3.id, roomNumber: 'H-01', floor: 'G' },
        { propertyId: prop2.id, roomTypeId: rt3.id, roomNumber: 'H-02', floor: 'G' },
        { propertyId: prop2.id, roomTypeId: rt3.id, roomNumber: 'H-03', floor: '1' },
      ],
    });
  }

  console.log('Seed complete! Sample accounts (password: ' + SAMPLE_PASSWORD + '):');
  console.log('  Admin:            admin@brindhavan.local');
  console.log('  Property Manager: manager@brindhavan.local');
  console.log('  Booking Staff:    staff@brindhavan.local');
  console.log('  3rd-Party Owner:  owner@brindhavan.local');
  console.log('  Owner Staff:      ownerstaff@brindhavan.local');
  console.log('  Sample Member:    member@brindhavan.local (Active Platinum SAMPLE membership)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
