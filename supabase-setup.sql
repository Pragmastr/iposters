-- ============================================================================
-- iPosters — закладки, подписки, публичные профили и список админов
-- Скрипт нужно ОДИН РАЗ выполнить в Supabase Dashboard -> SQL Editor.
--
-- Создаёт таблицы с защитой RLS:
--   profiles           — публичные имена пользователей (страницы user.html?id=...)
--   bookmarks           — закладки постов (только владелец видит и меняет свои)
--   follows             — подписки на пользователей (публичный счётчик подписчиков)
--   admins              — допуск к панели модерации (строго посимвольно; управляет
--                         список только супер-админ SYSTEM с бэкенда)
--   communities         — сообщества «как на Пикабу» (шаг 6, обновление iPosting)
--   community_members    — участники сообществ
--
-- Триггер on_auth_user_created автоматически создаёт строку профиля
-- при регистрации нового пользователя, а шаг 5 один раз дополняет
-- профили для УЖЕ существующих аккаунтов.
-- ============================================================================

-- ============================================================================
-- 1. ПРОФИЛИ
-- ============================================================================
create table if not exists public.profiles (
    id          uuid primary key references auth.users (id) on delete cascade,
    username    text not null default 'Аноним',
    created_at  timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Читать профили может кто угодно (нужно для публичных страниц аккаунтов)
drop policy if exists "profiles_select_all" on public.profiles;
create policy "profiles_select_all"
    on public.profiles for select
    using (true);

-- Создать/обновить СВОЮ строку профиля может только владелец
-- (фронт делает upsert при каждом входе, чтобы имя всегда было свежим)
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
    on public.profiles for insert
    with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
    on public.profiles for update
    using (auth.uid() = id)
    with check (auth.uid() = id);

-- Триггер: строка профиля создаётся сразу при регистрации
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, username)
    values (
        new.id,
        coalesce(
            new.raw_user_meta_data ->> 'display_name',
            new.raw_user_meta_data ->> 'name',
            split_part(coalesce(new.email, ''), '@', 1),
            'Аноним'
        )
    )
    on conflict (id) do nothing;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- ============================================================================
-- 2. ЗАКЛАДКИ
-- ============================================================================
create table if not exists public.bookmarks (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid not null references auth.users (id) on delete cascade,
    post_id     uuid not null references public.articles (id) on delete cascade,
    created_at  timestamptz not null default now(),
    unique (user_id, post_id)
);

alter table public.bookmarks enable row level security;

-- Видеть и управлять закладками может только их владелец
drop policy if exists "bookmarks_select_own" on public.bookmarks;
create policy "bookmarks_select_own"
    on public.bookmarks for select
    using (auth.uid() = user_id);

drop policy if exists "bookmarks_insert_own" on public.bookmarks;
create policy "bookmarks_insert_own"
    on public.bookmarks for insert
    with check (auth.uid() = user_id);

drop policy if exists "bookmarks_delete_own" on public.bookmarks;
create policy "bookmarks_delete_own"
    on public.bookmarks for delete
    using (auth.uid() = user_id);

-- ============================================================================
-- 3. ПОДПИСКИ
-- ============================================================================
create table if not exists public.follows (
    id             uuid primary key default gen_random_uuid(),
    follower_id    uuid not null references auth.users (id) on delete cascade,
    following_id   uuid not null references auth.users (id) on delete cascade,
    created_at     timestamptz not null default now(),
    unique (follower_id, following_id),
    -- на самого себя подписаться нельзя
    constraint no_self_follow check (follower_id <> following_id)
);

alter table public.follows enable row level security;

-- Читать подписки может кто угодно — так считаются подписчики
-- на публичных страницах профилей
drop policy if exists "follows_select_all" on public.follows;
create policy "follows_select_all"
    on public.follows for select
    using (true);

-- Подписаться/отписаться можно только ОТ СВОЕГО имени
drop policy if exists "follows_insert_own" on public.follows;
create policy "follows_insert_own"
    on public.follows for insert
    with check (auth.uid() = follower_id);

drop policy if exists "follows_delete_own" on public.follows;
create policy "follows_delete_own"
    on public.follows for delete
    using (auth.uid() = follower_id);

-- ============================================================================
-- 4. АДМИНЫ — список доступа к панели модерации
-- ============================================================================
-- Имена хранятся и сверяются СТРОГО ПОСИМВОЛЬНО (регистр каждой буквы
-- важен): если добавлен «kapibara», то «Kapibara» админом НЕ станет.
-- Добавляет/снимает админов только супер-админ SYSTEM через панель
-- «Диспетчера» (роуты /api/admin/managers/* на бэкенде pro-info-api).
-- ============================================================================
create table if not exists public.admins (
    username    text primary key,
    added_by    text,
    created_at  timestamptz not null default now()
);

alter table public.admins enable row level security;

-- Доступ к таблице есть ТОЛЬКО у бэкенда (service_role обходит RLS):
-- публичных политик специально нет, чтобы ни фронтенд, ни другой пользователь
-- не могли читать и менять список админов напрямую.

-- ============================================================================
-- 5. Бэкфил профилей для уже зарегистрированных пользователей
--    (триггер выше работает только для новых регистраций)
-- ============================================================================
insert into public.profiles (id, username)
select
    u.id,
    coalesce(
        u.raw_user_meta_data ->> 'display_name',
        u.raw_user_meta_data ->> 'name',
        split_part(coalesce(u.email, ''), '@', 1),
        'Аноним'
    )
from auth.users u
on conflict (id) do nothing;

-- ============================================================================
-- 6. КАТЕГОРИИ ПОСТОВ + СООБЩЕСТВА (обновление «iPosting как Пикабу»)
--    Этот шаг нужно выполнить ПОВТОРНО, если вы уже запускали скрипт
--    раньше: alter table ... if not exists безопасен и ничего не ломает.
-- ============================================================================

-- 6.1 Ручная категория поста. NULL = «Авто»: движок-классификатор
--     фронтенда определит категорию сам при показе в ленте.
alter table public.articles add column if not exists category text;

-- 6.2 Сообщество, в котором опубликован пост (slug из таблицы communities).
alter table public.articles add column if not exists community_slug text;

-- 6.3 Сообщества: адрес (slug) — латиница, название и описание — русские.
--     Владелец хранится для справки; создаёт сообщества бэкенд
--     (service_role), публичная запись напрямую закрыта.
create table if not exists public.communities (
    slug         text primary key,
    name         text not null,
    description  text default '',
    owner_id     uuid references auth.users (id) on delete set null,
    owner_name   text,
    created_at   timestamptz not null default now(),
    constraint communities_name_len check (char_length(name) between 3 and 40)
);

alter table public.communities enable row level security;

-- Каталог сообществ открыт всем (нужен сайдбару и странице сообществ)
drop policy if exists "communities_select_all" on public.communities;
create policy "communities_select_all"
    on public.communities for select
    using (true);

-- Запись/удаление — только через бэкенд (service_role обходит RLS)

-- 6.4 Участники сообществ: пара (slug, user_id), дубликаты запрещены
create table if not exists public.community_members (
    id          uuid primary key default gen_random_uuid(),
    slug        text not null references public.communities (slug) on delete cascade,
    user_id     uuid not null references auth.users (id) on delete cascade,
    created_at  timestamptz not null default now(),
    unique (slug, user_id)
);

alter table public.community_members enable row level security;

-- Список участников публичен (счётчик «N участников» на странице сообщества)
drop policy if exists "comm_members_select_all" on public.community_members;
create policy "comm_members_select_all"
    on public.community_members for select
    using (true);

-- Вступить/выйти можно только от своего имени; остальное делает бэкенд
drop policy if exists "comm_members_insert_own" on public.community_members;
create policy "comm_members_insert_own"
    on public.community_members for insert
    with check (auth.uid() = user_id);

drop policy if exists "comm_members_delete_own" on public.community_members;
create policy "comm_members_delete_own"
    on public.community_members for delete
    using (auth.uid() = user_id);
