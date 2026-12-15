// ============================================================================
// 👥 КАТАЛОГ СООБЩЕСТВ (communities.html) — «как на Пикабу»
//
//   • карточки сообществ: аватар-буква, название, описание, участники/посты;
//   • мгновенный поиск по названию и адресу (client-side, без задержки сети);
//   • кнопка «Создать сообщество» (модалка SweetAlert, поля Название/Описание);
//   • кнопки «Вступить/Вы участник» с optimistic-переключением: клик — и
//     плашка уже перевернулась, сервер подтверждает в фоне.
// ============================================================================

import {
    supabase, escapeHtml,
    fetchCommunities, createCommunity, toggleCommunityMembership, fetchMyCommunities
} from './api.js';

let allCommunities = [];
let mySlugs = new Set();
let currentUserId = null;

// ----------------------------------------------------------------------------
// 1. ЗАГРУЗКА
// ----------------------------------------------------------------------------
async function init() {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        currentUserId = session.user.id;

        // Чип профиля в шапке: ник (аватар — стандартная иконка сайта)
        const u = session.user;
        const name = u.user_metadata?.display_name || u.user_metadata?.name || u?.email?.split('@')[0] || 'Аноним';
        const nickEl = document.getElementById('cc-nick');
        if (nickEl) nickEl.textContent = name;
        const gear = document.getElementById('chip-settings');
        if (gear) gear.style.display = 'flex';

        const mine = await fetchMyCommunities(currentUserId);
        mySlugs = new Set(mine.map(c => c.slug));
    }

    await reload();

    const search = document.getElementById('community-search');
    if (search) {
        search.addEventListener('input', () => renderGrid());
    }

    const createBtn = document.getElementById('create-community-btn');
    if (createBtn) {
        createBtn.addEventListener('click', openCreateModal);
        if (!currentUserId) {
            createBtn.querySelector('span').textContent = 'Создать сообщество (нужен вход)';
        }
    }
}

async function reload() {
    allCommunities = await fetchCommunities();
    renderGrid();
}

// ----------------------------------------------------------------------------
// 2. ОТРИСОВКА
// ----------------------------------------------------------------------------
function renderGrid() {
    const grid = document.getElementById('communities-grid');
    if (!grid) return;

    const term = (document.getElementById('community-search')?.value || '').trim().toLowerCase();
    const list = term
        ? allCommunities.filter(c =>
            (c.name || '').toLowerCase().includes(term) ||
            (c.slug || '').toLowerCase().includes(term) ||
            (c.description || '').toLowerCase().includes(term))
        : allCommunities;

    document.getElementById('communities-count').textContent = String(allCommunities.length);

    if (!list.length) {
        const noResults = !!term;
        grid.innerHTML = `
            <div class="communities-empty">
                <span class="communities-empty__icon">${noResults ? '🔍' : '🌱'}</span>
                ${noResults
                    ? 'По запросу ничего не нашлось. Попробуйте другое слово.'
                    : 'Сообществ ещё нет — создайте первое! Кнопка «Создать сообщество» выше.'}
            </div>`;
        return;
    }

    grid.innerHTML = list.map(c => {
        const joined = mySlugs.has(c.slug);
        const letter = escapeHtml((c.name || '?').trim().charAt(0).toUpperCase() || '?');
        const membersPlural = plural((c.members || 0), ['участник', 'участника', 'участников']);
        const postsPlural = plural((c.posts || 0), ['пост', 'поста', 'постов']);
        return `
        <div class="community-card" data-slug="${escapeHtml(c.slug)}">
            <div class="community-card__top">
                <a class="community-card__avatar" href="community.html?slug=${encodeURIComponent(c.slug)}">${letter}</a>
                <div style="min-width: 0;">
                    <a class="community-card__name" href="community.html?slug=${encodeURIComponent(c.slug)}">${escapeHtml(c.name || c.slug)}</a>
                    <div class="community-card__slug">iPosting/${escapeHtml(c.slug)}</div>
                </div>
            </div>
            <p class="community-card__desc">${escapeHtml(c.description || 'Пока без описания — загляните внутрь!')}</p>
            <div class="community-card__stats">
                <span>👥 ${c.members || 0} ${membersPlural}</span>
                <span>📄 ${c.posts || 0} ${postsPlural}</span>
            </div>
            <div class="community-card__join">
                <button type="button" class="join-btn ${joined ? 'joined' : ''}" data-slug="${escapeHtml(c.slug)}">
                    ${joined ? '✓ Вы участник' : 'Вступить'}
                </button>
            </div>
        </div>`;
    }).join('');
}

function plural(n, forms) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
    return forms[2];
}

// ----------------------------------------------------------------------------
// 3. ВСТУПИТЬ / ВЫЙТИ — optimistic, как переключение закладок
// ----------------------------------------------------------------------------
document.addEventListener('click', async (e) => {
    const btn = e.target.closest('.join-btn[data-slug]');
    if (!btn) return;

    const slug = btn.getAttribute('data-slug');

    // Гостю — сначала вход (модалка уже лежит на странице)
    if (!currentUserId) {
        if (window.openAuthModal) window.openAuthModal();
        return;
    }

    const willJoin = !btn.classList.contains('joined');

    // 1. Мгновенный отклик: переворачиваем плашку до ответа сервера
    btn.classList.toggle('joined', willJoin);
    btn.textContent = willJoin ? '✓ Вы участник' : 'Вступить';
    if (willJoin) mySlugs.add(slug); else mySlugs.delete(slug);

    try {
        // 2. Настоящий запрос
        const result = await toggleCommunityMembership(slug);
        // 3. Сверяем с реальностью (вдруг сервер решил иначе)
        btn.classList.toggle('joined', !!result.joined);
        btn.textContent = result.joined ? '✓ Вы участник' : 'Вступить';
        if (result.joined) mySlugs.add(slug); else mySlugs.delete(slug);

        // Тихо обновляем счётчик участников у карточки
        const card = btn.closest('.community-card');
        if (card) {
            const stat = card.querySelector('.community-card__stats span');
            if (stat) {
                const c = allCommunities.find(x => x.slug === slug);
                if (c) {
                    c.members = Math.max(0, (c.members || 0) + (result.joined ? 1 : -1));
                    stat.textContent = `👥 ${c.members} ${plural(c.members, ['участник', 'участника', 'участников'])}`;
                }
            }
        }
    } catch (err) {
        // 4. Сервер отказал — откатываем плашку и объясняем
        btn.classList.toggle('joined', !willJoin);
        btn.textContent = willJoin ? 'Вступить' : '✓ Вы участник';
        if (willJoin) mySlugs.delete(slug); else mySlugs.add(slug);
        Swal.fire('Ошибка', err.message, 'error');
    }
});

// ----------------------------------------------------------------------------
// 4. СОЗДАНИЕ СООБЩЕСТВА
// ----------------------------------------------------------------------------
function openCreateModal() {
    if (!currentUserId) {
        if (window.openAuthModal) window.openAuthModal();
        return;
    }

    Swal.fire({
        title: 'Новое сообщество',
        html: `
            <div class="swal-editor" style="text-align: left;">
                <input type="text" id="new-community-name" placeholder="Название (3-40 символов)" maxlength="40">
                <textarea id="new-community-desc" rows="3" maxlength="300"
                    placeholder="О чём сообщество? (до 300 символов)"
                    style="width: 100%; padding: 12px 14px; font: 500 14.5px 'Roboto', sans-serif; border: 1px solid var(--border-strong); border-radius: var(--radius-s); background: var(--field); outline: none; resize: vertical;"></textarea>
            </div>
        `,
        showCancelButton: true,
        confirmButtonText: 'Создать',
        cancelButtonText: 'Отмена',
        confirmButtonColor: '#0ea5e9',
        focusConfirm: false,
        preConfirm: () => {
            const name = document.getElementById('new-community-name').value.trim();
            const description = document.getElementById('new-community-desc').value.trim();
            if (name.length < 3) {
                Swal.showValidationMessage('Название: минимум 3 символа');
                return false;
            }
            return { name, description };
        }
    }).then(async (result) => {
        if (!result.isConfirmed) return;

        try {
            Swal.fire({ title: 'Создаём...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
            const created = await createCommunity(result.value);
            mySlugs.add(created.slug);
            await Swal.fire({
                title: 'Готово!',
                html: `Сообщество «${escapeHtml(created.name)}» создано.<br>Адрес: <b>iPosting/${escapeHtml(created.slug)}</b>`,
                icon: 'success',
                confirmButtonText: 'Открыть сообщество',
                confirmButtonColor: '#0ea5e9'
            });
            window.location.href = `community.html?slug=${encodeURIComponent(created.slug)}`;
        } catch (err) {
            Swal.fire('Ошибка', err.message, 'error');
        }
    });
}

init();
