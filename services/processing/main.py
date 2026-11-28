import os
from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
from secrets import compare_digest
from statistics import mean

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="InsureCore processing")

def access(x_service_key: str = Header(default="")):
    key = os.getenv("SERVICE_KEY", "")
    if not key or not compare_digest(key.encode(), x_service_key.encode()):
        raise HTTPException(401, "Service key required")

class Premium(BaseModel):
    base: int = Field(gt=0, le=100_000_000)
    multiplier: Decimal = Field(default=Decimal("1"), gt=0, le=5)

class Benefit(BaseModel):
    amount: int = Field(gt=0, le=100_000_000)
    ceiling: int = Field(gt=0, le=100_000_000)
    deductible: int = Field(ge=0, le=100_000_000)

class Observation(BaseModel):
    state: str
    amount: int = Field(gt=0)
    duration: float | None = Field(default=None, ge=0)

class Sample(BaseModel):
    items: list[Observation] = Field(max_length=1000)

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/premium", dependencies=[Depends(access)])
def premium(data: Premium):
    return {"amount": int((Decimal(data.base) * data.multiplier).quantize(Decimal("1"), rounding=ROUND_HALF_UP))}

@app.post("/benefit", dependencies=[Depends(access)])
def benefit(data: Benefit):
    return {"amount": int(max(Decimal(0), min(Decimal(data.amount), Decimal(data.ceiling)) - Decimal(data.deductible)))}

@app.post("/analytics", dependencies=[Depends(access)])
def analytics(data: Sample):
    durations = [item.duration for item in data.items if item.duration is not None]
    return {"total": len(data.items), "by_state": dict(Counter(item.state for item in data.items)),
            "average_decision_seconds": round(mean(durations), 2) if durations else None,
            "large_amount_count": sum(item.amount >= 5_000_000 for item in data.items)}
