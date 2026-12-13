// ============================================================================
// iPosters — закладки и подписки (общий модуль для всех страниц).
//
// Подключается на index.html, profile.html, article.html и user.html.
// Работает напрямую с таблицами Supabase:
//   bookmarks (user_id, post_id) — закладки постов;
//   follows   (follower_id, following_id) — подписки на пользователей;
//   profiles  (id, username) — публичные имена (обновляется при входе).
//
// Таблицы создаёт supabase-setup.sql. Пока его не выполнили,
// все функции честно показывают ошибку и не ломают страницу.
// ============================================================================

import { supabase } from './render.js';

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

// Человекопонятная ошибка, если таблицы ещё не созданы
function tableMissingHint(err) {
    const msg = err?.message || 'неизвестная ошибка';
    return `Раздел пока недоступен (${msg}).\nВыполните скрипт supabase-setup.sql в Supabase SQL Editor — он создаёт таблицы закладок, подписок и профилей.`;
}

// ---------------------------------------------------------------------------
// ПРОФИЛИ: при входе обновляем СВОЮ строку в public.profiles,
// чтобы на страницах user.html?id=... всегда было свежее имя.
// Ошибки молча игнорируем — сайт обязан работать и без этой таблицы.
// ---------------------------------------------------------------------------
async function syncMyProfileRow(user) {
    if (!user) return;
    const username =
        user.user_metadata?.display_name ||
        user.user_metadata?.name ||
        (user.email || '').split('@')[0] ||
        'Аноним';

    try {
        await supabase
            .from('profiles')
            .upsert({ id: user.id, username: username }, { onConflict: 'id' });
    } catch (err) {
        // Таблицы может не быть (SQL-скрипт ещё не выполнен) — не страшно
    }
}

// ---------------------------------------------------------------------------
// ЗАКЛАДКИ
// ---------------------------------------------------------------------------

// Загружаем закладки текущего пользователя в кэш (один раз за страницу)
async function loadMyBookmarks(user) {
    if (!user) return;
    try {
        const { data, error } = await supabase
            .from('bookmarks')
            .select('post_id')
            .eq('user_id', user.id);

        if (error) throw error;
        window.myBookmarkIds = (data || []).map(row => row.post_id);
    } catch (err) {
        window.myBookmarkIds = [];
    }
    window.bookmarksLoaded = true;
}

// Обновляет подписи на всех кнопках-закладках, которые есть на странице:
//  - кнопки «🔖 В закладки» на карточках постов;
//  - большая кнопка на странице статьи (#artBookmark).
window.hydrateBookmarkButtons = function () {
    const saved = window.bookmarksLoaded && window.myBookmarkIds.length > 0;

    // Кнопки на карточках (в ленте, профиле, на странице пользователя)
    document.querySelectorAll('.bookmark-btn').forEach(btn => {
        const postId = btn.getAttribute('data-post-id');
        if (!postId) return;
        const inBookmarks = window.myBookmarkIds.includes(postId);
        btn.innerText = inBookmarks ? '🔖 В закладках' : '🔖 В закладки';
        btn.classList.toggle('in-bookmarks', inBookmarks);
        btn.title = inBookmarks ? 'Убрать из закладок' : 'Сохранить в закладки';
    });

    // Кнопка на странице статьи
    const artBtn = document.getElementById('artBookmark');
    if (artBtn && window.currentArticleId) {
        const inBookmarks = window.myBookmarkIds.includes(window.currentArticleId);
        artBtn.innerText = inBookmarks ? '🔖 В закладках' : '🔖 В закладки';
        artBtn.classList.toggle('in-bookmarks', inBookmarks);
        artBtn.style.display = '';
    }
};

// Добавить/убрать пост из закладок (переключатель)
window.toggleBookmark = async function (postId) {
    if (!postId) return;

    // Анониму предлагаем войти — как при публикации поста
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return window.openAuthModal();

    try {
        if (window.myBookmarkIds.includes(postId)) {
            // --- УБРАТЬ ИЗ ЗАКЛАДОК ---
            const { error } = await supabase
                .from('bookmarks')
                .delete()
                .eq('user_id', session.user.id)
                .eq('post_id', postId);
            if (error) throw error;

            window.myBookmarkIds = window.myBookmarkIds.filter(id => id !== postId);
            socialToast('Убрано из закладок', 'info');
        } else {
            // --- ДОБАВИТЬ В ЗАКЛАДКИ ---
            const { error } = await supabase
                .from('bookmarks')
                .insert({ user_id: session.user.id, post_id: postId });
            if (error) throw error;

            window.myBookmarkIds.push(postId);
            socialToast('Сохранено в закладки 🔖');
        }

        window.hydrateBookmarkButtons();

        // Если мы в профиле на вкладке «Закладки» — обновляем список сразу
        if (window.activeProfileTab === 'bookmarks' && typeof window.switchProfileTab === 'function') {
            window.switchProfileTab('bookmarks');
        }
    } catch (err) {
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

        const { data, error } = await supabase
            .from('follows')
            .select('id')
            .eq('follower_id', session.user.id)
            .eq('following_id', targetUserId)
            .limit(1);
        if (error) throw error;
        return !!(data && data.length > 0);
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
        const { data: existing } = await supabase
            .from('follows')
            .select('id')
            .eq('follower_id', session.user.id)
            .eq('following_id', targetUserId)
            .limit(1);

        if (existing && existing.length > 0) {
            // --- ОТПИСАТЬСЯ ---
            const { error } = await supabase
                .from('follows')
                .delete()
                .eq('follower_id', session.user.id)
                .eq('following_id', targetUserId);
            if (error) throw error;

            socialToast('Вы отписались', 'info');
            return { following: false };
        } else {
            // --- ПОДПИСАТЬСЯ ---
            const { error } = await supabase
                .from('follows')
                .insert({ follower_id: session.user.id, following_id: targetUserId });
            if (error) throw error;

            socialToast('Вы подписались ✅');
            return { following: true };
        }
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
    const empty = { followers: 0, following: 0 };
    try {
        const [resFollowers, resFollowing] = await Promise.all([
            supabase.from('follows').select('id', { count: 'exact', head: true }).eq('following_id', userId),
            supabase.from('follows').select('id', { count: 'exact', head: true }).eq('follower_id', userId)
        ]);
        return {
            followers: resFollowers.count || 0,
            following: resFollowing.count || 0
        };
    } catch (err) {
        return empty;
    }
};

// ---------------------------------------------------------------------------
// СТАРТ: синхронизируем свой профиль и подтягиваем закладки.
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

    await syncMyProfileRow(user);
    await loadMyBookmarks(user);
    window.hydrateBookmarkButtons();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initSocial);
} else {
    initSocial();
}
