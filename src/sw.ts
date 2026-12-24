/// <reference types="vite/client" />
import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

interface PushEventLike extends Event {
  data?: {
    json(): unknown;
    text(): string;
  } | null;
  waitUntil(promise: Promise<unknown>): void;
}

interface NotificationClickEventLike extends Event {
  notification: Notification;
  waitUntil(promise: Promise<unknown>): void;
}

interface SwWindowClient {
  url: string;
  focus(): Promise<SwWindowClient>;
  navigate?(url: string): Promise<SwWindowClient | null>;
}

interface SwScopeLike {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  location: Location;
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll(options?: { type?: 'window' | 'all'; includeUncontrolled?: boolean }): Promise<SwWindowClient[]>;
    openWindow(url: string): Promise<SwWindowClient | null>;
  };
  skipWaiting(): void;
  addEventListener(type: 'push', listener: (event: PushEventLike) => void): void;
  addEventListener(type: 'notificationclick', listener: (event: NotificationClickEventLike) => void): void;
  addEventListener(type: 'message', listener: (event: ExtendableMessageEventLike) => void): void;
}

interface ExtendableMessageEventLike extends Event {
  data?: { type?: string };
}

const sw = self as unknown as SwScopeLike;

// Auto-update behavior matching previous generateSW config
sw.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute((self as unknown as SwScopeLike).__WB_MANIFEST);

sw.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    sw.skipWaiting();
  }
});

interface IncomingPushPayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
}

sw.addEventListener('push', (event) => {
  let payload: IncomingPushPayload = {};
  if (event.data) {
    try {
      payload = event.data.json() as IncomingPushPayload;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'Cadence';
  const targetUrl = payload.url || '/?action=review';
  const options: NotificationOptions = {
    body: payload.body || 'Waktunya lanjut belajar bahasa lewat lagu!',
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: payload.tag || 'cadence-reminder',
    data: { url: targetUrl },
  };

  event.waitUntil(sw.registration.showNotification(title, options));
});

sw.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl =
    (event.notification.data as { url?: string } | null | undefined)?.url || '/?action=review';
  const targetUrl = new URL(rawUrl, sw.location.origin).href;

  event.waitUntil(
    (async () => {
      const clientList = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        if (client.url.startsWith(sw.location.origin)) {
          if (client.navigate) {
            await client.navigate(targetUrl);
          }
          await client.focus();
          return;
        }
      }
      await sw.clients.openWindow(targetUrl);
    })()
  );
});
