from __future__ import annotations

import httpx
import pytest
import respx

from app.cache.backend import MemoryCache
from app.providers.standing_data import StandingDataRoutes, describe_route, normalize_callsign
from app.services.reference import ReferenceData

BASE = "https://raw.githubusercontent.com/vradarserver/standing-data/main/routes/schema-01"


@pytest.mark.parametrize(
    ("callsign", "expected"),
    [
        ("AHY107", ("AHY", "107")),
        ("THY0042", ("THY", "42")),
        ("BAW12AB", ("BAW", "12AB")),
        ("UAE000", ("UAE", "0")),
        ("N123AB", None),  # registration callsigns have no routes
        ("BAW12345", None),  # number longer than four characters
        (None, None),
    ],
)
def test_normalize_callsign(callsign, expected) -> None:
    assert normalize_callsign(callsign) == expected


@respx.mock
async def test_lookup_uses_split_files_and_caches() -> None:
    respx.get(f"{BASE}/T/THY-all.csv").mock(return_value=httpx.Response(404))
    split = respx.get(f"{BASE}/T/THY-1.csv").mock(
        return_value=httpx.Response(
            200,
            text="Callsign,Code,Number,AirlineCode,AirportCodes\nTHY184,THY,184,THY,LTFM-UBBB\n",
        )
    )
    routes = StandingDataRoutes(httpx.AsyncClient(), MemoryCache())
    assert await routes.lookup("THY0184") == ["LTFM", "UBBB"]
    assert await routes.lookup("THY184") == ["LTFM", "UBBB"]
    assert await routes.lookup("THY199") is None
    assert split.call_count == 1  # cached per file


def test_describe_route_resolves_airports_and_stops() -> None:
    route = describe_route("AHY107", ["UBBB", "LTFM", "EGKK"], ReferenceData(), None)
    assert route["origin"]["iata"] == "GYD"
    assert route["destination"]["iata"] == "LGW"
    assert [s["iata"] for s in route["stops"]] == ["IST"]
    assert "CC0" in route["source"]
