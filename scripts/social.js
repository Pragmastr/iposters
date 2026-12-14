// ============================================================================
// iPosters — закладки и подписки (общий модуль для всех страниц).
//
// Подключается на index.html, profile.html, article.html и user.html.
// С версии «переноса Supabase на бэкенд» работает ТОЛЬКО через API
// нашего сервера на Render:
//   /api/bookmarks, /api/bookmarks/toggle          — закладки постов;
//   /api/follows/check, /api/follows/toggle,
//   /api/follows/count/:userId                    — подписки на пользователей;
//   /api/profiles/...                             — публичные имена.
// Сессию держит api.js (drop-in замена supabase-js).
// ============================================================================

import { supabase, toggleBookmarkOnServer, toggleFollowOnServer, isFollowingOnServer, fetchFollowCounts, fetchMyBookmarkRows, invalidateUserPageCache } from './api.js';

// Кэш id постов, которые текущий пользователь добавил в закладки
window.myBookmarkIds = [];
window.bookmarksLoaded = false;

// Маленькое всплывающее уведомление в углу (в стиле сайта)
function socialToast(title, icon = 'success') {
    if (typeof Swal === 'undefined') return;
    Swal.fire({
        toast: true,
        position: 'top-end',
        icon: icon,
        title: title,
        showConfirmButton: false,
        timer: 1800
    });
}

// Экранирование, чтобы имена пользователей не ломали разметку
window.escapeHtmlSocial = function (text) {
    return String(text || '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
};

// Человекопонятная ошибка, если бэкенд или таблицы недоступны
function tableMissingHint(err) {
    const msg = err?.message || 'неизвестная ошибка';
    return `Раздел пока недоступен (${msg}). Проверьте, что бэкенд pro-info-api на Render проснулся, и что в Supabase выполнен скрипт supabase-setup.sql.`;
}

// ---------------------------------------------------------------------------
// ЗАКЛАДКИ
// ---------------------------------------------------------------------------

// Загружаем закладки текущего пользователя в кэш (один раз за страницу)
async function loadMyBookmarks(user) {
    if (!user) return;
    const rows = await fetchMyBookmarkRows();
    if (rows) {
        window.myBookmarkIds = rows.map(row => row.post_id);
    } else {
        window.myBookmarkIds = [];
    }
    window.bookmarksLoaded = true;
}

// Обновляет подписи на всех кнопках-закладках, которые есть на странице:
//  - пилюли «В закладки» на карточках постов (иконка + подпись);
//  - кнопка на странице статьи (#artBookmark).
// Если внутри кнопки есть .bookmark-btn-label, меняем только подпись —
// иконка и разметка пилюли не затираются.
function setBookmarkLabel(btn, inBookmarks) {
    const label = btn.querySelector('.bookmark-btn-label');
    if (label) {
        label.textContent = inBookmarks ? 'В закладках' : 'В закладки';
    } else {
        btn.innerText = inBookmarks ? '🔖 В закладках' : '🔖 В закладки';
    }
    btn.classList.toggle('in-bookmarks', inBookmarks);
    btn.title = inBookmarks ? 'Убрать из закладок' : 'Сохранить в закладки';
}

window.hydrateBookmarkButtons = function () {
    const saved = window.bookmarksLoaded && window.myBookmarkIds.length > 0;

    // Кнопки на карточках (в ленте, профиле, на странице пользователя)
    document.querySelectorAll('.bookmark-btn').forEach(btn => {
        const postId = btn.getAttribute('data-post-id');
        if (!postId) return;
        setBookmarkLabel(btn, window.myBookmarkIds.includes(postId));
    });

    // Кнопка на странице статьи
    const artBtn = document.getElementById('artBookmark');
    if (artBtn && window.currentArticleId) {
        setBookmarkLabel(artBtn, window.myBookmarkIds.includes(window.currentArticleId));
        artBtn.style.display = '';
    }
};

// Добавить/убрать пост из закладок (переключатель)
window.toggleBookmark = async function (postId) {
    if (!postId) return;

    // Анониму предлагаем войти — как при публикации поста
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return window.openAuthModal();

    // 🚀 ОПТИМИСТИЧНЫЙ UI: плашка «В закладки / В закладках» перекидывается
    // МГНОВЕННО, ещё до ответа сервера. Сервер подтверждает в фоне; если
    // откажет — молча откатываем состояние назад.
    const wasBookmarked = window.myBookmarkIds.includes(postId);
    const setLocalState = (bookmarked) => {
        if (bookmarked) {
            if (!window.myBookmarkIds.includes(postId)) window.myBookmarkIds.push(postId);
        } else {
            window.myBookmarkIds = window.myBookmarkIds.filter(id => id !== postId);
        }
        window.hydrateBookmarkButtons();
    };

    // Мгновенный отклик: меняем кнопку и тост сразу
    setLocalState(!wasBookmarked);
    socialToast(!wasBookmarked ? 'Сохранено в закладки' : 'Убрано из закладок', !wasBookmarked ? 'success' : 'info');

    try {
        const result = await toggleBookmarkOnServer(postId);
        const nowBookmarked = !!result.bookmarked;

        // Сервер authoritative: если его ответ разошёлся с прогнозом — синхронизируемся
        if (nowBookmarked !== !wasBookmarked) setLocalState(nowBookmarked);

        // Если мы в профиле на вкладке «Закладки» — обновляем список сразу
        if (window.activeProfileTab === 'bookmarks' && typeof window.switchProfileTab === 'function') {
            window.switchProfileTab('bookmarks');
        }
    } catch (err) {
        // Сервер не смог — откатываем оптимистичное состояние
        setLocalState(wasBookmarked);
        Swal.fire({
            title: 'Закладки недоступны',
            text: tableMissingHint(err),
            icon: 'error',
            confirmButtonColor: '#41cfff'
        });
    }
};

// ---------------------------------------------------------------------------
// ПОДПИСКИ
// ---------------------------------------------------------------------------

// Подписан ли текущий пользователь на targetUserId?
window.isFollowing = async function (targetUserId) {
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return false;
        return await isFollowingOnServer(targetUserId);
    } catch (err) {
        return false;
    }
};

// Подписаться/отписаться. Возвращает новое состояние { following: true/false }
// или null, если действие не состоялось (нет сессии / ошибка).
window.toggleFollow = async function (targetUserId) {
    if (!targetUserId) return null;

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.openAuthModal();
        return null;
    }

    // На самого себя подписаться нельзя
    if (session.user.id === targetUserId) return null;

    try {
        const result = await toggleFollowOnServer(targetUserId);

        // Кэш страницы этого пользователя больше не актуален (в ней лежит
        // состояние подписки) — сбрасываем, чтобы не показать старьё
        invalidateUserPageCache(targetUserId);

        if (result.following) {
            socialToast('Вы подписались');
        } else {
            socialToast('Вы отписались', 'info');
        }
        return {
            following: !!result.following,
            // 🚀 Число подписчиков приезжает в том же ответе — фронту
            // не нужен второй запрос к /api/follows/count
            followers: typeof result.followers === 'number' ? result.followers : undefined
        };
    } catch (err) {
        Swal.fire({
            title: 'Подписки недоступны',
            text: tableMissingHint(err),
            icon: 'error',
            confirmButtonColor: '#41cfff'
        });
        return null;
    }
};

// Счётчики подписчиков и подписок любого пользователя
// (для публичной страницы аккаунта)
window.countFollows = async function (userId) {
    try {
        return await fetchFollowCounts(userId);
    } catch (err) {
        return { followers: 0, following: 0 };
    }
};

// ---------------------------------------------------------------------------
// СТАРТ: подтягиваем закладки залогиненного пользователя.
// (Свою строку в таблице profiles сервер обновляет сам при входе —
// отдельный запрос из браузера больше не нужен.)
// Запускаем сразу, если страница уже отрисовалась, иначе на DOMContentLoaded.
// ---------------------------------------------------------------------------
async function initSocial() {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
        // Гостям кнопки остаются в состоянии «не в закладках»
        window.hydrateBookmarkButtons();
        return;
    }

    await loadMyBookmarks(user);
    window.hydrateBookmarkButtons();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSocial);
} else {
    initSocial();
}
