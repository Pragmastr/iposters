// ============================================================
// iPosting — логика шапки:
// скрытие при скролле вниз + выпадающее меню профиля.
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
    const header = document.querySelector('.header-content');
    let lastScrollTop = 0;

    // Порог срабатывания (через сколько пикселей скролла прятать шапку)
    const scrollThreshold = 50;

    if (!header) return;

    window.addEventListener('scroll', () => {
        // Текущее расстояние от верха страницы
        const scrollTop = window.pageYOffset || document.documentElement.scrollTop;

        // Логика направления
        if (scrollTop > lastScrollTop && scrollTop > scrollThreshold) {
            // Скролл вниз — добавляем класс скрытия
            header.classList.add('header--hidden');
        } else {
            // Скролл вверх — убираем класс скрытия
            header.classList.remove('header--hidden');
        }

        // Запоминаем позицию для следующего шага
        lastScrollTop = scrollTop <= 0 ? 0 : scrollTop;
    }, { passive: true }); // passive: true повышает плавность скролла
});

// Переключение выпадающего меню профиля (#profile-trigger / #profile-menu)
document.addEventListener('click', (e) => {
    const trigger = document.getElementById('profile-trigger');
    const menu = document.getElementById('profile-menu');

    if (!trigger || !menu) return;

    // 1. Если нажали на ник — переключаем меню
    if (e.target === trigger || trigger.contains(e.target)) {
        e.preventDefault();
        const isHidden = menu.style.display === 'none' || menu.style.display === '';
        menu.style.display = isHidden ? 'block' : 'none';
    }
    // 2. Если нажали в любое другое место — закрываем меню
    else if (!menu.contains(e.target)) {
        menu.style.display = 'none';
    }
});
