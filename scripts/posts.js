import { renderTrending } from './staty.js';
import { getAutoCategory, calculateReadingTimeForCard } from './utils.js';
// ПОДКЛЮЧАЕМ УМНЫЙ ФИЛЬТР КАТЕГОРИЙ: единый движок для ленты, «Показать ещё»
// и плашек-категорий на карточках (внутри — кэш, поэтому повторные
// вызовы на сотнях постов бесплатны)
import { getPostCategory, refreshCategoryCounters, restoreCategoryFilter } from './categories.js';
import { loadComments } from './comments.js';
import { supabase, deletePostOnServer, fetchApprovedPosts, peekPostsCache, API_BASE, escapeHtml, sanitizeArticleHtml, invalidatePostsCache, invalidateAllUserPageCaches } from './api.js';
import { likePost } from './reaction.js';
export async function renderFilteredPosts(postsToRender, append = false) {

    const grid = document.getElementById('dynamic-cards');
    const loadMoreContainer = document.getElementById('load-more-container');
    if (!grid) return;

    // 🐛 ФИКС: «Показать ещё» с пустым хвостом (раздел «Лучшее» отсеял
    // всё по периоду) больше НЕ затирает ленту надписью «пусто» —
    // пустота бывает только у полноценной отрисовки сверху.
    if (append && postsToRender.length === 0) {
        if (loadMoreContainer) loadMoreContainer.style.display = 'none';
        return;
    }

    if (postsToRender.length === 0) {
        // 👥 На странице сообщества (там объявлен window.feedPrefilter) текст
        // другой: «пусто» относится к сообществу, а не к категории фильтра
        const isCommunityPage = (typeof window.feedPrefilter === 'function');
        grid.innerHTML = `
            <div class="empty-state">
                <span class="empty-state__icon">${isCommunityPage ? '🌱' : '🗂️'}</span>
                <span class="empty-state__title">${isCommunityPage ? 'В сообществе пока пусто' : 'В этой категории пока пусто'}</span>
                <span class="empty-state__text">${isCommunityPage
                    ? 'Никто ещё не написал пост в это сообщество — станьте первым!'
                    : 'Постов с таким тегом ещё нет — загляните позже.'}</span>
            </div>
        `;
        if (loadMoreContainer) loadMoreContainer.style.display = 'none';
        return; // Останавливаем функцию, чтобы не рисовать пустой список
    }
    const { data: { session } } = await supabase.auth.getSession();
    const currentUser = session?.user;

    // ФИКС: раньше здесь был «голый» displayedCount — ссылка на глобальную
    // переменную из модуля падала с ReferenceError, если её ещё никто не
    // выставил в window (start-api.js). Теперь читаем явно из window.
    const displayedNow = (typeof window.displayedCount === 'number') ? window.displayedCount : postsToRender.length;

    // 🗂 РАЗДЕЛЫ ЛЕНТЫ «КАК НА ПИКАБУ»: перед показом список прогоняется
    // через активную сортировку (Свежее/Популярное/Обсуждаемое/Лучшее).
    // Хук живёт в feed-tabs.js; если его нет — порядок сервера (Свежее).
    // При append НЕ сортируем: loadMore уже отрезал свою порцию от
    // отсортированного списка.
    const sortedList = (!append && typeof window.feedSortPosts === 'function')
        ? window.feedSortPosts(postsToRender)
        : postsToRender;
    const dataToDraw = append ? postsToRender : sortedList.slice(0, displayedNow);


    // ----------------------------------------------------------------------------

    // ВОТ ТУТ СОЗДАЕТСЯ ВРЕМЕННАЯ ПЕРЕМЕННАЯ post ОТ КОТОРОЙ МОЖНО ПЕРЕХОДИТЬ В КОНКРЕТНОЙ КАРТОЧКЕ
    //                                  \\//  
    //                                   ||
    // const response = await fetch(`https://pro-info-api.onrender.com/api/article/${id}`);
    const postsHtml = dataToDraw.map(post => {
        const isOwner = currentUser && (currentUser.id === post.user_id || currentUser.id === post.author_id);
        // КОГДА МЫ УПОМИНАЕМ post.text МЫ УПОМИНАЕМ ЭТУ ПЕРЕМЕННУЮ И ПУНКТ ТЕКСТ В МАССИВЕ КАРТОЧКИ И СТАТЬИ (на гитхаб файл постс джсон) ПРОСТО ЗДЕСЬ ОТРИСОВЫВАЕТСЯ ТОЛЬКО ЗАГОЛОВОК СТАТЬИ В КАРТОЧКЕ, А НА САМОМ ДЕЛЕ ОБРАТИТЬСЯ К ПЕРЕМЕННОЙ post МОЖНО И ЗА ТЕКСТОМ СТАТЬИ (post.text) КАК ЭТО ДЕЛАЕТ ФУНКЦИЯ ПЕРЕСЧЕТА СЛОВ calculateReadingTimeForCard

        // ------------------------------------------------------------------------------------------



        const timeAgo = formatTime(post.created_at); // Вот тут магия

        // Имя автора становится ссылкой на его публичный аккаунт
        // (user.html?id=...). Если у поста нет user_id — остаётся просто текст.
        // 🛡 XSS-щит: имя приходит от пользователей (user_metadata) — экранируем,
        // чтобы <img onerror=...> в нике не исполнился в ленте у всех гостей
        const authorName = escapeHtml(post.author_name || "Аноним");
        const avatarLetter = escapeHtml((post.author_name || 'A').trim().charAt(0).toUpperCase() || 'A');
        // Аватар-буква и имя ведут на публичный аккаунт автора;
        // без user_id остаются просто текстом
        const authorHtml = post.user_id
            ? `<a class="post-head__author" href="user.html?id=${encodeURIComponent(post.user_id)}">${authorName}</a>`
            : `<span class="post-head__author">${authorName}</span>`;
        const avatarHtml = post.user_id
            ? `<a class="post-head__avatar" href="user.html?id=${encodeURIComponent(post.user_id)}" aria-label="Профиль автора">${avatarLetter}</a>`
            : `<span class="post-head__avatar" aria-hidden="true">${avatarLetter}</span>`;
        //  ${(post.image || post.image_url) ? `<img src="${post.image || post.image_url}" style="width: calc(100% + 50px)! important; 
        //            /* Добавь фиксированную высоту, чтобы object-fit сработал */
        //             margin: 0 -25px 15px -25px !important; 
        //             display: block; 
        //             aspect-ratio: 2 / 1;
        //             object-fit: cover; 
        //             border-radius: 0px; 
        //             flex-shrink: 0; 
        //             overflow: hidden; 
        //             background-color: #eee;">` : ''}

        // КАТЕГОРИЯ ЧЕРЕЗ ОБЩИЙ КЭШ ДВИЖКА — карточка, фильтр и счётчики
        // всегда показывают одно значение для одного и того же поста.
        const category = getPostCategory(post);

        // 👥 СООБЩЕСТВО: если пост опубликован в сообществе, в шапке карточки
        // появляется ссылка на него (как хаб у Пикабу). Бэкенд прикладывает
        // человекочитаемое имя в community_name; если миграция ещё не
        // выполнена — поля просто нет, чип не рисуется.
        const communityChip = (post.community_slug)
            ? `<span class="post-head__dot"></span><a class="post-head__cat post-head__cat--link" href="community.html?slug=${encodeURIComponent(post.community_slug)}" title="Пост из сообщества">${escapeHtml(post.community_name || post.community_slug)}</a>`
            : '';

        // вызываем счетчик времени чтения
        const readingTime = calculateReadingTimeForCard(post.text);

        // Внутри твоего return `...`
        return `
    <div class="glass-card article-post" id="post-card-${post.id}">
        <div class="post-head">
            ${avatarHtml}
            <div class="post-head__main">
                ${authorHtml}
                <div class="post-head__meta">
                    <span class="post-head__cat post-head__cat--link" role="button" tabindex="0"
                        title="Показать ещё посты категории «${category}»"
                        onclick="window.filterByTag('${category}')">${category}</span>
                    ${communityChip}
                    <span class="post-head__dot"></span>
                    <span>${timeAgo}</span>
                    <span class="post-head__dot"></span>
                    <span>Читать ${readingTime}</span>
                    <span class="post-head__dot"></span>
                    <span><b id="viw-${post.id}">${post.viewCount || 0}</b> просмотров</span>
                </div>
            </div>
        </div>

        ${isOwner ? `
        <div class="author-panel">
            <button type="button" onclick="window.openEditModal('${post.id}')">Редактировать</button>
            <button type="button" onclick="window.deletePost('${post.id}')">Удалить</button>
        </div>
    ` : ''}
        <h1>${escapeHtml(post.title || '')}</h1>
        <div id="container-${post.id}" class="text-container" style="max-height: 230px; overflow: hidden; position: relative; transition: max-height 0.5s ease;"><div id="text-${post.id}" style="overflow: hidden; transition: max-height 0.5s ease; font-size: 17px; line-height: 1.6; color: var(--text-2, #475569); white-space: pre-wrap; text-align: left; left: 0;">${sanitizeArticleHtml(post.text)}
        </div>

    </div>
        <button onclick="window.togglePost('${post.id}')" id="btn-${post.id}" class="expand-btn">
            Развернуть пост ↓
        </button>
        <div class="post-actions">
            <div id="like-btn-container-${post.id}" onclick="likePost('${post.id}')" style="cursor: pointer; display: flex; align-items: center;">
                <span class="like-pill">
                    <img src="/img/staty/thumb_up_24dp_1F1F1F_FILL0_wght400_GRAD0_opsz24.svg" style="width: 20px;" alt="">
                </span>
                <span id="likes-count-${post.id}" class="like-count">
                    ${post.real_likes || 0}
                </span>
            </div>
            <button type="button" class="action-pill" onclick="window.focusComments('${post.id}')" title="Комментарии">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>
                <span id="comments-pill-count-${post.id}">${post.commentCount || 0}</span>
            </button>
            <button type="button" class="action-pill bookmark-btn" data-post-id="${post.id}" id="bookmark-btn-${post.id}" onclick="window.toggleBookmark('${post.id}')" title="Сохранить в закладки">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z"/></svg>
                <span class="bookmark-btn-label">В закладки</span>
            </button>
            <button type="button" class="action-pill" onclick="window.sharePost('${post.id}')" title="Поделиться">
                <svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z"/></svg>
                <span>Поделиться</span>
            </button>
        </div>
        <div id="comments-section-${post.id}" class="comments-section" style="display: none;">
            <h2 class="comments-title">Комментарии <span class="comments-count" id="comments-count-${post.id}" style="display: none;"></span></h2>
            <div class="comment-form">
                <span class="reply-chip" id="reply-chip-${post.id}" style="display: none;">
                    Ответ <b id="reply-chip-name-${post.id}"></b>
                    <button type="button" class="reply-chip__clear" onclick="window.cancelReply('${post.id}')" aria-label="Отменить ответ">✕</button>
                </span>
                <textarea id="commentInput-${post.id}" placeholder="Ваш комментарий..."></textarea>
                <button type="button" class="comment-form__send" onclick="window.sendComment('${post.id}')">Отправить</button>
            </div>
            <div id="comments-list-${post.id}" style="margin-top: 15px;"></div>
        </div>

    </div>
`;
    }).join('');

    // СТРАБАТЫВАЕТ ЕСЛИ НАЖАЛ ПОКАЗАТЬ ЕЩЕ, ДОРИСОВЫВАЕТ ЕЩЕ 9 СТАТЕЙ
    if (append) {
        // grid.insertAdjacentHTML('beforeend', postsHtml);
        grid.innerHTML += postsHtml;


        // СТРАБАТЫВАЕТ ЕСЛИ ПЕРЕКЛЮЧИЛ ФИЛЬТР И ЧТОБЫ НЕ ОТРЫСОСВЫВАТЬ ВСЕ СТАТЬИ 

    } else {
        grid.innerHTML = postsHtml;
    }

    // ШАГ 3: Управление кнопкой
    // if (loadMoreContainer) {
    //     // ЕСЛИ ПОКАЗАНЫ ВСЕ КАРТОЧКИ, КНОПКА ПОКАЗАТЬ ЕЩЕ УБИРАЕТСЯ, ЕСЛИ ЕЩЕ МОЖНО ПОКАЗАТЬ, ТО ОНА ОСТАЁТСЯ

    //     loadMoreContainer.style.display = (displayedCount >= (window.currentFilteredCount || postsToRender.length)) ? 'none' : '';
    // }
    if (loadMoreContainer) {
        // 1. УЗНАЕМ РЕАЛЬНОЕ КОЛИЧЕСТВО: сколько постов можно показать
        // ВООБЩЕ — с учётом сортировки раздела. В «Лучшем» сортировка
        // ещё и отсеивает по периоду (День/Неделя/…), поэтому
        // ориентироваться на длину входного списка нельзя.
        const totalAvailable = (!append && typeof window.feedSortPosts === 'function')
            ? window.feedSortPosts(postsToRender).length
            : postsToRender.length;

        // 2. СРАВНИВАЕМ: показали всё, что есть, — прячем кнопку.
        if (window.displayedCount >= totalAvailable && !append) {
            loadMoreContainer.style.display = 'none';
        } else if (append && window.displayedCount >= totalAvailable) {
            // Досыпали последнюю неполную порцию — тоже прячем
            loadMoreContainer.style.display = 'none';
        } else {
            loadMoreContainer.style.display = 'block';
        }
    }

    // Обновляем подписи на кнопках-закладках (модуль social.js):
    // выше они нарисованы с состоянием «не в закладках», теперь
    // подтягиваем реальное состояние для залогиненного пользователя
    if (typeof window.hydrateBookmarkButtons === 'function') {
        window.hydrateBookmarkButtons();
    }

    // Ищем ТОЛЬКО ТЕ карточки, которые МЫ ТОЛЬКО ЧТО ДОБАВИЛИ КНОПКОЙ ПОКАЗАТЬ ЕЩЕ, ДЕЛАЕМ ИМ АНИМАЦИЮ ПОЯВЛЕНИЯ
    const newCards = grid.querySelectorAll('.article-post:not(.visible)');
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            newCards.forEach((card, index) => {
                setTimeout(() => {
                    card.classList.add('visible');
                }, index * 50); // Уменьшил до 50мс для сочности и скорости
            }, 200);


        });
    });
};
window.renderFilteredPosts = renderFilteredPosts;


export async function loadPosts() {
    // 🚀 УСКОРЕНИЕ: если лента уже лежит в localStorage-кэше — рисуем её
    // МГНОВЕННО без лоадера, а сеть молча проверяет обновления в фоне
    // (пользователь не ждёт ни секунды, счётчики и топ доживаются сами).
    const hasCache = !!peekPostsCache();
    if (!hasCache) window.renderLoader.start();
    try {
        const data = await fetchApprovedPosts({
            onRefresh: (fresh) => {
                // Тихое обновление из фона: карточки НЕ перерисовываем, чтобы
                // не сбивать активный фильтр и позицию скролла, но топ-3,
                // общие счётчики и цифры категорий становятся свежими.
                window.allPostsData = fresh;
                renderTrending(fresh);
                if (typeof refreshCategoryCounters === 'function') refreshCategoryCounters();
                if (typeof updateHubStats === 'function') updateHubStats(fresh);
            }
        });
        // 👥 СТРАНИЦА СООБЩЕСТВА: если страница объявила префильтр ленты
        // (community.html?id=...), показываем только её посты. На главной
        // префильтра нет — данные проходят как есть.
        const feedData = (typeof window.feedPrefilter === 'function')
            ? window.feedPrefilter(data)
            : data;
        window.allPostsData = feedData;

        // ЦИФРЫ НА ПИЛЮЛЯХ ФИЛЬТРА: сколько постов в каждой категории
        if (typeof refreshCategoryCounters === 'function') refreshCategoryCounters();

        // ВОССТАНОВЛЕНИЕ СОХРАНЁННОЙ КАТЕГОРИИ: если пользователь ушёл
        // с сайта, выбрав «Природа», — вернувшись, он снова увидит
        // «Природу», а не общую ленту. Отрисовка здесь же, второй раз
        // ленту не рисуем.
        const restored = (typeof restoreCategoryFilter === 'function')
            ? restoreCategoryFilter()
            : 'Все';
        const listToDraw = (restored === 'Все')
            ? feedData
            : feedData.filter(p => getPostCategory(p) === restored);
        window.currentFilteredCount = listToDraw.length;

        renderFilteredPosts(listToDraw);
        renderTrending(data);
        // ФИКС СЧЁТЧИКОВ ГЛАВНОЙ: раньше здесь стоял
        // getElementById('.trending-box') — селектор с точкой внутри
        // getElementById всегда возвращал null, поэтому updateHubStats()
        // ни разу не вызывался и счётчики статей/лайков навсегда
        // зависали на нуле. Теперь статистику обновляем всегда —
        // сама функция проверяет наличие элементов на странице.
        if (typeof updateHubStats === 'function') updateHubStats(data);
        // 🔥 ФИНАЛЬНЫЙ ШТРИХ: посты на экране, проверяем ссылку!
        window.checkUrlHash();
    } catch (err) {
        console.error("Ошибка фронтенда:", err.message);
    }
    finally {
        window.renderLoader.stop(); // 2. 🔥 ТУШИМ ЛОАДЕР сразу после ответа сервера!
    }
}
window.loadPosts = loadPosts

// ЗАГРУЗКА ПОСТА
export async function loadFullArticle() {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');
    if (!id) return;

    // 🛡 id приходит из адресной строки — в него могут записать что угодно
    // (кавычки, теги). Пропускаем только «безобидные» символы UUID.
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return;

    try {
        // 1. Получаем данные от нашего сервера (без браузерного кэша —
        // чтобы правки и удаление отражались сразу, а не «висели»)
        const response = await fetch(`${API_BASE}/api/article/${encodeURIComponent(id)}`, { cache: 'no-store' });
        const article = await response.json();
        if (!response.ok) throw new Error(article.error);

        // 2. Отрисовка текста и заголовков (ТВОЙ КОД)
        // 🛡 XSS-щит: заголовок — чистый текст (textContent), текст статьи —
        // HTML из rich-редактора, поэтому прогоняем через санитайзер
        document.getElementById('artTitle').innerText = article.title || '';
        document.getElementById('artText').innerHTML = sanitizeArticleHtml(article.text).replace(/\n/g, '<br>');
        const arti = document.getElementById('arti');
        if (arti) arti.textContent = `${article.title || ''} | iPosting`;

        const likesSpan = document.getElementById('artLikes');
        if (likesSpan) likesSpan.innerText = article.real_likes;




        const imgTag = document.getElementById('artImage');
        if (article.image && imgTag) {
            imgTag.src = article.image;
            imgTag.style.display = 'block';
        }
        if (document.getElementById('avtor')) {
            // Имя автора — ссылка на его публичный аккаунт
            // 🛡 имя экранируем: это данные другого пользователя
            const avtorName = escapeHtml(article.author_name || "Аноним");
            document.getElementById('avtor').innerHTML = article.user_id
                ? `<a class="author-link" href="user.html?id=${encodeURIComponent(article.user_id)}">${avtorName}</a>`
                : avtorName;
        }
        const postId = params.get('id');

        // Запоминаем id статьи: по нему работают кнопки лайка и закладок
        window.currentArticleId = postId;

        // (Регистрация просмотра перенесена ниже — теперь она уходит в фон
        // и НЕ блокирует отрисовку статьи)

        // Кнопка лайка на странице статьи раньше вызывалась без id
        // (likePost() без аргументов) и была мертвой — подключаем реальный id
        const likeBtnEl = document.getElementById('likeBtn');
        if (likeBtnEl) likeBtnEl.onclick = () => likePost(id);

        // Кнопка «В закладки» рядом с лайком: currentArticleId уже известен,
        // поэтому social.js может поставить ей правильное состояние
        const artBookmarkBtn = document.getElementById('artBookmark');
        if (artBookmarkBtn) artBookmarkBtn.onclick = () => window.toggleBookmark(id);
        if (typeof window.hydrateBookmarkButtons === 'function') window.hydrateBookmarkButtons();

        // 🚀 УСКОРЕНИЕ: отдельный запрос счётчика просмотров больше не нужен —
        // цифра уже приехала вместе со статьёй (article.view_count).
        // А сам просмотр регистрируется в фоне и не блокирует страницу.
        const viwElem = document.getElementById('viw');
        if (viwElem) {
            viwElem.textContent = String(article.view_count || 0);
        }
        if (typeof registerView === 'function') {
            const firstView = !localStorage.getItem(`viewed_${id}`);
            Promise.resolve(registerView(id)).then(async () => {
                if (!firstView) return; // повторный просмотр цифру не меняет
                try {
                    const countRes = await fetch(`${API_BASE}/api/view-count/${id}`);
                    if (countRes.ok) {
                        const data = await countRes.json();
                        const el = document.getElementById('viw');
                        if (el) el.innerHTML = `<span>${data.count}</span>`;
                    }
                } catch (e) { /* счётчик не критичен */ }
            });
        }

        // 3. Проверка прав на удаление/редактирование
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;
        const delArt = document.getElementById('delete-art');

        if (delArt && user && user.id === article.user_id) {
            delArt.innerHTML = `
                <div class="art-owner-actions">
                    <button type="button" class="btn-pill btn-pill--edit" onclick="openEditModal('${id}')">
                        Редактировать
                    </button>
                    <button type="button" class="btn-pill btn-pill--danger" onclick="deletePost('${id}')">
                        Удалить пост
                    </button>
                    <p id="read-time" style="display: none;"></p>
                </div>
            `;
        } else if (delArt) {
            // Не автор — контейнер остаётся пустым
            delArt.innerHTML = '';
        }

    } catch (err) {
        console.error('Ошибка загрузки поста:', err.message);
    }
}
window.loadFullArticle = loadFullArticle


// 2. ЗАГРУЗКА ДЛЯ ЛИЧНОГО АККАУНТА
export async function loadMyArticles() {
    try {
        // 1. Получаем живую сессию фронтенда, чтобы вытащить ID текущего пользователя
        const { data: { session } } = await supabase.auth.getSession();
        const currentUser = session?.user;
        if (!session || !currentUser) return;

        // 🔥 АБСОЛЮТНЫЙ ФИКС СИНИОРА: Передаем userId GET-параметром прямо в адресную строку URL!
        // Полностью вырезали блокирующийся блок headers! Ошибка 401 уничтожена на веки веков!
        // Запрос к бэкенду Express на Рендере (без браузерного кэша)
        const response = await fetch(`https://pro-info-api.onrender.com/api/my-articles?userId=${encodeURIComponent(currentUser.id)}`, { cache: 'no-store' });
        
        if (typeof window.checkAdminProfile === 'function') {
            window.checkAdminProfile();
        }
        
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);

        // 3. Сохраняем данные во внутренние массивы платформы iPosting
        window.allPostsData = data;

        // ЦИФРЫ НА ПИЛЮЛЯХ + восстановление сохранённой категории:
        // если пользователь выбрал «Природу» на главной, его личная
        // лента в кабинете открывается сразу отфильтрованной так же
        if (typeof refreshCategoryCounters === 'function') refreshCategoryCounters();
        const restoredCat = (typeof restoreCategoryFilter === 'function')
            ? restoreCategoryFilter()
            : 'Все';
        const myList = (restoredCat === 'Все')
            ? data
            : data.filter(p => getPostCategory(p) === restoredCat);
        window.displayedCount = myList.length;

        // Запускаем отрисовку полнотекстовых постов со всеми лайками и просмотрами
        if (typeof renderFilteredPosts === 'function') {
            renderFilteredPosts(myList);
        }

        // Свежие цифры в шапку личного кабинета (посты/лайки/просмотры)
        if (typeof window.updateProfileHeadStats === 'function') {
            window.updateProfileHeadStats(data);
        }
    } catch (err) {
        console.error("Ошибка загрузки моих постов в профиле:", err.message);
    }
}
window.loadMyArticles = loadMyArticles

window.togglePost = async function (postId) {
    const textBlock = document.getElementById(`text-${postId}`);
    const btn = document.getElementById(`btn-${postId}`);
    const commentSection = document.getElementById(`comments-section-${postId}`);
    const container = document.getElementById(`container-${postId}`);
    if (!container.classList.contains('expanded')) {
        // --- РАСКРЫВАЕМ ---
        container.classList.add('expanded');
        container.style.maxHeight = textBlock.scrollHeight + "px";
        btn.innerText = "Свернуть пост ↑";

        // 🚀 УСКОРЕНИЕ: показываем комменты СРАЗУ, а просмотр и счётчик
        // улетают в фон — раньше карточка разворачивалась только после
        // двух последовательных сетевых запросов (запрос + ожидание + запрос).
        if (commentSection) {
            commentSection.style.display = 'block';
            if (window.loadComments) loadComments(postId);
        }

        if (typeof registerView === 'function') {
            const firstView = !localStorage.getItem(`viewed_${postId}`);
            Promise.resolve(registerView(postId)).then(async () => {
                if (!firstView) return; // повторный просмотр цифру не меняет
                try {
                    const countRes = await fetch(`${API_BASE}/api/view-count/${postId}`);
                    if (countRes.ok) {
                        const data = await countRes.json();
                        const viewElem = document.getElementById(`viw-${postId}`);
                        if (viewElem) viewElem.innerText = data.count;
                    }
                } catch (e) { console.log("Счетчик пока спит..."); }
            });
        }

    } else {
        // --- СВОРАЧИВАЕМ ---
        container.classList.remove('expanded'); // Возвращаем градиент
        container.style.maxHeight = "230px"; // Возвр
        btn.innerText = "Развернуть пост ↓";
        if (commentSection) commentSection.style.display = 'none';

        const card = document.getElementById(`post-card-${postId}`);
        if (card) {
            const startTime = performance.now();
            const duration = 500; // Длительность твоей CSS анимации (0.5s)

            function scrollSync(now) {
                const elapsed = now - startTime;

                // Пока идет анимация, прижимаем нижний край карточки к низу экрана
                card.scrollIntoView({
                    behavior: 'auto', // 'auto' вместо 'smooth', чтобы не было конфликта скоростей
                    block: 'end'
                });

                // Если 500мс не прошло, запрашиваем следующий кадр анимации
                if (elapsed < duration) {
                    requestAnimationFrame(scrollSync);
                }
            }

            // Запускаем синхронизацию скролла
            requestAnimationFrame(scrollSync);
        }

    }
};

// Клик по пилюле «N комментариев»: раскрывает пост (если свёрнут),
// подгружает ветку и плавно проматывает к комментариям
window.focusComments = function (postId) {
    const section = document.getElementById(`comments-section-${postId}`);
    const container = document.getElementById(`container-${postId}`);
    if (!section) return;

    if (container && !container.classList.contains('expanded')) {
        window.togglePost(postId); // внутри уже откроет секцию и загрузит ветку
    } else {
        section.style.display = 'block';
        if (window.loadComments) window.loadComments(postId);
    }

    setTimeout(() => {
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 250);
};

export async function publishPost(data) {
    const title = data ? data.title : document.getElementById('postTitle').value;
    const image = data ? data.image : document.getElementById('postImage').value;

    // ТВОЯ МАГИЯ: сохраняем проверку инпута или редактируемого div
    const text = data ? data.text : (document.getElementById('postInput').value || document.getElementById('postInput')?.innerHTML);
    if (!title || !text) {
        return Swal.fire({
            title: "Пустые поля",
            text: "Заполните заголовок и текст поста.",
            icon: "warning",
            confirmButtonColor: "#f59e0b"
        });
    }

    try {
        // 1. Получаем токен сессии
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return openAuthModal();

        // 2. Отправляем данные на наш Node.js сервер строго по твоему роуту /api/publish
        const response = await fetch(`https://pro-info-api.onrender.com/api/publish`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                title,
                text, // Передаем текст как text
                image,
                id: window.currentEditId // Если null — сервер поймет, что это новый пост
            })
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.error);

        // 🚀 Статья создана/обновлена — сбрасываем локальные кэши ленты
        // и страниц аккаунтов, чтобы нигде не висело старьё
        invalidatePostsCache();
        invalidateAllUserPageCaches();

        // 3. УСПЕХ ДЕПЛОЯ
        const isEdit = !!window.currentEditId;

        // 🔥 UI/UX ТРИУМФ МЕГА-ОГУРЦА: Меняем уведомление для новых постов!
        // Если это редактирование старого поста (isEdit === true) - пишем "Обновлено!".
        // Если это создание новой статьи - честно пишем, что она улетела на проверку к Капибаре!
        if (isEdit) {
            await Swal.fire({
                title: "Пост обновлен!",
                icon: "success",
                timer: 1200,
                showConfirmButton: false
            });
            window.location.href = `article.html?id=${window.currentEditId}`;
        } else {
            // Новый пост уходит на модерацию и в общей лене не виден —
            // ведём автора в кабинет, где видны его статьи
            await Swal.fire({
                title: "Пост отправлен!",
                text: "После проверки администратором он появится на главной странице.",
                icon: "success",
                confirmButtonText: "Хорошо",
                confirmButtonColor: "#0ea5e9"
            });
            window.location.href = "profile.html";
        }

    } catch (err) {
        Swal.fire("Ошибка", err.message, "error");
    }
}
window.publishPost = publishPost;

window.deletePost = async function (postId) {
    // 1. Проверяем, что ID вообще пришел
    console.log("Пытаемся удалить пост с ID:", postId);

    if (!postId || postId === "undefined" || postId === "null") {
        console.error("Ошибка: ID поста пустой или некорректный!");
        return Swal.fire("Ошибка", "Не удалось определить ID поста для удаления", "error");
    }

    const result = await Swal.fire({
        title: "Удалить пост?",
        text: "Пост будет удален навсегда.",
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#ef4444",
        cancelButtonColor: "#94a3b8",
        confirmButtonText: "Удалить",
        cancelButtonText: "Отмена"
    });

    if (result.isConfirmed) {
        try {
            // 2. Удаляем через наш бэкенд (RLS больше не нужна:
            // сервер сам проверяет, что это ваша статья или вы kapibara)
            await deletePostOnServer(postId);

            await Swal.fire({
                title: "Пост удален",
                icon: "success",
                timer: 1200,
                showConfirmButton: false
            });

            if (document.getElementById('artTitle')) { // Если на странице есть заголовок статьи
                window.location.href = '/profile'; // Vercel сам поймет, что это profile.html
            } else {
                // Если мы в профиле, просто обновляем страницу, чтобы статья исчезла из списка
                location.reload();
            }
        } catch (err) {
            Swal.fire("Ошибка", err.message || "Ошибка на стороне базы данных", "error");
            console.error("Ошибка удаления поста:", err);
        }
    }
}
