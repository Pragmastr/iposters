// ============================================================================
// 📝 РЕДАКТОР ПОСТОВ — общая логика страниц create.html и edit.html
//
// Создание и редактирование живут на ОТДЕЛЬНЫХ страницах «как на Пикабу»:
//   • create.html          — новый пост (режим задаёт отсутствие ?id=)
//   • edit.html?id=<uuid>  — правка существующего
//
// Что здесь есть:
//   1. КАТЕГОРИЯ ВРУЧНУЮ: пилюля «Авто» + 6 категорий. Пока выбрана «Авто»,
//      живая подсказка показывает, что определит движок прямо сейчас
//      (тот же классификатор, что и фильтр ленты — categories.js).
//   2. СООБЩЕСТВО: селект «опубликовать в…» из моих сообществ.
//   3. Rich-редактор: жирный, размер шрифта, фото (загрузка через
//      window.uploadFile из staty.js — с каруселями для пачки фото).
//   4. Автосохранение черновика в localStorage — закрыл вкладку, вернулся,
//      текст на месте (только в режиме создания).
// ============================================================================

import {
    supabase, API_BASE, escapeHtml, sanitizeArticleHtml,
    invalidatePostsCache, invalidateAllUserPageCaches,
    fetchMyCommunities
} from './api.js';
import { CATEGORIES, DEFAULT_CATEGORY, classifyText } from './categories.js';

const params = new URLSearchParams(window.location.search);
const EDIT_ID = params.get('id');
const EDIT_MODE = !!EDIT_ID && /^[A-Za-z0-9_-]{8,64}$/.test(EDIT_ID);

// Локальная версия formatDoc: на страницах редактора не подключен utils.js
// (он тянет за собой всю ленту), поэтому жирный/размер делаем сами
window.formatDoc = function (cmd, value = null) {
    const input = document.getElementById('postInput');
    if (!input) return;
    input.focus();
    document.execCommand(cmd, false, value);

    const boldBtn = document.getElementById('btn-bold');
    if (boldBtn && cmd === 'bold') {
        let isBold = false;
        try { isBold = document.queryCommandState('bold'); } catch (e) { /* ignore */ }
        boldBtn.style.background = isBold ? '#41cfff' : '';
        boldBtn.style.color = isBold ? '#fff' : '';
    }
};

// Черновик нового поста: страшно потерять текст из-за случайной перезагрузки
const DRAFT_KEY = 'iposting_draft_v1';

// Текущее состояние формы
let selectedCategory = null; // null = «Авто» (движок сам)
let selectedCommunity = '';  // '' = без сообщества
let currentUser = null;

// ----------------------------------------------------------------------------
// 1. СТАРТ
// ----------------------------------------------------------------------------
async function init() {
    // Гостю тут делать нечего — отправляем на главную
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        window.location.replace('index.html');
        return;
    }
    currentUser = session.user;
    fillUserChip(session.user);

    buildCategoryPills();
    wireToolbar();
    wireFields();

    // Селект сообществ: грузим в фоне, чтобы не тормозить первую отрисовку
    loadCommunitySelect(params.get('community') || '');

    if (EDIT_MODE) {
        document.documentElement.setAttribute('data-mode', 'edit');
        await loadArticleForEdit(EDIT_ID);
    } else {
        restoreDraft();
    }
}

// Ник в чипе профиля (аватар — стандартная иконка сайта)
function fillUserChip(user) {
    const name = user?.user_metadata?.display_name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'Аноним';
    const nick = document.getElementById('editor-nick');
    if (nick) nick.textContent = name;
}

// ----------------------------------------------------------------------------
// 2. КАТЕГОРИИ: пилюли + живая подсказка автовыбора
// ----------------------------------------------------------------------------
function buildCategoryPills() {
    const wrap = document.getElementById('cat-picker');
    if (!wrap) return;

    const pillAuto = document.createElement('button');
    pillAuto.type = 'button';
    pillAuto.className = 'cat-pill cat-pill--auto active';
    pillAuto.dataset.cat = '';
    pillAuto.innerHTML = '⚙️ Авто';
    wrap.appendChild(pillAuto);

    CATEGORIES.forEach((cat) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'cat-pill';
        pill.dataset.cat = cat;
        pill.textContent = cat;
        wrap.appendChild(pill);
    });

    wrap.addEventListener('click', (e) => {
        const pill = e.target.closest('.cat-pill');
        if (!pill) return;
        selectedCategory = pill.dataset.cat || null;
        wrap.querySelectorAll('.cat-pill').forEach(p => p.classList.toggle('active', p === pill));
        updateAutoHint();
        saveDraft();
    });
}

// Подсказка: что движок определит прямо сейчас по заголовку и тексту
function updateAutoHint() {
    const hint = document.getElementById('cat-hint');
    if (!hint) return;

    if (selectedCategory) {
        hint.innerHTML = `Категория закреплена: <span class="cat-hint__result">${escapeHtml(selectedCategory)}</span>`;
        return;
    }

    const title = document.getElementById('postTitle')?.value || '';
    const plain = document.getElementById('postInput')?.innerText || '';
    if (!title.trim() && !plain.trim()) {
        hint.innerHTML = 'Движок определит категорию сам — начните писать, и он подскажет.';
        return;
    }

    const guess = classifyText(title, plain);
    if (guess === DEFAULT_CATEGORY) {
        hint.innerHTML = 'Движок пока уверен слабо — категория будет <span class="cat-hint__result">Инфо</span>. Можно выбрать вручную →';
    } else {
        hint.innerHTML = 'Движок определит: <span class="cat-hint__result">' + escapeHtml(guess) + '</span> — не понравится, выберите сами.';
    }
}

// ----------------------------------------------------------------------------
// 3. СООБЩЕСТВО: селект «опубликовать в…»
// ----------------------------------------------------------------------------
async function loadCommunitySelect(preselectSlug) {
    const select = document.getElementById('community-select');
    if (!select) return;

    const list = await fetchMyCommunities(currentUser.id);

    // Пусто и без предварительного выбора (пришли не со страницы сообщества) —
    // блок не показываем вообще, чтобы не путать новичка
    if (!list.length && !preselectSlug) {
        const row = document.getElementById('editor-community-row');
        if (row) row.style.display = 'none';
        return;
    }

    select.innerHTML = '<option value="">Без сообщества (личная страница)</option>' +
        list.map(c => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.name || c.slug)}</option>`).join('');

    // ?community=slug со страницы сообщества: если я состою — выбираем
    if (preselectSlug) {
        const exists = list.some(c => c.slug === preselectSlug);
        if (exists) {
            select.value = preselectSlug;
            selectedCommunity = preselectSlug;
        } else {
            // Не состою, но ссылка валидная — покажем сообщество отдельной опцией
            const opt = document.createElement('option');
            opt.value = preselectSlug;
            opt.textContent = `Сообщество ${preselectSlug} (вступите, чтобы публиковать)`;
            opt.disabled = true;
            opt.selected = true;
            select.appendChild(opt);
            selectedCommunity = '';
        }
    }

    select.addEventListener('change', () => {
        selectedCommunity = select.value;
        saveDraft();
    });
}

// ----------------------------------------------------------------------------
// 4. ТУЛБАР: жирный, размер, фото (загрузка — window.uploadFile из staty.js)
// ----------------------------------------------------------------------------
function wireToolbar() {
    const input = document.getElementById('postInput');
    if (!input) return;

    const boldBtn = document.getElementById('btn-bold');
    const sizeSelect = document.getElementById('select-size');
    const fileInput = document.getElementById('fileInput');

    if (boldBtn) {
        boldBtn.addEventListener('click', () => window.formatDoc('bold'));
    }
    if (sizeSelect) {
        sizeSelect.addEventListener('change', () => window.formatDoc('fontSize', sizeSelect.value));
    }
    if (fileInput) {
        fileInput.addEventListener('change', (e) => {
            window.uploadFile(e.target.files);
            fileInput.value = '';
        });
    }

    // Подсветка Ж и синхронизация размера — как в старом модальном редакторе
    const checkState = () => {
        if (boldBtn) {
            try {
                const isBold = document.queryCommandState('bold');
                boldBtn.style.background = isBold ? '#41cfff' : '';
                boldBtn.style.color = isBold ? '#fff' : '';
                boldBtn.classList.toggle('swal-editor__tool--bold', true);
            } catch (e) { /* execCommand недоступен — не страшно */ }
        }
        if (sizeSelect) {
            try {
                let currentSize = document.queryCommandValue('fontSize');
                if (!input.innerHTML.includes('font-size') && !input.innerHTML.includes('size=') && (currentSize == 4 || !currentSize)) {
                    currentSize = '4';
                }
                if (currentSize) sizeSelect.value = String(currentSize);
            } catch (e) { /* ignore */ }
        }
    };
    input.addEventListener('keyup', checkState);
    input.addEventListener('mouseup', checkState);
}

function wireFields() {
    const title = document.getElementById('postTitle');
    const area = document.getElementById('postInput');

    // Живая подсказка категории + автосохранение — без бешеной частоты
    let hintTimer = null;
    const onChange = () => {
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => {
            updateAutoHint();
            saveDraft();
        }, 250);
    };
    [title, area].forEach(el => {
        if (!el) return;
        el.addEventListener('input', onChange);
        el.addEventListener('keyup', onChange);
    });

    const cover = document.getElementById('postImage');
    if (cover) {
        cover.addEventListener('input', () => {
            const preview = document.getElementById('cover-preview');
            if (!preview) return;
            const v = cover.value.trim();
            if (v) {
                preview.src = v;
                preview.style.display = 'block';
                preview.onerror = () => { preview.style.display = 'none'; };
            } else {
                preview.style.display = 'none';
            }
        });
    }

    const publishBtn = document.getElementById('editor-publish');
    if (publishBtn) {
        publishBtn.addEventListener('click', (e) => {
            e.preventDefault();
            publishFromEditor();
        });
    }

    const cancelBtn = document.getElementById('editor-cancel');
    if (cancelBtn) {
        cancelBtn.addEventListener('click', (e) => {
            e.preventDefault();
            confirmLeave();
        });
    }
}

// ----------------------------------------------------------------------------
// 5. ЧЕРНОВИК (только создание)
// ----------------------------------------------------------------------------
function saveDraft() {
    if (EDIT_MODE) return; // черновик редактирования хранить не надо: данные уже в базе
    try {
        const payload = {
            title: document.getElementById('postTitle')?.value || '',
            image: document.getElementById('postImage')?.value || '',
            text: document.getElementById('postInput')?.innerHTML || '',
            category: selectedCategory,
            community: selectedCommunity,
            ts: Date.now()
        };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(payload));
    } catch (e) { /* приватный режим — живём без черновика */ }
}

function restoreDraft() {
    try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return;
        const draft = JSON.parse(raw);
        if (!draft || !draft.ts || Date.now() - draft.ts > 7 * 24 * 60 * 60 * 1000) return;
        if (!draft.title && !draft.text) return;

        if (draft.title && document.getElementById('postTitle')) {
            document.getElementById('postTitle').value = draft.title;
        }
        if (draft.image && document.getElementById('postImage')) {
            document.getElementById('postImage').value = draft.image;
            document.getElementById('postImage').dispatchEvent(new Event('input'));
        }
        if (draft.text && document.getElementById('postInput')) {
            document.getElementById('postInput').innerHTML = sanitizeArticleHtml(draft.text);
        }
        if (draft.community) {
            selectedCommunity = draft.community;
            const sel = document.getElementById('community-select');
            if (sel) sel.value = draft.community;
        }
        if (draft.category) {
            selectedCategory = draft.category;
            const pill = document.querySelector(`.cat-pill[data-cat="${CSS.escape(draft.category)}"]`);
            if (pill) pill.click();
        } else {
            selectedCategory = null;
        }
        updateAutoHint();
    } catch (e) { /* битый черновик — игнорируем */ }
}

// ----------------------------------------------------------------------------
// 6. РЕЖИМ РЕДАКТИРОВАНИЯ: загрузить статью и проверить владение
// ----------------------------------------------------------------------------
async function loadArticleForEdit(id) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) { window.location.replace('index.html'); return; }

    let article = null;
    try {
        // Автора пускаем и к неодобренным постам (Bearer в заголовке —
        // бэкенд проверит, что это его собственный черновик)
        const r = await fetch(`${API_BASE}/api/article/${encodeURIComponent(id)}`, {
            headers: { 'Authorization': `Bearer ${session.access_token}` },
            cache: 'no-store'
        });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Не удалось загрузить пост');
        article = await r.json();
    } catch (err) {
        await Swal.fire({ title: 'Пост недоступен', text: err.message, icon: 'error', confirmButtonColor: '#0ea5e9' });
        window.location.replace('profile.html');
        return;
    }

    // Чужой пост редактировать нельзя — даже если он как-то открылся
    if (!article || article.user_id !== currentUser.id) {
        await Swal.fire({ title: 'Нет доступа', text: 'Редактировать можно только свои посты.', icon: 'error', confirmButtonColor: '#0ea5e9' });
        window.location.replace('profile.html');
        return;
    }

    // Наполняем форму
    if (document.getElementById('postTitle')) document.getElementById('postTitle').value = article.title || '';
    if (document.getElementById('postImage')) {
        document.getElementById('postImage').value = article.image || '';
        document.getElementById('postImage').dispatchEvent(new Event('input'));
    }
    const area = document.getElementById('postInput');
    if (area) area.innerHTML = sanitizeArticleHtml(article.text || '');

    // Категория поста: null → «Авто»
    const articleCategory = (article.category && CATEGORIES.includes(article.category)) ? article.category : null;
    if (articleCategory) {
        const pill = document.querySelector(`.cat-pill[data-cat="${CSS.escape(articleCategory)}"]`);
        if (pill) pill.click();
    }

    // Сообщество поста
    if (article.community_slug) {
        selectedCommunity = article.community_slug;
        const sel = document.getElementById('community-select');
        // опций ещё может не быть (селект грузится параллельно) — ждём чуть-чуть
        const trySelect = (attempts) => {
            if (!sel) return;
            const exists = Array.from(sel.options).some(o => o.value === article.community_slug);
            if (exists) {
                sel.value = article.community_slug;
            } else if (attempts > 0) {
                setTimeout(() => trySelect(attempts - 1), 300);
            }
        };
        trySelect(10);
    }

    updateAutoHint();

    // Подзаголовок и кнопка в режиме правки
    const subtitle = document.getElementById('editor-subtitle');
    if (subtitle) subtitle.textContent = 'Правки появятся в ленте сразу после сохранения';
    const btn = document.getElementById('editor-publish');
    if (btn) btn.querySelector('span').textContent = 'Сохранить изменения';
}

// ----------------------------------------------------------------------------
// 7. ПУБЛИКАЦИЯ / СОХРАНЕНИЕ
// ----------------------------------------------------------------------------
async function publishFromEditor() {
    const title = (document.getElementById('postTitle')?.value || '').trim();
    const image = (document.getElementById('postImage')?.value || '').trim();
    const area = document.getElementById('postInput');
    const plainText = area?.innerText?.trim() || '';
    const htmlText = area?.innerHTML || '';

    if (!title || !plainText) {
        Swal.fire({
            title: 'Не хватает текста',
            text: 'Заполните заголовок и текст поста.',
            icon: 'warning',
            confirmButtonColor: '#f59e0b'
        });
        return;
    }

    // КАТЕГОРИЯ: ручная — от автора; «Авто» — решает движок прямо сейчас.
    // Если классификатор не набрал порога (Инфо) — шлём null: в базе это
    // «без категории», а лента покажет «Инфо».
    let categoryToSend = selectedCategory;
    if (!categoryToSend) {
        const engineChoice = classifyText(title, plainText);
        categoryToSend = engineChoice === DEFAULT_CATEGORY ? null : engineChoice;
    }

    const btn = document.getElementById('editor-publish');
    if (btn) btn.disabled = true;

    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) { window.location.replace('index.html'); return; }

        const response = await fetch(`${API_BASE}/api/publish`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                id: EDIT_MODE ? EDIT_ID : null,
                title,
                text: htmlText,
                image,
                category: categoryToSend,
                community_slug: selectedCommunity || null
            })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Ошибка сервера');

        // Кэши ленты и страниц аккаунтов обязаны увидеть новый пост
        invalidatePostsCache();
        invalidateAllUserPageCaches();

        // Черновик больше не нужен
        try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }

        if (EDIT_MODE) {
            await Swal.fire({ title: 'Готово!', text: 'Изменения сохранены.', icon: 'success', timer: 1300, showConfirmButton: false });
            window.location.href = `article.html?id=${encodeURIComponent(EDIT_ID)}`;
        } else {
            await Swal.fire({
                title: 'Пост отправлен!',
                text: 'После проверки администратором он появится на главной странице.',
                icon: 'success',
                confirmButtonText: 'Хорошо',
                confirmButtonColor: '#0ea5e9'
            });
            window.location.href = 'profile.html';
        }
    } catch (err) {
        Swal.fire('Ошибка', err.message, 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}

// Отмена с защитой от случайной потери текста
async function confirmLeave() {
    const area = document.getElementById('postInput');
    const title = document.getElementById('postTitle')?.value || '';
    const hasContent = !!(title.trim() || area?.innerText?.trim());

    if (!hasContent) {
        window.history.length > 1 ? window.history.back() : (window.location.href = 'index.html');
        return;
    }

    const result = await Swal.fire({
        title: 'Уйти со страницы?',
        text: 'Черновик сохранится автоматически — вернуться можно в любой момент.',
        icon: 'question',
        showCancelButton: true,
        confirmButtonColor: '#0ea5e9',
        cancelButtonColor: '#94a3b8',
        confirmButtonText: 'Уйти',
        cancelButtonText: 'Остаться'
    });
    if (result.isConfirmed) {
        saveDraft();
        window.history.length > 1 ? window.history.back() : (window.location.href = 'index.html');
    }
}

// Экспорт для индикатора режима (create/edit) в HTML
window.EDITOR_MODE = EDIT_MODE ? 'edit' : 'create';

init();
