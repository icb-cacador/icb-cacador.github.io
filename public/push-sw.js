// Notificações push (importado pelo service worker gerado pelo Workbox).
self.addEventListener('push', (evento) => {
  let d = {};
  try { d = evento.data ? evento.data.json() : {}; } catch { d = { titulo: 'ICB Caçador', corpo: evento.data && evento.data.text() }; }
  const escopo = self.registration.scope;
  evento.waitUntil(self.registration.showNotification(d.titulo || 'ICB Caçador', {
    body: d.corpo || '',
    // Só o selo (o Android sempre mostra o ícone pequeno; sem 'icon' não aparece um segundo logo à direita)
    badge: new URL('icons/selo-96.png', escopo).href,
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
        // App já aberto: troca de tela sem recarregar (o app escuta 'abrir')
        await c.focus();
        c.postMessage({ tipo: 'abrir', url: destino });
        return;
      }
    }
    // App fechado: abre marcando a origem (medição da abertura em Configurações)
    const u = new URL(destino);
    u.searchParams.set('de', 'notificacao');
    return self.clients.openWindow(u.href);
  })());
});
