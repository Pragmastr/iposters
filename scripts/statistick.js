function updateHubStats(posts) {
    const postsCount = document.getElementById('stat-posts');
    const likesCount = document.getElementById('stat-likes');
    const viewsCount = document.getElementById('stat-views');

    // Если хотя бы одного элемента нет — просто выходим из функции и не ломаем код
    if (!postsCount || !likesCount) return;

    // Красивые числа с разделителями: 12345 -> «12 345»
    const formatNumber = (num) => Number(num || 0).toLocaleString('ru-RU');

    // Общее количество статей
    postsCount.innerText = formatNumber(posts.length);

    // Сумма всех лайков по всем постам
    const totalLikes = posts.reduce((sum, post) => sum + (post.real_likes || 0), 0);
    likesCount.innerText = formatNumber(totalLikes);

    // Суммарные просмотры всех постов (блок «Просмотров» добавлен на главной)
    if (viewsCount) {
        const totalViews = posts.reduce((sum, post) => sum + (post.viewCount || post.views || 0), 0);
        viewsCount.innerText = formatNumber(totalViews);
    }
}
