// ============================================================================
// iPosters — единый API-клиент (замена прямых запросов к Supabase).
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

// Ключ в localStorage, где лежит текущая сессия
const STORAGE_KEY = 'iposters_session';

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
            body: body !== null ? JSON.stringify(body) : undefined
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
// ХЕЛПЕРЫ: УДАЛЕНИЕ И СОХРАНЕНИЕ
// ---------------------------------------------------------------------------

// Удалить статью (свою; админ kapibara — любую)
export async function deletePostOnServer(postId) {
    const r = await apiFetch('/api/posts/delete', { method: 'POST', body: { postId }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось удалить статью');
    return true;
}

// Удалить комментарий (свой; админ kapibara — любой)
export async function deleteCommentOnServer(commentId) {
    const r = await apiFetch('/api/comments/delete', { method: 'POST', body: { commentId }, auth: true });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось удалить комментарий');
    return true;
}

// Сохранить/обновить статью через /api/publish (id передаётся при редактировании)
export async function saveArticleChanges({ id = null, title, text, image }) {
    const r = await apiFetch('/api/publish', {
        method: 'POST',
        body: { id, title, text, image },
        auth: true
    });
    if (!r.ok) throw new Error(r.data?.error || 'Не удалось сохранить статью');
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
const POSTS_CACHE_KEY = 'iposters_cache_posts_v2';
const POSTS_FRESH_MS = 60 * 1000;       // моложе минуты — сеть можно не дёргать
const POSTS_STALE_MS = 10 * 60 * 1000;  // старше 10 минут — считаем протухшим

let postsInflight = null;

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

// Быстрый взгляд: есть ли вообще кэш (чтобы не показывать лоадер)
export function peekPostsCache() {
    const hit = readPostsCache();
    return hit ? hit.data : null;
}

async function fetchPostsFromNetwork() {
    const r = await apiFetch('/api/posts');
    if (!r.ok || !Array.isArray(r.data)) throw new Error('Не удалось загрузить ленту');
    writePostsCache(r.data);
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

function userPageCacheKey(userId) { return `iposters_up_${userId}`; }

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
