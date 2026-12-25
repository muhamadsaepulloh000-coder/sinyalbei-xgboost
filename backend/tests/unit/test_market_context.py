from app.data.events import MarketEvent, evaluate_event_gate


def test_material_event_forces_no_trade_and_missing_source_is_invalid():
    event = MarketEvent(
        ticker="BBCA",
        event_type="RUPS",
        event_date="2026-12-24",
        source="",
        fetched_at="2026-12-24T09:00:00+07:00",
        license_note="Sumber publik resmi",
    )

    gate = evaluate_event_gate([event], "2026-12-24")

    assert gate == "NO_TRADE"
