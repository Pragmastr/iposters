// ============================================================================
// iPosters — публичная страница аккаунта (user.html?id=<uuid>).
//
// Показывает любого пользователя: имя, аватар-букву, статистику
// (посты / лайки / просмотры / подписчики), кнопку «Подписаться»
// и ленту его опубликованных постов.
//
// 🚀 УСКОРЕНИЕ: раньше страница делала ЧЕТЫРЕ запроса (все посты сайта,
// строку профиля, счётчики подписчиков и проверку «подписан ли я»).
// Теперь весь набор приезжает ОДНИМ комбинированным запросом
// /api/user-page/:userId, а при наведении на имя автора данные успевают
// предзагрузиться — после клика профиль открывается практически мгновенно.
// ============================================================================

import { supabase, fetchUserPage } from './api.js';

// Русские названия месяцев для строки «На iPosters с ...»
const MONTHS_RU = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];

// Красивые числа: 12345 -> «12 345»
const formatNumber = (num) => Number(num || 0).toLocaleString('ru-RU');

// ---------------------------------------------------------------------------
// КНОПКА ПОДПИСКИ
// ---------------------------------------------------------------------------
function renderFollowButton(btn, state) {
    if (!btn) return;
    if (state.following) {
        // Подписаны — предлагаем отписаться (нейтральный вид пилюли)
        btn.innerText = 'Отписаться';
        btn.classList.add('active');
    } else {
        btn.innerText = 'Подписаться';
        btn.classList.remove('active');
    }
    btn.style.display = '';
}

function setupFollowButton(btn, myUserId, targetUserId, followersEl, initialFollowing) {
    if (!btn) return;

    // Свой профиль — вместо подписки ведём в личный кабинет
    if (myUserId && myUserId === targetUserId) {
        btn.innerText = 'Мой профиль';
        btn.classList.remove('active');
        btn.style.display = '';
        btn.onclick = () => { window.location.href = 'profile.html'; };
        return;
    }

    // Гостю по клику показываем окно входа
    if (!myUserId) {
        btn.innerText = 'Подписаться';
        btn.style.display = '';
        btn.onclick = () => window.toggleFollow(targetUserId);
        return;
    }

    // Авторизованному — реальное состояние подписки. 🚀 Оно уже приехало
    // в комбинированном ответе /api/user-page — отдельный запрос не нужен.
    const following = initialFollowing === true;
    renderFollowButton(btn, { following });
    btn.onclick = async () => {
        // 🚀 ОПТИМИСТИЧНЫЙ UI: кнопка и счётчик переключаются МГНОВЕННО,
        // сервер подтверждает в фоне; при ошибке — откатываем как было.
        const current = btn.classList.contains('active');
        const next = !current;
        renderFollowButton(btn, { following: next });

        const prevCount = parseInt((followersEl ? followersEl.innerText : '0').replace(/\D+/g, ''), 10) || 0;
        if (followersEl) followersEl.innerText = formatNumber(Math.max(0, prevCount + (next ? 1 : -1)));

        const result = await window.toggleFollow(targetUserId);
        if (!result) {
            // Сервер не смог — откат
            renderFollowButton(btn, { following: current });
            if (followersEl) followersEl.innerText = formatNumber(prevCount);
            return;
        }
        renderFollowButton(btn, result);
        // Сервер прислал точное число подписчиков (в том же ответе!) — доверяем ему
        if (typeof result.followers === 'number' && followersEl) {
            followersEl.innerText = formatNumber(result.followers);
        }
    };
}

// ---------------------------------------------------------------------------
// ГЛАВНАЯ ЛОГИКА СТРАНИЦЫ
// ---------------------------------------------------------------------------
async function initUserPage() {
    const params = new URLSearchParams(window.location.search);
    const targetUserId = params.get('id');

    // Без id делать на странице нечего — отправляем на главную
    if (!targetUserId) {
        window.location.replace('index.html');
        return;
    }

    // 🚀 ОДИН комбинированный запрос вместо четырёх. При наведении на имя
    // автора данные уже были предзагружены — тут просто читаем готовое.
    let pageData = null;
    let loadError = null;
    try {
        pageData = await fetchUserPage(targetUserId);
    } catch (err) {
        loadError = err;
    }

    // Сессия читается мгновенно из localStorage (токен уже свежий —
    // fetchUserPage при необходимости обновил его первым)
    const { data: { session } } = await supabase.auth.getSession();
    const myUserId = session?.user?.id;

    const grid = document.getElementById('dynamic-cards');

    if (loadError || !pageData) {
        if (grid) {
            grid.innerHTML = `
                <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px;">
                    <span style="font-size: 50px;">🦫</span>
                    <h3 style="margin-top: 20px; color: var(--text);">Профиль пока недоступен</h3>
                    <p style="opacity: 0.6;">Бэкенд просыпается — обновите страницу через пару секунд.</p>
                </div>
            `;
        }
        return;
    }

    const profileRow = pageData.profile || null;
    const userPosts = Array.isArray(pageData.posts) ? pageData.posts : [];

    // ---------------------------------------------------------------------------
    // ИМЯ ПОЛЬЗОВАТЕЛЯ
    // 1) таблица profiles; 2) имя автора из его свежего поста; 3) «Аноним»
    // ---------------------------------------------------------------------------
    let userName = profileRow?.username;
    if (!userName) {
        const latestPost = [...userPosts].sort((a, b) =>
            new Date(b.created_at) - new Date(a.created_at)
        )[0];
        userName = latestPost?.author_name || null;
    }

    const notFound = !userName && userPosts.length === 0;
    const displayName = window.escapeHtmlSocial(userName || 'Аноним');

    const nameEl = document.getElementById('user-name');
    const avatarEl = document.getElementById('user-avatar');
    const sinceEl = document.getElementById('user-since');
    const postsTitleEl = document.getElementById('user-posts-title');

    if (nameEl) nameEl.innerText = notFound ? 'Профиль не найден' : (userName || 'Аноним');
    if (avatarEl) {
        const letter = (userName || '?').trim().charAt(0).toUpperCase() || '?';
        avatarEl.innerText = notFound ? '?' : letter;
        avatarEl.title = userName || '';
    }

    document.title = notFound
        ? 'Профиль не найден | iPosters'
        : `${userName || 'Аноним'} | iPosters`;

    // Дата появления на сайте: profiles.created_at или самый ранний пост
    const sinceDate = profileRow?.created_at ||
        userPosts.map(p => p.created_at).sort()[0] ||
        null;
    if (sinceEl) {
        if (sinceDate && !notFound) {
            const d = new Date(sinceDate);
            sinceEl.innerText = `На iPosters с ${MONTHS_RU[d.getMonth()]} ${d.getFullYear()}`;
        } else if (notFound) {
            sinceEl.innerText = 'Пользователь не найден или аккаунт удалён';
        }
    }

    // ---------------------------------------------------------------------------
    // СТАТИСТИКА
    // 🚀 Все цифры (включая подписчиков) приехали одним ответом — блок
    // рисуется сразу, без доезжающих «0» и прыжков чисел.
    // ---------------------------------------------------------------------------
    const postsEl = document.getElementById('up-posts');
    const likesEl = document.getElementById('up-likes');
    const viewsEl = document.getElementById('up-views');
    const followersEl = document.getElementById('up-followers');

    if (postsEl) postsEl.innerText = formatNumber(userPosts.length);
    if (likesEl) likesEl.innerText = formatNumber(userPosts.reduce((s, p) => s + (p.real_likes || 0), 0));
    if (viewsEl) viewsEl.innerText = formatNumber(userPosts.reduce((s, p) => s + (p.viewCount || 0), 0));
    if (followersEl) followersEl.innerText = formatNumber(pageData.followers || 0);

    // Кнопка подписки: состояние подписки тоже приехало в том же ответе
    // (гостю вернулся null — ему просто показываем «Подписаться»)
    if (notFound) {
        const btn = document.getElementById('follow-btn');
        if (btn) btn.style.display = 'none';
    } else {
        setupFollowButton(document.getElementById('follow-btn'), myUserId, targetUserId, followersEl, pageData.isFollowing);
    }

    if (postsTitleEl) {
        postsTitleEl.innerText = userPosts.length > 0
            ? `Посты пользователя (${userPosts.length})`
            : 'Посты пользователя';
    }

    // ---------------------------------------------------------------------------
    // ЛЕНТА ПОСТОВ ПОЛЬЗОВАТЕЛЯ
    // ---------------------------------------------------------------------------
    if (!grid) return;

    if (userPosts.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px;">
                <span style="font-size: 50px;">🏜️</span>
                <h3 style="margin-top: 20px; color: var(--text);">Постов пока нет</h3>
                <p style="opacity: 0.6;">${notFound ? 'Такой аккаунт не существует.' : 'Пользователь ещё ничего не опубликовал.'}</p>
            </div>
        `;
        return;
    }

    // Обычная отрисовка карточек — с лайками, комментами и закладками.
    // displayedCount нужен функции renderFilteredPosts (режим «показать всё»)
    window.displayedCount = userPosts.length;
    window.allPostsData = userPosts;
    if (typeof window.renderFilteredPosts === 'function') {
        window.renderFilteredPosts(userPosts);
    }
}

initUserPage();
