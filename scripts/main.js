// ============================================================
// iPosters — общая логика страниц:
// праздники, каникулы, мобильные панели (поиск/фильтры),
// кнопка «наверх» и полоса прогресса чтения.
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
// МОБИЛЬНЫЕ ПАНЕЛИ: ПОИСК И ФИЛЬТРЫ (управляются из нижнего меню)
// ============================================================

// Показ/скрытие мобильной панели поиска (работает на всех страницах)
window.toggleMobileSearch = function () {
  const box = document.getElementById('mobileSearchBox');
  if (!box) return;

  const isHidden = box.style.display === 'none' || box.style.display === '';
  box.style.display = isHidden ? 'block' : 'none';

  if (isHidden) {
    const inp = box.querySelector('input');
    if (inp) inp.focus();
  }
};

// Один делегированный обработчик на кнопки нижнего меню.
// Панели взаимоисключающие: открытие одной закрывает другую.
document.addEventListener('click', (e) => {
  const searchBtn = e.target.closest('[data-action="toggle-search"]');
  if (searchBtn) {
    e.preventDefault();

    const box = document.getElementById('mobileSearchBox');
    const filtSheet = document.querySelector('.filt');
    if (box && box.style.display !== 'none' && box.style.display !== '') {
      // панель уже открыта — просто закрываем
      box.style.display = 'none';
    } else {
      // закрываем шторку фильтров и открываем поиск
      if (filtSheet) filtSheet.classList.remove('active');
      window.toggleMobileSearch();
    }
  }

  const filterBtn = e.target.closest('[data-action="toggle-filters"]');
  if (filterBtn) {
    e.preventDefault();

    const box = document.getElementById('mobileSearchBox');
    const filtSheet = document.querySelector('.filt');
    if (filtSheet && filtSheet.classList.contains('active')) {
      // шторка уже открыта — просто закрываем
      filtSheet.classList.remove('active');
    } else {
      // закрываем поиск и открываем шторку фильтров
      if (box) box.style.display = 'none';
      if (window.openFilt) window.openFilt();
    }
  }
});

// ============================================================
// ЗАКРЫТИЕ ШТОРКИ ФИЛЬТРОВ ПРИ ТАПЕ/КЛИКЕ ВНЕ ЕЁ
// (раньше шторку закрывало только повторное нажатие кнопки
// «Фильтры» в нижнем меню)
// ============================================================
document.addEventListener('click', (e) => {
  const filtSheet = document.querySelector('.filt');
  if (!filtSheet || !filtSheet.classList.contains('active')) return;

  // Тап внутри самой шторки (по кнопкам-тегам) — не трогаем
  if (filtSheet.contains(e.target)) return;

  // Кнопка-переключатель в нижнем меню сама управляет шторкой
  if (e.target.closest && e.target.closest('[data-action="toggle-filters"]')) return;

  // Всё остальное (пустое место, карточки, шапка) — закрываем шторку
  filtSheet.classList.remove('active');
});

// Закрываем шторку фильтров клавишей Esc
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const filtSheet = document.querySelector('.filt');
  if (filtSheet) filtSheet.classList.remove('active');
});

// Синхронизируем мобильную кнопку «Создать» с состоянием #plus
// (JS показывает #plus только авторизованным)
document.addEventListener('DOMContentLoaded', () => {
  const plusBtn = document.getElementById('plus');
  const mobCreate = document.querySelector('.bottom-nav__item--create');

  if (plusBtn && mobCreate) {
    const sync = () => {
      const hidden = plusBtn.style.display === 'none';
      mobCreate.style.display = hidden ? 'none' : 'flex';
    };

    new MutationObserver(sync).observe(plusBtn, { attributes: true, attributeFilter: ['style'] });
    sync();
  }
});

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
// ТАЙМЕР КАНИКУЛ
// ============================================================
function updateVacationCountdown() {
  // Укажите дату начала каникул: Год, Месяц (0-11), Число, Часы, Минуты
  const vacationDate = new Date(2026, 11, 25, 0, 0);
  const now = new Date();
  const diff = vacationDate - now;

  const timerElement = document.getElementById('vacation-timer');
  if (!timerElement) return;
  if (diff > 0) {
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    const minutes = Math.floor((diff / (1000 * 60)) % 60);

    const dText = days + " " + getNoun(days, 'день', 'дня', 'дней');
    const hText = hours + " " + getNoun(hours, 'час', 'часа', 'часов');
    const mText = minutes + " " + getNoun(minutes, 'минута', 'минуты', 'минут');

    timerElement.innerHTML = `До зимних каникул: <span>${dText}, ${hText}, ${mText}</span>`;
  } else {
    timerElement.innerText = "Каникулы уже идут!";
  }
}

// Функция для склонения слов
function getNoun(number, one, two, five) {
  let n = Math.abs(number);
  n %= 100;
  if (n >= 5 && n <= 20) return five;
  n %= 10;
  if (n === 1) return one;
  if (n >= 2 && n <= 4) return two;
  return five;
}

setInterval(updateVacationCountdown, 1000);
updateVacationCountdown();

// ============================================================
// ВИДЖЕТ «СЕГОДНЯ» (календарный листок + праздник)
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
// ШТОРКА ФИЛЬТРОВ (кнопка в нижнем меню)
// ============================================================
function openFilt() {
  const mobileFilter = document.querySelector('.filt');
  if (!mobileFilter) return;

  // Мгновенно переключаем класс 'active'
  mobileFilter.classList.toggle('active');
}
window.openFilt = openFilt;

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
