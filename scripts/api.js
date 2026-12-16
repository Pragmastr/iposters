// ============================================================================
// iPosting — единый API-клиент (замена прямых запросов к Supabase).
//
// Браузер больше НИКОГДА не обращается к Supabase напрямую: ключи,
// RLS-политики и правила доступа остались на бэкенде pro-info-api (Render).
// Здесь живут:
//   1) Хранилище сессии (localStorage) + авторизация через /api/auth/*;
//   2) Дроп-ин замена supabase-js: объект `supabase` с методами
//      auth.getSession / getUser / signUp / signInWithPassword /
//      updateUser / signOut — старый код почти не меняется;
//   3) Хелперы apiFetch и функции для закладок, подписок, профилей,
//      удаления постов и комментариев.
// ============================================================================

export const API_BASE = 'https://pro-info-api.onrender.com';

// ---------------------------------------------------------------------------
// 🛡 БЕЗОПАСНОСТЬ: экранирование HTML и санитайзер статей (анти-XSS)
// ---------------------------------------------------------------------------
// Универсальное экранирование для ЛЮБОЙ подстановки в innerHTML:
// заголовки, имена авторов, тексты комментариев, значения атрибутов.
export function escapeHtml(text) {
    return String(text === null || text === undefined ? '' : text)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

// Проверка ссылки на картинку: только http(s), относительный путь от корня
// или data:image (их вставляет буфер обмена). javascript: и прочее — мимо.
export function isSafeImageUrl(url) {
    if (typeof url !== 'string' || !url) return false;
    const v = url.trim();
    if (/^https?:\/\//i.test(v) || v.startsWith('/')) return true;
    if (/^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(v)) return true;
    return false;
}

// Тексты статей — нарочно HTML (rich-редактор даёт жирный, размеры шрифта,
// картинки и карусели), поэтому полностью вырезать теги нельзя. Делаем
// белый список: разрешённые теги форматирования остаются, всё опасное
// (script/iframe/on*/javascript: и т.п.) вырезается ДО вставки в DOM.
const SANITIZE_ALLOWED_TAGS = new Set([
    'P', 'DIV', 'SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'INS',
    'BR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE',
    'FONT', 'IMG', 'A', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH',
    'PRE', 'CODE', 'HR', 'SECTION', 'ARTICLE', 'FIGURE', 'FIGCAPTION',
    'SMALL', 'SUB', 'SUP'
]);
// Эти теги удаляются ЦЕЛИКОМ вместе с содержимым
const SANITIZE_KILL_TAGS = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'BASE',
    'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'SVG', 'MATH',
    'NOSCRIPT', 'TEMPLATE', 'FRAME', 'FRAMESET', 'APPLET', 'AUDIO', 'VIDEO',
    'CANVAS', 'TRACK', 'SOURCE'
]);
// Атрибуты, которые можно оставить (стили оформления rich-редактора)
const SANITIZE_ALLOWED_ATTRS = new Set([
    'style', 'color', 'size', 'face', 'src', 'alt', 'title', 'width', 'height',
    'href', 'target', 'rel', 'colspan', 'rowspan', 'align', 'class', 'id', 'data-index'
]);

function sanitizeStyleValue(styleValue) {
    if (!styleValue) return '';
    // Опасные конструкции внутри style: expression(), javascript:,
    // behavior/-moz-binding, @import и position:fixed/absolute/ sticky —
    // чтобы вставленный HTML не мог нарисовать поверх сайта оверлей.
    if (/expression\s*\(|javascript\s*:|vbscript\s*:|behavior\s*:|-moz-binding|@import|position\s*:\s*(fixed|absolute|sticky)/i.test(styleValue)) {
        return '';
    }
    return styleValue;
}

function sanitizeAttrs(el) {
    Array.from(el.attributes).forEach(attr => {
        const name = attr.name.toLowerCase();
        // 1) все on*-обработчики (onclick, onerror...) — всегда вон
        if (name.startsWith('on')) { el.removeAttribute(attr.name); return; }
        // 2) атрибут не в белом списке — вон
        if (!SANITIZE_ALLOWED_ATTRS.has(name)) { el.removeAttribute(attr.name); return; }
        // 3) src — только безопасные картинки
        if (name === 'src' && !isSafeImageUrl(attr.value)) {
            el.removeAttribute(attr.name);
            return;
        }
        // 4) href — только http(s)/относительный, никакого javascript:
        if (name === 'href') {
            const v = (attr.value || '').trim();
            if (/^\s*(javascript|vbscript|data)\s*:/i.test(v)) {
                el.setAttribute('href', '#');
            }
            return;
        }
        // 5) style — вычищаем опасные конструкции, безопасные оставляем
        if (name === 'style') {
            el.setAttribute('style', sanitizeStyleValue(attr.value));
        }
    });
    // Внешние ссылки всегда открываем безопасно
    if (el.tagName === 'A' && el.getAttribute('target') === '_blank' && !el.getAttribute('rel')) {
        el.setAttribute('rel', 'noopener noreferrer');
    }
}

function sanitizeDom(node) {
    let child = node.firstChild;
    while (child) {
        const next = child.nextSibling; // запоминаем ДО модификаций
        if (child.nodeType === 1) {          // элемент
            const tag = child.tagName.toUpperCase();
            if (SANITIZE_KILL_TAGS.has(tag)) {
                child.remove();               // опасный тег — целиком
            } else if (!SANITIZE_ALLOWED_TAGS.has(tag)) {
                sanitizeDom(child);          // чужой тег — сначала чистим детей
                while (child.firstChild) node.insertBefore(child.firstChild, child);
                child.remove();              // ...затем «разворачиваем» его
            } else {
                sanitizeAttrs(child);         // разрешённый — чистим атрибуты
                sanitizeDom(child);
            }
        } else if (child.nodeType === 8) {  // HTML-комментарий — вон
            child.remove();
        }
        child = next;
    }
}

// Главная функция: чистит HTML статьи перед вставкой в innerHTML.
// Работает через DOMParser (настоящий браузерный парсер, а не регулярки —
// надёжнее любого «самописного» фильтра). Формат rich-редактора не ломает.
export function sanitizeArticleHtml(html) {
    if (!html || typeof html !== 'string') return '';
    if (typeof DOMParser === 'undefined') return escapeHtml(html); // страховка для старых браузеров
    try {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        sanitizeDom(doc.body);
        return doc.body.innerHTML;
    } catch (e) {
        return escapeHtml(html);
    }
}

// Ключ в localStorage, где лежит текущая сессия
const STORAGE_KEY = 'iposting_session';

// ---------------------------------------------------------------------------
// ХРАНИЛИЩЕ СЕССИИ
// ---------------------------------------------------------------------------

function readStoredSession() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const session = JSON.parse(raw);
        return session && session.access_token ? session : null;
    } catch (e) {
        return null;
    }
}

function saveSession(session) {
    try {
        if (session) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
        } else {
            localStorage.removeItem(STORAGE_KEY);
        }
    } catch (e) { /* приватный режим браузера — просто работаем без сессии */ }
}

// Разовая миграция: если человек уже был залогинен через старый supabase-js,
// переносим его сессию в новый формат, чтобы не логиниться заново
function migrateOldSupabaseSession() {
    try {
        if (readStoredSession()) return;
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;

            const parsed = JSON.parse(localStorage.getItem(key));
            // supabase-js v2 хранит сессию «плоско»; старые версии — в currentSession
            const session = parsed && parsed.currentSession ? parsed.currentSession : parsed;
            if (session && session.access_token && session.user) {
                saveSession({
                    access_token: session.access_token,
                    refresh_token: session.refresh_token,
                    expires_at: session.expires_at || Math.floor(Date.now() / 1000) + (session.expires_in || 3600),
                    user: session.user
                });
                localStorage.removeItem(key);
                return;
            }
        }
    } catch (e) { /* ничего страшного — просто попросят войти заново */ }
}
migrateOldSupabaseSession();

// ---------------------------------------------------------------------------
// ОБНОВЛЕНИЕ ПРОСРОЧЕННОГО ТОКЕНА
// ---------------------------------------------------------------------------

async function refreshSession(session) {
    try {
        const response = await fetch(`${API_BASE}/api/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                access_token: session.access_token,
                refresh_token: session.refresh_token
            })
        });
        if (response.ok) {
            const data = await response.json();
            if (data && data.session) {
                saveSession(data.session);
                return data.session;
            }
        } else if (response.status === 401) {
            // refresh-токен отозван — сессии больше нет
            saveSession(null);
        }
    } catch (e) { /* Render спит или нет сети — вернём старую сессию как есть */ }
    return null;
}

// ---------------------------------------------------------------------------
// АВТОРИЗАЦИЯ (интерфейс как у supabase-js, чтобы не переписывать весь сайт)
// ---------------------------------------------------------------------------

// Если несколько модулей одновременно попросят getSession в момент, когда
// токену пора обновляться, — обновление уйдёт ОДИН раз. Раньше параллельные
// вызовы дважды дёргали refresh одним и тем же токеном, и второй отказ
// мог разлогинить пользователя прямо на ровном месте.
let inflightSession = null;

const auth = {
    // Текущая сессия: { data: { session: {...} } } или { data: { session: null } }
    async getSession() {
        if (inflightSession) return inflightSession;

        const promise = (async () => {
            let session = readStoredSession();
            if (!session) return { data: { session: null } };

            // Токен протухает через час — заранее обновляем его по refresh-токену
            const nowSec = Math.floor(Date.now() / 1000);
            const expiresAt = session.expires_at || 0;
            if (session.refresh_token && expiresAt - 60 < nowSec) {
                const fresh = await refreshSession(session);
                if (fresh) session = fresh;
            }

            return { data: { session } };
        })();

        inflightSession = promise;
        try {
            return await promise;
        } finally {
            if (inflightSession === promise) inflightSession = null;
        }
    },

    // Текущий пользователь: { data: { user } }
    async getUser() {
        const { data: { session } } = await this.getSession();
        return { data: { user: session ? session.user : null } };
    },

    // РЕГИСТРАЦИЯ (аналог supabase.auth.signUp)
    async signUp({ email, password, options }) {
        try {
            const response = await fetch(`${API_BASE}/api/auth/signup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    email,
                    password,
                    username: options?.data?.display_name || options?.data?.name || '',
                    emailRedirectTo: options?.emailRedirectTo || window.location.origin
                })
            });
            const result = await response.json().catch(() => ({}));

            if (!response.ok) {
                return { data: { user: null, session: null }, error: { message: result.error || 'Ошибка регистрации' } };
            }
            // Сессия вернётся, только если в Supabase выключено подтверждение почты
            if (result.session) saveSession(result.session);
            return { data: { user: result.user || null, session: result.session || null }, error: null };
        } catch (e) {
            return { data: { user: null, session: null }, error: { message: 'Не удалось связаться с сервером' } };
        }
    },

    // ВХОД (аналог supabase.auth.signInWithPassword)
    async signInWithPassword({ email, password }) {
        try {
            const response = await fetch(`${API_BASE}/api/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });
            const result = await response.json().catch(() => ({}));

            if (!response.ok) {
                return { data: { user: null, session: null }, error: { message: result.error || 'Неверный логин или пароль' } };
            }
            if (result.session) saveSession(result.session);
            return { data: { user: result.user || null, session: result.session || null }, error: null };
        } catch (e) {
            return { data: { user: null, session: null }, error: { message: 'Не удалось связаться с сервером' } };
        }
    },

    // СМЕНА ИМЕНИ / ПАРОЛЯ (аналог supabase.auth.updateUser)
    // Поддерживает и { data: {...} }, и { password: '...' }
    async updateUser(attrs) {
        const { data: { session } } = await this.getSession();
        if (!session) {
            return { data: { user: null }, error: { message: 'Вы не авторизованы' } };
        }

        try {
            const response = await fetch(`${API_BASE}/api/auth/update-user`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({
                    data: attrs.data || null,
                    password: attrs.password || null
                })
            });
            const result = await response.json().catch(() => ({}));

            if (!response.ok) {
                return { data: { user: null }, error: { message: result.error || 'Ошибка обновления профиля' } };
            }

            // Обновляем пользователя внутри сохранённой сессии
            session.user = result.user || session.user;
            saveSession(session);
            return { data: { user: session.user }, error: null };
        } catch (e) {
            return { data: { user: null }, error: { message: 'Не удалось связаться с сервером' } };
        }
    },

    // ВЫХОД: отзываем токен на сервере и чистим локальное хранилище
    async signOut() {
        const { data: { session } } = await this.getSession();
        if (session) {
            try {
                await fetch(`${API_BASE}/api/auth/logout`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${session.access_token}` }
                });
            } catch (e) { /* даже если сервер не ответил — локально выходим всё равно */ }
        }
        saveSession(null);
        return { error: null };
    }
};

// Дроп-ин замена прежнего клиента Supabase: код, который раньше писал
// `supabase.auth.getSession()`, продолжает работать без правок.
export const supabase = { auth };

// 🧩 Единая шапка (scripts/header.js — обычный скрипт, не модуль) проверяет
// сессию на КАЖДОЙ странице. Модули исполняются позже обычных скриптов,
// поэтому выкладываем клиента и в window: header.js дождётся его
// коротким опросом и сам переключит «Войти» ↔ чип профиля.
if (typeof window !== 'undefined') {
    window.supabase = supabase;
}

// ---------------------------------------------------------------------------
// УНИВЕРСАЛЬНЫЙ FETCH-ХЕЛПЕР
// ---------------------------------------------------------------------------

// Пример: await apiFetch('/api/bookmarks', { auth: true })
// Возвращает { ok, status, data } — data уже распарсен из JSON (или null).
//
// 🚀 УСКОРЕНИЕ: одинаковые GET-запросы, запущенные параллельно (например,
// список закладок одновременно тянут две вкладки профиля), уходят на сервер
// ОДИН раз — второй вызывающий просто ждёт тот же самый promise.
const inflightGets = new Map();

export async function apiFetch(path, { method = 'GET', body = null, auth: withAuth = false } = {}) {
    const dedupeKey = (method === 'GET' && body === null) ? `GET ${path}` : null;
    if (dedupeKey && inflightGets.has(dedupeKey)) {
        return inflightGets.get(dedupeKey);
    }

    const request = (async () => {
        const headers = {};
        if (body !== null) headers['Content-Type'] = 'application/json';

        if (withAuth) {
            const { data: { session } } = await auth.getSession();
            if (session) headers['Authorization'] = `Bearer ${session.access_token}`;
        }

        const response = await fetch(`${API_BASE}${path}`, {
            method,
            headers,
            body: body !== null ? JSON.stringify(body) : undefined,
            // 🛡 Никогда не берём API-ответ из браузерного кэша — чтобы
            // удалённая или изменённая статья не могла «висеть» в браузере.
            // (Бэкенд теперь тоже шлёт Cache-Control: no-store — это подстраховка.)
            cache: 'no-store'
        });

        let data = null;
        try { data = await response.json(); } catch (e) { data = null; }

        return { ok: response.ok, status: response.status, data };
    })();

    if (dedupeKey) {
        inflightGets.set(dedupeKey, request);
        request.catch(() => { /* ошибка уже дойдёт до вызывающего */ }).finally(() => {
            if (inflightGets.get(dedupeKey) === request) inflightGets.delete(dedupeKey);
        });
    }

    return request;
}

// ---------------------------------------------------------------------------
// ХЕЛПЕРЫ: ЗАКЛАДКИ
// ---------------------------------------------------------------------------

// Закладки текущего пользователя: [{ post_id, created_at }, ...] или null при ошибке
export async function fetchMyBookmarkRows() {
    const r = await apiFetch('/api/bookmarks', { auth: true });
    return r.ok && Array.isArray(r.data) ? r.data : null;
}

// Добавить/убрать закладку. Возвращает { bookmarked: true/false }
export async function toggleBookmarkOnServer(postId) {
    const r = await apiFetch('/api/bookmarks/toggle', { method: 'POST', body: { postId }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Ошибка закладок');
    return r.data;
}

// ---------------------------------------------------------------------------
// ХЕЛПЕРЫ: ПОДПИСКИ
// ---------------------------------------------------------------------------

// Мои подписки: [{ following_id, created_at }, ...] или null при ошибке
export async function fetchMyFollowRows() {
    const r = await apiFetch('/api/follows/list', { auth: true });
    return r.ok && Array.isArray(r.data) ? r.data : null;
}

// Подписан ли я на targetUserId? (гостю — false)
export async function isFollowingOnServer(targetUserId) {
    const r = await apiFetch(`/api/follows/check?targetUserId=${encodeURIComponent(targetUserId)}`, { auth: true });
    return !!(r.ok && r.data && r.data.following);
}

// Подписаться/отписаться. Возвращает { following: true/false }
export async function toggleFollowOnServer(targetUserId) {
    const r = await apiFetch('/api/follows/toggle', { method: 'POST', body: { targetUserId }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Ошибка подписок');
    return r.data;
}

// Счётчики подписчиков/подписок любого пользователя (публично)
export async function fetchFollowCounts(userId) {
    const r = await apiFetch(`/api/follows/count/${encodeURIComponent(userId)}`);
    if (r.ok && r.data && typeof r.data.followers === 'number') return r.data;
    return { followers: 0, following: 0 };
}

// ---------------------------------------------------------------------------
// ХЕЛПЕРЫ: ПРОФИЛИ
// ---------------------------------------------------------------------------

// Профиль пользователя: { username, created_at } или null, если строки нет
export async function fetchProfileRow(userId) {
    const r = await apiFetch(`/api/profiles/${encodeURIComponent(userId)}`);
    if (!r.ok || !r.data || r.data.profile === null) return null;
    return r.data;
}

// Имена по списку id: { id: username }
export async function fetchProfileNames(userIds) {
    if (!userIds || !userIds.length) return {};
    const r = await apiFetch('/api/profiles/names', { method: 'POST', body: { ids: userIds } });
    return r.ok && r.data ? r.data : {};
}

// Моя статистика для шапки профиля: { followers, bookmarks } или null
export async function fetchMyStats() {
    const r = await apiFetch('/api/me/stats', { auth: true });
    return r.ok && r.data ? r.data : null;
}

// ---------------------------------------------------------------------------
// ХЕЛПЕРЫ: СООБЩЕСТВА (разделы «как на Пикабу»)
// ---------------------------------------------------------------------------

// Каталог всех сообществ: [{ slug, name, description, members, posts }, ...]
// Сервер кэширует список на минуту — сайдбар главной может звать часто.
// Сетевые сбои не должны валить страницу: вернём пустой список.
export async function fetchCommunities() {
    try {
        const r = await apiFetch('/api/communities');
        return r.ok && Array.isArray(r.data) ? r.data : [];
    } catch (e) {
        return [];
    }
}

// Создать сообщество. Возвращает { slug, name, ... } нового сообщества
export async function createCommunity({ name, description }) {
    const r = await apiFetch('/api/communities', { method: 'POST', body: { name, description }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось создать сообщество');
    return r.data.community;
}

// ✏️ Изменить сообщество (название/описание): PATCH на бэкенд.
// Права (владелец или админ) проверяет сервер; кэши он же и сбрасывает.
// Возвращает { success, community }
export async function updateCommunity(slug, { name, description }) {
    const r = await apiFetch(`/api/communities/slug/${encodeURIComponent(slug)}`, {
        method: 'PATCH',
        body: { name, description },
        auth: true
    });
    if (!r.ok) throw new Error((r.data && r.data.error) || 'Не удалось сохранить сообщество');
    return r.data;
}

// Информация о сообществе по slug: { slug, name, description, members, posts }
export async function fetchCommunityInfo(slug) {
    const r = await apiFetch(`/api/communities/slug/${encodeURIComponent(slug)}`);
    if (!r.ok) throw new Error((r.data && r.data.error) || 'Сообщество не найдено');
    return r.data;
}

// Вступить/выйти (toggle). Возвращает { joined: true/false }
export async function toggleCommunityMembership(slug) {
    const r = await apiFetch('/api/communities/join', { method: 'POST', body: { slug }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось изменить участие');
    return r.data;
}

// Состоя в сообществе? (гостю и при сбое сети — false)
export async function amCommunityMember(slug, userId) {
    if (!userId) return false;
    try {
        const r = await apiFetch(`/api/communities/member?slug=${encodeURIComponent(slug)}&userId=${encodeURIComponent(userId)}`);
        return !!(r.ok && r.data && r.data.joined);
    } catch (e) {
        return false;
    }
}

// Мои сообщества: [{ slug, name }, ...] — для селекта в редакторе поста.
// Ошибка сети = просто «пока не состоою нигде».
export async function fetchMyCommunities(userId) {
    if (!userId) return [];
    try {
        const r = await apiFetch(`/api/communities/mine?userId=${encodeURIComponent(userId)}`);
        return r.ok && r.data && Array.isArray(r.data.communities) ? r.data.communities : [];
    } catch (e) {
        return [];
    }
}

// ---------------------------------------------------------------------------
// ХЕЛПЕРЫ: УДАЛЕНИЕ И СОХРАНЕНИЕ
// ---------------------------------------------------------------------------

// Удалить статью (свою; админ kapibara — любую)
export async function deletePostOnServer(postId) {
    const r = await apiFetch('/api/posts/delete', { method: 'POST', body: { postId }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось удалить пост');
    // 🚀 Статьи больше нет — локальные кэши ленты и страниц аккаунтов
    // больше не имеют права показывать её. Без этого удалённая статья
    // могла «висеть» на главной ещё целую минуту.
    invalidatePostsCache();
    invalidateAllUserPageCaches();
    return true;
}

// Удалить комментарий (свой; админ kapibara — любой)
export async function deleteCommentOnServer(commentId) {
    const r = await apiFetch('/api/comments/delete', { method: 'POST', body: { commentId }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось удалить комментарий');
    // 🚀 Комменты меняют счётчики карточек в ленте — сбрасываем кэши,
    // чтобы числа обновились при следующем заходе
    invalidatePostsCache();
    invalidateAllUserPageCaches();
    return true;
}

// Сохранить/обновить статью через /api/publish (id передаётся при редактировании)
export async function saveArticleChanges({ id = null, title, text, image }) {
    const r = await apiFetch('/api/publish', {
        method: 'POST',
        body: { id, title, text, image },
        auth: true
    });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось сохранить пост');
    // 🚀 Статья изменена — сбрасываем локальные кэши, чтобы в ленте и
    // профилях не показывалась старая версия
    invalidatePostsCache();
    invalidateAllUserPageCaches();
    return true;
}

// ============================================================================
// 🚀 УСКОРИТЕЛЬ САЙТА
//   1) Keep-alive: пингуем /api/health каждые 13 минут, пока открыта любая
//      страница — бесплатный бэкенд на Render не успевает заснуть
//      (его cold start = 30-60 секунд ожидания для всех);
//   2) SWR-кэш ленты постов: повторное открытие главной/профиля рисуется
//      мгновенно из localStorage, а сеть обновляет данные молча;
//   3) Комбинированная загрузка страницы аккаунта (1 запрос вместо 4)
//      с предзагрузкой при наведении на имя автора — профиль открывается
//      сразу, без белого экрана.
// ============================================================================

// --- 1. KEEP-ALIVE ДЛЯ RENDER ---------------------------------------------
// api.js подключён на всех страницах сайта, поэтому пингер живёт здесь:
// пока у кого-то открыт сайт, сервер остаётся горячим для всех остальных.
function pingBackend() {
    try {
        fetch(`${API_BASE}/api/health`, { method: 'GET', cache: 'no-store', keepalive: true })
            .catch(() => { /* сервер спит или нет сети — ничего не делаем */ });
    } catch (e) { /* ignore */ }
}
pingBackend(); // разогрев сразу при открытии любой страницы
document.addEventListener('visibilitychange', () => { if (!document.hidden) pingBackend(); });
setInterval(pingBackend, 13 * 60 * 1000); // каждые 13 минут — раньше 15-минутного сна Render

// --- 2. SWR-КЭШ ЛЕНТЫ ПОСТОВ (stale-while-revalidate) ----------------------
const POSTS_CACHE_KEY = 'iposting_cache_posts_v2';
const POSTS_FRESH_MS = 60 * 1000;       // моложе минуты — сеть можно не дёргать
const POSTS_STALE_MS = 10 * 60 * 1000;  // старше 10 минут — считаем протухшим

let postsInflight = null;

// Счётчик версий кэша: если статью удалили/изменили, пока в фоне летел
// запрос ленты, старый ответ НЕ перезапишет кэш поверх инвалидации.
let postsCacheVersion = 0;

function readPostsCache() {
    try {
        const raw = localStorage.getItem(POSTS_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.data)) return null;
        if (Date.now() - parsed.ts > POSTS_STALE_MS) return null;
        return parsed;
    } catch (e) { return null; }
}

function writePostsCache(data) {
    try {
        const raw = JSON.stringify({ ts: Date.now(), data });
        // Лимит localStorage ~5 МБ: гигантские ленты не пишем, чтобы не ронять браузер
        if (raw.length < 4.5 * 1024 * 1024) localStorage.setItem(POSTS_CACHE_KEY, raw);
    } catch (e) { /* приватный режим/переполнение — просто работаем без кэша */ }
}

// 🚀 СБРОС КЭША ЛЕНТЫ. Вызывается после удаления/правки статей (см. хелперы
// выше): главная и профиль обязаны грузить данные заново из сети — именно
// так побеждаем «удалил статью, а она всё ещё висит в ленте».
export function invalidatePostsCache() {
    postsCacheVersion++; // летящие фоновые ответы больше не перезапишут кэш
    try { localStorage.removeItem(POSTS_CACHE_KEY); } catch (e) { /* ignore */ }
}

// Быстрый взгляд: есть ли вообще кэш (чтобы не показывать лоадер)
export function peekPostsCache() {
    const hit = readPostsCache();
    return hit ? hit.data : null;
}

async function fetchPostsFromNetwork() {
    const version = postsCacheVersion; // фиксируем версию на момент запроса
    const r = await apiFetch('/api/posts');
    if (!r.ok || !Array.isArray(r.data)) throw new Error('Не удалось загрузить ленту');
    // Перезаписываем кэш только если с момента запроса данные не инвалидировали
    if (version === postsCacheVersion) writePostsCache(r.data);
    return r.data;
}

// Возвращает массив одобренных постов по схеме stale-while-revalidate:
//   • кэш свежий (до минуты) → отвечаем мгновенно, сеть не трогаем;
//   • кэш устарел → отвечаем им же СРАЗУ, сетевой запрос обновляет кэш
//     молча и по готовности вызывает onRefresh (только если данные изменились);
//   • кэша нет → честно ждём сеть (параллельные вызовы дедупятся).
export async function fetchApprovedPosts({ onRefresh = null } = {}) {
    const hit = readPostsCache();
    const age = hit ? Date.now() - hit.ts : Infinity;

    if (hit && age <= POSTS_FRESH_MS) return hit.data;

    if (hit) {
        // Отдаём кэш немедленно, сеть пускаем фоном (один запрос на всех)
        if (!postsInflight) {
            postsInflight = fetchPostsFromNetwork()
                .then(fresh => {
                    const latest = peekPostsCache();
                    const changed = !latest || JSON.stringify(latest) !== JSON.stringify(fresh);
                    if (changed) {
                        writePostsCache(fresh);
                        if (typeof onRefresh === 'function') onRefresh(fresh);
                    }
                })
                .catch(() => { /* сеть не ответила — кэш остаётся как есть */ })
                .finally(() => { postsInflight = null; });
        }
        return hit.data;
    }

    if (!postsInflight) {
        postsInflight = fetchPostsFromNetwork()
            .finally(() => { postsInflight = null; });
    }
    return postsInflight;
}

// --- 3. СТРАНИЦА АККАУНТА ОДНИМ ЗАПРОСОМ (+ предзагрузка) -----------------
const USER_PAGE_TTL_MS = 60 * 1000;
const userPageInflight = new Map();

function userPageCacheKey(userId) { return `iposting_up_${userId}`; }

function readUserPageCache(userId) {
    try {
        const raw = sessionStorage.getItem(userPageCacheKey(userId));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || Date.now() - parsed.ts > USER_PAGE_TTL_MS) return null;
        return parsed.data;
    } catch (e) { return null; }
}

// Сбрасываем кэш страницы аккаунта (социальные переключения меняют подписку)
export function invalidateUserPageCache(userId) {
    try { sessionStorage.removeItem(userPageCacheKey(userId)); } catch (e) { /* ignore */ }
    userPageInflight.delete(userId);
}

// 🚀 СБРОС ВСЕХ КЭШЕЙ СТРАНИЦ АККАУНТОВ. В них лежат посты авторов —
// после удаления или правки статьи эти страницы тоже обязаны грузиться
// заново, иначе на user.html?id=... продолжала бы висеть старая версия.
export function invalidateAllUserPageCaches() {
    try {
        Object.keys(sessionStorage)
            .filter(key => key.indexOf('iposting_up_') === 0)
            .forEach(key => sessionStorage.removeItem(key));
    } catch (e) { /* ignore */ }
    userPageInflight.clear();
}

// Один комбинированный запрос вместо четырёх: профиль + подписчики +
// состояние подписки + посты автора. sessionStorage переживает переход
// по ссылке — поэтому предзагрузка при наведении реально ускоряет клик.
export async function fetchUserPage(userId) {
    const cached = readUserPageCache(userId);
    if (cached) return cached;

    if (userPageInflight.has(userId)) return userPageInflight.get(userId);

    const promise = (async () => {
        const headers = {};
        const { data: { session } } = await auth.getSession();
        if (session) headers['Authorization'] = `Bearer ${session.access_token}`;

        const response = await fetch(`${API_BASE}/api/user-page/${encodeURIComponent(userId)}`, { headers });
        if (!response.ok) throw new Error('Профиль временно недоступен');
        const data = await response.json();

        try {
            sessionStorage.setItem(userPageCacheKey(userId), JSON.stringify({ ts: Date.now(), data }));
        } catch (e) { /* не влезло — просто без предзагрузки */ }
        return data;
    })();

    userPageInflight.set(userId, promise);
    promise.catch(() => { /* ошибка дойдёт до вызывающего */ }).finally(() => {
        if (userPageInflight.get(userId) === promise) userPageInflight.delete(userId);
    });
    return promise;
}

// Предзагрузка страницы аккаунта при наведении курсора/пальца на имя автора:
// к моменту клика данные уже лежат в sessionStorage — профиль открывается
// мгновенно, без белого экрана.
document.addEventListener('pointerover', (e) => {
    const link = e.target && e.target.closest ? e.target.closest('a[href*="user.html?id="]') : null;
    if (!link) return;
    try {
        const url = new URL(link.getAttribute('href'), window.location.origin);
        const id = url.searchParams.get('id');
        if (!id) return;
        const run = window.requestIdleCallback || (fn => setTimeout(fn, 250));
        run(() => {
            if (readUserPageCache(id)) return; // уже прогрето
            fetchUserPage(id).catch(() => { /* тихо: это лишь предзагрузка */ });
        });
    } catch (err) { /* кривая ссылка — игнорируем */ }
}, { capture: true, passive: true });
