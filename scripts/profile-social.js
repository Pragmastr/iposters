// ============================================================================
// iPosters — вкладки личного кабинета: «Мои посты», «Закладки», «Подписки».
//
// Подключается только на profile.html. Дергает общий модуль social.js
// (toggleBookmark / toggleFollow) и штатную отрисовку карточек
// renderFilteredPosts, поэтому лайки, комменты и разворачивание постов
// работают во всех трёх разделах как в обычной ленте.
// Все запросы к данным идут через бэкенд на Render (api.js).
// ============================================================================

import { supabase, fetchMyBookmarkRows, fetchMyFollowRows, fetchProfileNames, fetchMyStats, fetchApprovedPosts } from './api.js';

// Какая вкладка открыта сейчас (social.js смотрит сюда,
// чтобы после снятия закладки обновить список)
window.activeProfileTab = 'posts';

// Все одобренные посты сайта — теперь через SWR-кэш из api.js:
// вкладки профиля открываются мгновенно, сеть обновляет данные молча.
async function fetchAllApprovedPosts() {
    window.allApprovedPosts = await fetchApprovedPosts();
    return window.allApprovedPosts;
}

// Имена пользователей по id: сначала бэкенд (таблица profiles),
// потом подстраховка — имя автора из его постов
async function fetchUserNames(userIds) {
    const names = {};
    if (!userIds.length) return names;

    try {
        // Имена берём у нашего бэкенда: POST /api/profiles/names
        const backendNames = await fetchProfileNames(userIds);
        Object.assign(names, backendNames);
    } catch (err) {
        // Бэкенд спит — ниже подстрахуемся постами
    }

    const allPosts = await fetchAllApprovedPosts();
    allPosts.forEach(post => {
        if (!names[post.user_id] && post.author_name) {
            names[post.user_id] = post.author_name;
        }
    });

    return names;
}

// Плашка-уведомление на всю ширину сетки
function fullWidthNotice(html) {
    return `<div style="grid-column: 1 / -1; text-align: center; padding: 48px 20px;">
        ${html}
    </div>`;
}

// Сообщение об ошибке, если бэкенд/таблицы недоступны
function tablesMissingCard(err) {
    const msg = window.escapeHtmlSocial(err?.message || 'ошибка сервера');
    return fullWidthNotice(`
        <span style="font-size: 42px;">🦫</span>
        <h3 style="margin-top: 14px; color: var(--text);">Раздел пока недоступен</h3>
        <p style="opacity: 0.7; margin: 8px 0 0 0;">${msg}</p>
        <p style="opacity: 0.7; margin: 8px 0 0 0;">Проверьте, что бэкенд pro-info-api на Render проснулся, и что в Supabase выполнен скрипт <b>supabase-setup.sql</b>.</p>
    `);
}

// ---------------------------------------------------------------------------
// ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК
// ---------------------------------------------------------------------------
window.switchProfileTab = async function (tab) {
    window.activeProfileTab = tab;

    // Подсветка активной пилюли
    document.querySelectorAll('#profile-tabs .filter-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-profile-tab') === tab);
    });

    // Вкладки «Закладки» и «Подписки» — подборки из всех категорий:
    // если раньше была выбрана категория, сбрасываем её в «Все», чтобы
    // сохранённые посты не пропадали молча из-за невидимого фильтра
    if (tab !== 'posts' && typeof window.resetCategoryFilter === 'function') {
        window.resetCategoryFilter();
    }

    // Заголовок раздела
    const heading = document.getElementById('result');
    if (heading) {
        heading.innerText = tab === 'posts'
            ? 'Мои посты'
            : (tab === 'bookmarks' ? 'Закладки' : 'Подписки');
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return; // checkUserProfile уже редиректит на главную

    const me = session.user;

    if (tab === 'posts') {
        // Штатная загрузка своих постов (включая посты на модерации)
        if (typeof window.loadMyArticles === 'function') window.loadMyArticles();
        return;
    }

    if (tab === 'bookmarks') {
        await renderBookmarksTab(me);
        return;
    }

    await renderFollowsTab(me);
};

// ---------------------------------------------------------------------------
// ВКЛАДКА «ЗАКЛАДКИ»
// ---------------------------------------------------------------------------
async function renderBookmarksTab(me) {
    const grid = document.getElementById('dynamic-cards');
    if (!grid) return;

    let rows = [];
    let dbError = null;

    // 🚀 УСКОРЕНИЕ: закладки и общий список постов летят на сервер
    // ПАРАЛЛЕЛЬНО (раньше — строго друг за другом, это два круга ожидания).
    const postsPromise = fetchAllApprovedPosts().catch(() => []);

    try {
        // Закладки теперь берём у нашего бэкенда: GET /api/bookmarks
        const data = await fetchMyBookmarkRows();
        if (data === null) throw new Error('Бэкенд не ответил');
        rows = data;
    } catch (err) {
        dbError = err;
    }

    if (dbError) {
        grid.innerHTML = tablesMissingCard(dbError);
        return;
    }

    if (rows.length === 0) {
        grid.innerHTML = fullWidthNotice(`
            <span style="font-size: 42px;">🔖</span>
            <h3 style="margin-top: 14px; color: var(--text);">В закладках пока пусто</h3>
            <p style="opacity: 0.6; margin: 8px 0 0 0;">Нажмите «🔖 В закладки» под любым постом — он появится здесь.</p>
        `);
        return;
    }

    const savedIds = rows.map(r => r.post_id);
    const allPosts = await postsPromise;
    // Показываем только живые опубликованные посты
    const savedPosts = allPosts.filter(post => savedIds.includes(post.id));

    const missingCount = savedIds.length - savedPosts.length;

    if (savedPosts.length === 0) {
        grid.innerHTML = fullWidthNotice(`
            <span style="font-size: 42px;">🙈</span>
            <h3 style="margin-top: 14px; color: var(--text);">Сохранённые посты недоступны</h3>
            <p style="opacity: 0.6; margin: 8px 0 0 0;">${missingCount} из закладок скрыто: пост на модерации или удалён автором.</p>
        `);
        return;
    }

    // Обычная лента сохранённых постов: лайки и комменты работают
    window.allPostsData = savedPosts;
    window.displayedCount = savedPosts.length;
    // Цифры на пилюлях категорий покажут состав закладок по темам
    if (typeof window.refreshCategoryCounters === 'function') window.refreshCategoryCounters();
    // Дожидаемся отрисовки: она затирает сетку, поэтому плашку о скрытых
    // закладках вставляем только после неё
    await window.renderFilteredPosts(savedPosts);

    // Пометка о скрытых закладках (пост удалён/на модерации)
    if (missingCount > 0) {
        grid.insertAdjacentHTML('afterbegin', `
            <p style="grid-column: 1 / -1; color: var(--muted); font-size: 13px; margin: 0; padding: 8px 12px;
                      background: var(--accent-soft); border-radius: var(--radius-s);">
                🦫 Ещё ${missingCount} закладок скрыто: эти посты на модерации или удалены.
            </p>
        `);
    }
}

// ---------------------------------------------------------------------------
// ВКЛАДКА «ПОДПИСКИ»
// ---------------------------------------------------------------------------
async function renderFollowsTab(me) {
    const grid = document.getElementById('dynamic-cards');
    if (!grid) return;

    let rows = [];
    let dbError = null;

    // 🚀 УСКОРЕНИЕ: список подписок и все посты сайта грузятся ПАРАЛЛЕЛЬНО
    const postsPromise = fetchAllApprovedPosts().catch(() => []);

    try {
        // Подписки теперь берём у нашего бэкенда: GET /api/follows/list
        const data = await fetchMyFollowRows();
        if (data === null) throw new Error('Бэкенд не ответил');
        rows = data;
    } catch (err) {
        dbError = err;
    }

    if (dbError) {
        grid.innerHTML = tablesMissingCard(dbError);
        return;
    }

    if (rows.length === 0) {
        grid.innerHTML = fullWidthNotice(`
            <span style="font-size: 42px;">👥</span>
            <h3 style="margin-top: 14px; color: var(--text);">Вы пока ни на кого не подписаны</h3>
            <p style="opacity: 0.6; margin: 8px 0 0 0;">Откройте профиль автора из любого поста или комментария и нажмите «Подписаться».</p>
        `);
        return;
    }

    const followedIds = rows.map(r => r.following_id);
    const [names, allPosts] = await Promise.all([
        fetchUserNames(followedIds),
        postsPromise
    ]);

    // Список людей, на которых подписан пользователь
    const listHtml = followedIds.map(uid => {
        const name = names[uid] || 'Аноним';
        const safeName = window.escapeHtmlSocial(name);
        const letter = (name || '?').trim().charAt(0).toUpperCase() || '?';
        return `
            <div class="follow-user-row" style="grid-column: 1 / -1;">
                <a class="follow-user-avatar" href="user.html?id=${uid}" title="Открыть профиль">${letter}</a>
                <a class="follow-user-name" href="user.html?id=${uid}">${safeName}</a>
                <button type="button" class="filter-btn" onclick="window.unfollowFromList('${uid}')">Отписаться</button>
            </div>
        `;
    }).join('');

    // Лента постов всех подписок
    const feedPosts = allPosts.filter(post => followedIds.includes(post.user_id));

    if (feedPosts.length > 0) {
        window.allPostsData = feedPosts;
        window.displayedCount = feedPosts.length;
        // Цифры на пилюлях категорий покажут состав ленты подписок
        if (typeof window.refreshCategoryCounters === 'function') window.refreshCategoryCounters();
        // Дожидаемся отрисовку ленты: grid.innerHTML внутри неё затирает
        // всё содержимое, поэтому список людей вставляем строго ПОСЛЕ
        await window.renderFilteredPosts(feedPosts);
    } else {
        grid.innerHTML = fullWidthNotice(`
            <h3 style="margin: 0; color: var(--text);">У ваших подписок пока нет опубликованных постов</h3>
        `);
    }

    // Список людей показываем над лентой
    grid.insertAdjacentHTML('afterbegin', listHtml);
}

// Отписка прямо из списка: строка исчезает МГНОВЕННО (оптимистично),
// сервер подтверждает в фоне; при ошибке вкладка перерисуется как была.
window.unfollowFromList = async function (targetUserId) {
    const rowEl = document.querySelector(`.follow-user-row [onclick*="${targetUserId}"]`);
    const row = rowEl ? rowEl.closest('.follow-user-row') : null;
    if (row) {
        row.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
        row.style.opacity = '0';
        row.style.transform = 'translateX(20px)';
        setTimeout(() => row.remove(), 200);
    }
    const result = await window.toggleFollow(targetUserId);
    // В любом исходе перерисовываем вкладку: после успеха — уже без строки,
    // после ошибки — строка возвращается на место
    window.switchProfileTab('follows');
};

// ---------------------------------------------------------------------------
// СЧЁТЧИКИ В ШАПКЕ ПРОФИЛЯ («Подписчиков: N · В закладках: M»)
// ---------------------------------------------------------------------------
async function updateMyProfileStats(me) {
    const el = document.getElementById('my-follow-stats');
    if (!el) return;
    try {
        // Оба счётчика теперь приходит одним запросом: GET /api/me/stats
        const stats = await fetchMyStats();
        if (stats) {
            el.innerText = `Подписчиков: ${stats.followers} · В закладках: ${stats.bookmarks}`;

            // Плитки в шапке кабинета
            const followersEl = document.getElementById('pf-followers');
            const bookmarksEl = document.getElementById('pf-bookmarks');
            if (followersEl) followersEl.innerText = stats.followers;
            if (bookmarksEl) bookmarksEl.innerText = stats.bookmarks;
        }
    } catch (err) {
        // Бэкенд спит — строка остаётся пустой, ничего не ломаем
    }
}

// ---------------------------------------------------------------------------
// СТАРТ (только на странице профиля)
// ---------------------------------------------------------------------------
if (document.getElementById('profile-tabs')) {
    (async () => {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) updateMyProfileStats(session.user);
    })();
}
