// ============================================================================
// 🧩 ЕДИНЫЙ ХЕДЕР И НИЖНЕЕ МЕНЮ ВСЕХ СТРАНИЦ
//
// Один и тот же шаблон шапки и мобильного меню живёт здесь, а не в HTML
// каждой страницы: поменял одну строчку — обновилось на всём сайте.
//
// КАК ПОДКЛЮЧИТЬ (уже подключено на всех страницах):
//   <header class="header-content" data-search-ph="..." ...></header>
//   <script src="/scripts/header.js"></script>
//
// НАСТРОЙКИ ПОД КОНКРЕТНУЮ СТРАНИЦУ — data-атрибуты на <header>:
//   data-search-ph="Поиск по сообществу..."  — подсказка в поле поиска;
//   data-filters="off"                      — спрятать пилюли категорий
//                                            (на страницах без ленты);
//   data-plus-visible                       — показать «Создать» сразу
//                                            (до проверки сессии).
//
// ЧТО СТРОИТ ЭТОТ ФАЙЛ:
//   • шапку: логотип, кнопка-лупа, выезжающее поле поиска, пилюли категорий,
//     кнопку «Создать», «Войти» и чип профиля с выпадающим меню
//     (меню открывается на ЛЮБОЙ странице — раньше на части страниц
//     клик по имени просто вёл в профиль);
//   • мобильные панели: выпадающий поиск и шторку фильтров
//     (нужны нижнему меню, раньше были только на главных страницах);
//   • модалку входа/регистрации, если на странице её нет;
//   • нижнее мобильное меню (Главная · Поиск · Фильтры · Создать · Профиль)
//     на ВСЕХ страницах, активный пункт определяется по адресу страницы.
// ============================================================================

(function () {
    'use strict';

    // --------------------------------------------------------------------------
    // 0. НАСТРОЙКА СТРАНИЦЫ ИЗ data-атрибутов
    // --------------------------------------------------------------------------
    var headerEl = document.querySelector('header.header-content');
    if (!headerEl || headerEl.getAttribute('data-header') === 'none') return;

    var cfg = {
        searchPh: headerEl.getAttribute('data-search-ph') || 'Поиск на iPosting...',
        filters: headerEl.getAttribute('data-filters') !== 'off',
        plusVisible: headerEl.hasAttribute('data-plus-visible')
    };

    // Категории ленты: один список для пилюль в шапке и мобильной шторки
    var CATS = ['Все', 'Еда', 'Интернет', 'Искусство', 'Природа', 'Спорт', 'Технологии', 'Инфо'];

    function catPillsHtml() {
        return CATS.map(function (cat, i) {
            return '<button type="button" class="filter-btn' + (i === 0 ? ' active' : '') +
                '" data-cat="' + cat + '" onclick="filterByTag(\'' + cat + '\')">' + cat + '</button>';
        }).join('');
    }

    // --------------------------------------------------------------------------
    // 1. РАЗМЕТКА ШАПКИ
    // --------------------------------------------------------------------------
    headerEl.innerHTML = `
      <div class="hed">

        <a class="logo" href="index.html">
          <img src="img/icon-512.png" alt="Логотип iPosting" width="36" height="36">
          <span class="logo-text"><span class="logo-neon">i</span>Posting</span>
        </a>

        <!-- Кнопка-лупа: поле поиска разъезжается поверх шапки -->
        <button type="button" class="icon-btn search-lupa" id="search-lupa" aria-label="Поиск" title="Поиск">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/>
          </svg>
        </button>

        <!-- Выезжающее поле поиска: пока спрятано, открывает лупа -->
        <div class="search-container" id="desktopSearchBox">
          <div class="header-search" id="header-search">
            <input type="search" id="desktopSearchInput" class="search-input-with-icon"
              placeholder="${cfg.searchPh}" oninput="runSearch(this)">
            <button type="button" class="header-search__close" id="search-close" aria-label="Закрыть поиск">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
            </button>
          </div>
        </div>

        <!-- Фильтры: пилюли на десктопе (на мобильных — шторка) -->
        ${cfg.filters ? `
        <div class="filter">
          <div class="tag-filters" id="tag">
            <span class="filters-label">ФИЛЬТР:</span>
            ${catPillsHtml()}
          </div>
        </div>` : ''}

        <div class="hed__spacer"></div>

        <!-- Создать пост (JS покажет после проверки сессии) -->
        <button id="plus" onclick="openCreateModal()" ${cfg.plusVisible ? 'style="display: flex;"' : 'style="display: none;"'} aria-label="Создать пост">
          <img src="/img/add_30dp_FFFFFF_FILL0_wght400_GRAD0_opsz24.svg" alt="">
        </button>

        <!-- Кнопка «Войти» -->
        <button id="login-btn" style="display: none;" onclick="openAuthModal()">
          <img src="/img/login_30dp_FFFFFF_FILL0_wght400_GRAD0_opsz24.svg" alt="">
          Войти
        </button>

        <!-- Чип профиля с выпадающим меню (на всех страницах) -->
        <div class="profile-chip" id="profile-btn" style="display: none;">
          <a href="#" class="profile-chip__btn" id="profile-trigger" aria-label="Меню профиля">
            <span class="profile-chip__avatar" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
              </svg>
            </span>
            <span id="username-display">Загрузка...</span>
          </a>

          <ul class="profile-menu" id="profile-menu" style="display: none;">
            <li>
              <a class="profile-menu__item" href="profile.html">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                </svg>
                Профиль
              </a>
            </li>
            <li>
              <a class="profile-menu__item" href="communities.html">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                </svg>
                Сообщества
              </a>
            </li>
            <li>
              <a class="profile-menu__item" href="settings.html">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.07.63-.07.94 0 .31.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.49-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z" />
                </svg>
                Настройки
              </a>
            </li>
            <li>
              <button class="profile-menu__item" type="button" onclick="headerLogout()">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z" />
                </svg>
                Выйти
              </button>
            </li>
            <li id="profile-menu-delete">
              <button class="profile-menu__item profile-menu__item--danger" type="button" onclick="headerDeleteAccount()">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
                </svg>
                Удалить аккаунт
              </button>
            </li>
          </ul>
        </div>
      </div>`;

    // --------------------------------------------------------------------------
    // 2. МОБИЛЬНЫЕ ПАНЕЛИ ПОИСКА И ФИЛЬТРОВ
    //    (вне шапки: у шапки transform/backdrop-filter, и fixed-потомки
    //    позиционировались бы относительно неё)
    // --------------------------------------------------------------------------
    if (!document.getElementById('mobileSearchBox')) {
        var msBox = document.createElement('div');
        msBox.className = 'search-dropdown';
        msBox.id = 'mobileSearchBox';
        msBox.style.display = 'none';
        msBox.innerHTML = '<input type="search" id="mobileSearchInput" class="search-input-mob"' +
            ' placeholder="' + cfg.searchPh + '" oninput="runSearch(this)">';
        headerEl.parentNode.insertBefore(msBox, headerEl.nextSibling);
    }

    if (cfg.filters && !document.querySelector('.filt-adap')) {
        var filtWrap = document.createElement('div');
        filtWrap.className = 'filt-adap';
        filtWrap.innerHTML = '<div class="filt">' +
            '<span class="filters-label">Фильтр по категории</span>' +
            catPillsHtml() +
            '</div>';
        headerEl.parentNode.insertBefore(filtWrap, msBox || headerEl.nextSibling);
    }

    // --------------------------------------------------------------------------
    // 3. МОДАЛКА ВХОДА — если на странице её нет (create/edit/settings)
    // --------------------------------------------------------------------------
    if (!document.getElementById('auth-modal')) {
        var modal = document.createElement('div');
        modal.id = 'auth-modal';
        modal.className = 'modal-overlay';
        modal.style.display = 'none';
        modal.innerHTML = `
          <div class="modal-content">
            <button class="modal-close" onclick="closeAuthModal()" aria-label="Закрыть">✕</button>
            <h2 id="modal-title">Вход в аккаунт</h2>
            <p class="auth-subtitle">Посты, комментарии и закладки — для авторизованных</p>
            <input type="text" id="user" placeholder="Ваш никнейм" autocomplete="username">
            <input type="email" id="email" placeholder="Ваш Email" autocomplete="email" style="display: none;">
            <input type="password" id="pass" placeholder="Пароль" autocomplete="current-password">
            <div id="auth-error-msg"></div>
            <button id="modal-btn" onclick="handleModalAction()">Войти</button>
            <p class="modal-switch">
              <span id="modal-switch-text">Еще нет аккаунта?</span>
              <span id="modal-switch-link" onclick="toggleModalMode()">Создать аккаунт</span>
            </p>
          </div>`;
        document.body.appendChild(modal);
    }

    // --------------------------------------------------------------------------
    // 4. НИЖНЕЕ МОБИЛЬНОЕ МЕНЮ — на всех страницах, активный пункт по адресу
    // --------------------------------------------------------------------------
    if (!document.querySelector('.bottom-nav')) {
        var page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();

        var items = [
            { href: 'index.html', key: ['index.html', ''], label: 'Главная', icon: 'M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z' },
            { action: 'toggle-search', label: 'Поиск', icon: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z' },
            { action: 'toggle-filters', label: 'Фильтры', icon: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z' },
            { create: true, label: 'Создать', icon: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z' },
            { href: 'profile.html', key: ['profile.html', 'user.html', 'settings.html', 'edit.html'], label: 'Профиль', icon: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z' }
        ];

        var navHtml = items.map(function (it) {
            var isActive = it.key
                ? it.key.some(function (k) { return page === k; })
                : false;

            if (it.create) {
                return `<button class="bottom-nav__item bottom-nav__item--create" type="button" aria-label="Создать пост"
                  onclick="if (window.openCreateModal) openCreateModal()">
                  <span class="bottom-nav__icon-wrap">
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${it.icon}"/></svg>
                  </span>
                  <span>${it.label}</span>
                </button>`;
            }
            if (it.action) {
                return `<button class="bottom-nav__item" type="button" data-action="${it.action}" aria-label="${it.label}">
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${it.icon}"/></svg>
                  <span>${it.label}</span>
                </button>`;
            }
            return `<a class="bottom-nav__item${isActive ? ' active' : ''}" href="${it.href}"${isActive ? ' aria-current="page"' : ''}>
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${it.icon}"/></svg>
              <span>${it.label}</span>
            </a>`;
        }).join('');

        var nav = document.createElement('nav');
        nav.className = 'bottom-nav';
        nav.setAttribute('aria-label', 'Мобильное меню');
        nav.innerHTML = navHtml;
        document.body.appendChild(nav);
    }

    // --------------------------------------------------------------------------
    // 5. ГЛОБАЛЬНЫЕ ФУНКЦИИ: мягкие заглушки до загрузки модулей
    // --------------------------------------------------------------------------
    window.runSearch = window.runSearch || function () { };
    window.filterByTag = window.filterByTag || function () { };
    window.openCreateModal = window.openCreateModal || function () {
        // На страницах без редактора кнопка «Создать» ведёт на create.html
        window.location.href = 'create.html';
    };
    window.openAuthModal = window.openAuthModal || function () {
        var m = document.getElementById('auth-modal');
        if (m) m.style.display = 'flex';
    };
    window.closeAuthModal = window.closeAuthModal || function () {
        var m = document.getElementById('auth-modal');
        if (m) m.style.display = 'none';
    };
    window.toggleModalMode = window.toggleModalMode || function () {
        // Полноценный вход/регистрация живут на страницах с signin.js;
        // остальное мягко отправляем на главную
        window.location.href = 'index.html';
    };
    window.handleModalAction = window.handleModalAction || window.toggleModalMode;

    // Выход: приоритет — полноценный logoutUser из render.js
    window.headerLogout = async function () {
        if (typeof window.logoutUser === 'function') return window.logoutUser();
        try {
            if (window.supabase) await window.supabase.auth.signOut();
        } catch (e) { /* приватный режим и прочее */ }
        window.location.replace('index.html');
    };

    // Удаление аккаунта: там, где нет render.js, пункт меню прячем
    window.headerDeleteAccount = function () {
        if (typeof window.deleteMyAccount === 'function') return window.deleteMyAccount();
        window.location.href = 'profile.html';
    };

    // --------------------------------------------------------------------------
    // 6. ПОВЕДЕНИЕ: лупа, выезжающий поиск, скрытие категорий
    // --------------------------------------------------------------------------
    var lupa = document.getElementById('search-lupa');
    var searchWrap = document.getElementById('header-search');
    var searchInput = document.getElementById('desktopSearchInput');
    var searchClose = document.getElementById('search-close');
    var pillRow = headerEl.querySelector('.filter');

    function openSearch() {
        headerEl.classList.add('search-open');
        if (pillRow) pillRow.classList.add('filter--hidden');
        // Плавно раскрываем поле: сначала делаем его видимым…
        requestAnimationFrame(function () {
            if (searchWrap) searchWrap.classList.add('header-search--open');
            if (searchInput) {
                searchInput.classList.add('search-input--open');
                try { searchInput.focus({ preventScroll: true }); } catch (e) { searchInput.focus(); }
            }
        });
        // …и страхуем фокус: клик по кнопке-лупе сам «забирает» фокус
        // на себя — через мгновение возвращаем его полю
        setTimeout(function () {
            if (!headerEl.classList.contains('search-open') || !searchInput) return;
            if (document.activeElement !== searchInput) {
                try { searchInput.focus({ preventScroll: true }); } catch (e) { searchInput.focus(); }
            }
        }, 160);
    }

    function closeSearch() {
        if (searchWrap) searchWrap.classList.remove('header-search--open');
        if (searchInput) searchInput.classList.remove('search-input--open');
        headerEl.classList.remove('search-open');
        // Пилюли возвращаем, когда поле уже почти сложилось
        setTimeout(function () {
            if (!headerEl.classList.contains('search-open') && pillRow) {
                pillRow.classList.remove('filter--hidden');
            }
            // Пустая строка возвращает полную ленту активной категории
            if (searchInput && searchInput.value === '' && typeof window.runSearch === 'function') {
                // runSearch сам разберётся: пустой запрос = сброс ленты
            }
        }, 240);
        if (searchInput && searchInput.value !== '' && typeof window.runSearch === 'function') {
            // Сбрасываем ленту при закрытии с непустой строкой
            searchInput.value = '';
            window.runSearch(searchInput);
        }
    }

    if (lupa) lupa.addEventListener('click', function () {
        if (headerEl.classList.contains('search-open')) {
            closeSearch();
        } else {
            openSearch();
        }
    });

    if (searchClose) searchClose.addEventListener('click', closeSearch);

    // Esc закрывает поиск
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Escape') return;
        if (headerEl.classList.contains('search-open')) closeSearch();
    });

    // Клик мимо поля закрывает поиск
    document.addEventListener('click', function (e) {
        if (!headerEl.classList.contains('search-open')) return;
        if (e.target.closest && e.target.closest('#header-search, #search-lupa')) return;
        closeSearch();
    });

    // --------------------------------------------------------------------------
    // 7. ПОВЕДЕНИЕ: скрытие шапки при скролле + выпадающее меню профиля
    // --------------------------------------------------------------------------
    var lastScrollTop = 0;
    var scrollThreshold = 50;

    window.addEventListener('scroll', function () {
        var scrollTop = window.pageYOffset || document.documentElement.scrollTop;
        if (scrollTop > lastScrollTop && scrollTop > scrollThreshold) {
            headerEl.classList.add('header--hidden');
        } else {
            headerEl.classList.remove('header--hidden');
        }
        lastScrollTop = scrollTop <= 0 ? 0 : scrollTop;
    }, { passive: true });

    document.addEventListener('click', function (e) {
        var trigger = document.getElementById('profile-trigger');
        var menu = document.getElementById('profile-menu');
        if (!trigger || !menu) return;

        if (e.target === trigger || trigger.contains(e.target)) {
            e.preventDefault();
            var isHidden = menu.style.display === 'none' || menu.style.display === '';
            menu.style.display = isHidden ? 'block' : 'none';
        } else if (!menu.contains(e.target)) {
            menu.style.display = 'none';
        }
    });

    // --------------------------------------------------------------------------
    // 8. ПОВЕДЕНИЕ: мобильные панели (Поиск/Фильтры из нижнего меню)
    // --------------------------------------------------------------------------
    window.toggleMobileSearch = function () {
        var box = document.getElementById('mobileSearchBox');
        if (!box) return;
        var isHidden = box.style.display === 'none' || box.style.display === '';
        box.style.display = isHidden ? 'block' : 'none';
        if (isHidden) {
            var inp = box.querySelector('input');
            if (inp) inp.focus();
        }
    };

    window.openFilt = function () {
        var sheet = document.querySelector('.filt');
        if (sheet) sheet.classList.toggle('active');
    };

    document.addEventListener('click', function (e) {
        var searchBtn = e.target.closest && e.target.closest('[data-action="toggle-search"]');
        if (searchBtn) {
            e.preventDefault();
            var box = document.getElementById('mobileSearchBox');
            var sheet = document.querySelector('.filt');
            if (box && box.style.display !== 'none' && box.style.display !== '') {
                box.style.display = 'none';
            } else {
                if (sheet) sheet.classList.remove('active');
                window.toggleMobileSearch();
            }
        }

        var filterBtn = e.target.closest && e.target.closest('[data-action="toggle-filters"]');
        if (filterBtn) {
            e.preventDefault();
            var box2 = document.getElementById('mobileSearchBox');
            var sheet2 = document.querySelector('.filt');
            if (sheet2 && sheet2.classList.contains('active')) {
                sheet2.classList.remove('active');
            } else {
                if (box2) box2.style.display = 'none';
                window.openFilt();
            }
        }
    });

    // Тап вне шторки фильтров закрывает её
    document.addEventListener('click', function (e) {
        var sheet = document.querySelector('.filt');
        if (!sheet || !sheet.classList.contains('active')) return;
        if (sheet.contains(e.target)) return;
        if (e.target.closest && e.target.closest('[data-action="toggle-filters"]')) return;
        sheet.classList.remove('active');
    });

    // Синхронизация: пока #plus скрыт, прячем «Создать» в нижнем меню
    document.addEventListener('DOMContentLoaded', function () {
        var plusBtn = document.getElementById('plus');
        var mobCreate = document.querySelector('.bottom-nav__item--create');
        if (plusBtn && mobCreate) {
            var sync = function () {
                var hidden = plusBtn.style.display === 'none' || plusBtn.style.display === '';
                mobCreate.style.display = hidden ? 'none' : 'flex';
            };
            if (typeof MutationObserver !== 'undefined') {
                new MutationObserver(sync).observe(plusBtn, { attributes: true, attributeFilter: ['style'] });
            }
            sync();
        }

        // «Удалить аккаунт» — только там, где есть полноценный обработчик
        var delItem = document.getElementById('profile-menu-delete');
        if (delItem && typeof window.deleteMyAccount !== 'function') {
            // render.js ещё может загрузиться позже — перепроверим после модулей
            setTimeout(function () {
                if (typeof window.deleteMyAccount !== 'function') delItem.remove();
            }, 1200);
        }
    });

    // --------------------------------------------------------------------------
    // 9. АВТОРИЗАЦИЯ: показываем «Войти» или чип профиля на каждой странице
    //    (модули грузятся позже обычных скриптов — ждём window.supabase)
    // --------------------------------------------------------------------------
    var authChecked = false;

    async function checkAuth() {
        if (authChecked) return;
        if (!window.supabase) {
            // Модуль api.js ещё не исполнился — попробуем снова чуть позже
            setTimeout(checkAuth, 120);
            return;
        }
        authChecked = true;
        try {
            var session = (await window.supabase.auth.getSession()).data.session;
            var user = session && session.user;

            var loginBtn = document.getElementById('login-btn');
            var profileBtn = document.getElementById('profile-btn');
            var plus = document.getElementById('plus');
            var usernameDisplay = document.getElementById('username-display');
            var createBar = document.getElementById('create-bar');

            if (user) {
                var username = user.user_metadata && (user.user_metadata.display_name || user.user_metadata.name) ||
                    (user.email || '').split('@')[0] || 'Аноним';
                if (usernameDisplay) usernameDisplay.innerText = username;
                if (plus) plus.style.display = 'flex';
                if (createBar) {
                    createBar.style.display = 'flex';
                    var createBarAvatar = document.getElementById('create-bar-avatar');
                    if (createBarAvatar) {
                        createBarAvatar.innerText = (username || '+').trim().charAt(0).toUpperCase() || '+';
                    }
                }
                if (loginBtn) loginBtn.style.display = 'none';
                if (profileBtn) profileBtn.style.display = 'block';
            } else {
                if (loginBtn) loginBtn.style.display = 'flex';
                if (profileBtn) profileBtn.style.display = 'none';
                if (plus && !cfg.plusVisible) plus.style.display = 'none';
                if (createBar) createBar.style.display = 'none';
            }
        } catch (err) {
            // Сеть подвисла — не мешаем странице, попробуем «Войти»
            var lb = document.getElementById('login-btn');
            if (lb) lb.style.display = 'flex';
        }
    }

    checkAuth();
})();
