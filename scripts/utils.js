import { renderFilteredPosts } from './posts.js';
import {
    getAutoCategory,
    getPostCategory,
    getCurrentCategory,
    applyCategoryFilter
} from './categories.js';

// Категории больше не ищутся подстроками здесь — умный движок
// (границы слов, исключения, весовой скоринг) живёт в categories.js.
// getAutoCategory реэкспортируется для старых вызовов (posts.js).

export { getAutoCategory };



// -------------------------------------------------------------------------
// ФУНКЦИЯ ДЛЯ ГЛАВНОЙ, ОНА ПОКАЗЫВАЕТ ПЛАШКИ СО ВРЕМЕНЕМ ДЛЯ ЧТЕНИЯ РЯДОМ С КАРТОЧКАМИ 

// ВЕСЬ СЕКРЕТ В ТОМ ЧТО ОНА ВЫЗЫЫВАЕТСЯ В ФАЙЛЕ RENDER.JS В ФУНКЦИИ  renderFilteredPosts И ТАМ ОНА ВЫЗЫВАЕТСЯ С УСЛОВИЕМ post.text ЧТОБЫ ФУНКЦЯ ЧИТАЛА ТЕКСТ ИЗ АЙДИ ПОСТ ТЕКСТ КОТОРЫЙ ПРИСЫЛАЕТ СЕРВЕР

// ОНА БЕРЕТ ТЕКСТ КОТОРЫЙ НАДО ПОСЧИТАТЬ ИЗ УСЛОВИЯ POST.TEXT 
// В ВЫЗОВЕ ЕЕИ ЧИТАЕТ ТЕКСТ ИЗ ПЕРЕМЕННОЙ ПОСТ ТЕКС КОТОРУЮ ПРИСЛАЛ СЕРВЕР

// -----------------------------------------------------------------------------

export function calculateReadingTimeForCard(text) {
    if (!text) return "0 мин.";

    // Считаем слова
    const wordsCount = text.trim().split(/\s+/).length;
    const wpm = 180; // слов в минуту
    const minutes = Math.ceil(wordsCount / wpm);

    // Склонение (бонус!)
    let suffix = 'мин.';
    if (minutes === 1) suffix = 'мин.';
    if (minutes >= 2 && minutes <= 4) suffix = 'мин.';

    return `${minutes} ${suffix}`;
}


// ФУНКЦИЯ КОТОРАЯ С САМОГО НАЧАЛА ОТОБРАЖАЕТ ТОЛЬКО 8 КАРТОЧЕК И КОГДА НАЖИМАЕМ КНОПКУ ПОКАЗАТЬ ЕШЕ ОНА ПРОГОНАЯЕТ КАРТОЧКИ ЧЕРЕЗ ФИЛЬТР ТЭГА, ЧТОБЫ НЕ ОТКРЫТЬ ЕЩЕ 8 КАРТОЧЕК ДРУГОГО ФИЛЬТРА И ОТКРЫВАЕТ ЕЩЕ 8 КАРТОЧЕК С ТАКИМ ЖЕ ФИЛЬТРОМ

export function loadMore() {
    const start = window.displayedCount;
    window.displayedCount += 8; // Прибавляем 8
    const end = window.displayedCount;

    // 🗂 ФИКС СТАРОГО БАГА: раньше «Показать еще» дофильтровывало посты
    // ПО ОДНОМУ ЗАГОЛОВКУ (без текста), а сам фильтр — по заголовку
    // и тексту. Из-за расхождения вторая порция могла досыпать посты
    // чужой категории. Теперь и фильтр, и кнопка работают через один
    // и тот же кэшированный движок getPostCategory.
    const currentTag = getCurrentCategory();

    const allData = window.allPostsData || [];

    // Фильтруем данные заново и рисуем новую порцию
    const filtered = (currentTag === 'Все')
        ? allData
        : allData.filter(post => getPostCategory(post) === currentTag);
    window.currentFilteredCount = filtered.length;

    // 🗂 «Показать ещё» обязан досыпать посты в ТОМ ЖЕ порядке, в каком
    // их отсортировал активный раздел (Свежее/Популярное/…), — иначе
    // вторая порция могла бы приехать в чужом порядке.
    const ordered = (typeof window.feedSortPosts === 'function')
        ? window.feedSortPosts(filtered)
        : filtered;

    // 🐛 ФИКС «ЛУЧШЕГО»: раздел «Лучшее» дополнительно фильтрует посты по
    // периоду (День/Неделя/Месяц), и отобранных может оказаться МЕНЬШЕ,
    // чем уже показано. Раньше slice(start, end) возвращал пустой массив,
    // и лента целиком затиралась надписью «В этой категории пока пусто».
    // Теперь: досыпать нечего — молча прячем кнопку и не трогаем ленту.
    const loadMoreContainer = document.getElementById('load-more-container');
    if (ordered.length <= start) {
        window.displayedCount = ordered.length;
        if (loadMoreContainer) loadMoreContainer.style.display = 'none';
        return;
    }

    const nextChunk = ordered.slice(start, end);
    renderFilteredPosts(nextChunk, true);
}
window.loadMore = loadMore;


// ФУНКЦИЯ КОТОРАЯ СОРТИРУЕТ СТАТЬИ ПО ТЭГАМ КОГДА КЛИКАЮТ НА ФИЛЬТР ОПРЕДЕЛЕННОГО ТЭГА ТО ОТОБРАЖАЮТСЯ СТАТЬИ С ЭТИМ ТЭГОМ


function filterByTag(tag, button) {
    window.scrollTo({
        top: 0,
        behavior: 'smooth' // Сделает прокрутку плавной и кайфовой
    });

    // 🗂 Вся логика (подсветка пилюль, кэш, подсчёт, отрисовка,
    // запоминание выбора) — в categories.js → applyCategoryFilter.
    // Аргумент button больше не нужен: активная пилюля находится
    // по атрибуту data-cat, поэтому фильтр можно вызывать и из
    // кликабельной плашки категории на карточке поста.
    applyCategoryFilter(tag);
}
window.filterByTag = filterByTag;


let loaderInterval = null;

window.renderLoader = {
    start: function () {
        const container = document.getElementById('render-loader-container');
        const bar = document.getElementById('render-loader-bar');

        const percentText = document.getElementById('loader-percent');

        if (!container) return;

        container.style.display = 'block'; // Показываем прогресс-бар

        let currentPercent = 0;
        let timeLeft = 50; // Сколько секунд всего надо ждать

        // Очищаем старый интервал, если он вдруг был запущен
        clearInterval(loaderInterval);

        // Запускаем тик каждые 500 миллисекунд (полсекунды)
        loaderInterval = setInterval(() => {
            currentPercent += 1; // Увеличиваем на 1%

            // Каждые два тика (1 секунда) уменьшаем оставшееся время
            if (currentPercent % 2 === 0 && timeLeft > 0) {
                timeLeft -= 1;
            }

            // Обновляем данные на экране 
            bar.style.width = `${currentPercent}%`;
            percentText.innerText = currentPercent;


            // Если доползли до 100%, останавливаем счетчик
            if (currentPercent >= 100) {
                clearInterval(loaderInterval);
                // timerText.innerText = "0";
            }
        }, 500); // 500мс = полсекунды
    },

    stop: function () {
        clearInterval(loaderInterval); // Останавливаем таймер
        const container = document.getElementById('render-loader-container');
        if (container) {
            container.style.display = 'none'; // Полностью прячем блок загрузки
        }
    }
};

window.formatDoc = function (cmd, value = null) {
    document.execCommand(cmd, false, value);

    // Возвращаем фокус на поле
    const input = document.getElementById('postInput');
    input.focus();

    // ПРОВЕРКА: Нажата ли кнопка "Ж" прямо сейчас?
    const isBold = document.queryCommandState('bold');
    const boldBtn = document.getElementById('btn-bold');

    if (boldBtn) {
        // Если жирный включен — красим в твой фирменный голубой, если нет — возвращаем серый
        boldBtn.style.background = isBold ? '#41cfff' : '#e0e0e0';
        boldBtn.style.color = isBold ? 'white' : 'black';
    }


};
