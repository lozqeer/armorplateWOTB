# armorplateWOTB

Веб-энциклопедия и тактический калькулятор по игре **World of Tanks Blitz**. Проект построен по канонам **слоёного модульного монолита (Layered Modular Monolith)** с соблюдением принципов **Clean Code** и **Clean Architecture**.

---

## Основной функционал

- **Энциклопедия техники:** каталог танков с поиском и фильтрацией по нации, классу (`ТТ`, `СТ`, `ЛТ`, `ПТ-САУ`) и уровню (`I–X`).
- **Детальные карточки машин:** характеристики бронирования корпуса и башни (лоб / борт / корма), показатели обзора, коэффициенты маскировки и список топовых модулей (`1:N`).
- **Калькулятор дистанции засвета:** двусторонний расчёт обнаружения (стоя, в движении и при выстреле) с учётом пассивного бонуса ЛТ, просветлённой оптики, камуфляжа и кустов.
- **Чат обсуждения патчей:** лента комментариев игроков по балансным правкам и обновлениям.
- **Ролевая модель (`admin` / `user`) и пара токенов (`Access` + `Refresh`):**
  - `access_token` (2 часа) + `refresh_token` (7 дней) в защищённых `HttpOnly` cookies с прозрачным автопродлением.
  - `user` — просмотр каталога, расчёт засвета, публикация и удаление своих сообщений в чате.
  - `admin` — полный CRUD техники и модулей, модерация любых сообщений в чате.

---

## Архитектура монолита и структура папок
+
Зависимости между слоями направлены строго сверху вниз:  
`Routers (HTTP)` → `Services (Бизнес-логика)` → `Repositories (SQL)` → `Core / Database (Пул коннектов)`

```text
armorplateWOTB/
├── main.py                         # Точка входа ASGI-сервера (uvicorn main:app --reload)
├── app/                            # Основной пакет модульного монолита
│   ├── __init__.py                 # Фабрика приложения create_app(), lifespan, перехватчики ошибок
│   ├── core/                       # Инфраструктурный слой (Cross-Cutting Concerns)
│   │   ├── config.py               # Типизированные настройки (.env) и именованные константы
│   │   ├── database.py             # Потокобезопасный пул PostgreSQL (ThreadedConnectionPool)
│   │   ├── exceptions.py           # Доменные исключения (не зависящие от HTTP)
│   │   ├── security.py             # PBKDF2-SHA256 хеширование и подпись Access/Refresh токенов
│   │   └── templates.py            # Конфигурация Jinja2 и функция render_template
│   ├── schemas/                    # Слой DTO и валидации (Pydantic)
│   │   ├── auth.py                 # Схемы входа и регистрации
│   │   ├── chat.py                 # Схема сообщения чата
│   │   ├── spotting.py             # Схема входных параметров дуэли обзора
│   │   └── tank.py                 # Схемы фильтрации, карточки танка и модулей
│   ├── repositories/               # Слой доступа к данным (Repository Pattern — только SQL)
│   │   ├── chat_repository.py      # Запросы к таблице chat_messages
│   │   ├── tank_repository.py      # Запросы к таблицам tanks и tank_modules
│   │   └── user_repository.py      # Запросы к таблице users
│   ├── services/                   # Слой бизнес-логики (Domain Services — без SQL и без FastAPI)
│   │   ├── auth_service.py         # Проверка паролей, регистрация, ротация токенов
│   │   ├── chat_service.py         # Правила публикации и модерации чата
│   │   ├── spotting_service.py     # Единая математика засвета WoT Blitz
│   │   └── tank_service.py         # Логика каталога, карточек техники и модулей
│   └── routers/                    # Слой представления (Presentation Layer — APIRouter)
│       ├── dependencies.py         # FastAPI Depends: cookies, get_current_user, require_admin
│       ├── admin.py                # Защищённые CRUD-маршруты администратора
│       ├── auth.py                 # Вход, регистрация и выход
│       ├── chat.py                 # Страница и действия чата
│       ├── spotting.py             # HTML-калькулятор (/spotting) и JSON API (/api/spotting)
│       └── tanks.py                # Публичный каталог (/) и карточка танка (/tank/{id})
├── templates/                      # HTML-шаблоны Jinja2
│   ├── base.html
│   ├── index.html
│   ├── tank_detail.html
│   ├── spotting.html
│   ├── chat.html
│   └── login.html
├── static/                         # Клиентские ресурсы
│   ├── style.css                   # Адаптивные стили интерфейса
│   └── spotting.js                 # UI-контроллер калькулятора (обращается к /api/spotting)
├── schema.sql                      # DDL таблиц, индексы внешних ключей и начальные данные
├── .env.example                    # Пример конфигурации окружения без секретов
├── .gitignore
└── requirements.txt
```

---

## Принципы Clean Code, применённые в проекте (памятка для изучения и защиты)

1. **SRP (Single Responsibility Principle — принцип единственной ответственности):**
   - Каждый модуль отвечает ровно за одну зону: `tank_repository.py` знает только SQL-запросы к БД, `tank_service.py` проверяет бизнес-правила, а `routers/tanks.py` принимает HTTP-запрос и возвращает HTML.
2. **Separation of Concerns & Dependency Rule (разделение слоёв):**
   - В папке `app/services/` **нет ни одного импорта `fastapi` и ни одной SQL-строки**. Если завтра заменить веб-интерфейс на Telegram-бота или REST API, сервисный слой не придётся переписывать.
3. **DRY (Don't Repeat Yourself — не повторяйся):**
   - Формула расчёта дистанции засвета написана **в одном месте** — `app/services/spotting_service.py`. Серверный рендер `/spotting` и клиентский скрипт `static/spotting.js` (через `/api/spotting`) используют один и тот же код.
   - Валидация ТТХ танка при создании и редактировании объединена в одной DTO-модели `TankUpsertData` (`app/schemas/tank.py`).
4. **Отказ от «магических чисел» (No Magic Numbers):**
   - Все игровые коэффициенты (`50.0` м рентгена, `445.0` м предела засвета, `0.60` штрафа движения, `7200` с жизни токена, `120_000` итераций PBKDF2) вынесены в именованные поля `DatabaseConfig`, `AuthConfig` и `SpottingRules` в `app/core/config.py`.
5. **Централизованная обработка ошибок (Domain Exceptions):**
   - Сервисы выбрасывают чистые бизнес-исключения (`EntityNotFoundError`, `DomainValidationError`, `AccessDeniedError`), а фабрика приложения в `app/__init__.py` единообразно переводит их в HTTP `404`, `400`, `403`.
6. **Безопасность по умолчанию (Secure by Design):**
   - Все админские маршруты защищены на уровне всего роутера `APIRouter(dependencies=[Depends(require_admin)])` в `app/routers/admin.py` — невозможно случайно добавить маршрут без проверки прав.
   - В `static/spotting.js` используется только `textContent` вместо `innerHTML` (исключён DOM-XSS).
   - Секреты хранятся в `.env` (игнорируется Git вместе с `*.zip`), а в репозитории лежит безопасный шаблон `.env.example`.

---

## Установка и запуск

1. Создайте базу данных `wotb_db` в PostgreSQL и выполните скрипт `schema.sql`.
2. Скопируйте `.env.example` в `.env` и укажите свой пароль PostgreSQL и секретный ключ:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Активируйте виртуальное окружение и установите зависимости:
   ```powershell
   .\venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
4. Запустите приложение:
   ```powershell
   uvicorn main:app --reload
   ```
5. Откройте `http://127.0.0.1:8000`.

*Локальные тестовые учётные записи из `schema.sql`: администратор `admin` (), пользователь `user` (`user123`).*
