// Shows our notifications and opens the right page when one is tapped. It keeps no files.
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data.json(); } catch (x) { /* shown with the defaults below */ }
  e.waitUntil(self.registration.showNotification(d.title || "Clocked Out", {
    body: d.body || "Something new.", tag: d.tag, renotify: Boolean(d.tag), data: { url: d.url || "/" },
    icon: "https://www.weareclockedout.com/assets/logo/icon-512.png"
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = new URL(e.notification.data.url, self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if (list[i].url === url && "focus" in list[i]) return list[i].focus();
    return self.clients.openWindow(url);
  }));
});
