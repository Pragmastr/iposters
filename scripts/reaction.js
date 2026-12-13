import { supabase } from './render.js';
export async function likePost(postId) {
    // ВАЖНО: Теперь postId приходит как аргумент, а не из URL
    if (!postId) return;

    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;

    // 1. Быстрая проверка для анонимов через localStorage
    if (!user) {
        const myLikes = JSON.parse(localStorage.getItem('my_likes') || '[]');
        if (myLikes.includes(postId)) {
            return Swal.fire("Упс!", "Вы уже поставили лайк этому посту", "info");
        }
    }

    // 2. 🚀 ОПТИМИСТИЧНЫЙ UI: салют и +1 летят МГНОВЕННО, ещё до ответа
    // сервера. Сервер вернёт точное число — поставим его; при ошибке откатим.
    const likesSpan = document.getElementById(`likes-count-${postId}`);
    const artLikesSpan = document.getElementById('artLikes');
    const prevCount = parseInt(((likesSpan || artLikesSpan) ? (likesSpan || artLikesSpan).innerText : '0'), 10) || 0;

    if (likesSpan) likesSpan.innerText = prevCount + 1;
    if (artLikesSpan) artLikesSpan.innerText = prevCount + 1;

    if (typeof confetti === 'function') {
        confetti({
            particleCount: 150,
            spread: 70,
            origin: { y: 0.7 },
            colors: ['#41cfff', '#ffffff', '#ff8000']
        });
    }

    const revertLike = () => {
        if (likesSpan) likesSpan.innerText = prevCount;
        if (artLikesSpan) artLikesSpan.innerText = prevCount;
    };

    // 3. Запрос на сервер (передаем postId) — подтверждение летит в фоне
    try {
        const response = await fetch('https://pro-info-api.onrender.com/api/like', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': session ? `Bearer ${session.access_token}` : ''
            },
            body: JSON.stringify({ postId: postId }) // Передаем наш ID
        });

        const result = await response.json();

        if (response.ok) {
            // Точное число с сервера — показываем его
            if (likesSpan) likesSpan.innerText = result.count;
            if (artLikesSpan) artLikesSpan.innerText = result.count;

            // Записываем анониму в локалку
            if (!user) {
                const myLikes = JSON.parse(localStorage.getItem('my_likes') || '[]');
                myLikes.push(postId);
                localStorage.setItem('my_likes', JSON.stringify(myLikes));
            }
        } else if (result.error === "already_liked") {
            revertLike();
            Swal.fire("Упс!", "Вы уже поставили лайк этому посту", "info");
        } else {
            revertLike();
        }
    } catch (err) {
        revertLike();
        console.error("Like error:", err);
    }
};
window.likePost = likePost