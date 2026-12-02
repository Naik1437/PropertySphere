from fastapi.testclient import TestClient
from main import app

client = TestClient(app)
INPUT = dict(total_units=4, occupied_units=3, monthly_contract_rent=100000,
             annual_maintenance_cost=100000, portfolio_value=20000000, cap_rate=0.05,
             as_of="2026-12-02", unpaid_invoices=[["2026-12-01", 20000], ["2026-12-03", 30000]])

def test_portfolio():
    response = client.post("/v1/portfolio", json=INPUT)
    assert response.status_code == 200
    assert response.json() == dict(occupancy=0.75, gross_rental_yield=0.06, arrears=20000,
                                   annual_maintenance_cost=100000, estimated_value=22000000)

def test_invalid_occupancy():
    assert client.post("/v1/portfolio", json={**INPUT, "occupied_units": 5}).status_code == 422

def test_area_analytics():
    response = client.post("/v1/areas", json={"areas": [
        {"area":"Whitefield","total_units":4,"occupied_units":3,"monthly_rent":90000},
        {"area":"Indiranagar","total_units":2,"occupied_units":0,"monthly_rent":0}
    ]})
    assert response.status_code == 200
    assert response.json()["areas"][1]["occupancy"] == 0.75

def test_invalid_area_occupancy():
    assert client.post("/v1/areas", json={"areas":[{"area":"x","total_units":1,"occupied_units":2,"monthly_rent":1}]}).status_code == 422
