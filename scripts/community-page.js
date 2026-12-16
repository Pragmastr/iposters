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
    supabase, escapeHtml, apiFetch,
    fetchCommunityInfo, toggleCommunityMembership, amCommunityMember, updateCommunity
} from './api.js';
import { loadPosts } from './posts.js';

const params = new URLSearchParams(window.location.search);
const SLUG = (params.get('slug') || '').toLowerCase();
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;

let currentUserId = null;
let joined = false;
let communityInfo = null; // шапка сообщества — нужна для редактирования
let canEdit = false;      // владелец или админ: можно менять название/описание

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

    // 👷 ФИКС ВНЕШНЕГО ВИДА: раньше содержимое рисовалось напрямую в
    // #community-hero, а класс .community-hero (карточка с фоном, рамкой
    // и градиентами из pikabu.css) существовал только в CSS — шапка
    // сообщества жила без оформления. Теперь контент обёрнут в карточку.
    hero.innerHTML = `
      <div class="community-hero">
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
            ${canEdit ? `
            <button type="button" class="btn-ghost" id="hero-edit-btn" title="Изменить название и описание">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>
                Изменить
            </button>` : ''}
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
      </div>
    `;

    const joinBtn = document.getElementById('hero-join-btn');
    joinBtn.addEventListener('click', () => toggleJoin(joinBtn, info.slug));

    // ✏️ Редактирование сообщества — кнопка есть только у владельца/админа
    const editBtn = document.getElementById('hero-edit-btn');
    if (editBtn) editBtn.addEventListener('click', openEditCommunity);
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
// 3.5 ✏️ РЕДАКТИРОВАНИЕ СООБЩЕСТВА (название + описание).
// Кнопку видно только владельцу или админу, но сервер всё равно
// перепроверяет права на каждый запрос — подделать клиент нельзя.
// ----------------------------------------------------------------------------
async function openEditCommunity() {
    if (!communityInfo) return;

    const { value: form, isConfirmed } = await Swal.fire({
        title: 'Изменить сообщество',
        html: `
            <div class="swal-editor" style="text-align: left;">
                <input type="text" id="edit-community-name" placeholder="Название (3-40 символов)"
                    maxlength="40" value="${escapeHtml(communityInfo.name || '')}">
                <textarea id="edit-community-desc" rows="3" maxlength="300"
                    placeholder="О чём сообщество? (до 300 символов)"
                    style="width: 100%; padding: 12px 14px; font: 500 14.5px 'Roboto', sans-serif; border: 1px solid var(--border-strong); border-radius: var(--radius-s); background: var(--field); color: var(--text); outline: none; resize: vertical;">${escapeHtml(communityInfo.description || '')}</textarea>
                <p style="margin: 0; font-size: 12.5px; color: var(--muted); text-align: left;">
                    Адрес iPosting/${escapeHtml(SLUG)} не меняется — на него уже ссылаются посты и участники.
                </p>
            </div>
        `,
        showCancelButton: true,
        confirmButtonText: 'Сохранить',
        cancelButtonText: 'Отмена',
        confirmButtonColor: '#0ea5e9',
        focusConfirm: false,
        preConfirm: () => {
            const name = document.getElementById('edit-community-name').value.trim();
            const description = document.getElementById('edit-community-desc').value.trim();
            if (name.length < 3) {
                Swal.showValidationMessage('Название: минимум 3 символа');
                return false;
            }
            return { name, description };
        }
    });
    if (!isConfirmed || !form) return;

    try {
        Swal.fire({ title: 'Сохраняем…', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
        const result = await updateCommunity(SLUG, form);
        if (result && result.community) {
            communityInfo.name = result.community.name || form.name;
            communityInfo.description = (result.community.description !== undefined)
                ? result.community.description
                : form.description;
        }
        document.title = `${communityInfo.name} | iPosting`;
        renderHero(communityInfo);
        Swal.fire({
            toast: true, position: 'top-end', icon: 'success',
            title: 'Сообщество обновлено', showConfirmButton: false, timer: 2200
        });
    } catch (err) {
        Swal.fire('Ошибка', err.message, 'error');
    }
}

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
        communityInfo = info;

        // Параллельно: моё участие + права на редактирование;
        // шапку рисуем, когда оба ответа готовы; лента грузится следом
        const jobs = [];
        jobs.push(amCommunityMember(SLUG, currentUserId).then(j => { joined = j; }));
        if (currentUserId) {
            jobs.push(apiFetch('/api/admin/check', { auth: true })
                .then(r => (r.ok && r.data) ? r.data : null)
                .catch(() => null)
                .then(d => { if (d && d.admin) canEdit = true; }));
        }
        await Promise.all(jobs);

        // Владелец тоже может редактировать (без похода в админ-роут)
        if (info.owner_id && info.owner_id === currentUserId) canEdit = true;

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
