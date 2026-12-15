// ============================================================================
// 🗂 УМНЫЙ ФИЛЬТР КАТЕГОРИЙ iPosting
//
// Почему старый getAutoCategory ошибался: он искал КОРОТКИЕ ПОДСТРОКИ
// по всему тексту без границ слов, и первое совпадение побеждало.
// Из-за этого «который» попадал в Природа (внутри есть «кот»), «песня» —
// тоже в Природа («пес»), «я еду в школу» — в Еда («ед»), а кнопка
// «Спорт» была навсегда пустой, потому что спорта в словаре не было вовсе.
//
// Новый движок отличает категории так:
//   1. ГРАНИЦЫ СЛОВ — основа слова сравнивается только с НАЧАЛОМ слова
//      (токена), поэтому «кот» больше не ловит «который»;
//   2. ИСКЛЮЧЕНИЯ — у коварных основ есть списки запрещённых продолжений
//      («пес» не матчит «песню», «суп» — «супер», «чип» — «чипсы»);
//   3. ВЕСОВОЙ СКОРИНГ — категории не «первое совпадение», а САМАЯ
//      весомая: совпадение в заголовке ×3, разные корни дают бонус,
//      поэтому «приготовить пиццу в лесу» — это Еда, а не Природа;
//   4. ПОРОГ — одно упоминание посреди текста категорию НЕ присваивает
//      (нужно ≥3 баллов), так что мимолётное слово не уводит пост
//      в чужую ленту;
//   5. КЭШ — категория считается один раз на пост и запоминается,
//      повторные фильтрации мгновенны;
//   6. СЧЁТЧИКИ — на каждой пилюле фильтра видно, сколько постов
//      в категории, пустые категории приглушены.
// ============================================================================

export const CATEGORIES = ['Еда', 'Интернет', 'Искусство', 'Природа', 'Спорт', 'Технологии'];
export const DEFAULT_CATEGORY = 'Инфо'; // категория «без категории» — всё, что не набрало порога
export const ALL_FILTERS = ['Все', ...CATEGORIES, DEFAULT_CATEGORY];

// ----------------------------------------------------------------------------
// 1. СЛОВАРЬ: основа слова + запрещённые продолжения + вес
//    [основа, [исключения-продолжения], вес (1 — обычный, 2 — сильный сигнал)]
// ----------------------------------------------------------------------------

const D = (stem, bad, w) => ({ stem, bad: bad || [], w: w || 1 });

const CATEGORY_RULES = {

    'Еда': {
        stems: [
            D('еда', [], 2), D('блюд'), D('кухн', [], 2), D('рецепт', [], 2),
            D('пригот', [], 2), D('готов', ['готовн']), D('запеч'), D('печен'),
            D('выпеч'), D('жарен'), D('жари', ['вариан']), D('варен'), D('вари', ['вариан', 'варь']),
            D('тушен'), D('суп', ['супер', 'супп', 'супор']), D('салат', [], 2),
            D('пицц', [], 2), D('бургер', [], 2), D('завтрак', [], 2), D('обед', [], 2),
            D('ужин', [], 2), D('лаком'), D('десерт', [], 2), D('торт'), D('пирог'),
            D('пирожен', [], 2), D('блин', ['блинд']), D('борщ', [], 2), D('макарон'),
            D('каш', ['кашл', 'кашал']), D('сыр', ['сырост', 'сыре']), D('мяс', [], 2),
            D('овощ', [], 2), D('фрукт', [], 2), D('яичн'), D('омлет', [], 2),
            D('шоколад', [], 2), D('конфет', [], 2), D('сладк'), D('морожен', [], 2),
            D('напит'), D('сок', ['сокр', 'сокол', 'соке']), D('кофе', [], 2),
            D('чай', ['чайн']), D('кефир', [], 2), D('йогурт', [], 2), D('молок'),
            D('хлеб'), D('творог', [], 2), D('бутерброд', [], 2), D('веган'),
            D('вегетариан'), D('вегетериан'), D('перекус'), D('дегуст'),
            D('вкусн'), D('куш'), D('продукт'), D('съедоб'), D('чипс')
        ],
        phrases: []
    },

    'Интернет': {
        stems: [
            D('интернет', [], 2), D('сайт', [], 2), D('браузер', [], 2), D('веб'),
            D('мессендж'), D('онлайн'), D('хостинг'), D('домен'), D('роутер'),
            D('модем'), D('вайфай'), D('wifi', [], 2), D('провайдер'), D('трафик'),
            D('спам'), D('фишинг', [], 2), D('вирус', ['вирусолог']), D('антивирус', [], 2),
            D('хакер', [], 2), D('взлом'), D('пароль'), D('аккаунт'), D('ютуб', [], 2),
            D('youtube', [], 2), D('тикток', [], 2), D('телеграм', [], 2),
            D('telegram', [], 2), D('дискорд', [], 2), D('чат'), D('блог'),
            D('влог'), D('стрим'), D('репост'), D('скриншот'), D('подключ'),
            D('ссылк', ['слизк']), D('сеть', ['сетк', 'сетч']), D('кабель'),
            D('ethernet', [], 2), D('пинг', ['пингв']), D('ддос'), D('ddos')
        ],
        phrases: [['wi-fi', 2], ['веб-сайт', 2], ['социальная сеть', 3], ['социальные сети', 3]]
    },

    'Технологии': {
        stems: [
            D('технолог', [], 2), D('сервер'), D('робот'), D('нейросет', [], 2),
            D('нейронн'), D('ии', ['иис'], 2), D('ai', [], 2), D('chatgpt', [], 2),
            D('gpt'), D('midjourney', [], 2), D('нейро'), D('программ'),
            D('код'), D('компьютер', [], 2),
            D('комп', ['компан', 'компас', 'компот', 'компресс', 'компет', 'компо', 'компакт', 'компле']),
            D('ноутбук', [], 2), D('смартфон'), D('гаджет', [], 2), D('процессор', [], 2),
            D('видеокарт', [], 2), D('оперативк'), D('приложен'), D('разработ'),
            D('алгоритм', [], 2), D('python', [], 2), D('питон'), D('javascript', [], 2),
            D('джаваскрипт', [], 2), D('js'), D('линукс'), D('linux'), D('виндовс'),
            D('windows'), D('андроид'), D('android'), D('ios'), D('айфон'), D('iphone'),
            D('айпад'), D('ipad'), D('bluetooth'), D('блютуз'), D('usb'),
            D('дрон', [], 2), D('принтер'), D('сканер'), D('батарей'),
            D('инноваци'), D('космос'), D('космич'), D('ракет'), D('спутник'),
            D('инженер'), D('электроник'), D('электр', ['электор']), D('чип', ['чипс']),
            D('видеоигр', [], 2), D('консол'), D('наук'), D('научн'),
            D('эксперимент'), D('движок'), D('скрипт'), D('обновлен')
        ],
        phrases: [['искусственный интеллект', 3], ['нейронная сеть', 3], ['нейронные сети', 3], ['машинное обучение', 3]]
    },

    'Природа': {
        stems: [
            D('капибар', [], 2), D('животн', [], 2), D('кот', ['котор']), D('кошк', [], 2),
            D('котен', [], 2), D('пес', ['песн', 'песок', 'песоч', 'песк', 'пест']),
            D('шерст', [], 2), D('пес', ['песн', 'песок', 'песоч', 'песк', 'пест']),
            D('собак', [], 2), D('щен', [], 2), D('лес'), D('природ', [], 2),
            D('море'), D('птиц', [], 2), D('эко', ['эконом', 'эконо']), D('океан', [], 2),
            D('озер'), D('рек', ['рекорд', 'реклам', 'рекоменд', 'реконструк', 'рекурс', 'рекупер']),
            D('горы'), D('горн', ['горнило', 'горнист']), D('цветы', [], 2), D('цветк', [], 2),
            D('цветен'), D('цветущ'), D('расцвет'), D('дерев', ['деревн']), D('трав', ['травм']),
            D('звер'), D('насеком', [], 2), D('муравь', [], 2), D('пчел', [], 2),
            D('бабочк', [], 2), D('джунгли'), D('зоопарк', [], 2), D('зоо'),
            D('амадин', [], 2), D('гульд'), D('орнитол', [], 2), D('яйц'), D('матк'),
            D('самк'), D('волк', [], 2), D('волч'), D('медвед', [], 2),
            D('лис', ['лист', 'лисап', 'лиф']), D('белк'), D('заяц', [], 2), D('зайч'),
            D('мыш', ['мышле', 'мышц']), D('хомяк', [], 2), D('дельфин', [], 2),
            D('акула', [], 2), D('кит', ['кита', 'китар']), D('крокодил', [], 2),
            D('черепах', [], 2), D('пингвин', [], 2), D('змея', [], 2), D('зме'), D('лягушк', [], 2),
            D('жаба', [], 2), D('бобр', [], 2), D('выдр'), D('снег'), D('дожд'),
            D('гроза'), D('ураган'), D('зима'), D('лето'), D('весна', ['веснушк']),
            D('осень'), D('сад', ['сади']), D('огород', [], 2), D('грядк'), D('урожай'),
            D('гриб'), D('ягод'), D('мох'), D('климат'), D('погод'), D('закат'),
            D('рассвет'), D('вулкан', [], 2), D('рыб')
        ],
        phrases: [['красная книга', 3]]
    },

    'Искусство': {
        stems: [
            D('рисов'), D('нарисов'), D('картин', ['картинк']), D('поделк', [], 2),
            D('мастер'), D('лепк', [], 2), D('лепи', ['лепест']), D('краск', [], 2),
            D('холст', [], 2), D('музей', [], 2), D('галере', [], 2), D('театр', [], 2),
            D('кино', [], 2), D('фильм'), D('кинематогр'), D('музык'),
            D('песн', [], 2), D('гитар', [], 2), D('фортепиан'), D('пианин', [], 2),
            D('скрипк', [], 2), D('баян'), D('аккордеон'), D('флейт'),
            D('барабан'), D('художн', [], 2), D('живопис', [], 2), D('скульптур', [], 2),
            D('архитектур'), D('поэзи', [], 2), D('стих', ['стихия', 'стихий']),
            D('литератур', [], 2), D('книг'), D('роман', ['романт']), D('дизайн'),
            D('фото', ['фотон']), D('выставк', [], 2), D('вышивк', [], 2), D('вязан'),
            D('оригами', [], 2), D('скетч', [], 2), D('графит'), D('мозаик', [], 2),
            D('витраж', [], 2), D('керамик'), D('танец', [], 2), D('танц'),
            D('хореограф'), D('портрет'), D('аниме'), D('манг', ['мангал']),
            D('твор', ['творо']), D('искусств', [], 2), D('цвет')
        ],
        phrases: []
    },

    'Спорт': {
        stems: [
            D('спорт', [], 2), D('футбол', ['футболк'], 2), D('хоккей', [], 2),
            D('баскетб', [], 2), D('волейб', [], 2), D('теннис', [], 2),
            D('бадминтон', [], 2), D('шахмат'), D('бег', ['бегем', 'бегл']),
            D('марафон', [], 2), D('трениров'), D('фитнес', [], 2), D('гимнаст', [], 2),
            D('олимпиад'), D('матч', [], 2), D('турнир', [], 2), D('чемпион'),
            D('велосипед'), D('велоси'), D('велогонк', [], 2), D('лыжн', [], 2),
            D('коньк', [], 2), D('плаван'), D('плават', ['плавн']), D('скалолаз', [], 2),
            D('бокс', [], 2), D('карат', [], 2), D('дзюдо', [], 2), D('айкидо', [], 2),
            D('йог', ['йогур']), D('зарядк'), D('штанг'), D('жим', ['жимол']),
            D('турник', [], 2), D('отжиман'), D('приседан'), D('спортзал', [], 2),
            D('стадион'), D('соревнован'), D('эстафет', [], 2), D('гандбол', [], 2),
            D('спортсмен', [], 2), D('кроссфит', [], 2), D('бодибилд', [], 2),
            D('пауэрлифт')
        ],
        phrases: []
    }
};

// ----------------------------------------------------------------------------
// 2. ТОНКАЯ НАСТРОЙКА
// ----------------------------------------------------------------------------

const TITLE_BOOST = 3;      // совпадение в заголовке весит втрое больше
const TOKEN_CAP = 3;        // одна форма слова не даёт больше 3 очков (анти-спам)
const MAX_TOKENS = 4000;    // для классификации хватает «шапки» текста
const DISTINCT_BONUS = 2;  // каждый дополнительный уникальный корень — бонус
const MIN_SCORE = 3;        // ниже порога категория не присваивается → «Инфо»

// ----------------------------------------------------------------------------
// 3. ТОКЕНИЗАЦИЯ И МАТЧИНГ (быстро: ~миллисекунды на сотню постов)
// ----------------------------------------------------------------------------

// Разбиваем текст на слова и сразу сворачиваем в Map «слово → сколько раз».
// Уникальных форм в посте — сотни: бежать по ним в разы дешевле, чем по
// всем повторам, а повторы и так капятся на TOKEN_CAP.
function countTokens(str, maxTokens) {
    if (!str) return null;
    const counts = new Map();
    let distinct = 0;
    const parts = String(str)
        .toLowerCase()
        .replace(/ё/g, 'е')
        .split(/[^0-9a-zа-я]+/);
    for (let i = 0; i < parts.length; i++) {
        const t = parts[i];
        if (!t) continue;
        if (counts.has(t)) {
            counts.set(t, counts.get(t) + 1);
        } else if (distinct < maxTokens) {
            counts.set(t, 1);
            distinct++;
        }
    }
    return counts.size ? counts : null;
}

// Слово подходит, если НАЧИНАЕТСЯ с основы и не попадает в исключения.
function tokenMatches(token, stem, bad) {
    if (!token.startsWith(stem)) return false;
    for (let i = 0; i < bad.length; i++) {
        if (token.startsWith(bad[i])) return false;
    }
    return true;
}

// Скомпилированные правила: основы разложены по первой букве слова.
// Токен сверяется только со «своей» маленькой полкой (8–10 основ),
// а не со всем словарём — классификация сотен постов укладывается
// в единицы миллисекунд.
function compileRules(rules) {
    const byFirst = new Map(); // код первой буквы → [правило, ...]
    for (let r = 0; r < rules.stems.length; r++) {
        const rule = rules.stems[r];
        const key = rule.stem.charCodeAt(0);
        let bucket = byFirst.get(key);
        if (!bucket) {
            bucket = [];
            byFirst.set(key, bucket);
        }
        bucket.push(rule);
    }
    return { byFirst, phrases: rules.phrases || [] };
}

const COMPILED = {};
for (let i = 0; i < CATEGORIES.length; i++) {
    COMPILED[CATEGORIES[i]] = compileRules(CATEGORY_RULES[CATEGORIES[i]]);
}

function scanTokens(counts, compiled, isTitle, acc) {
    if (!counts) return;
    for (const [token, n] of counts) {
        const bucket = compiled.byFirst.get(token.charCodeAt(0));
        if (!bucket) continue;
        for (let j = 0; j < bucket.length; j++) {
            const rule = bucket[j];
            if (tokenMatches(token, rule.stem, rule.bad)) {
                const add = n > TOKEN_CAP ? TOKEN_CAP : n;
                const rec = acc.get(rule.stem);
                if (rec) {
                    rec[isTitle ? 0 : 1] += add;
                } else {
                    acc.set(rule.stem, isTitle ? [add, 0, rule.w] : [0, add, rule.w]);
                }
            }
        }
    }
}

function scoreCategory(compiled, titleCounts, textCounts, titleLower, textLower) {
    const acc = new Map(); // основа → [очки заголовка, очки текста, вес]
    scanTokens(titleCounts, compiled, true, acc);
    scanTokens(textCounts, compiled, false, acc);

    let score = 0;
    let distinct = 0;
    for (const rec of acc.values()) {
        score += (rec[0] * TITLE_BOOST + rec[1]) * rec[2];
        distinct++;
    }

    // Бонус за разнообразие сигналов: «рецепт + борщ» весомее, чем «борщ» трижды
    if (distinct > 1) score += (distinct - 1) * DISTINCT_BONUS;

    // Фразы ищем по «сырой» строке — у готовых оборотов ложных тревог нет
    for (let p = 0; p < compiled.phrases.length; p++) {
        const phrase = compiled.phrases[p][0];
        const w = compiled.phrases[p][1];
        if (titleLower.includes(phrase)) score += w * TITLE_BOOST;
        else if (textLower.includes(phrase)) score += w;
    }

    return score;
}

// ----------------------------------------------------------------------------
// 4. КЛАССИФИКАТОР + КЭШ
// ----------------------------------------------------------------------------

const categoryCache = new Map(); // post.id → { title, text, category }
const CACHE_LIMIT = 3000;

// Главная функция: вернёт категорию любого поста.
// Приоритет: явная категория поста (если бэкенд когда-нибудь добавит поле
// post.category) → кэш → классификация по заголовку и тексту.
export function getPostCategory(post) {
    if (!post) return DEFAULT_CATEGORY;

    const explicit = post.category;
    if (typeof explicit === 'string' && ALL_FILTERS.indexOf(explicit) !== -1) {
        return explicit;
    }

    const id = post.id || (post.title + '::' + String(post.text || '').length);
    const title = String(post.title || '');
    const text = String(post.text || '');

    const cached = categoryCache.get(id);
    if (cached && cached.title === title && cached.text === text) {
        return cached.category;
    }

    const category = classifyText(title, text);

    if (categoryCache.size >= CACHE_LIMIT) categoryCache.clear();
    categoryCache.set(id, { title, text, category });
    return category;
}

export function classifyText(title, text) {
    const titleLower = String(title || '').toLowerCase().replace(/ё/g, 'е');
    const textLower = String(text || '').toLowerCase().replace(/ё/g, 'е');
    const titleCounts = countTokens(title, MAX_TOKENS);
    const textCounts = countTokens(text, MAX_TOKENS);

    let best = null;
    let bestScore = 0;

    for (let c = 0; c < CATEGORIES.length; c++) {
        const score = scoreCategory(
            COMPILED[CATEGORIES[c]],
            titleCounts, textCounts, titleLower, textLower
        );
        if (score > bestScore) {
            bestScore = score;
            best = CATEGORIES[c];
        }
    }

    if (!best || bestScore < MIN_SCORE) return DEFAULT_CATEGORY;
    return best;
}

// Обратная совместимость: старый код (posts.js) зовёт getAutoCategory(title, text)
export function getAutoCategory(title, text = '') {
    return classifyText(title, text);
}

// ----------------------------------------------------------------------------
// 5. UI: СЧЁТЧИКИ НА ПИЛЮЛЯХ ФИЛЬТРА
// ----------------------------------------------------------------------------

// Считает посты по категориям (использует кэш — после первого прохода быстро)
export function countByCategory(posts) {
    const counts = {};
    counts['Все'] = posts.length;
    for (let i = 0; i < CATEGORIES.length; i++) counts[CATEGORIES[i]] = 0;
    counts[DEFAULT_CATEGORY] = 0;

    for (let i = 0; i < posts.length; i++) {
        const cat = getPostCategory(posts[i]);
        if (counts[cat] !== undefined) counts[cat]++;
    }
    return counts;
}

function ensureCountBadge(btn) {
    let badge = btn.querySelector('.filter-count');
    if (!badge) {
        badge = document.createElement('span');
        badge.className = 'filter-count';
        btn.appendChild(badge);
    }
    return badge;
}

// Обновляет цифры на всех пилюлях фильтра (десктопных и мобильных).
// Вызывается после каждой загрузки данных в window.allPostsData.
export function refreshCategoryCounters() {
    if (typeof document === 'undefined') return;
    const pills = document.querySelectorAll('.filter-btn[data-cat]');
    if (!pills.length) return;

    const posts = Array.isArray(window.allPostsData) ? window.allPostsData : [];
    const counts = countByCategory(posts);

    pills.forEach((btn) => {
        const cat = btn.getAttribute('data-cat');
        const badge = ensureCountBadge(btn);
        const n = counts[cat] !== undefined ? counts[cat] : 0;
        badge.textContent = String(n);
        // Пустые категории приглушаем — но кликнуть можно (увидим «пусто»)
        btn.classList.toggle('filter-btn--empty', n === 0 && cat !== 'Все');
    });
}

// ----------------------------------------------------------------------------
// 6. UI: СОСТОЯНИЕ ФИЛЬТРА (активная категория, восстановление, сброс)
// ----------------------------------------------------------------------------

const FILTER_STORAGE_KEY = 'iposting_active_category';

function normalizeCategory(tag) {
    const clean = String(tag || '').replace(/^#/, '').trim();
    if (clean === 'Все' || ALL_FILTERS.indexOf(clean) !== -1) return clean;
    return 'Все';
}

// Текущая категория: по активной пилюле, иначе по window.activeCategory
export function getCurrentCategory() {
    const active = document.querySelector('.filter-btn[data-cat].active');
    if (active) return normalizeCategory(active.getAttribute('data-cat'));
    if (window.activeCategory) return normalizeCategory(window.activeCategory);
    return 'Все';
}

// Применяет фильтр категории: подсвечивает пилюли, фильтрует ленту, рисует.
export function applyCategoryFilter(tag) {
    const target = normalizeCategory(tag);

    // Запоминаем выбор — переживёт перезагрузку и переходы между страницами
    window.activeCategory = target;
    try { localStorage.setItem(FILTER_STORAGE_KEY, target); } catch (e) { /* приватный режим */ }

    // Страница без пилюль фильтра (публичный аккаунт user.html):
    // молча фильтровать ленту нельзя — пользователь не увидит, как её
    // отменить. Вместо этого клик по категории ведёт на главную ленту,
    // где фильтр сразу применяется (restoreCategoryFilter) и его
    // видно на пилюлях.
    const hasPills = typeof document !== 'undefined' &&
        !!document.querySelector('.filter-btn[data-cat]');
    if (!hasPills) {
        window.location.href = 'index.html';
        return;
    }

    if (typeof document !== 'undefined') {
        // Подсветка строго у пилюль фильтра категорий (data-cat) — не трогаем
        // вкладки профиля и прочие кнопки, носящие класс .filter-btn
        document.querySelectorAll('.filter-btn[data-cat]').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-cat') === target);
        });

        // Мобильная шторка закрывается после выбора
        const filtSheet = document.querySelector('.filt');
        if (filtSheet) filtSheet.classList.remove('active');
    }

    const allData = Array.isArray(window.allPostsData) ? window.allPostsData : [];
    window.displayedCount = 8;

    const filtered = (target === 'Все')
        ? allData.slice()
        : allData.filter((p) => getPostCategory(p) === target);

    window.currentFilteredCount = filtered.length;

    if (typeof window.renderFilteredPosts === 'function') {
        window.renderFilteredPosts(filtered, false);
    }
    return filtered;
}

// Восстанавливает сохранённый выбор ПОСЛЕ загрузки постов.
// Если на странице нет пилюль фильтра (user.html) — ничего не делает.
// Возвращает выбранную категорию; отрисовку делает вызывающий код,
// чтобы не рисовать ленту дважды.
export function restoreCategoryFilter() {
    let saved = null;
    try { saved = localStorage.getItem(FILTER_STORAGE_KEY); } catch (e) { /* ignore */ }

    const target = normalizeCategory(saved);
    const hasPills = typeof document !== 'undefined' &&
        !!document.querySelector('.filter-btn[data-cat]');

    if (!hasPills) {
        window.activeCategory = 'Все';
        return 'Все';
    }

    document.querySelectorAll('.filter-btn[data-cat]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-cat') === target);
    });
    window.activeCategory = target;
    return target;
}

// Сброс в «Все» — нужен при переключении вкладок профиля
export function resetCategoryFilter() {
    try { localStorage.setItem(FILTER_STORAGE_KEY, 'Все'); } catch (e) { /* ignore */ }
    window.activeCategory = 'Все';
    if (typeof document !== 'undefined') {
        document.querySelectorAll('.filter-btn[data-cat]').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-cat') === 'Все');
        });
    }
}

// Экспорт в window: колбэки зовут эти функции как глобальные
if (typeof window !== 'undefined') {
    window.refreshCategoryCounters = refreshCategoryCounters;
    window.applyCategoryFilter = applyCategoryFilter;
    window.getCurrentCategory = getCurrentCategory;
    window.restoreCategoryFilter = restoreCategoryFilter;
    window.resetCategoryFilter = resetCategoryFilter;
    window.CATEGORIES = CATEGORIES;
    window.DEFAULT_CATEGORY = DEFAULT_CATEGORY;
}
