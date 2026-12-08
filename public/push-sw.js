// Notificações push (importado pelo service worker gerado pelo Workbox).
self.addEventListener('push', (evento) => {
  let d = {};
  try { d = evento.data ? evento.data.json() : {}; } catch { d = { titulo: 'ICB Caçador', corpo: evento.data && evento.data.text() }; }
  const escopo = self.registration.scope;
  evento.waitUntil(self.registration.showNotification(d.titulo || 'ICB Caçador', {
    body: d.corpo || '',
    icon: d.icone || new URL('icons/icon-192.png', escopo).href,
    badge: new URL('favicon-32.png', escopo).href,
    tag: d.tag,
    lang: 'pt-BR',
    data: { url: new URL(d.url || '#/', escopo).href },
  }));
});

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const destino = (evento.notification.data && evento.notification.data.url) || self.registration.scope;
  evento.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of abertas) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        return c.navigate(destino).catch(() => c.postMessage({ tipo: 'abrir', url: destino }));
      }
    }
    return self.clients.openWindow(destino);
  })());
});
