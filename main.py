from contextlib import asynccontextmanager
import hashlib
import hmac
import os
from pathlib import Path
import secrets

from dotenv import load_dotenv
from fastapi import FastAPI, Form, HTTPException, Request
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.middleware.sessions import SessionMiddleware

from database import get_cursor

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

TANK_CLASSES = ["ТТ", "СТ", "ЛТ", "ПТ-САУ"]
DEFAULT_NATIONS = [
    "СССР",
    "Германия",
    "США",
    "Великобритания",
    "Франция",
    "Япония",
    "Китай",
    "Европа",
    "Сборная нация",
]
MODULE_TYPES = ["Орудие", "Башня", "Двигатель", "Ходовая"]
ROMAN_TIERS = {
    1: "I",
    2: "II",
    3: "III",
    4: "IV",
    5: "V",
    6: "VI",
    7: "VII",
    8: "VIII",
    9: "IX",
    10: "X",
}


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        120_000,
    ).hex()
    return f"pbkdf2_sha256${salt}${digest}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split("$")
    if len(parts) != 3 or parts[0] != "pbkdf2_sha256":
        return False
    _, salt, _ = parts
    return hmac.compare_digest(hash_password(password, salt), stored_hash)


@asynccontextmanager
async def lifespan(_: FastAPI):
    try:
        with get_cursor(commit=True) as cur:
            cur.execute("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1;")
            if not cur.fetchone():
                cur.execute(
                    """
                    INSERT INTO users (username, password_hash, role)
                    VALUES (%s, %s, 'admin')
                    ON CONFLICT (username) DO NOTHING;
                    """,
                    ("admin", hash_password("admin123")),
                )
    except Exception:
        pass
    yield


app = FastAPI(title="armorplateWOTB", lifespan=lifespan)
app.add_middleware(
    SessionMiddleware,
    secret_key=os.getenv("SECRET_KEY", "dev-secret-key"),
    same_site="lax",
)
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))
templates.env.globals["ROMAN_TIERS"] = ROMAN_TIERS
templates.env.globals["TANK_CLASSES"] = TANK_CLASSES
templates.env.globals["MODULE_TYPES"] = MODULE_TYPES


def get_current_user(request: Request) -> dict | None:
    if hasattr(request.state, "current_user"):
        return request.state.current_user

    user_id = request.session.get("user_id")
    if not user_id:
        request.state.current_user = None
        return None

    with get_cursor() as cur:
        cur.execute(
            "SELECT id, username, role FROM users WHERE id = %s;",
            (user_id,),
        )
        user = cur.fetchone()

    if not user:
        request.session.pop("user_id", None)
        request.state.current_user = None
        return None

    user_dict = dict(user)
    request.state.current_user = user_dict
    return user_dict


def require_admin(request: Request) -> dict:
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Необходима авторизация")
    if user["role"] != "admin":
        raise HTTPException(
            status_code=403,
            detail="Доступ разрешён только администратору",
        )
    return user


def render(
    request: Request,
    template_name: str,
    context: dict | None = None,
    status_code: int = 200,
):
    payload = {
        "current_user": get_current_user(request),
        "current_path": request.url.path,
    }
    if context:
        payload.update(context)
    return templates.TemplateResponse(
        request=request,
        name=template_name,
        context=payload,
        status_code=status_code,
    )


def compute_spotting_direction(
    observer: dict,
    target: dict,
    obs_optics: bool = False,
    tgt_camo: bool = False,
    tgt_bush: float = 0.0,
) -> dict:
    view_range = float(observer["base_view_range"]) * (1.10 if obs_optics else 1.0)
    base_camo = float(target["base_concealment"])
    move_base = base_camo if target["tank_class"] == "ЛТ" else base_camo * 0.60
    fire_base = base_camo * 0.25

    camo_add = 0.03 if tgt_camo else 0.0
    bush_add = max(0.0, min(0.50, float(tgt_bush)))

    c_still = min(0.95, max(0.0, base_camo + camo_add + bush_add))
    c_move = min(0.95, max(0.0, move_base + camo_add + bush_add))
    c_fire = min(0.95, max(0.0, fire_base + camo_add))

    def spot_dist(v_eff: float, c_eff: float) -> float:
        raw = v_eff - (v_eff - 50.0) * c_eff
        return round(min(445.0, max(50.0, raw)), 1)

    return {
        "effective_view_range": round(view_range, 1),
        "camo_still_pct": round(c_still * 100, 1),
        "camo_move_pct": round(c_move * 100, 1),
        "camo_fire_pct": round(c_fire * 100, 1),
        "spot_still": spot_dist(view_range, c_still),
        "spot_move": spot_dist(view_range, c_move),
        "spot_fire": spot_dist(view_range, c_fire),
    }


# ==================== КАТАЛОГ И КАРТОЧКИ ТЕХНИКИ ====================


@app.get("/")
def index(
    request: Request,
    nation: str = "",
    tank_class: str = "",
    tier: str = "",
    q: str = "",
):
    query = "SELECT * FROM tanks WHERE 1=1"
    params: list = []

    selected_tier: int | None = None
    if tier.strip().isdigit():
        parsed_tier = int(tier.strip())
        if 1 <= parsed_tier <= 10:
            selected_tier = parsed_tier

    if nation:
        query += " AND nation = %s"
        params.append(nation)
    if tank_class:
        query += " AND tank_class = %s"
        params.append(tank_class)
    if selected_tier is not None:
        query += " AND tier = %s"
        params.append(selected_tier)
    if q.strip():
        query += " AND name ILIKE %s"
        params.append(f"%{q.strip()}%")

    query += " ORDER BY tier DESC, nation ASC, name ASC;"

    with get_cursor() as cur:
        cur.execute(query, tuple(params))
        tanks = cur.fetchall()
        cur.execute("SELECT DISTINCT nation FROM tanks ORDER BY nation ASC;")
        db_nations = [row["nation"] for row in cur.fetchall()]

    nations = list(dict.fromkeys([*DEFAULT_NATIONS, *db_nations]))

    return render(
        request,
        "index.html",
        {
            "tanks": tanks,
            "nations": nations,
            "selected_nation": nation,
            "selected_class": tank_class,
            "selected_tier": selected_tier,
            "search_query": q.strip(),
        },
    )


@app.get("/tank/{tank_id}")
def tank_detail(request: Request, tank_id: int):
    with get_cursor() as cur:
        cur.execute("SELECT * FROM tanks WHERE id = %s;", (tank_id,))
        tank = cur.fetchone()
        if not tank:
            raise HTTPException(status_code=404, detail="Танк не найден")

        cur.execute(
            "SELECT * FROM tank_modules WHERE tank_id = %s ORDER BY id ASC;",
            (tank_id,),
        )
        modules = cur.fetchall()

        cur.execute("SELECT DISTINCT nation FROM tanks ORDER BY nation ASC;")
        db_nations = [row["nation"] for row in cur.fetchall()]

    nations = list(dict.fromkeys([*DEFAULT_NATIONS, *db_nations]))

    return render(
        request,
        "tank_detail.html",
        {
            "tank": tank,
            "modules": modules,
            "nations": nations,
        },
    )


# ==================== ОПЕРАЦИИ АДМИНИСТРАТОРА ====================


@app.post("/tank/add")
def add_tank(
    request: Request,
    name: str = Form(...),
    nation: str = Form(...),
    tank_class: str = Form(...),
    tier: int = Form(...),
    hull_armor_front: int = Form(...),
    hull_armor_side: int = Form(...),
    hull_armor_rear: int = Form(...),
    turret_armor_front: int = Form(...),
    base_concealment: float = Form(0.15),
    base_view_range: int = Form(250),
    module_type: str = Form("Орудие"),
    module_name: str = Form(""),
    stats_summary: str = Form(""),
):
    require_admin(request)

    clean_name = name.strip()
    clean_nation = nation.strip()
    if not clean_name or not clean_nation or tank_class not in TANK_CLASSES:
        raise HTTPException(status_code=400, detail="Некорректные данные танка")

    safe_tier = max(1, min(10, tier))
    safe_camo = round(max(0.01, min(0.95, base_concealment)), 2)
    safe_view = max(50, min(500, base_view_range))

    with get_cursor(commit=True) as cur:
        cur.execute(
            """
            INSERT INTO tanks (
                name, nation, tank_class, tier,
                hull_armor_front, hull_armor_side, hull_armor_rear,
                turret_armor_front, base_concealment, base_view_range
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id;
            """,
            (
                clean_name,
                clean_nation,
                tank_class,
                safe_tier,
                max(0, hull_armor_front),
                max(0, hull_armor_side),
                max(0, hull_armor_rear),
                max(0, turret_armor_front),
                safe_camo,
                safe_view,
            ),
        )
        new_tank_id = cur.fetchone()["id"]

        if module_name.strip() and stats_summary.strip():
            safe_mod_type = (
                module_type if module_type in MODULE_TYPES else "Орудие"
            )
            cur.execute(
                """
                INSERT INTO tank_modules (tank_id, module_type, module_name, stats_summary)
                VALUES (%s, %s, %s, %s);
                """,
                (
                    new_tank_id,
                    safe_mod_type,
                    module_name.strip(),
                    stats_summary.strip(),
                ),
            )

    return RedirectResponse(url=f"/tank/{new_tank_id}", status_code=303)


@app.post("/tank/{tank_id}/edit")
def edit_tank(
    request: Request,
    tank_id: int,
    name: str = Form(...),
    nation: str = Form(...),
    tank_class: str = Form(...),
    tier: int = Form(...),
    hull_armor_front: int = Form(...),
    hull_armor_side: int = Form(...),
    hull_armor_rear: int = Form(...),
    turret_armor_front: int = Form(...),
    base_concealment: float = Form(...),
    base_view_range: int = Form(...),
):
    require_admin(request)

    clean_name = name.strip()
    clean_nation = nation.strip()
    if not clean_name or not clean_nation or tank_class not in TANK_CLASSES:
        raise HTTPException(status_code=400, detail="Некорректные данные танка")

    safe_tier = max(1, min(10, tier))
    safe_camo = round(max(0.01, min(0.95, base_concealment)), 2)
    safe_view = max(50, min(500, base_view_range))

    with get_cursor(commit=True) as cur:
        cur.execute(
            """
            UPDATE tanks
            SET name = %s,
                nation = %s,
                tank_class = %s,
                tier = %s,
                hull_armor_front = %s,
                hull_armor_side = %s,
                hull_armor_rear = %s,
                turret_armor_front = %s,
                base_concealment = %s,
                base_view_range = %s
            WHERE id = %s;
            """,
            (
                clean_name,
                clean_nation,
                tank_class,
                safe_tier,
                max(0, hull_armor_front),
                max(0, hull_armor_side),
                max(0, hull_armor_rear),
                max(0, turret_armor_front),
                safe_camo,
                safe_view,
                tank_id,
            ),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Танк не найден")

    return RedirectResponse(url=f"/tank/{tank_id}", status_code=303)


@app.post("/tank/{tank_id}/delete")
def delete_tank(request: Request, tank_id: int):
    require_admin(request)
    with get_cursor(commit=True) as cur:
        cur.execute("DELETE FROM tanks WHERE id = %s;", (tank_id,))

    return RedirectResponse(url="/", status_code=303)


@app.post("/tank/{tank_id}/module/add")
def add_module(
    request: Request,
    tank_id: int,
    module_type: str = Form(...),
    module_name: str = Form(...),
    stats_summary: str = Form(...),
):
    require_admin(request)

    clean_mod_name = module_name.strip()
    clean_stats = stats_summary.strip()
    if not clean_mod_name or not clean_stats:
        raise HTTPException(status_code=400, detail="Заполните поля модуля")

    safe_type = module_type if module_type in MODULE_TYPES else "Орудие"

    with get_cursor(commit=True) as cur:
        cur.execute("SELECT 1 FROM tanks WHERE id = %s;", (tank_id,))
        if not cur.fetchone():
            raise HTTPException(status_code=404, detail="Танк не найден")

        cur.execute(
            """
            INSERT INTO tank_modules (tank_id, module_type, module_name, stats_summary)
            VALUES (%s, %s, %s, %s);
            """,
            (tank_id, safe_type, clean_mod_name, clean_stats),
        )

    return RedirectResponse(url=f"/tank/{tank_id}", status_code=303)


@app.post("/tank/{tank_id}/module/{module_id}/delete")
def delete_module(request: Request, tank_id: int, module_id: int):
    require_admin(request)
    with get_cursor(commit=True) as cur:
        cur.execute(
            "DELETE FROM tank_modules WHERE id = %s AND tank_id = %s;",
            (module_id, tank_id),
        )

    return RedirectResponse(url=f"/tank/{tank_id}", status_code=303)


# ==================== КАЛЬКУЛЯТОР ДИСТАНЦИИ ЗАСВЕТА ====================


@app.get("/spotting")
def spotting_page(
    request: Request,
    observer_id: int | None = None,
    target_id: int | None = None,
    obs_optics: bool = False,
    obs_camo: bool = False,
    obs_bush: float = 0.0,
    tgt_optics: bool = False,
    tgt_camo: bool = False,
    tgt_bush: float = 0.0,
):
    with get_cursor() as cur:
        cur.execute(
            "SELECT * FROM tanks ORDER BY tier DESC, nation ASC, name ASC;"
        )
        raw_tanks = cur.fetchall()

    tanks_data = [
        {
            "id": t["id"],
            "name": t["name"],
            "nation": t["nation"],
            "tank_class": t["tank_class"],
            "tier": t["tier"],
            "tier_roman": ROMAN_TIERS.get(t["tier"], str(t["tier"])),
            "base_view_range": int(t["base_view_range"]),
            "base_concealment": float(t["base_concealment"]),
        }
        for t in raw_tanks
    ]

    observer = None
    target = None
    spotting_result = None

    if tanks_data:
        by_id = {t["id"]: t for t in tanks_data}
        observer = by_id.get(observer_id) or tanks_data[0]
        default_target = tanks_data[1] if len(tanks_data) > 1 else tanks_data[0]
        target = by_id.get(target_id) or default_target

        obs_to_tgt = compute_spotting_direction(
            observer, target, obs_optics=obs_optics, tgt_camo=tgt_camo, tgt_bush=tgt_bush
        )
        tgt_to_obs = compute_spotting_direction(
            target, observer, obs_optics=tgt_optics, tgt_camo=obs_camo, tgt_bush=obs_bush
        )
        spotting_result = {
            "obs_to_tgt": obs_to_tgt,
            "tgt_to_obs": tgt_to_obs,
            "delta_still": round(
                obs_to_tgt["spot_still"] - tgt_to_obs["spot_still"], 1
            ),
            "delta_move": round(
                obs_to_tgt["spot_move"] - tgt_to_obs["spot_move"], 1
            ),
        }

    return render(
        request,
        "spotting.html",
        {
            "tanks": tanks_data,
            "observer": observer,
            "target": target,
            "obs_optics": obs_optics,
            "obs_camo": obs_camo,
            "obs_bush": obs_bush,
            "tgt_optics": tgt_optics,
            "tgt_camo": tgt_camo,
            "tgt_bush": tgt_bush,
            "result": spotting_result,
        },
    )


# ==================== ЧАТ ОБСУЖДЕНИЯ ПАТЧЕЙ ====================


@app.get("/chat")
def chat_page(request: Request):
    with get_cursor() as cur:
        cur.execute(
            """
            SELECT
                m.id,
                m.user_id,
                m.message_text,
                m.created_at,
                u.username,
                u.role
            FROM chat_messages m
            JOIN users u ON u.id = m.user_id
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT 100;
            """
        )
        messages = cur.fetchall()

    return render(request, "chat.html", {"messages": messages})


@app.post("/chat/send")
def send_chat_message(request: Request, message_text: str = Form(...)):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=303)

    text = message_text.strip()
    if text:
        with get_cursor(commit=True) as cur:
            cur.execute(
                """
                INSERT INTO chat_messages (user_id, message_text)
                VALUES (%s, %s);
                """,
                (user["id"], text[:1000]),
            )

    return RedirectResponse(url="/chat", status_code=303)


@app.post("/chat/{message_id}/delete")
def delete_chat_message(request: Request, message_id: int):
    user = get_current_user(request)
    if not user:
        raise HTTPException(status_code=401, detail="Необходима авторизация")

    with get_cursor(commit=True) as cur:
        if user["role"] == "admin":
            cur.execute("DELETE FROM chat_messages WHERE id = %s;", (message_id,))
        else:
            cur.execute(
                "DELETE FROM chat_messages WHERE id = %s AND user_id = %s;",
                (message_id, user["id"]),
            )
            if cur.rowcount == 0:
                raise HTTPException(
                    status_code=403,
                    detail="Недостаточно прав для удаления сообщения",
                )

    return RedirectResponse(url="/chat", status_code=303)


# ==================== АВТОРИЗАЦИЯ И РЕГИСТРАЦИЯ ====================


@app.get("/login")
def login_page(request: Request):
    if get_current_user(request):
        return RedirectResponse(url="/", status_code=303)
    return render(request, "login.html")


@app.post("/login")
def login(
    request: Request,
    username: str = Form(...),
    password: str = Form(...),
):
    clean_username = username.strip()
    with get_cursor() as cur:
        cur.execute(
            "SELECT id, username, password_hash, role FROM users WHERE username = %s;",
            (clean_username,),
        )
        user = cur.fetchone()

    if not user or not verify_password(password, user["password_hash"]):
        return render(
            request,
            "login.html",
            {
                "login_error": "Неверный логин или пароль",
                "login_username": clean_username,
            },
            status_code=400,
        )

    request.session["user_id"] = user["id"]
    return RedirectResponse(url="/", status_code=303)


@app.post("/register")
def register(
    request: Request,
    username: str = Form(...),
    password: str = Form(...),
    password_confirm: str = Form(...),
):
    clean_username = username.strip()

    if len(clean_username) < 3 or len(clean_username) > 50:
        return render(
            request,
            "login.html",
            {
                "register_error": "Логин должен содержать от 3 до 50 символов",
                "register_username": clean_username,
            },
            status_code=400,
        )

    if len(password) < 4:
        return render(
            request,
            "login.html",
            {
                "register_error": "Пароль должен содержать не менее 4 символов",
                "register_username": clean_username,
            },
            status_code=400,
        )

    if password != password_confirm:
        return render(
            request,
            "login.html",
            {
                "register_error": "Пароли не совпадают",
                "register_username": clean_username,
            },
            status_code=400,
        )

    with get_cursor(commit=True) as cur:
        cur.execute(
            "SELECT 1 FROM users WHERE username = %s;",
            (clean_username,),
        )
        if cur.fetchone():
            return render(
                request,
                "login.html",
                {
                    "register_error": "Пользователь с таким логином уже существует",
                    "register_username": clean_username,
                },
                status_code=400,
            )

        cur.execute(
            """
            INSERT INTO users (username, password_hash, role)
            VALUES (%s, %s, 'user')
            RETURNING id;
            """,
            (clean_username, hash_password(password)),
        )
        new_user = cur.fetchone()

    request.session["user_id"] = new_user["id"]
    return RedirectResponse(url="/", status_code=303)


@app.post("/logout")
@app.get("/logout")
def logout(request: Request):
    request.session.clear()
    return RedirectResponse(url="/", status_code=303)
