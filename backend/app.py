import os, hmac, hashlib, json, sqlite3, time
from urllib.parse import parse_qsl
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

load_dotenv()
BOT_TOKEN = os.getenv("BOT_TOKEN", "")
OWNER_ID = os.getenv("OWNER_TELEGRAM_ID", "")
DB_PATH = os.getenv("DATABASE_PATH", "./habits.db")
FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "*")

app = FastAPI(title="Чистый Старт API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_ORIGIN] if FRONTEND_ORIGIN != "*" else ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "X-Telegram-Init-Data"],
)

def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    with db() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS habits(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'Другое',
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            active INTEGER NOT NULL DEFAULT 1
        )""")
        c.execute("""CREATE TABLE IF NOT EXISTS events(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            habit_id INTEGER NOT NULL,
            event_date TEXT NOT NULL,
            status TEXT NOT NULL CHECK(status IN ('success','slip')),
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(habit_id) REFERENCES habits(id)
        )""")
init_db()

def verify_init_data(init_data: str):
    if not BOT_TOKEN or not OWNER_ID:
        raise HTTPException(503, "Сервер не настроен: добавьте BOT_TOKEN и OWNER_TELEGRAM_ID.")
    try:
        pairs = dict(parse_qsl(init_data, keep_blank_values=True))
        received_hash = pairs.pop("hash")
        auth_date = int(pairs.get("auth_date", "0"))
        if abs(time.time() - auth_date) > 86400:
            raise ValueError("expired initData")
        data_check = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
        secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
        calculated = hmac.new(secret, data_check.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calculated, received_hash):
            raise ValueError("bad signature")
        user = json.loads(pairs["user"])
        if str(user.get("id")) != OWNER_ID:
            raise HTTPException(403, "Это личное приложение. Доступ запрещён.")
        return user
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(401, "Не удалось подтвердить Telegram-сессию. Откройте приложение из Telegram.")

def owner(init_data: str = Header(default="", alias="X-Telegram-Init-Data")):
    return verify_init_data(init_data)

class HabitIn(BaseModel):
    title: str = Field(min_length=1, max_length=70)
    category: str = Field(default="Другое", max_length=40)

class EventIn(BaseModel):
    status: str
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")

@app.get("/health")
def health():
    return {"ok": True, "app": "Чистый Старт"}

@app.get("/api/me")
def me(user=__import__("fastapi").Depends(owner)):
    return {"id": user["id"], "first_name": user.get("first_name", "Друг")}

@app.get("/api/habits")
def habits(user=__import__("fastapi").Depends(owner)):
    with db() as c:
        rows = c.execute("SELECT * FROM habits WHERE active=1 ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]

@app.post("/api/habits")
def add_habit(body: HabitIn, user=__import__("fastapi").Depends(owner)):
    title = body.title.strip()
    if not title:
        raise HTTPException(400, "Введите название привычки.")
    with db() as c:
        cur = c.execute("INSERT INTO habits(title,category) VALUES(?,?)", (title, body.category))
        row = c.execute("SELECT * FROM habits WHERE id=?", (cur.lastrowid,)).fetchone()
        return dict(row)

@app.delete("/api/habits/{habit_id}")
def delete_habit(habit_id: int, user=__import__("fastapi").Depends(owner)):
    with db() as c:
        cur = c.execute("UPDATE habits SET active=0 WHERE id=?", (habit_id,))
        if cur.rowcount == 0:
            raise HTTPException(404, "Привычка не найдена.")
    return {"ok": True}

@app.post("/api/habits/{habit_id}/events")
def add_event(habit_id: int, body: EventIn, user=__import__("fastapi").Depends(owner)):
    if body.status not in ("success", "slip"):
        raise HTTPException(400, "Неизвестный тип отметки.")
    with db() as c:
        exists = c.execute("SELECT id FROM habits WHERE id=? AND active=1", (habit_id,)).fetchone()
        if not exists:
            raise HTTPException(404, "Привычка не найдена.")
        c.execute("DELETE FROM events WHERE habit_id=? AND event_date=?", (habit_id, body.date))
        c.execute("INSERT INTO events(habit_id,event_date,status) VALUES(?,?,?)",
                  (habit_id, body.date, body.status))
    return {"ok": True}

@app.get("/api/summary")
def summary(user=__import__("fastapi").Depends(owner)):
    with db() as c:
        habits = c.execute("SELECT id FROM habits WHERE active=1").fetchall()
        events = c.execute("""SELECT e.*,h.title FROM events e JOIN habits h ON h.id=e.habit_id
                              WHERE h.active=1 ORDER BY event_date DESC""").fetchall()
    return {
        "habit_count": len(habits),
        "success_count": sum(1 for e in events if e["status"] == "success"),
        "slip_count": sum(1 for e in events if e["status"] == "slip"),
        "events": [dict(e) for e in events[:100]]
    }