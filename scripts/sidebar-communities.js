// ============================================================================
// 👥 БЛОК «СООБЩЕСТВА» В САЙДБАРЕ ГЛАВНОЙ
//
// Топ-5 самых живых сообществ (участники ↓) + ссылка «Все сообщества».
// Список приходит из минутного серверного кэша (/api/communities),
// поэтому блок не тормозит загрузку главной.
// ============================================================================

import { escapeHtml, fetchCommunities } from './api.js';

function plural(n, forms) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return forms[0];
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return forms[1];
    return forms[2];
}

async function init() {
    const wrap = document.getElementById('sidebar-communities');
    if (!wrap) return;

    const list = await fetchCommunities();
    if (!list.length) {
        wrap.innerHTML = `
            <p class="side-communities__empty">
                Сообществ ещё нет — <a href="communities.html">создайте первое</a>!
            </p>`;
        return;
    }

    const top = list.slice(0, 5);
    wrap.innerHTML = top.map(c => {
        const letter = escapeHtml((c.name || '?').trim().charAt(0).toUpperCase() || '?');
        const membersPlural = plural(c.members || 0, ['участник', 'участника', 'участников']);
        return `
        <a class="side-community" href="community.html?slug=${encodeURIComponent(c.slug)}" title="${escapeHtml(c.description || '')}">
            <span class="side-community__avatar">${letter}</span>
            <span class="side-community__main">
                <span class="side-community__name">${escapeHtml(c.name || c.slug)}</span>
                <span class="side-community__meta">${c.members || 0} ${membersPlural} · ${c.posts || 0} ${plural(c.posts || 0, ['пост', 'поста', 'постов'])}</span>
            </span>
        </a>`;
    }).join('');
}

init();
