from app.api.routes import (
    anomalies,
    calibration,
    history,
    market,
    meta,
    model_performance,
    monitoring,
    pipeline,
    portfolio,
    settings,
    signals,
    sizing,
    stocks,
)
from app.main import app

API_ROUTERS = (
    meta.router,
    signals.router,
    stocks.router,
    pipeline.router,
    calibration.router,
    anomalies.router,
    portfolio.router,
    sizing.router,
    market.router,
    monitoring.router,
    settings.router,
    model_performance.router,
    history.router,
)


EXPECTED_METHOD_PATHS = {
    ("GET", "/api/ablation"),
    ("GET", "/api/anomalies"),
    ("GET", "/api/baseline"),
    ("GET", "/api/calibration"),
    ("GET", "/api/data-management"),
    ("POST", "/api/data-management/quality-audit"),
    ("GET", "/api/health"),
    ("GET", "/api/jobs/{job_id}"),
    ("GET", "/api/market/overview"),
    ("GET", "/api/meta"),
    ("GET", "/api/model-performance"),
    ("GET", "/api/models/{ticker}/infer"),
    ("POST", "/api/models/{ticker}/infer"),
    ("GET", "/api/monitoring"),
    ("GET", "/api/pipeline/status"),
    ("POST", "/api/pipeline/enrich"),
    ("POST", "/api/pipeline/sync"),
    ("POST", "/api/pipeline/train"),
    ("GET", "/api/portfolio"),
    ("POST", "/api/portfolio/entries"),
    ("DELETE", "/api/portfolio/entries/{entry_id}"),
    ("PUT", "/api/portfolio/entries/{entry_id}"),
    ("POST", "/api/position-size"),
    ("GET", "/api/settings"),
    ("PUT", "/api/settings/decision-config"),
    ("GET", "/api/signals"),
    ("GET", "/api/stocks/{ticker}"),
    ("GET", "/api/stocks/{ticker}/history"),
    ("GET", "/api/stocks/{ticker}/quote"),
    ("GET", "/{full_path}"),
}


def test_openapi_method_path_contract_is_unchanged():
    actual = {
        (method.upper(), path)
        for path, operations in app.openapi()["paths"].items()
        for method in operations
    }

    assert actual == EXPECTED_METHOD_PATHS


def test_api_endpoints_live_in_route_modules():
    api_routes = [
        route
        for router in API_ROUTERS
        for route in router.routes
        if route.path.startswith("/api/")
    ]

    assert api_routes
    assert all(route.endpoint.__module__.startswith("app.api.routes.") for route in api_routes)
