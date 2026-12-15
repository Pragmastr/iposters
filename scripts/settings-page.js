// ============================================================================
// ⚙️ СТРАНИЦА НАСТРОЕК (settings.html) — «как на Пикабу»
//
// Разделы (переключаются табами сверху, на мобилках — горизонтальный скролл):
//   • Профиль     — смена никнейма (строгая серверная проверка уникальности,
//                   регистр каждой буквы важен: Kapibara ≠ kapibara);
//   • Безопасность— смена пароля;
//   • Внешний вид — светлая/тёмная тема сайта (сохраняется в localStorage
//                   и применяется мгновенно ко всему сайту);
//   • Аккаунт     — сводка (ник, почта, дата регистрации) + удаление аккаунта.
// ============================================================================

import { supabase, API_BASE, escapeHtml } from './api.js';

const THEME_KEY = 'iposting_theme';

let currentUser = null;

// ----------------------------------------------------------------------------
// 1. НАВИГАЦИЯ РАЗДЕЛОВ
// ----------------------------------------------------------------------------
function initNav() {
    document.querySelectorAll('.settings-nav__btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-section');
            document.querySelectorAll('.settings-nav__btn').forEach(b => b.classList.toggle('active', b === btn));
            document.querySelectorAll('.settings-section').forEach(s => {
                s.classList.toggle('visible', s.id === `section-${target}`);
            });
            try { sessionStorage.setItem('iposting_settings_tab', target); } catch (e) { /* ignore */ }
        });
    });

    // Возврат на последний открытый раздел (например, после ошибки пароля)
    try {
        const saved = sessionStorage.getItem('iposting_settings_tab');
        if (saved) {
            const btn = document.querySelector(`.settings-nav__btn[data-section="${saved}"]`);
            if (btn) btn.click();
        }
    } catch (e) { /* ignore */ }
}

// ----------------------------------------------------------------------------
// 2. ПРОФИЛЬ: СМЕНА ИМЕНИ
// ----------------------------------------------------------------------------
async function saveName() {
    const input = document.getElementById('settings-name');
    const errEl = document.getElementById('settings-name-error');
    const btn = document.getElementById('settings-name-save');
    if (!input || !btn) return;

    const newName = input.value.trim();
    errEl.textContent = '';

    if (!newName) { errEl.textContent = 'Имя не может быть пустым'; return; }
    if (newName === currentName()) { errEl.textContent = 'Это уже ваше текущее имя'; return; }
    if (newName.length > 60) { errEl.textContent = 'Слишком длинное имя (максимум 60)'; return; }

    btn.disabled = true;
    try {
        // Строгая серверная проверка: чужое имя «символ в символ» занято?
        const check = await fetch(`${API_BASE}/api/check-username`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: newName })
        });
        const checkResult = await check.json();
        if (!check.ok || checkResult.exists) {
            errEl.textContent = checkResult.message || 'Это имя уже занято';
            return;
        }

        const { error } = await supabase.auth.updateUser({
            data: { display_name: newName, name: newName }
        });
        if (error) throw error;

        await Swal.fire({
            title: 'Имя обновлено',
            text: `Никнейм изменён на «${newName}».`,
            icon: 'success',
            confirmButtonColor: '#0ea5e9'
        });
        window.location.reload();
    } catch (err) {
        errEl.textContent = err.message;
    } finally {
        btn.disabled = false;
    }
}

// ----------------------------------------------------------------------------
// 3. БЕЗОПАСНОСТЬ: СМЕНА ПАРОЛЯ
// ----------------------------------------------------------------------------
async function savePassword() {
    const pass = document.getElementById('settings-pass');
    const confirm = document.getElementById('settings-pass-confirm');
    const errEl = document.getElementById('settings-pass-error');
    const btn = document.getElementById('settings-pass-save');
    if (!pass || !btn) return;

    errEl.textContent = '';
    const newPassword = pass.value;
    const confirmPassword = confirm.value;

    if (!newPassword || newPassword.length < 6) {
        errEl.textContent = 'Пароль должен содержать минимум 6 символов';
        return;
    }
    if (newPassword !== confirmPassword) {
        errEl.textContent = 'Пароли не совпадают — проверьте ввод';
        confirm.value = '';
        confirm.focus();
        return;
    }

    btn.disabled = true;
    try {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) throw error;

        pass.value = '';
        confirm.value = '';
        Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'success',
            title: 'Пароль изменён',
            showConfirmButton: false,
            timer: 2600
        });
    } catch (err) {
        errEl.textContent = err.message;
    } finally {
        btn.disabled = false;
    }
}

// ----------------------------------------------------------------------------
// 4. ВНЕШНИЙ ВИД: ТЕМА
// ----------------------------------------------------------------------------
function initTheme() {
    const current = (document.documentElement.getAttribute('data-theme') === 'dark') ? 'dark' : 'light';
    paintThemeOptions(current);

    document.querySelectorAll('.theme-option').forEach((opt) => {
        opt.addEventListener('click', () => {
            const theme = opt.getAttribute('data-theme');
            try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* ignore */ }
            if (theme === 'dark') {
                document.documentElement.setAttribute('data-theme', 'dark');
            } else {
                document.documentElement.removeAttribute('data-theme');
            }
            paintThemeOptions(theme);
            Swal.fire({
                toast: true,
                position: 'top-end',
                icon: 'success',
                title: theme === 'dark' ? 'Включена тёмная тема' : 'Включена светлая тема',
                showConfirmButton: false,
                timer: 1800
            });
        });
    });
}

function paintThemeOptions(active) {
    document.querySelectorAll('.theme-option').forEach(opt => {
        opt.classList.toggle('active', opt.getAttribute('data-theme') === active);
    });
}

// ----------------------------------------------------------------------------
// 5. АККАУНТ: СВОДКА + УДАЛЕНИЕ
// ----------------------------------------------------------------------------
function fillAccountInfo() {
    const name = currentName();
    const avatar = document.getElementById('account-avatar');
    const nameEl = document.getElementById('account-name');
    const emailEl = document.getElementById('account-email');
    const sinceEl = document.getElementById('account-since');

    if (avatar) avatar.textContent = (name.trim().charAt(0) || '?').toUpperCase();
    if (nameEl) nameEl.textContent = name;
    if (emailEl) emailEl.textContent = currentUser?.email || 'почта скрыта';

    if (sinceEl && currentUser?.created_at) {
        const d = new Date(currentUser.created_at);
        if (!isNaN(d)) {
            const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
                'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
            sinceEl.textContent = `На iPosting с ${MONTHS[d.getMonth()]} ${d.getFullYear()} года`;
        }
    }
}

async function deleteAccountFlow() {
    const name = currentName();
    const result = await Swal.fire({
        title: 'Удалить аккаунт?',
        text: `Профиль «${name}» и все ваши посты будут удалены навсегда.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#ef4444',
        cancelButtonColor: '#94a3b8',
        confirmButtonText: 'Удалить',
        cancelButtonText: 'Отмена'
    });
    if (!result.isConfirmed) return;

    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;

        Swal.fire({ title: 'Удаление...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

        const response = await fetch(`${API_BASE}/api/delete-user`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ userId: currentUser.id })
        });
        const resData = await response.json();
        if (!response.ok || resData.error) throw new Error(resData.error || 'Не удалось удалить аккаунт');

        await supabase.auth.signOut();
        await Swal.fire({ title: 'Аккаунт удалён', icon: 'success', timer: 1500, showConfirmButton: false });
        window.location.replace('index.html');
    } catch (err) {
        Swal.fire('Ошибка', err.message, 'error');
    }
}

// ----------------------------------------------------------------------------
// 6. СТАРТ
// ----------------------------------------------------------------------------
function currentName() {
    return currentUser?.user_metadata?.display_name ||
        currentUser?.user_metadata?.name ||
        currentUser?.email?.split('@')[0] || 'Аноним';
}

async function init() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        // Гостю в настройках делать нечего
        window.location.replace('index.html');
        return;
    }
    currentUser = session.user;

    // Сводка аккаунта + предзаполнение формы имени
    fillAccountInfo();
    const nameInput = document.getElementById('settings-name');
    if (nameInput) nameInput.value = currentName();

    initNav();
    initTheme();

    const saveNameBtn = document.getElementById('settings-name-save');
    if (saveNameBtn) saveNameBtn.addEventListener('click', saveName);
    const savePassBtn = document.getElementById('settings-pass-save');
    if (savePassBtn) savePassBtn.addEventListener('click', savePassword);
    const deleteBtn = document.getElementById('settings-delete-btn');
    if (deleteBtn) deleteBtn.addEventListener('click', deleteAccountFlow);

    // Ctrl+Enter в поле имени — сохранить
    if (nameInput) {
        nameInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); saveName(); }
        });
    }
}

init();
