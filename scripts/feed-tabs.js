// ============================================================================
// 🗂 РАЗДЕЛЫ ЛЕНТЫ «КАК НА ПИКАБУ»: Свежее / Популярное / Обсуждаемое / Лучшее
//
// Работает на главной (index.html) и на странице сообщества (community.html)
// вместе с фильтром категорий: категории отвечают за «что показывать»,
// разделы — «в каком порядке».
//
//   Свежее       — порядок сервера (created_at, новые сверху) — по умолчанию;
//   Популярное   — формула «жара»: (лайки×2 + комменты×3 + просмотры×0.3) /
//                  (возраст в часах + 2)^1.2 — свежему посту помочь легко,
//                  вчерашнему нужна настоящая толпа;
//   Обсуждаемое  — комменты с мягким затуханием: что реально будоражит;
//   Лучшее       — абсолютные лидеры по лайкам за период День/Неделя/Месяц/Всё
//                  (период выбирается вторым рядом пилюль).
//
// Выбор раздела живёт в sessionStorage и «переживает» переходы по сайту,
// но у каждого посетителя — свой порядок, никакой путаницы.
// ============================================================================

import { applyCategoryFilter, getCurrentCategory } from './categories.js';

const SORT_KEY = 'iposting_feed_sort';
const PERIOD_KEY = 'iposting_feed_period';

export const FEED_SORTS = ['fresh', 'hot', 'discussed', 'best'];
export const FEED_PERIODS = ['day', 'week', 'month', 'all'];

const PERIOD_HOURS = { day: 24, week: 24 * 7, month: 24 * 30, all: Infinity };

function readStoredSort() {
    try {
        const v = sessionStorage.getItem(SORT_KEY);
        return FEED_SORTS.includes(v) ? v : 'fresh';
    } catch (e) { return 'fresh'; }
}

function readStoredPeriod() {
    try {
        const v = sessionStorage.getItem(PERIOD_KEY);
        return FEED_PERIODS.includes(v) ? v : 'week';
    } catch (e) { return 'week'; }
}

let currentSort = readStoredSort();
let currentPeriod = readStoredPeriod();

export function getCurrentFeedSort() { return currentSort; }
export function getCurrentFeedPeriod() { return currentPeriod; }

// ----------------------------------------------------------------------------
// Возраст поста в часах (безопасно для кривых дат)
// ----------------------------------------------------------------------------
function ageHours(post) {
    const t = post.created_at ? new Date(post.created_at).getTime() : 0;
    if (!t || isNaN(t)) return 9999;
    return Math.max(0, (Date.now() - t) / 36e5);
}

// ----------------------------------------------------------------------------
// ГЛАВНЫЙ ХУК: его зовут renderFilteredPosts (posts.js) и loadMore (utils.js)
// ----------------------------------------------------------------------------
window.feedSortPosts = function feedSortPosts(posts) {
    if (!Array.isArray(posts) || posts.length < 2) return posts;
    const arr = posts.slice(); // не мутируем чужой массив

    if (currentSort === 'hot') {
        arr.sort((a, b) => {
            const sa = ((a.real_likes || 0) * 2 + (a.commentCount || 0) * 3 + (a.viewCount || 0) * 0.3) / Math.pow(ageHours(a) + 2, 1.2);
            const sb = ((b.real_likes || 0) * 2 + (b.commentCount || 0) * 3 + (b.viewCount || 0) * 0.3) / Math.pow(ageHours(b) + 2, 1.2);
            return sb - sa;
        });
        return arr;
    }

    if (currentSort === 'discussed') {
        arr.sort((a, b) => {
            const ca = (a.commentCount || 0) / Math.pow(ageHours(a) + 2, 0.8);
            const cb = (b.commentCount || 0) / Math.pow(ageHours(b) + 2, 0.8);
            return cb - ca || (b.real_likes || 0) - (a.real_likes || 0);
        });
        return arr;
    }

    if (currentSort === 'best') {
        const maxHours = PERIOD_HOURS[currentPeriod] || Infinity;
        const inPeriod = arr.filter(p => ageHours(p) <= maxHours);
        inPeriod.sort((a, b) => (b.real_likes || 0) - (a.real_likes || 0) || (b.commentCount || 0) - (a.commentCount || 0));
        return inPeriod;
    }

    // fresh — сервер уже отдал новые сверху; порядок не трогаем
    return arr;
};

// ----------------------------------------------------------------------------
// UI: табы и периоды
// ----------------------------------------------------------------------------
function paintTabs() {
    document.querySelectorAll('.feed-tab[data-sort]').forEach((btn) => {
        const mode = btn.getAttribute('data-sort');
        btn.classList.toggle('active', mode === currentSort);
    });

    const periodsRow = document.getElementById('feed-periods');
    if (periodsRow) {
        const showPeriods = currentSort === 'best';
        periodsRow.classList.toggle('visible', showPeriods);
        periodsRow.querySelectorAll('.feed-period').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-period') === currentPeriod);
        });
    }

    // Сайдбар-разделы (левая колонка главной) подсвечиваются синхронно
    document.querySelectorAll('.side-nav__item[data-sort]').forEach((item) => {
        item.classList.toggle('active', item.getAttribute('data-sort') === currentSort);
    });
}

// Перерисовать ленту с новым разделом. На главной (есть пилюли категорий)
// прогоняем активную категорию через общий пайплайн — applyCategoryFilter
// сам вызовет renderFilteredPosts, внутри которого сработает
// window.feedSortPosts.
//
// 🐛 ФИКС: на страницах БЕЗ пилюль категорий (сообщество, публичный аккаунт)
// applyCategoryFilter раньше УВОДИЛ на главную (window.location.href =
// 'index.html') — поэтому клик по «Популярное» в сообществе переключал
// экран на главную. Теперь лента сортируется И ПЕРЕРИСОВЫВАЕТСЯ НА МЕСТЕ:
// данные уже лежат в window.allPostsData (на странице сообщества они
// дополнительно прогнаны через window.feedPrefilter), осталось только
// применить сортировку и показать.
export function setFeedSort(mode) {
    if (!FEED_SORTS.includes(mode)) return;
    currentSort = mode;
    try { sessionStorage.setItem(SORT_KEY, mode); } catch (e) { /* ignore */ }
    paintTabs();

    const hasCategoryPills = typeof document !== 'undefined' &&
        !!document.querySelector('.filter-btn[data-cat]');

    if (hasCategoryPills) {
        // Главная/профиль: полный пайплайн фильтра категорий
        const cat = getCurrentCategory();
        if (typeof applyCategoryFilter === 'function') {
            applyCategoryFilter(cat);
        }
    } else {
        // Сообщество и другие страницы без пилюль: перерисовываем ту же
        // ленту на месте — никаких переходов на главную
        const allData = Array.isArray(window.allPostsData) ? window.allPostsData : [];
        if (typeof window.displayedCount !== 'number') window.displayedCount = 8;
        window.currentFilteredCount = allData.length;
        if (typeof window.renderFilteredPosts === 'function') {
            window.renderFilteredPosts(allData, false);
        }
    }

    // Плавно подводим ленту к верху экрана, чтобы смена раздела
    // всегда начиналась с первой карточки (как на Пикабу)
    const feed = document.getElementById('dynamic-cards');
    if (feed) {
        feed.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

export function setFeedPeriod(period) {
    if (!FEED_PERIODS.includes(period)) return;
    currentPeriod = period;
    try { sessionStorage.setItem(PERIOD_KEY, period); } catch (e) { /* ignore */ }
    paintTabs();
    setFeedSort('best');
}

window.setFeedSort = setFeedSort;
window.setFeedPeriod = setFeedPeriod;

// Делегированные клики: страницы объявляют кнопки атрибутами data-sort /
// data-period, отдельные onclick не нужны
document.addEventListener('click', (e) => {
    const sortBtn = e.target.closest('[data-sort]');
    if (sortBtn && sortBtn.closest('.feed-tabs, .side-nav')) {
        e.preventDefault();
        setFeedSort(sortBtn.getAttribute('data-sort'));
        return;
    }
    const periodBtn = e.target.closest('[data-period]');
    if (periodBtn) {
        e.preventDefault();
        setFeedPeriod(periodBtn.getAttribute('data-period'));
    }
});

// Начальная подсветка при загрузке страницы
if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', paintTabs);
    } else {
        paintTabs();
    }
}
