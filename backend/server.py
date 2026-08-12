from fastapi import FastAPI, APIRouter, HTTPException, Depends, Header
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr, Field
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import Optional, Literal
import os, uuid, secrets, logging, hashlib, httpx, calendar
import bcrypt
import jwt
from apscheduler.schedulers.asyncio import AsyncIOScheduler

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")
MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
JWT_SECRET = os.environ["JWT_SECRET"]
EMAIL_BASE_URL = os.environ["EMAIL_BASE_URL"]
EMAIL_KEY = os.environ.get("EMERGENT_EMAIL_KEY", "")
EMAIL_FROM_NAME = os.environ.get("EMAIL_FROM_NAME", "RupiahPulse")
APP_ENV = os.environ.get("APP_ENV", "development")
PUSH_BASE_URL = "https://integrations.emergentagent.com"
PUSH_KEY = os.environ.get("EMERGENT_PUSH_KEY", "placeholder")
_push_client = httpx.AsyncClient(base_url=PUSH_BASE_URL, headers={"X-Push-Key": PUSH_KEY}, timeout=10.0)
client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]
app = FastAPI(title="RupiahPulse API")
api = APIRouter(prefix="/api")
logger = logging.getLogger(__name__)

class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class ForgotIn(BaseModel):
    email: EmailStr

class ResetIn(BaseModel):
    token: str
    password: str = Field(min_length=8, max_length=128)

class TransactionIn(BaseModel):
    kind: Literal["expense", "income", "investment", "limit"]
    amount: float = Field(gt=0)
    category: str = Field(min_length=1, max_length=80)
    note: str = Field(default="", max_length=240)
    date: str
    target_amount: Optional[float] = Field(default=None, gt=0)

class PosIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)

class BillIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    amount: float = Field(gt=0)
    due_day: int = Field(ge=1, le=31)
    category: str = "Tagihan"

class BudgetIn(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    amount: float = Field(gt=0)
    month: str = Field(pattern=r"^\d{4}-\d{2}$")

class RegisterPushBody(BaseModel):
    user_id: str
    platform: str
    device_token: str

def now_iso():
    return datetime.now(timezone.utc).isoformat()

def money_idr(value: float):
    return f"Rp {round(value):,}".replace(",", ".")

def public(doc):
    if not doc: return None
    doc.pop("_id", None)
    return doc

def token_for(user_id: str, hours=72):
    return jwt.encode({"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(hours=hours)}, JWT_SECRET, algorithm="HS256")

async def current_user(authorization: str = Header(default="")):
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sesi tidak valid")
    try:
        payload = jwt.decode(authorization[7:], JWT_SECRET, algorithms=["HS256"])
        user = await db.users.find_one({"user_id": payload["sub"]}, {"_id": 0})
    except Exception:
        raise HTTPException(401, "Sesi telah berakhir")
    if not user: raise HTTPException(401, "Pengguna tidak ditemukan")
    return user

async def send_email(to: str, subject: str, html: str):
    if not EMAIL_KEY: return False
    try:
        async with httpx.AsyncClient(timeout=20) as http:
            response = await http.post(f"{EMAIL_BASE_URL}/api/v1/email/send", headers={"X-Email-Key": EMAIL_KEY}, json={"to": [to], "subject": subject, "html": html, "from_name": EMAIL_FROM_NAME})
            response.raise_for_status()
        return True
    except Exception as exc:
        logger.warning("Email delivery failed: %s", exc)
        return False

async def send_push(recipients, data, idempotency_key=None):
    if not recipients: return
    payload = {"recipients": recipients, "data": data}
    if idempotency_key: payload["$idempotency_key"] = idempotency_key
    resp = await _push_client.post("/api/v1/push/trigger", json=payload)
    resp.raise_for_status()

async def run_bill_reminders():
    """Kirim push 7 & 3 hari sebelum jatuh tempo tagihan. Idempoten per (bill, bulan, offset)."""
    today = datetime.now(timezone.utc).date()
    bills = await db.bills.find({}, {"_id": 0}).to_list(2000)
    for bill in bills:
        days_in_month = calendar.monthrange(today.year, today.month)[1]
        due = today.replace(day=min(bill["due_day"], days_in_month))
        for offset in (7, 3):
            if due - timedelta(days=offset) != today: continue
            key = f"{bill['bill_id']}:{today.strftime('%Y-%m')}:{offset}"
            if await db.reminders_sent.find_one({"key": key}): continue
            try:
                await send_push([bill["user_id"]], {"title": "Pengingat tagihan", "message": f"{bill['name']} ({money_idr(bill['amount'])}) jatuh tempo dalam {offset} hari (tanggal {bill['due_day']}).", "action_url": "/", "sound": "default"}, idempotency_key=key)
                await db.reminders_sent.insert_one({"key": key, "sent_at": now_iso()})
            except Exception as exc:
                logger.warning("Bill reminder push failed (%s): %s", key, exc)

@api.get("/")
async def root(): return {"message": "RupiahPulse API aktif"}

@api.post("/auth/register")
async def register(data: RegisterIn):
    email = data.email.lower()
    if await db.users.find_one({"email": email}, {"_id": 0}): raise HTTPException(409, "Email sudah terdaftar")
    user_id, raw = str(uuid.uuid4()), secrets.token_urlsafe(32)
    user = {"user_id": user_id, "name": data.name.strip(), "email": email, "password_hash": bcrypt.hashpw(data.password.encode(), bcrypt.gensalt()).decode(), "verified": False, "created_at": now_iso(), "last_month_check": ""}
    await db.users.insert_one(user)
    await db.tokens.insert_one({"token_hash": hashlib.sha256(raw.encode()).hexdigest(), "user_id": user_id, "purpose": "verify", "expires_at": (datetime.now(timezone.utc)+timedelta(hours=48)).isoformat()})
    await send_email(email, "Verifikasi akun RupiahPulse", f"<h2>Halo {data.name}</h2><p>Gunakan token verifikasi ini di aplikasi:</p><p><b>{raw}</b></p>")
    return {"message": "Akun dibuat. Silakan verifikasi email sebelum login.", "dev_verification_token": raw if APP_ENV != "production" else None}

@api.post("/auth/verify")
async def verify(payload: dict):
    digest = hashlib.sha256(payload.get("token", "").encode()).hexdigest()
    record = await db.tokens.find_one({"token_hash": digest, "purpose": "verify"}, {"_id": 0})
    if not record or record["expires_at"] < now_iso(): raise HTTPException(400, "Token verifikasi tidak valid atau kedaluwarsa")
    await db.users.update_one({"user_id": record["user_id"]}, {"$set": {"verified": True}})
    await db.tokens.delete_one({"token_hash": digest})
    return {"message": "Email berhasil diverifikasi"}

@api.post("/auth/login")
async def login(data: LoginIn):
    user = await db.users.find_one({"email": data.email.lower()}, {"_id": 0})
    if not user or not bcrypt.checkpw(data.password.encode(), user["password_hash"].encode()): raise HTTPException(401, "Email atau password salah")
    if not user.get("verified"): raise HTTPException(403, "Silakan verifikasi email terlebih dahulu")
    return {"token": token_for(user["user_id"]), "user": {"user_id": user["user_id"], "name": user["name"], "email": user["email"]}}

@api.post("/auth/forgot")
async def forgot(data: ForgotIn):
    user = await db.users.find_one({"email": data.email.lower()}, {"_id": 0})
    if user:
        raw = secrets.token_urlsafe(32)
        await db.tokens.insert_one({"token_hash": hashlib.sha256(raw.encode()).hexdigest(), "user_id": user["user_id"], "purpose": "reset", "expires_at": (datetime.now(timezone.utc)+timedelta(hours=1)).isoformat()})
        await send_email(user["email"], "Reset password RupiahPulse", f"<h2>Reset password</h2><p>Gunakan token berikut selama 1 jam:</p><p><b>{raw}</b></p>")
    return {"message": "Jika email terdaftar, instruksi reset telah dikirim.", "dev_reset_token": raw if user and APP_ENV != "production" else None}

@api.post("/auth/reset")
async def reset(data: ResetIn):
    digest = hashlib.sha256(data.token.encode()).hexdigest()
    record = await db.tokens.find_one({"token_hash": digest, "purpose": "reset"}, {"_id": 0})
    if not record or record["expires_at"] < now_iso(): raise HTTPException(400, "Token reset tidak valid atau kedaluwarsa")
    await db.users.update_one({"user_id": record["user_id"]}, {"$set": {"password_hash": bcrypt.hashpw(data.password.encode(), bcrypt.gensalt()).decode()}})
    await db.tokens.delete_one({"token_hash": digest})
    return {"message": "Password berhasil diubah"}

async def dashboard_data(user_id):
    transactions = await db.transactions.find({"user_id": user_id}, {"_id": 0}).sort("date", -1).to_list(500)
    pos = await db.positions.find({"user_id": user_id}, {"_id": 0}).sort("created_at", 1).to_list(100)
    bills = await db.bills.find({"user_id": user_id}, {"_id": 0}).sort("due_day", 1).to_list(100)
    income = sum(x["amount"] for x in transactions if x["kind"] in ("income", "investment"))
    expense = sum(x["amount"] for x in transactions if x["kind"] == "expense")
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    month_expense = sum(x["amount"] for x in transactions if x["kind"] == "expense" and x["date"].startswith(month))
    limits = [x for x in transactions if x["kind"] == "limit" and x["date"].startswith(month)]
    limit = max(limits, key=lambda x: x["date"])["amount"] if limits else 0
    first = datetime.now(timezone.utc).replace(day=1) - timedelta(days=1)
    previous_month = first.strftime("%Y-%m")
    previous_expense = sum(x["amount"] for x in transactions if x["kind"] == "expense" and x["date"].startswith(previous_month))
    previous_limits = [x for x in transactions if x["kind"] == "limit" and x["date"].startswith(previous_month)]
    previous_limit = max(previous_limits, key=lambda x: x["date"])["amount"] if previous_limits else 0
    budgets = await db.budgets.find({"user_id": user_id, "month": month}, {"_id": 0}).sort("category", 1).to_list(100)
    cumulative_balance = income - expense
    for budget in budgets:
        budget["spent"] = sum(x["amount"] for x in transactions if x["kind"] == "expense" and x["category"] == budget["category"] and x["date"].startswith(month))
        budget["remaining"] = max(0, budget["amount"] - budget["spent"])
        budget["percent"] = min(100, round(budget["spent"] / budget["amount"] * 100))
        budget["balance_after_budget"] = cumulative_balance - budget["amount"]
    allocated_budget = sum(x["amount"] for x in budgets)
    return {"transactions": transactions, "positions": [x["name"] for x in pos], "bills": bills, "budgets": budgets, "summary": {"income": income, "expense": expense, "balance": cumulative_balance, "allocated_budget": allocated_budget, "unallocated_balance": cumulative_balance - allocated_budget, "month_expense": month_expense, "limit": limit, "limit_percent": min(100, round(month_expense/limit*100)) if limit else 0}, "previous_month": {"expense": previous_expense, "limit": previous_limit}}

@api.get("/dashboard")
async def dashboard(user=Depends(current_user)):
    data = await dashboard_data(user["user_id"])
    alerts = []
    today = datetime.now(timezone.utc)
    for bill in data["bills"]:
        days = (bill["due_day"] - today.day) % 31
        if days <= 7: alerts.append({"type": "bill", "message": f"{bill['name']} jatuh tempo dalam {days} hari"})
    current_month = datetime.now(timezone.utc).strftime("%Y-%m")
    if data["previous_month"]["limit"] and data["previous_month"]["expense"] > data["previous_month"]["limit"] and user.get("last_month_check") != current_month:
        excess = data["previous_month"]["expense"] - data["previous_month"]["limit"]
        alerts.insert(0, {"type": "overspend", "message": f"Peringatan: Pengeluaran bulan lalu melebihi batas sebesar {money_idr(excess)}!"})
        await db.users.update_one({"user_id": user["user_id"]}, {"$set": {"last_month_check": current_month}})
    return {**data, "alerts": alerts}

@api.post("/transactions")
async def add_transaction(data: TransactionIn, user=Depends(current_user)):
    doc = {**data.model_dump(), "transaction_id": str(uuid.uuid4()), "user_id": user["user_id"], "created_at": now_iso()}
    await db.transactions.insert_one(doc)
    return public(doc)

@api.put("/transactions/{transaction_id}")
async def update_transaction(transaction_id: str, data: TransactionIn, user=Depends(current_user)):
    result = await db.transactions.update_one({"transaction_id": transaction_id, "user_id": user["user_id"]}, {"$set": {**data.model_dump(), "updated_at": now_iso()}})
    if result.matched_count == 0: raise HTTPException(404, "Transaksi tidak ditemukan")
    saved = await db.transactions.find_one({"transaction_id": transaction_id}, {"_id": 0})
    return public(saved)

@api.post("/register-push", status_code=201)
async def register_push(body: RegisterPushBody):
    resp = await _push_client.post("/api/v1/push/users/register", json=body.model_dump())
    if resp.status_code == 401: raise HTTPException(500, "EMERGENT_PUSH_KEY missing or invalid")
    if resp.status_code >= 500: raise HTTPException(502, "Push provider unavailable")
    resp.raise_for_status()
    return {"status": "registered"}

@api.delete("/transactions/{transaction_id}")
async def delete_transaction(transaction_id: str, user=Depends(current_user)):
    result = await db.transactions.delete_one({"transaction_id": transaction_id, "user_id": user["user_id"]})
    if result.deleted_count == 0: raise HTTPException(404, "Transaksi tidak ditemukan")
    return {"message": "Transaksi dihapus"}

@api.post("/positions")
async def add_position(data: PosIn, user=Depends(current_user)):
    if await db.positions.find_one({"user_id": user["user_id"], "name": data.name.strip()}, {"_id": 0}): raise HTTPException(409, "Pos sudah ada")
    doc = {"position_id": str(uuid.uuid4()), "user_id": user["user_id"], "name": data.name.strip(), "created_at": now_iso()}
    await db.positions.insert_one(doc); return public(doc)

@api.delete("/positions/{position_name}")
async def delete_position(position_name: str, user=Depends(current_user)):
    result = await db.positions.delete_one({"user_id": user["user_id"], "name": position_name})
    if result.deleted_count == 0: raise HTTPException(404, "Pos tidak ditemukan")
    return {"message": "Pos dihapus"}

@api.post("/budgets")
async def add_budget(data: BudgetIn, user=Depends(current_user)):
    doc = {"budget_id": str(uuid.uuid4()), "user_id": user["user_id"], **data.model_dump(), "created_at": now_iso()}
    await db.budgets.update_one({"user_id": user["user_id"], "category": data.category.strip(), "month": data.month}, {"$set": doc}, upsert=True)
    saved = await db.budgets.find_one({"budget_id": doc["budget_id"]}, {"_id": 0})
    if not saved: saved = await db.budgets.find_one({"user_id": user["user_id"], "category": data.category.strip(), "month": data.month}, {"_id": 0})
    return public(saved)

@api.delete("/budgets/{budget_id}")
async def delete_budget(budget_id: str, user=Depends(current_user)):
    result = await db.budgets.delete_one({"budget_id": budget_id, "user_id": user["user_id"]})
    if result.deleted_count == 0: raise HTTPException(404, "Anggaran tidak ditemukan")
    return {"message": "Anggaran dihapus"}

@api.post("/budgets/copy-previous")
async def copy_previous_budgets(user=Depends(current_user)):
    now = datetime.now(timezone.utc)
    current_month = now.strftime("%Y-%m")
    previous_month = (now.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")
    prev_budgets = await db.budgets.find({"user_id": user["user_id"], "month": previous_month}, {"_id": 0}).to_list(200)
    copied = 0
    for b in prev_budgets:
        exists = await db.budgets.find_one({"user_id": user["user_id"], "category": b["category"], "month": current_month})
        if exists: continue
        doc = {"budget_id": str(uuid.uuid4()), "user_id": user["user_id"], "category": b["category"], "amount": b["amount"], "month": current_month, "created_at": now_iso()}
        await db.budgets.insert_one(doc)
        copied += 1
    return {"message": f"{copied} batas disalin", "copied": copied}

@api.post("/bills")
async def add_bill(data: BillIn, user=Depends(current_user)):
    doc = {**data.model_dump(), "bill_id": str(uuid.uuid4()), "user_id": user["user_id"], "created_at": now_iso()}
    await db.bills.insert_one(doc); return public(doc)

@api.delete("/bills/{bill_id}")
async def delete_bill(bill_id: str, user=Depends(current_user)):
    result = await db.bills.delete_one({"bill_id": bill_id, "user_id": user["user_id"]})
    if result.deleted_count == 0: raise HTTPException(404, "Tagihan tidak ditemukan")
    return {"message": "Tagihan dihapus"}

@api.get("/me")
async def me(user=Depends(current_user)): return {"user_id": user["user_id"], "name": user["name"], "email": user["email"]}

app.include_router(api)
app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

scheduler = AsyncIOScheduler(timezone="UTC")

@app.on_event("startup")
async def startup():
    scheduler.add_job(run_bill_reminders, "cron", hour=1, minute=0, id="bill_reminders", replace_existing=True)
    scheduler.start()
    logger.info("Scheduler started: bill reminders daily 01:00 UTC (08:00 WIB)")

@app.on_event("shutdown")
async def shutdown():
    scheduler.shutdown(wait=False)
    await _push_client.aclose()
    client.close()