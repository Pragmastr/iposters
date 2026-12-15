// ============================================================================
// 👥 СТРАНИЦА СООБЩЕСТВА (community.html?slug=...) — «как на Пикабу»
//
//   • шапка-«герой»: аватар-буква, название, описание, участники/посты;
//   • кнопка «Вступить / Вы участник» (optimistic, как закладки);
//   • кнопка «Написать пост в сообщество» → create.html?community=slug;
//   • лента постов сообщества с разделами Свежее/Популярное/Обсуждаемое
//     (тот же feed-tabs.js, что и на главной) — через window.feedPrefilter
//     из posts.js: грузим общую ленту и оставляем только посты сообщества.
// ============================================================================

import {
    supabase, escapeHtml,
    fetchCommunityInfo, toggleCommunityMembership, amCommunityMember
} from './api.js';
import { loadPosts } from './posts.js';

const params = new URLSearchParams(window.location.search);
const SLUG = (params.get('slug') || '').toLowerCase();
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

let currentUserId = null;
let joined = false;

function plural(n, forms) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
    return forms[2];
}

// ----------------------------------------------------------------------------
// 1. ШАПКА СООБЩЕСТВА
// ----------------------------------------------------------------------------
function renderHero(info) {
    const hero = document.getElementById('community-hero');
    if (!hero) return;

    const letter = escapeHtml((info.name || '?').trim().charAt(0).toUpperCase() || '?');
    document.title = `${info.name || 'Сообщество'} | iPosting`;

    hero.innerHTML = `
        <div class="community-hero__avatar">${letter}</div>
        <div class="community-hero__main">
            <h1 class="community-hero__name">${escapeHtml(info.name || info.slug)}</h1>
            <p class="community-hero__desc">${escapeHtml(info.description || 'Сообщество пока без описания.')}</p>
            <div class="community-hero__stats">
                <span>👥 ${info.members || 0} ${plural(info.members || 0, ['участник', 'участника', 'участников'])}</span>
                <span>📄 ${info.posts || 0} ${plural(info.posts || 0, ['пост', 'поста', 'постов'])}</span>
            </div>
        </div>
        <div class="community-hero__actions">
            <button type="button" class="join-btn ${joined ? 'joined' : ''}" id="hero-join-btn">
                ${joined ? '✓ Вы участник' : 'Вступить'}
            </button>
            <a class="btn-accent" href="create.html?community=${encodeURIComponent(info.slug)}">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
                    <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/>
                </svg>
                Написать пост
            </a>
        </div>
    `;

    const joinBtn = document.getElementById('hero-join-btn');
    joinBtn.addEventListener('click', () => toggleJoin(joinBtn, info.slug));
}

// ----------------------------------------------------------------------------
// 2. ВСТУПИТЬ / ВЫЙТИ
// ----------------------------------------------------------------------------
async function toggleJoin(btn, slug) {
    if (!currentUserId) {
        if (window.openAuthModal) window.openAuthModal();
        return;
    }

    const willJoin = !joined;

    // Optimistic: мгновенный отклик
    joined = willJoin;
    btn.classList.toggle('joined', willJoin);
    btn.textContent = willJoin ? '✓ Вы участник' : 'Вступить';
    bumpCounter(willJoin);

    try {
        const result = await toggleCommunityMembership(slug);
        joined = !!result.joined;
        btn.classList.toggle('joined', joined);
        btn.textContent = joined ? '✓ Вы участник' : 'Вступить';
    } catch (err) {
        // Откат
        joined = !willJoin;
        btn.classList.toggle('joined', joined);
        btn.textContent = joined ? '✓ Вы участник' : 'Вступить';
        bumpCounter(joined);
        Swal.fire('Ошибка', err.message, 'error');
    }
}

function bumpCounter(joinedNow) {
    const stats = document.querySelector('.community-hero__stats span');
    if (!stats) return;
    const m = /(\d+)/.exec(stats.textContent || '');
    if (!m) return;
    const n = Math.max(0, parseInt(m[1], 10) + (joinedNow ? 1 : -1));
    stats.textContent = `👥 ${n} ${plural(n, ['участник', 'участника', 'участников'])}`;
}

// ----------------------------------------------------------------------------
// 3. ЛЕНТА ПОСТОВ СООБЩЕСТВА
//
// posts.js грузит общую ленту и зовёт window.feedPrefilter — оставляем
// только посты этого сообщества. «Показать ещё», разделы сортировки
// и счётчики работают без единой дополнительной правки.
// ----------------------------------------------------------------------------
window.feedPrefilter = function feedPrefilter(posts) {
    return posts.filter(p => (p.community_slug || '').toLowerCase() === SLUG);
};

// ----------------------------------------------------------------------------
// 4. СТАРТ
// ----------------------------------------------------------------------------
async function init() {
    if (!SLUG_RE.test(SLUG)) {
        document.getElementById('community-content').innerHTML = `
            <div class="communities-empty">
                <span class="communities-empty__icon">🤷</span>
                Адрес сообщества не похож на правильный.<br>
                <a href="communities.html" style="color: var(--accent-deep); font-weight: 700;">Открыть каталог сообществ</a>
            </div>`;
        return;
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        currentUserId = session.user.id;

        // Чип профиля в шапке: ник (видимость чипа переключает render.js)
        const name = session.user.user_metadata?.display_name ||
            session.user.user_metadata?.name ||
            session.user?.email?.split('@')[0] || 'Аноним';
        const nickEl = document.getElementById('cp-nick');
        if (nickEl) nickEl.textContent = name;
        const gear = document.getElementById('chip-settings');
        if (gear) gear.style.display = 'flex';
    }

    try {
        const info = await fetchCommunityInfo(SLUG);

        // Параллельно: моё участие + шапка; ленту грузим сразу следом
        const jobs = [];
        jobs.push(amCommunityMember(SLUG, currentUserId).then(j => { joined = j; }));
        await Promise.all(jobs);
        renderHero(info);

        // Лента сообщества (prefilter уже объявлен выше)
        await loadPosts();
    } catch (err) {
        document.getElementById('community-content').innerHTML = `
            <div class="communities-empty">
                <span class="communities-empty__icon">🕳</span>
                ${escapeHtml(err.message || 'Сообщество не найдено')}<br>
                <a href="communities.html" style="color: var(--accent-deep); font-weight: 700;">Открыть каталог сообществ</a>
            </div>`;
    }
}

init();
