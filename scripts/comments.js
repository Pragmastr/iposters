import { supabase, deleteCommentOnServer, escapeHtml } from './api.js';

if (!window.commentsLimit) {
    window.commentsLimit = {};
}

function buildCommentTree(list, parentId = null) {
    return list
        .filter(item => item.parent_id == parentId)
        .map(item => ({ ...item, replies: buildCommentTree(list, item.id) }));
}

// Относительное время: «5 мин назад» (formatTime живёт в staty.js)
function commentTime(dateString) {
    if (typeof window.formatTime === 'function') return window.formatTime(dateString);
    return new Date(dateString).toLocaleString('ru-RU', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
}

// Сколько всего ответов в ветке (для кнопки сворачивания)
function countReplies(comment) {
    return (comment.replies || []).reduce((sum, r) => sum + 1 + countReplies(r), 0);
}

export async function loadComments(postId, isLoadMore = false) {
    const list = document.getElementById(`comments-list-${postId}`);
    if (!list || !postId) return;

    // Лимит КОРНЕВЫХ веток: старт с 3, кнопка добавляет по 3
    if (!window.commentsLimit) {
        window.commentsLimit = {};
    }
    if (!window.commentsLimit[postId] || !isLoadMore) {
        window.commentsLimit[postId] = 3;
    } else if (isLoadMore) {
        window.commentsLimit[postId] += 3;
    }

    const currentLimit = window.commentsLimit[postId];

    try {
        const { data: { session } } = await supabase.auth.getSession();
        const user = session?.user;

        const response = await fetch(`https://pro-info-api.onrender.com/api/comments/${encodeURIComponent(postId)}`, { cache: 'no-store' });
        let allComments = await response.json();
        if (!Array.isArray(allComments)) {
            console.warn("Сервер вернул ошибку вместо списка комментариев.");
            allComments = [];
        }

        // Счётчики: в заголовке секции и на пилюле в панели действий
        const counter = document.getElementById(`comments-count-${postId}`);
        if (counter) {
            counter.textContent = String(allComments.length);
            counter.style.display = allComments.length > 0 ? '' : 'none';
        }
        const pillCounter = document.getElementById(`comments-pill-count-${postId}`);
        if (pillCounter) {
            pillCounter.textContent = String(allComments.length);
        }

        if (!allComments || allComments.length === 0) {
            list.innerHTML = `
                <div class="comments-empty">
                    <span class="comments-empty__icon">💬</span>
                    <span>Пока нет комментариев.<br>Напишите первым!</span>
                </div>`;
            const oldBtn = document.getElementById(`load-more-btn-${postId}`);
            if (oldBtn) oldBtn.remove();
            return;
        }

        // Корневые комментарии и ответы — собираем дерево
        const rootComments = allComments.filter(c => !c.parent_id || c.parent_id === 0 || c.parent_id === 'null' || c.parent_id === '0' || c.parent_id === '');
        const replyComments = allComments.filter(c => c.parent_id && c.parent_id !== 'null' && c.parent_id !== '0');

        const limitedRoots = rootComments.slice(0, currentLimit);
        const filteredFlatList = [...limitedRoots, ...replyComments];
        const commentTree = buildCommentTree(filteredFlatList, null);

        // Рекурсивный рендер ветки. Уровень 0 — корневая карточка,
        // уровень 1+ — ответы, выровненные тонкой линией слева (как на Reddit).
        function generateCommentHtml(c, level = 0) {
            const isOwner = user && user.id === c.user_id;
            const isRoot = level === 0;

            // 🛡 XSS-щит: комментарий — чистый текст, НИКОГДА HTML.
            // Сначала экранируем все теги, и только потом подсвечиваем
            // @упоминания (span вокруг уже безопасного текста).
            const rawText = String(c.content || c.text || '');
            const escapedText = escapeHtml(rawText);
            const formattedText = escapedText.replace(/(@[a-zA-Z0-9_а-яА-ЯёЁ]+)/g,
                `<span class="mention-tag">$1</span>`
            );

            // Имя автора: для своих комментариев берём живые метаданные
            // сессии, для чужих — имя, присланное сервером
            const currentAuthorName = isOwner
                ? (user.user_metadata?.display_name || user.user_metadata?.name || 'Автор')
                : (c.user_name || 'Аноним');

            // 🛡 Имя — тоже данные пользователя: экранируем для HTML,
            // а в onclick передаём через data-атрибут
            const safeAuthorName = escapeHtml(currentAuthorName);
            const avatarLetter = escapeHtml((currentAuthorName || '?').trim().charAt(0).toUpperCase() || '?');
            const safeTime = commentTime(c.created_at);

            // Имя автора ведёт на публичный аккаунт; у анонимов клик по
            // имени подставляет ответ
            const authorHtml = c.user_id
                ? `<a href="user.html?id=${encodeURIComponent(c.user_id)}" class="cmt__author">${safeAuthorName}</a>`
                : `<span class="cmt__author" style="cursor: pointer;"
                      data-author="${safeAuthorName}"
                      onclick="window.prepareReply('${postId}', '${c.id}', this.dataset.author)">${safeAuthorName}</span>`;

            const repliesCount = countReplies(c);
            const collapseBtn = repliesCount > 0
                ? `<button type="button" class="cmt__collapse" onclick="window.toggleCommentThread('${c.id}')" title="Свернуть ветку">
                       <span class="cmt__collapse-icon">▾</span>
                       <span>${repliesCount} ${repliesCount === 1 ? 'ответ' : 'ответов'}</span>
                   </button>`
                : '';

            return `
            <div class="cmt ${isRoot ? 'cmt--root' : 'cmt--reply'}" id="cmt-${c.id}">
                <div class="cmt__row">
                    ${c.user_id
                        ? `<a class="cmt__avatar" href="user.html?id=${encodeURIComponent(c.user_id)}" title="${safeAuthorName}">${avatarLetter}</a>`
                        : `<span class="cmt__avatar" style="cursor: pointer;" title="${safeAuthorName}"
                              data-author="${safeAuthorName}"
                              onclick="window.prepareReply('${postId}', '${c.id}', this.dataset.author)">${avatarLetter}</span>`
                    }
                    <div class="cmt__main">
                        <div class="cmt__head">
                            ${authorHtml}
                            <span class="cmt__time">${safeTime}</span>
                            ${collapseBtn}
                        </div>
                        <p class="cmt__body">${formattedText}</p>
                        <div class="cmt__actions">
                            <button type="button" class="cmt__act"
                                    data-author="${safeAuthorName}"
                                    onclick="window.prepareReply('${postId}', '${c.id}', this.dataset.author)">Ответить</button>
                            ${isOwner ? `
                            <button type="button" class="cmt__act cmt__act--danger"
                                    onclick="window.deleteComment('${c.id}', '${postId}')">Удалить</button>
                            ` : ''}
                        </div>
                        ${c.replies && c.replies.length > 0 ? `
                        <div class="cmt__replies">
                            ${c.replies.map(reply => generateCommentHtml(reply, level + 1)).join('')}
                        </div>
                        ` : ''}
                    </div>
                </div>
            </div>
            `;
        }

        list.innerHTML = commentTree.map(c => generateCommentHtml(c, 0)).join('');

        // Кнопка «Показать ещё» — только если корневых веток больше лимита
        const oldBtn = document.getElementById(`load-more-btn-${postId}`);
        if (oldBtn) oldBtn.remove();

        if (rootComments.length > limitedRoots.length) {
            list.insertAdjacentHTML('afterend', `
                <button id="load-more-btn-${postId}" class="comments-more" type="button"
                        onclick="loadComments('${postId}', true)">
                    Показать ещё комментарии
                </button>
            `);
        }

    } catch (err) {
        console.error("Ошибка рендера комментариев:", err);
    }
};
window.loadComments = loadComments;

// Свернуть / развернуть ветку комментариев
window.toggleCommentThread = function (commentId) {
    const el = document.getElementById(`cmt-${commentId}`);
    if (!el) return;
    const collapsed = el.classList.toggle('is-collapsed');
    const icon = el.querySelector(':scope > .cmt__row .cmt__collapse-icon');
    if (icon) icon.textContent = collapsed ? '▸' : '▾';
};

// Подготовка ответа: чип «Ответ …» над полем + @упоминание в тексте
window.prepareReply = function (postId, commentId, authorName) {
    const input = document.getElementById(`commentInput-${postId}`);
    if (!input) return;

    input.setAttribute('data-parent-id', commentId);
    input.value = `@${authorName}, `;
    input.focus();

    // Показываем чип, чтобы было видно, кому отвечаем
    const chip = document.getElementById(`reply-chip-${postId}`);
    const chipName = document.getElementById(`reply-chip-name-${postId}`);
    if (chip) chip.style.display = 'inline-flex';
    if (chipName) chipName.textContent = authorName;
};

// Отмена ответа: снимаем чип и родительский комментарий
window.cancelReply = function (postId) {
    const input = document.getElementById(`commentInput-${postId}`);
    if (input) {
        input.removeAttribute('data-parent-id');
        input.value = '';
    }
    const chip = document.getElementById(`reply-chip-${postId}`);
    if (chip) chip.style.display = 'none';
};

// Отправка комментария (умеет parentId — уходит в нужную ветку)
window.sendComment = async function (postId, isLoadMore = false) {
    const input = document.getElementById(`commentInput-${postId}`);
    if (!input) return;

    const text = input.value.trim();
    if (!text) return Swal.fire({
        title: "Пустой комментарий",
        text: "Напишите хотя бы пару слов.",
        icon: "warning",
        confirmButtonColor: "#0ea5e9"
    });

    const parentId = input.getAttribute('data-parent-id');

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return openAuthModal();

    const sendBtn = document.querySelector(`#comments-section-${postId} .comment-form__send`);
    if (sendBtn) sendBtn.disabled = true;

    try {
        const response = await fetch(`https://pro-info-api.onrender.com/api/comments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                postId,
                text,
                parentId: parentId ? parseInt(parentId) : null
            })
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.error);

        // Очистка формы и состояния ответа после успешной отправки
        input.value = '';
        input.removeAttribute('data-parent-id');
        window.cancelReply(postId);

        Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'success',
            title: 'Комментарий отправлен на модерацию',
            showConfirmButton: false,
            timer: 2600
        });

        // Мгновенно обновляем ветку комментов этой статьи
        if (window.loadComments) window.loadComments(postId);

    } catch (err) {
        Swal.fire("Не отправилось", err.message, "error");
    } finally {
        if (sendBtn) sendBtn.disabled = false;
    }
};

// Удаление комментария (каскад ответов подчистит бэкенд)
window.deleteComment = async function (commentId, postId) {
    const result = await Swal.fire({
        title: 'Удалить комментарий?',
        text: 'Вместе со всеми ответами. Действие необратимо.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#ef4444',
        cancelButtonColor: '#94a3b8',
        confirmButtonText: 'Удалить',
        cancelButtonText: 'Отмена'
    });

    if (result.isConfirmed) {
        try {
            // Удаляем через бэкенд: сервер проверит права (автор или админ)
            await deleteCommentOnServer(commentId);

            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: 'Комментарий удалён',
                showConfirmButton: false,
                timer: 2200
            });
            if (window.loadComments) window.loadComments(postId);
        } catch (err) {
            Swal.fire('Ошибка', err.message, 'error');
        }
    }
};
