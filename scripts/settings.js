
import { supabase, escapeHtml } from './api.js';

// =========================================================================
// 🦫 ОМНИ-МОДУЛЬ НАСТРОЕК ПРОФИЛЯ С ПОЛНЫМ РЕНДЕРОМ ВНУТРИ SWEETALERT2
// =========================================================================

window.openSwalSettings = async function () {
    // 1. Проверяем, жива ли сессия Supabase перед открытием
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) return Swal.fire("Нет доступа", "Сначала войдите в аккаунт.", "error");
   const user = session.user;
    // Ищем имя в метаданных, а если его нет - лениво берем имя почты до собаки
    const currentName = user.user_metadata?.display_name || user.user_metadata?.name || user.email.split('@')[0] || 'Аноним';
    // 2. Вызываем ультимативное омни-окно Swal.fire
    Swal.fire({
        title: 'Настройки профиля',
        html: `
            <div class="swal-settings">
                <div class="swal-settings__section">
                    <label class="swal-settings__label" for="swal-update-name">Имя пользователя</label>
                    <input type="text" id="swal-update-name" class="swal-settings__input" value="${escapeHtml(currentName)}" placeholder="Введите никнейм">
                    <button type="button" id="swal-btn-name-update" class="swal-settings__btn swal-settings__btn--primary">Сохранить имя</button>
                </div>

                <div class="swal-settings__section">
                    <label class="swal-settings__label" for="swal-update-password">Новый пароль</label>
                    <input type="password" id="swal-update-password" class="swal-settings__input" placeholder="Минимум 6 символов">

                    <label class="swal-settings__label" for="swal-update-password-confirm">Повторите пароль</label>
                    <input type="password" id="swal-update-password-confirm" class="swal-settings__input" placeholder="Повторите пароль">

                    <button type="button" id="swal-btn-password-update" class="swal-settings__btn swal-settings__btn--danger">Сменить пароль</button>
                </div>
            </div>
        `,
        showConfirmButton: false, // свои кнопки внутри разметки
        showCloseButton: true, // крестик закрытия в правом верхнем углу
        focusConfirm: false,
   


        // 🔥 СИНЬОРСКАЯ МАГИЯ INTERCEPT: Навешиваем слушатели кликов строго ПОСЛЕ отрисовки модалки в DOM!
        didOpen: () => {
            const btnName = document.getElementById('swal-btn-name-update');
            const btnPassword = document.getElementById('swal-btn-password-update');

            // === КОНТУР А: ИСПОЛНИТЕЛЬ ОБНОВЛЕНИЯ ИМЕНИ ЧЕРЕЗ ЯДРО EMAIL ===
                if (btnName) {
                btnName.addEventListener('click', async () => {
                    const input = document.getElementById('swal-update-name');
                    if (!input) return;
                    
                    const newName = input.value.trim();
                    if (!newName) return Swal.showValidationMessage("Имя не может быть пустым");

                    // Своё текущее имя (символ в символ) менять незачем: предпроверка
                    // всё равно посчитала бы его «занятым» — это ты сам. Сервер такую
                    // no-op смену разрешает, но и записывать нечего.
                    if (newName === currentName) {
                        return Swal.showValidationMessage("Это уже ваше текущее имя");
                    }

                    try {
                        // 🚨 ШАГ 1. СТРОГИЙ СЕРВЕРНЫЙ ИНТЕРЦЕПТ: Проверяем уникальность имени перед обновлением!
                        // Запрос летит на твой Express бэкенд на Рендере и сверяет ники символ в символ (kapi !== Kapi)
                        const checkResponse = await fetch('https://pro-info-api.onrender.com/api/check-username', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ username: newName })
                        });

                        if (!checkResponse.ok) throw new Error("Ошибка проверки никнейма на сервере");
                        
                        const checkResult = await checkResponse.json();
                        
                        // Если сервер выдал, что точно такое же имя с учетом больших букв уже есть в базе - стопаем апдейт!
                        if (checkResult.exists) {
                            return Swal.showValidationMessage(checkResult.message);
                        }

                        // 🚨 ШАГ 2. ЧИСТЫЙ СИНЬОРСКИЙ ОБНОВЛЕНИЕ: Если имя свободно - пишем его в метаданные!
                        // Email не трогаем, костыли 400 ошибок стерты навсегда!
                        const { error } = await supabase.auth.updateUser({
                            data: { display_name: newName, name: newName }
                        });
                        
                        if (error) throw error;

                        Swal.fire({
                            title: "Имя обновлено",
                            text: `Никнейм изменён на «${newName}».`,
                            icon: "success",
                            confirmButtonColor: "#0ea5e9"
                        }).then(() => {
                            // Бесшовная перезагрузка сессии напрямую без ВПН
                            window.location.reload(); 
                        });

                    } catch (err) {
                        Swal.showValidationMessage(`Ошибка: ${err.message}`);
                    }
                });
            }

            // === КОНТУР Б: ИСПОЛНИТЕЛЬ ОБНОВЛЕНИЯ ПAРOЛЯ БЕЗ ИЗМЕНЕНИЙ ===
            if (btnPassword) {
                btnPassword.addEventListener('click', async () => {
                    const passInput = document.getElementById('swal-update-password');
                    const confirmInput = document.getElementById('swal-update-password-confirm');
                    if (!passInput || !confirmInput) return;

                    const newPassword = passInput.value.trim();
                    const confirmPassword = confirmInput.value.trim();

                    if (!newPassword || newPassword.length < 6) {
                        return Swal.showValidationMessage("Пароль должен содержать минимум 6 символов");
                    }
                    if (newPassword !== confirmPassword) {
                        confirmInput.value = '';
                        confirmInput.focus();
                        return Swal.showValidationMessage("Пароли не совпадают — проверьте ввод");
                    }

                    try {
                        const { error } = await supabase.auth.updateUser({ password: newPassword });
                        if (error) throw error;

                        Swal.fire({
                            title: "Пароль изменён",
                            text: "Используйте новый пароль при следующем входе.",
                            icon: "success",
                            confirmButtonColor: "#ef4444"
                        });
                    } catch (err) {
                        Swal.showValidationMessage(`Ошибка: ${err.message}`);
                    }
                });
            }
        }
    });
};
