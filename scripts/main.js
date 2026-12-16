// ============================================================
//iPosting — общая логика страниц: праздники, виджет «Сегодня»,
// кнопка «наверх» и полоса прогресса чтения.
//
// 🧩 Мобильные панели (поиск/фильтры), нижнее меню, синхронизация
// кнопки «Создать» и шторка фильтров теперь живут в header.js —
// он подключён на ВСЕХ страницах. Дублей здесь быть не должно:
// иначе клик по «Поиск» срабатывал бы дважды (открыть и сразу закрыть).
// Таймер каникул удалён вместе с карточкой «до каникул» с главной.
// ============================================================

const holidays = {};


function checkHoliday() {
  const today = new Date();
  const month = today.getMonth() + 1; // Месяцы с 1
  const day = today.getDate();

  const dateKey = `${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;

  const holidayName = holidays[dateKey];
  const displayDiv = document.getElementById('holiday');

  if (displayDiv) {
    if (holidayName) {
      displayDiv.innerHTML = `<h2>Сегодня отмечают праздник : ${holidayName}</h2>`;
    } else {
      displayDiv.innerHTML = `<h2>Сегодня обычный день.</h2>`;
    }
  }
}

// Запускаем при загрузке страницы
window.addEventListener('load', checkHoliday);

// ============================================================
// КНОПКА «НАВЕРХ» И ПОЛОСА ПРОГРЕССА ЧТЕНИЯ
// (раньше жили в отсутствующих в репозитории topButton.js и scroll.js)
// ============================================================
window.scrollToTop = window.scrollToTop || function () {
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

(() => {
  const scrollProgress = document.getElementById('scrollProgress');
  const toTopBtn = document.getElementById('toTopBtn');

  window.addEventListener('scroll', () => {
    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;

    if (scrollProgress) {
      const height = document.documentElement.scrollHeight - window.innerHeight;
      const progress = height > 0 ? (scrollTop / height) * 100 : 0;
      scrollProgress.style.width = progress + '%';
    }

    if (toTopBtn) {
      toTopBtn.classList.toggle('show', scrollTop > 400);
    }
  }, { passive: true });
})();

// ============================================================
// ВИДЖЕТ «СЕГОДНЯ» (календарный листок + праздник)
// Карточка календаря переехала из правой колонки в левую (самый низ),
// логика осталась прежней.
// ============================================================
function updateHoliday() {
  const monthElement = document.getElementById('leaf-month');
  const dayElement = document.getElementById('leaf-day');
  const holidayElement = document.getElementById('holiday-text');

  const now = new Date();

  // 1. Выводим число
  if (dayElement) {
    dayElement.innerText = now.getDate();
  }

  // 2. Выводим месяц буквами и делаем его ЗАГЛАВНЫМИ
  if (monthElement) {
    const monthName = now.toLocaleString('ru-RU', { month: 'long' });
    monthElement.innerText = monthName.toUpperCase();
  }

  // 3. Логика праздников
  const day = now.getDate();
  const month = now.getMonth() + 1;
  const key = `${day}-${month}`;

  const specialHolidays = {
    "1-1": "Новый год! 🎄",
    "7-1": "Рождество 🌟",
    "23-2": "День защитника Отечества 🛡️",
    "8-3": "Международный женский день 💐",
    "12-4": "День космонавтики 🚀",
    "1-5": "Праздник Весны и Труда 🌱",
    "9-5": "День Победы 🎖️",
    "13-9": "День программиста (256-й день) 💻",
    "31-12": "Новый год уже близко! 🥂",
    "01-01": "Новый год",
    "01-07": "Православное Рождество",
    "02-01": "Лунный Новый год", // дата меняется
    "02-14": "День святого Валентина",
    "02-16": "День свободного дыхания",
    "02-23": "День защитника Отечества", /* Россия */
    "03-08": "Международный женский день",
    "03-21": "Международный день лесов",
    "03-22": "Всемирный день воды",
    "03-24": "Всемирный день борьбы с туберкулёзом",
    "04-01": "День смеха",
    "04-07": "Всемирный день здоровья",
    "04-22": "День Земли",
    "04-23": "Всемирный день книжных магазинов",
    "05-01": "Праздник труда",
    "05-03": "День свободы прессы",
    "05-09": "День Победы",
    "05-18": "День рождения главного разработчика",
    "05-15": "Международный день семьи",
    "06-01": "День защиты детей",
    "06-05": "Международный день охраны окружающей среды",
    "06-12": "День России",
    "07-01": "День Канады",
    "07-11": "Международный день народонаселения",
    "07-18": "Международный день ЮНЕСКО",
    "08-12": "Международный день молодежи",
    "09-01": "День знаний",
    "09-21": "Международный день мира",
    "10-01": "День пожилых людей",
    "10-04": "День учителя",
    "10-10": "Всемирный день психического здоровья",
    "10-16": "Международный день окружающей среды",
    "11-01": "День всеобщего тестирования",
    "11-20": "Международный день действий за отказ от смертной казни",
    "12-10": "Международный день прав человека",
    "12-12": "День Конституции России",
    "06-21": "Летнее солнцестояние"
  };

  if (holidayElement) {
    if (specialHolidays[key]) {
      holidayElement.innerText = specialHolidays[key];
    } else {
      const dailyStatuses = [
        "День планирования 🧘‍♂️", "Понедельник 📝", "Вторник 🚀",
        "Среда 🌍", "Четверг 💻", "Пятница ⚡️", "Суббота 📚"
      ];
      holidayElement.innerText = dailyStatuses[now.getDay()];
    }
  }
}

updateHoliday();

// ============================================================
// COOKIE-УВЕДОМЛЕНИЕ (запоминаем согласие в localStorage,
// чтобы баннер больше не показывался после нажатия «Ок»)
// ============================================================
window.acceptCookies = function () {
  try {
    localStorage.setItem('cookiesAccepted', 'true');
  } catch (e) {
    // Приватный режим браузера — просто скрываем без записи
  }
  const cookieAlert = document.getElementById('cookieAlert');
  if (cookieAlert) cookieAlert.style.display = 'none';
};

// Показываем баннер только тем, кто ещё не нажимал «Ок»
document.addEventListener('DOMContentLoaded', () => {
  const cookieAlert = document.getElementById('cookieAlert');
  if (!cookieAlert) return;

  let accepted = false;
  try {
    accepted = localStorage.getItem('cookiesAccepted') === 'true';
  } catch (e) {
    accepted = false;
  }

  if (!accepted) cookieAlert.style.display = 'flex';
});
