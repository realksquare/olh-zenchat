// ZenChat Service Worker v1.5 - Notifications + Cache Control
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js');

importScripts('https://unpkg.com/dexie@4.0.8/dist/dexie.js');

const CACHE_NAME = 'zenchat-v2.4';

const firebaseConfig = {
    apiKey: "AIzaSyDuPbl1-IEdxnDctJgELm_VAQoSrLvWEM8",
    authDomain: "olh-zenchat.firebaseapp.com",
    projectId: "olh-zenchat",
    storageBucket: "olh-zenchat.firebasestorage.app",
    messagingSenderId: "598009129757",
    appId: "1:598009129757:web:5c20c07e1864c88778cff4"
};

const db = new Dexie("ZenChatDB");
db.version(2).stores({
    chats: "_id, updatedAt, lastMessage._id",
    messages: "_id, chatId, createdAt, senderId",
    settings: "key",
});
db.version(3).stores({
    chats: "_id, updatedAt, lastMessage._id",
    messages: "_id, chatId, createdAt, senderId",
    settings: "key",
    outbox: "++id, chatId, createdAt",
});
db.version(4).stores({
    chats: "_id, updatedAt, lastMessage._id",
    messages: "_id, chatId, createdAt, senderId",
    settings: "key",
    outbox: "++id, chatId, createdAt",
    keys: "key",
});
db.version(5).stores({
    chats: "_id, updatedAt, lastMessage._id",
    messages: "_id, chatId, createdAt, senderId",
    settings: "key",
    outbox: "++id, chatId, createdAt",
    keys: "key",
    vault: "id, name, type, size, date",
});
db.version(6).stores({
    chats: "_id, updatedAt, lastMessage._id",
    messages: "_id, chatId, createdAt, senderId",
    settings: "key",
    outbox: "++id, chatId, createdAt",
    keys: "key",
    vault: "id, name, type, size, date",
    pendingMediaOutbox: "++id, chatId, createdAt",
});

db.version(9).stores({
    chats: "_id, updatedAt, lastMessage._id",
    messages: "_id, chatId, createdAt, senderId",
    settings: "key",
    outbox: "++id, chatId, createdAt",
    keys: "key",
    vault: "id, name, type, size, date",
    pendingMediaOutbox: "++id, chatId, createdAt",
    autocomplete_model: "key, lastSeen",
    pendingMomentsOutbox: "++id, createdAt",
});

try {
    firebase.initializeApp(firebaseConfig);
    const messaging = firebase.messaging();

    messaging.onBackgroundMessage(async (payload) => {
        const messageId = payload.data?.messageId;
        if (messageId) {
            try {
                const tokenObj = await db.settings.get("token");
                if (tokenObj?.value) {
                    const apiUrlObj = await db.settings.get("apiUrl");
                    const rawUrl = apiUrlObj?.value || "";
                    const baseUrl = rawUrl.replace(/\/$/, "");
                    
                    fetch(`${baseUrl}/api/messages/${messageId}/delivered`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${tokenObj.value}`,
                            'Content-Type': 'application/json'
                        }
                    }).catch(e => console.log("[SW] Delivery ping failed", e));
                }
            } catch (err) {
                console.log("[SW] Error accessing IDB", err);
            }
        }

        let newTitle = payload.data?.title || payload.notification?.title || 'New Message';
        let newBody = payload.data?.body || payload.notification?.body || '';

        if (payload.data?.isViewOnce === "true") {
            newBody = "Image - Sent a view-once media";
        }

        const tag = payload.data?.tag || payload.notification?.tag || 'zenchat-notif';

        // Close any existing notification with the same tag to collapse/group them under a single card
        const notifications = await self.registration.getNotifications({ tag });
        notifications.forEach(n => n.close());

        const notificationOptions = {
            body: newBody,
            icon: '/notif-icon.svg',
            badge: '/notif-badge.svg',
            tag: tag,
            renotify: true,
            silent: false,
            data: {
                url: payload.fcmOptions?.link || payload.data?.url || '/',
                senderName: newTitle,
                messages: [newBody],
                msgCount: 1,
                chatId: payload.data?.chatId,
                type: payload.data?.type || payload.data?.tag
            }
        };

        // Add quick-reply action button only for text messages
        if (payload.data?.type === "new_message" && payload.data?.chatId) {
            notificationOptions.actions = [{ action: "reply", title: "Open & Reply" }];
        }

        return self.registration.showNotification(newTitle, notificationOptions);
    });
} catch (e) {
    console.log(e);
}


const SHELL_URLS = ['/', '/index.html', '/manifest.json', '/favicon.svg'];

// Pre-cache app shell on install for instant first paint
self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS))
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();

    // Handle ZenPulse notification click
    if (event.notification.data?.type === 'zen_pulse') {
        const pulseUrl = event.notification.data?.url || '/?tab=pulse';
        event.waitUntil(
            clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
                if (clientList.length > 0) {
                    const client = clientList.find(c => c.focused) || clientList[0];
                    client.navigate(pulseUrl);
                    return client.focus();
                }
                return clients.openWindow(pulseUrl);
            })
        );
        return;
    }

    // Extract chatId from notification data (set for text message notifications)
    const chatId = event.notification.data?.chatId || event.notification.data?.url?.split('chatId=')[1]?.split('&')[0];
    const targetUrl = chatId
        ? `/?chatId=${encodeURIComponent(chatId)}&focus=1`
        : (event.notification.data?.url || '/');

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            if (clientList.length > 0) {
                // Find a focused client, otherwise pick the first one
                const client = clientList.find(c => c.focused) || clientList[0];
                // Post message so the running app can navigate to the correct chat
                if (chatId) {
                    client.postMessage({ type: 'OPEN_CHAT', chatId });
                }
                return client.focus();
            }
            // App not open — open a new window with chatId in URL
            return clients.openWindow(targetUrl);
        })
    );
});


self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'CLEAR_NOTIFICATIONS') {
        self.registration.getNotifications().then((notifications) => {
            notifications.forEach((n) => n.close());
        });
    }
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

// Activate: wipe old caches, claim clients immediately
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((names) =>
            Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    if (event.request.method !== 'GET') return;
    const url = new URL(event.request.url);

    // Never intercept API or socket calls
    if (url.pathname.startsWith('/api') || url.pathname.startsWith('/socket.io')) return;
    // Never intercept local development assets to prevent stale static assets and HMR bugs
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return;

    // Cache font requests from Google Fonts and Fontshare (cross-origin)
    const isFontRequest = 
        url.hostname === 'fonts.gstatic.com' ||
        url.hostname === 'cdn.fontshare.com' ||
        url.hostname === 'api.fontshare.com' ||
        (url.hostname === 'fonts.googleapis.com' && url.pathname.startsWith('/css'));

    if (isFontRequest) {
        // Cache-First for fonts: they are versioned/stable resources
        event.respondWith(
            caches.match(event.request).then((cached) => {
                if (cached) return cached;
                return fetch(event.request).then((response) => {
                    if (response && response.status === 200) {
                        const clone = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
                    }
                    return response;
                }).catch(() => new Response('', { status: 503 }));
            })
        );
        return;
    }

    // Never intercept other cross-origin requests (Firebase, Cloudinary, etc.)
    if (url.origin !== self.location.origin) return;

    const isNavigation = event.request.mode === 'navigate';
    const isStaticAsset = url.pathname.startsWith('/assets/') ||
        url.pathname.endsWith('.js') ||
        url.pathname.endsWith('.css') ||
        url.pathname.endsWith('.woff2') ||
        url.pathname.endsWith('.woff') ||
        url.pathname.endsWith('.svg') ||
        url.pathname.endsWith('.png') ||
        url.pathname.endsWith('.webp');

    if (isStaticAsset) {
        // Cache-First: static assets are content-hashed, safe to serve instantly from cache
        event.respondWith(
            caches.match(event.request).then((cached) => {
                if (cached) return cached;
                return fetch(event.request).then((response) => {
                    if (response && response.status === 200) {
                        const clone = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
                    }
                    return response;
                }).catch(() => new Response('', { status: 503 }));
            })
        );
        return;
    }

    if (isNavigation) {
        // Network-First with fast timeout fallback so online launches always get the latest shell
        event.respondWith(
            new Promise((resolve) => {
                let settled = false;
                const fallbackToCache = () => {
                    if (settled) return;
                    settled = true;
                    caches.match('/index.html').then((cached) => {
                        resolve(cached || new Response('Offline', { status: 503 }));
                    });
                };

                const timeoutId = setTimeout(fallbackToCache, 2500);

                fetch(event.request, { cache: 'no-cache' })
                    .then((response) => {
                        clearTimeout(timeoutId);
                        if (response && response.status === 200) {
                            const clone = response.clone();
                            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone));
                        }
                        if (!settled) {
                            settled = true;
                            resolve(response);
                        }
                    })
                    .catch(() => {
                        clearTimeout(timeoutId);
                        fallbackToCache();
                    });
            })
        );
        return;
    }

    // Network-First for other same-origin requests, fall back to cache
    event.respondWith(
        fetch(event.request)
            .then((response) => response)
            .catch(() => caches.match(event.request).then((res) => res || new Response('Offline', { status: 503 })))
    );
});

// PWA Background Sync API Handler
self.addEventListener('sync', (event) => {
    if (event.tag === 'sync-zenchat-messages') {
        event.waitUntil(flushOutboxInBackground());
    }
});

async function flushOutboxInBackground() {
    try {
        const queued = await db.outbox.orderBy("createdAt").toArray();
        if (!queued || queued.length === 0) return;

        const tokenObj = await db.settings.get("token");
        const apiUrlObj = await db.settings.get("apiUrl");
        
        if (!tokenObj?.value) return;
        
        const rawUrl = apiUrlObj?.value || "";
        const baseUrl = rawUrl.replace(/\/$/, "");

        const response = await fetch(`${baseUrl}/api/chats/offline-sync`, {
            method: 'POST',
            body: JSON.stringify({ messages: queued }),
            headers: {
                'Authorization': `Bearer ${tokenObj.value}`,
                'Content-Type': 'application/json'
            }
        });

        if (response.ok) {
            console.log("[SW] Background sync completed successfully!");
            const idsToDelete = queued.map(item => item.id);
            await db.outbox.bulkDelete(idsToDelete);
        } else {
            console.error("[SW] Background sync response not OK:", response.status);
        }
    } catch (err) {
        console.error("[SW] Background sync failed:", err);
    }
}
