from datetime import date
from fastapi import FastAPI
from pydantic import BaseModel, Field, model_validator

app = FastAPI(title="PropertySphere Analytics")

class Portfolio(BaseModel):
    total_units: int = Field(ge=0)
    occupied_units: int = Field(ge=0)
    monthly_contract_rent: int = Field(ge=0)
    annual_maintenance_cost: int = Field(ge=0)
    portfolio_value: int = Field(gt=0)
    cap_rate: float = Field(gt=0, le=1)
    as_of: date
    unpaid_invoices: list[tuple[date, int]] = Field(default_factory=list, max_length=10000)

    @model_validator(mode="after")
    def validate_totals(self):
        if self.occupied_units > self.total_units or any(amount < 0 for _, amount in self.unpaid_invoices):
            raise ValueError("Invalid occupancy or invoice totals")
        return self

class AreaMeasure(BaseModel):
    area: str = Field(min_length=1, max_length=120)
    total_units: int = Field(ge=0)
    occupied_units: int = Field(ge=0)
    monthly_rent: int = Field(ge=0)

    @model_validator(mode="after")
    def validate_occupancy(self):
        if self.occupied_units > self.total_units:
            raise ValueError("Occupied units cannot exceed total units")
        return self

class AreaReport(BaseModel):
    areas: list[AreaMeasure] = Field(max_length=500)

@app.get("/health")
def health():
    return {"status": "ok"}

@app.post("/v1/portfolio")
def portfolio(data: Portfolio):
    annual_rent = data.monthly_contract_rent * 12
    income = annual_rent - data.annual_maintenance_cost
    return {
        "occupancy": data.occupied_units / data.total_units if data.total_units else None,
        "gross_rental_yield": annual_rent / data.portfolio_value,
        "arrears": sum(amount for due, amount in data.unpaid_invoices if due < data.as_of),
        "annual_maintenance_cost": data.annual_maintenance_cost,
        "estimated_value": round(max(0, income) / data.cap_rate),
    }

@app.post("/v1/areas")
def area_analytics(data: AreaReport):
    return {"areas": [{**area.model_dump(), "occupancy": area.occupied_units / area.total_units if area.total_units else None} for area in sorted(data.areas, key=lambda row: row.area.casefold())]}
