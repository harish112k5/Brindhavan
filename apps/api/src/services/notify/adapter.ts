import { NotificationChannel } from '@prisma/client';
import { prisma } from '../../config/db.js';

export interface NotifyInput {
  userId: string;
  eventType: string;
  title: string;
  body: string;
  linkUrl?: string;
  channels?: NotificationChannel[];
}

/**
 * Notification failure MUST NEVER roll back a booking or payment.
 * All external channels (Email/SMS/WhatsApp) plug in behind adapters here.
 */
export async function sendNotification(input: NotifyInput) {
  const channels = input.channels ?? ['IN_APP', 'EMAIL'];
  try {
    if (channels.includes('IN_APP')) {
      await prisma.notification.create({
        data: {
          userId: input.userId,
          channel: 'IN_APP',
          eventType: input.eventType,
          title: input.title,
          body: input.body,
          linkUrl: input.linkUrl,
        },
      });
    }
    if (channels.includes('EMAIL')) {
      // Pluggable SMTP/SendGrid adapter hook
      console.log(`[NOTIFY:EMAIL] user=${input.userId} event=${input.eventType} title="${input.title}"`);
    }
    if (channels.includes('SMS')) {
      console.log(`[NOTIFY:SMS] user=${input.userId} event=${input.eventType}`);
    }
  } catch (err) {
    console.error(`[NOTIFY:ERROR] Failed sending ${input.eventType} to ${input.userId}:`, err);
  }
}
