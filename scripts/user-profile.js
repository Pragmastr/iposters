// ============================================================================
// iPosters — публичная страница аккаунта (user.html?id=<uuid>).
//
// Показывает любого пользователя: имя, аватар-букву, статистику
// (посты / лайки / просмотры / подписчики), кнопку «Подписаться»
// и ленту его опубликованных постов.
//
// Имя берём из таблицы profiles; если её ещё нет (SQL не выполняли)
// или у пользователя нет строки — подставляем автора из его свежего поста.
// ============================================================================

import { supabase } from './render.js';

const API_BASE = 'https://pro-info-api.onrender.com';

// Русские названия месяцев для строки «На iPosters с ...»
const MONTHS_RU = [
    'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
];

// Красивые числа: 12345 -> «12 345»
const formatNumber = (num) => Number(num || 0).toLocaleString('ru-RU');

// Все одобренные посты (кэш на страницу)
async function fetchAllApprovedPosts() {
    if (window.allApprovedPosts) return window.allApprovedPosts;
    try {
        const response = await fetch(`${API_BASE}/api/posts`);
        window.allApprovedPosts = await response.json();
    } catch (err) {
        console.error('Не удалось загрузить посты:', err.message);
        window.allApprovedPosts = [];
    }
    return window.allApprovedPosts;
}

// Строка профиля из Supabase (может не быть — тогда null)
async function fetchProfileRow(userId) {
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('username, created_at')
            .eq('id', userId)
            .maybeSingle();
        if (error) throw error;
        return data;
    } catch (err) {
        return null;
    }
}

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

function setupFollowButton(btn, myUserId, targetUserId, followersEl) {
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

    // Авторизованному — реальное состояние подписки
    window.isFollowing(targetUserId).then(following => {
        renderFollowButton(btn, { following });
        btn.onclick = async () => {
            const result = await window.toggleFollow(targetUserId);
            if (!result) return;

            renderFollowButton(btn, result);

            // Обновляем счётчик подписчиков на лету
            const counts = await window.countFollows(targetUserId);
            if (followersEl) followersEl.innerText = formatNumber(counts.followers);
        };
    });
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

    // Параллельно тянем посты, строку профиля и свою сессию
    const [allPosts, profileRow, sessionData] = await Promise.all([
        fetchAllApprovedPosts(),
        fetchProfileRow(targetUserId),
        supabase.auth.getSession()
    ]);

    const session = sessionData?.data?.session;
    const myUserId = session?.user?.id;

    // Только опубликованные посты этого пользователя
    const userPosts = (allPosts || []).filter(post => post.user_id === targetUserId);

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
    // ---------------------------------------------------------------------------
    const postsEl = document.getElementById('up-posts');
    const likesEl = document.getElementById('up-likes');
    const viewsEl = document.getElementById('up-views');
    const followersEl = document.getElementById('up-followers');

    if (postsEl) postsEl.innerText = formatNumber(userPosts.length);
    if (likesEl) likesEl.innerText = formatNumber(userPosts.reduce((s, p) => s + (p.real_likes || 0), 0));
    if (viewsEl) viewsEl.innerText = formatNumber(userPosts.reduce((s, p) => s + (p.viewCount || 0), 0));

    // Кнопка подписки
    if (notFound) {
        const btn = document.getElementById('follow-btn');
        if (btn) btn.style.display = 'none';
    } else {
        setupFollowButton(document.getElementById('follow-btn'), myUserId, targetUserId, followersEl);
    }

    // Счётчик подписчиков (0, пока не выполнен supabase-setup.sql)
    if (followersEl && !notFound) {
        window.countFollows(targetUserId).then(counts => {
            followersEl.innerText = formatNumber(counts.followers);
        });
    }

    if (postsTitleEl) {
        postsTitleEl.innerText = userPosts.length > 0
            ? `Посты пользователя (${userPosts.length})`
            : 'Посты пользователя';
    }

    // ---------------------------------------------------------------------------
    // ЛЕНТА ПОСТОВ ПОЛЬЗОВАТЕЛЯ
    // ---------------------------------------------------------------------------
    const grid = document.getElementById('dynamic-cards');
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
