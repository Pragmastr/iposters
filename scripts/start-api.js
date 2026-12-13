// main.js
import { loadPosts } from './posts.js';
import { loadFullArticle } from './posts.js';
// ФИКС: publishPost раньше НЕ импортировался, из-за чего строка
// `window.publishPost = publishPost` падала с ReferenceError и глушила
// ВЕСЬ модуль: лента постов на главной вообще не загружалась.
import { publishPost } from './posts.js';
import { loadMore } from './utils.js';
// import { calculateReadingTimeStat } from './time-read.js';
import { loginUser } from './signin.js';
import {why} from './documentashion.js';
import {checkUserProfile} from './render.js';
window.publishPost = publishPost;
window.loadMore = loadMore;
// Инициализируем глобальные данные
window.allPostsData = [];
window.displayedCount = 8;

// ПРОСТО ВЫЗОВ
// ЕСЛИ НА СТРАНИЦЕ ЕСТЬ АЙДИ АРТ ТЕКСТ (СТАТЬЯ)
if (document.getElementById('artText')) {
    // 🚀 УСКОРЕНИЕ: статья и лента грузятся ПАРАЛЛЕЛЬНО (раньше — строго друг
    // за другом), а полную ленту постов качаем только там, где она реально
    // нужна: на самой странице статьи нет ни сетки карточек, ни «Популярного».
    const jobs = [loadFullArticle()];
    if (document.getElementById('dynamic-cards') || document.getElementById('trending-list')) {
        jobs.push(loadPosts());
    }
    // Оберег: функции нет после рефакторинга (импорт закомментирован),
    // без проверки страница статьи падала бы на ReferenceError
    if (typeof calculateReadingTimeStat === 'function') calculateReadingTimeStat();
    await Promise.all(jobs);

}
if (document.getElementById('prof')) {
checkUserProfile() 
}
if (document.getElementById('dynamic-cards')) {

}
// ПРОВЕРКА: Если мы на главной (index.html)
if (document.getElementById('fact')) {
    console.log("Загружаем ленту постов...");
    // 🚀 Параллельно: лента не ждёт статью, статья не ждёт ленту
    // (loadFullArticle на главной без ?id= просто мгновенно выходит)
    await Promise.all([loadPosts(), loadFullArticle()]);


}
if (document.getElementById('doc')) {
why()
}