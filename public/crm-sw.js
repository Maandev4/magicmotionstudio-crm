/* Magic Motion Studio CRM Service Worker (Web Push + Deep-Link Click Handler) */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {
    title: "Magic Motion Studio CRM",
    body: "You have a new lead or reply waiting.",
    url: "/",
    tag: "mms-crm",
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    }
  } catch {
    if (event.data) data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/crm-icon.svg",
      badge: "/crm-icon.svg",
      tag: data.tag || "mms-crm",
      renotify: true,
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      const origin = self.location.origin;
      const fullUrl = new URL(targetUrl, origin).href;

      for (const client of windowClients) {
        if (client.url.startsWith(origin) && "focus" in client) {
          client.navigate(fullUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fullUrl);
      }
      return undefined;
    }),
  );
});
