DROP TABLE IF EXISTS chat_messages CASCADE;
DROP TABLE IF EXISTS tank_modules CASCADE;
DROP TABLE IF EXISTS tanks CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- 1. Пользователи и роли
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user'))
);

-- 2. Справочник танков и бронирования
CREATE TABLE tanks (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    nation VARCHAR(50) NOT NULL,
    tank_class VARCHAR(20) NOT NULL,
    tier INT NOT NULL CHECK (tier BETWEEN 1 AND 10),
    hull_armor_front INT NOT NULL CHECK (hull_armor_front >= 0),
    hull_armor_side INT NOT NULL CHECK (hull_armor_side >= 0),
    hull_armor_rear INT NOT NULL CHECK (hull_armor_rear >= 0),
    turret_armor_front INT NOT NULL CHECK (turret_armor_front >= 0),
    base_concealment NUMERIC(4, 2) NOT NULL DEFAULT 0.15,
    base_view_range INT NOT NULL DEFAULT 250
);

-- 3. Топовые модули танков (связь 1:N)
CREATE TABLE tank_modules (
    id SERIAL PRIMARY KEY,
    tank_id INT NOT NULL REFERENCES tanks(id) ON DELETE CASCADE,
    module_type VARCHAR(30) NOT NULL,
    module_name VARCHAR(100) NOT NULL,
    stats_summary VARCHAR(150) NOT NULL
);

-- 4. Чат обсуждения патчей
CREATE TABLE chat_messages (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message_text TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. Индексы для внешних ключей (FOREIGN KEY) и частых запросов фильтрации
CREATE INDEX idx_tanks_filter ON tanks (tier DESC, nation, tank_class);
CREATE INDEX idx_tank_modules_tank_id ON tank_modules (tank_id);
CREATE INDEX idx_chat_messages_user_id ON chat_messages (user_id);
CREATE INDEX idx_chat_messages_created_at ON chat_messages (created_at DESC);

-- Стартовые пользователи (хеши PBKDF2-SHA256)
INSERT INTO users (username, password_hash, role)
VALUES
    ('admin', 'pbkdf2_sha256$a1b2c3d4e5f60718293a4b5c6d7e8f90$bc716e6536d904bbd6a0b76342bf95a5c1284531a4c7dc9916903fec9cb22857', 'admin'),
    ('user', 'pbkdf2_sha256$09f8e7d6c5b4a39281706f5e4d3c2b1a$7d29a9e98ba54cd76a4ecaf0a8f0ad9b8e30c3e852426785cc4f5acbbf6cd28d', 'user');

-- Начальный каталог техники
INSERT INTO tanks (name, nation, tank_class, tier, hull_armor_front, hull_armor_side, hull_armor_rear, turret_armor_front, base_concealment, base_view_range)
VALUES 
    ('ИС-7', 'СССР', 'ТТ', 10, 150, 150, 100, 240, 0.12, 250),
    ('Leopard 1', 'Германия', 'СТ', 10, 70, 35, 25, 52, 0.24, 270),
    ('T110E5', 'США', 'ТТ', 10, 254, 76, 38, 203, 0.14, 260),
    ('Rhm.-Borsig Waffenträger', 'Германия', 'ПТ-САУ', 8, 20, 10, 8, 20, 0.42, 240),
    ('Т-54 обл.', 'СССР', 'ЛТ', 8, 80, 60, 45, 160, 0.31, 265);

-- Топовые модули
INSERT INTO tank_modules (tank_id, module_type, module_name, stats_summary)
VALUES
    (1, 'Орудие', '130 мм С-70', 'Урон: 460 | Пробитие: 260 мм'),
    (1, 'Двигатель', 'М-50Т', 'Мощность: 1050 л.с.'),
    (2, 'Орудие', '10,5 cm Bordkanone L7A3', 'Урон: 350 | Пробитие: 258 мм'),
    (2, 'Двигатель', 'MTU MB 838 CaM 500', 'Мощность: 830 л.с.'),
    (3, 'Орудие', '120 mm Gun M58', 'Урон: 400 | Пробитие: 258 мм'),
    (4, 'Орудие', '15 cm Pak L/29.5', 'Урон: 640 | Пробитие: 215 мм'),
    (5, 'Орудие', '100 мм Д-10Т мод. 1945', 'Урон: 280 | Пробитие: 175 мм');

-- Стартовые сообщения в чате патчей
INSERT INTO chat_messages (user_id, message_text)
VALUES
    (1, 'Добро пожаловать в чат обсуждения баланса и патчей WoT Blitz! Делитесь мнением по изменениям брони и обзора техники.'),
    (2, 'После последнего ребаланса Leopard 1 с обзором 270 м отлично пересвечивает ТТ на открытых картах.');
