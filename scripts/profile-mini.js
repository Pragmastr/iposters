// ============================================================================
// 👤 КАРТОЧКА ПРОФИЛЯ В ПРАВОЙ КОЛОНКЕ ГЛАВНОЙ («как у Пикабу»)
//
// Самый верхний блок правого сайдбара: аватар-буква, имя и вся статистика
// пользователя — посты, лайки, просмотры, комментарии, подписчики, закладки.
//
//   • Гость видит аккуратную плашку «Войдите» — статистика появляется
//     сразу после входа, кнопка открывает общую модалку авторизации.
//   • 🚀 Скорость: цифры кэшируются в localStorage на минуту (SWR) —
//     повторное открытие главной рисует карточку мгновенно, сеть лишь
//     молча обновляет значения в фоне.
//   • Данные: /api/my-articles (посты/лайки/просмотры/комменты) и
//     /api/me/stats (подписчики/закладки) — оба с серверным кэшем.
// ============================================================================

import { supabase, API_BASE, escapeHtml, fetchMyStats } from './api.js';

const MINI_CACHE_KEY = 'iposting_profile_mini_v1';
const MINI_TTL_MS = 60 * 1000; // минуту — и в кэше, и в телефоне всё свежо

const wrap = document.getElementById('profile-mini');
if (wrap) init();

function readMiniCache(userId) {
    try {
        const raw = localStorage.getItem(MINI_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.uid !== userId) return null;
        if (Date.now() - parsed.ts > 10 * 60 * 1000) return null; // совсем старое — в мусор
        return parsed;
    } catch (e) { return null; }
}

function writeMiniCache(userId, name, stats) {
    try {
        localStorage.setItem(MINI_CACHE_KEY, JSON.stringify({
            uid: userId, ts: Date.now(), name, stats
        }));
    } catch (e) { /* приватный режим — живём без кэша */ }
}

async function init() {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) { renderGuest(); return; }

    const name = user.user_metadata?.display_name ||
        user.user_metadata?.name ||
        user?.email?.split('@')[0] || 'Аноним';

    // 🚀 Мгновенный кадр из кэша, если ему меньше минуты
    const cached = readMiniCache(user.id);
    if (cached && Date.now() - cached.ts <= MINI_TTL_MS) {
        renderUser(name, cached.stats || {});
        return; // свежее как надо — сеть не дёргаем
    }
    if (cached) renderUser(cached.name || name, cached.stats || {}); // старый, но рисуем сразу

    // Цифры: два запроса параллельно, оба на сервере кэшируются
    const [articles, myStats] = await Promise.all([
        fetch(`${API_BASE}/api/my-articles?userId=${encodeURIComponent(user.id)}`)
            .then(r => (r.ok ? r.json() : []))
            .catch(() => []),
        fetchMyStats().catch(() => null)
    ]);

    const posts = Array.isArray(articles) ? articles : [];
    const stats = {
        posts: posts.length,
        likes: posts.reduce((s, p) => s + (p.real_likes || 0), 0),
        views: posts.reduce((s, p) => s + (p.viewCount || 0), 0),
        // 🐛 ФИКС «0 комментов»: раньше сюда падала сумма комментов ПОД
        // постами пользователя — у большинства это ноль, хотя сами они
        // пишут активно. /api/me/stats теперь присылает comments_written —
        // сколько комментариев НАПИСАЛ сам пользователь (бэкенд считает
        // по таблице comments). Старый подсчёт остаётся запасным вариантом.
        comments: (myStats && typeof myStats.comments_written === 'number')
            ? myStats.comments_written
            : posts.reduce((s, p) => s + (p.commentCount || 0), 0),
        followers: (myStats && myStats.followers) || 0,
        bookmarks: (myStats && myStats.bookmarks) || 0
    };

    writeMiniCache(user.id, name, stats);
    renderUser(name, stats);
}

// ----------------------------------------------------------------------------
// Гость: плачка с приглашением войти
// ----------------------------------------------------------------------------
function renderGuest() {
    wrap.innerHTML = `
        <div class="profile-mini__guest">
            <span class="profile-mini__guest-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" /></svg>
            </span>
            <p class="profile-mini__guest-text">Войдите — и здесь появится ваша статистика: посты, лайки, просмотры и подписчики.</p>
            <button type="button" class="profile-mini__login" onclick="if (window.openAuthModal) openAuthModal()">
                Войти в аккаунт
            </button>
        </div>`;
}

// ----------------------------------------------------------------------------
// Авторизованный: аватар, имя, сетка статистики
// ----------------------------------------------------------------------------
function renderUser(name, stats) {
    const letter = escapeHtml((name || '?').trim().charAt(0).toUpperCase() || '?');
    const cells = [
        ['Посты', stats.posts],
        ['Лайки', stats.likes],
        ['Просмотры', stats.views],
        ['Комменты', stats.comments],
        ['Подписчики', stats.followers],
        ['Закладки', stats.bookmarks]
    ];

    wrap.innerHTML = `
        <div class="profile-mini__head">
            <span class="profile-mini__avatar" aria-hidden="true">${letter}</span>
            <a class="profile-mini__name" href="profile.html" title="${escapeHtml(name)}">${escapeHtml(name)}</a>
            <a class="profile-mini__gear" href="settings.html" title="Настройки" aria-label="Настройки">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.63-.07.94 0 .31.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.49-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" /></svg>
            </a>
        </div>
        <div class="profile-mini__grid">
            ${cells.map(([label, value]) => `
                <div class="profile-mini__cell" title="${label}: ${Number(value || 0).toLocaleString('ru-RU')}">
                    <span class="profile-mini__value">${Number(value || 0).toLocaleString('ru-RU')}</span>
                    <span class="profile-mini__label">${label}</span>
                </div>`).join('')}
        </div>
        <a class="profile-mini__cta" href="profile.html">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" /></svg>
            Открыть профиль
        </a>`;
}
