from __future__ import annotations

import httpx
import respx
from fastapi.testclient import TestClient

from tests.test_regional import AIRBORNE, payload

BASE = "https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01"
HEADER = "Callsign,Code,Number,AirlineCode,AirportCodes\n"


@respx.mock
def test_live_flights_classify_inbound_outbound_and_exclude_implausible(
    client: TestClient, provider
) -> None:
    from app.providers.opensky import ProviderError

    provider.error = ProviderError("down")
    # ~95 km north-west of GYD. Bearing to GYD is roughly 135 degrees.
    inbound = {
        **AIRBORNE,
        "hex": "600001",
        "flight": "AHY101 ",
        "lat": 41.1,
        "lon": 49.4,
        "track": 130,
    }
    outbound = {
        **AIRBORNE,
        "hex": "600002",
        "flight": "AHY107 ",
        "lat": 41.1,
        "lon": 49.4,
        "track": 310,
    }
    wrong_way = {
        **AIRBORNE,
        "hex": "600003",
        "flight": "AHY102 ",
        "lat": 41.1,
        "lon": 49.4,
        "track": 310,
    }
    unrelated = {
        **AIRBORNE,
        "hex": "600004",
        "flight": "AHY500 ",
        "lat": 41.1,
        "lon": 49.4,
        "track": 90,
    }
    # Round trip UBBB-LTFM-UBBB flying away from GYD: the outbound leg.
    round_trip = {
        **AIRBORNE,
        "hex": "600005",
        "flight": "AHY900 ",
        "lat": 41.1,
        "lon": 49.4,
        "track": 310,
    }
    respx.get(url__startswith="https://api.adsb.lol/v2/point/").mock(
        return_value=httpx.Response(
            200, json=payload(inbound, outbound, wrong_way, unrelated, round_trip)
        )
    )
    respx.get(f"{BASE}/A/AHY-all.csv").mock(
        return_value=httpx.Response(
            200,
            text=HEADER
            + "AHY101,AHY,101,AHY,LTFM-UBBB\n"  # inbound
            + "AHY107,AHY,107,AHY,UBBB-EGKK\n"  # outbound
            + "AHY102,AHY,102,AHY,KJFK-UBBB\n"  # inbound on paper but flying away
            + "AHY500,AHY,500,AHY,LTFM-EGKK\n"  # does not involve GYD
            + "AHY900,AHY,900,AHY,UBBB-LTFM-UBBB\n",  # round trip
        )
    )
    body = client.get("/api/v1/airports/GYD/live-flights").json()
    assert [f["callsign"] for f in body["inbound"]] == ["AHY101"]
    assert body["inbound"][0]["other_airport"]["code"] == "IST"
    assert body["inbound"][0]["airline"] == "Azerbaijan Airlines"
    assert [f["callsign"] for f in body["outbound"]] == ["AHY107", "AHY900"]
    assert body["outbound"][0]["other_airport"]["code"] == "LGW"
    assert body["outbound"][1]["other_airport"]["code"] == "IST"  # next leg, not GYD itself
    assert body["excluded_implausible"] == 1
    assert "CC0" in body["route_source"]
    assert body["position_source"] == "adsb.lol"
