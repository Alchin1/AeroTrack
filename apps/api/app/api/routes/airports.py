from __future__ import annotations

import asyncio
import time
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Path, Query
from fastapi.responses import Response

from app.cache.backend import get_json, set_json
from app.core.container import Container, get_container
from app.core.errors import FeatureUnavailableError, NotFoundError, UpstreamError
from app.providers.models import AircraftState
from app.providers.opensky import ProviderError
from app.services.analytics import flight_phase
from app.services.geo import bearing_deg, haversine_km

router = APIRouter(prefix="/api/v1/airports", tags=["airports"])

AirportCode = Annotated[str, Path(pattern=r"^[A-Za-z0-9-]{2,10}$")]


def _airport_or_404(container: Container, code: str) -> dict[str, Any]:
    airport = container.reference.get_airport(code)
    if airport is None:
        raise NotFoundError(f"Airport {code.upper()} was not found.")
    return airport


@router.get("", summary="Search the airport directory")
async def search_airports(
    container: Annotated[Container, Depends(get_container)],
    q: Annotated[str | None, Query(max_length=80)] = None,
    country: Annotated[str | None, Query(pattern=r"^[A-Za-z]{2}$")] = None,
    type: Annotated[Literal["large", "medium", "small"] | None, Query()] = None,
    scheduled: bool = False,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    result = container.reference.search_airports(
        q, country=country, airport_type=type, scheduled_only=scheduled, limit=limit, offset=offset
    )
    return {"total": result.total, "limit": limit, "offset": offset, "items": result.items}


@router.get("/countries", summary="Countries present in the airport directory")
async def airport_countries(
    container: Annotated[Container, Depends(get_container)],
) -> dict[str, Any]:
    return {"items": container.reference.countries()}


@router.get("/in-bounds", summary="Airports inside a bounding box (for map markers)")
async def airports_in_bounds(
    container: Annotated[Container, Depends(get_container)],
    lamin: Annotated[float, Query(ge=-90, le=90)],
    lomin: Annotated[float, Query(ge=-180, le=180)],
    lamax: Annotated[float, Query(ge=-90, le=90)],
    lomax: Annotated[float, Query(ge=-180, le=180)],
    limit: Annotated[int, Query(ge=1, le=3000)] = 1500,
) -> dict[str, Any]:
    return {"items": container.reference.airports_in_bbox(lamin, lomin, lamax, lomax, limit=limit)}


@router.get(
    "/map",
    summary="Compact list of every airport for map rendering",
    description="Columnar rows `[code, icao, iata, name, type, lat, lon]`, cacheable for a day.",
)
async def airports_for_map(container: Annotated[Container, Depends(get_container)]) -> Response:
    body = container.reference.map_payload()
    return Response(
        body,
        media_type="application/json",
        headers={"Cache-Control": "public, max-age=86400, stale-while-revalidate=604800"},
    )


@router.get("/{code}", summary="Airport details including runways")
async def airport_details(
    code: AirportCode, container: Annotated[Container, Depends(get_container)]
) -> dict[str, Any]:
    airport = _airport_or_404(container, code)
    return container.reference.public_airport(airport, include_runways=True)


@router.get(
    "/{code}/traffic",
    summary="Live aircraft near an airport",
    description=(
        "Aircraft within `radius_km` of the airport from the current snapshot. The "
        "`activity` field is *inferred* from altitude, vertical rate and heading relative "
        "to the airport; it is not sourced from flight plans."
    ),
)
async def airport_traffic(
    code: AirportCode,
    container: Annotated[Container, Depends(get_container)],
    radius_km: Annotated[float, Query(gt=0, le=250)] = 60,
    limit: Annotated[int, Query(ge=1, le=300)] = 100,
) -> dict[str, Any]:
    airport = _airport_or_404(container, code)
    snapshot = await container.traffic.current()
    lat, lon = airport["lat"], airport["lon"]
    elevation_m = (airport.get("elevation_ft") or 0) / 3.28084
    status = container.traffic.status().as_dict()
    states = snapshot.states if snapshot else []
    if not states and container.regional.enabled:
        # No global snapshot here: use regional live data around the airport.
        # Always the full 250 NM cell: it covers >= 165 NM around any point in the
        # cell, so every radius offered (<= 250 km) is complete and the response is
        # shared with map viewers through the cache.
        regional = await container.regional.area(lat, lon, 250)
        states = [AircraftState.from_row(row) for row in regional["aircraft"]]
        status = regional["status"]
    nearby = []
    for s in states:
        if not s.has_position:
            continue
        distance = haversine_km(lat, lon, s.latitude, s.longitude)  # type: ignore[arg-type]
        if distance > radius_km:
            continue
        nearby.append((distance, s))
    nearby.sort(key=lambda item: item[0])

    items = []
    for distance, s in nearby[:limit]:
        phase = flight_phase(s)
        height = (s.altitude - elevation_m) if s.altitude is not None else None
        to_airport = bearing_deg(s.latitude, s.longitude, lat, lon)  # type: ignore[arg-type]
        heading_diff = (
            abs((s.true_track - to_airport + 180) % 360 - 180) if s.true_track is not None else None
        )
        if s.on_ground:
            activity = "on_ground"
        elif (
            height is not None
            and height < 3500
            and phase == "descending"
            and (heading_diff is None or heading_diff < 70)
        ):
            activity = "approaching"
        elif (
            height is not None
            and height < 3500
            and phase == "climbing"
            and (heading_diff is None or heading_diff > 110)
        ):
            activity = "departing"
        else:
            activity = "nearby"
        items.append(
            {
                **s.to_dict(),
                "distance_km": round(distance, 1),
                "activity": activity,
                "phase": phase,
            }
        )
    regional_count = sum(
        1
        for s in states
        if s.has_position and haversine_km(lat, lon, s.latitude, s.longitude) <= COVERAGE_RADIUS_KM  # type: ignore[arg-type]
    )
    return {
        "airport": container.reference.public_airport(airport),
        "radius_km": radius_km,
        "status": status,
        "count": len(nearby),
        "items": items,
        "coverage": assess_coverage(
            nearby=len(nearby),
            regional=regional_count,
            available=status.get("state") in ("live", "stale", "demo"),
            scheduled=bool(airport.get("scheduled_service")),
        ),
    }


@router.get(
    "/{code}/schedule",
    summary="Scheduled departures and arrivals with status (AirLabs)",
    description=(
        "Flights scheduled roughly over the next 10 hours from AirLabs. Times without a "
        "suffix are local airport time. Fields the provider does not return are null. "
        "Requires `AEROTRACK_AIRLABS_API_KEY`; returns `501 feature_unavailable` otherwise. "
        "Cached for `airlabs_cache_minutes` and limited by a monthly request budget."
    ),
)
async def airport_schedule(
    code: AirportCode, container: Annotated[Container, Depends(get_container)]
) -> dict[str, Any]:
    airport = _airport_or_404(container, code)
    if not container.airlabs.enabled:
        raise FeatureUnavailableError(
            "Flight schedules require an AirLabs API key, which is not configured on this server."
        )
    iata, icao = airport.get("iata"), airport.get("icao")
    cache_key = f"schedule:{iata or icao}"
    cached = await get_json(container.cache, cache_key)
    if cached is not None:
        return cached
    month_key = f"airlabs:budget:{time.strftime('%Y%m', time.gmtime())}"
    used = await container.cache.incr(month_key, 32 * 86_400)
    if used > container.settings.airlabs_monthly_budget:
        raise UpstreamError("The monthly flight-schedule request budget has been reached.")
    await container.cache.incr(month_key, 32 * 86_400)  # two requests per refresh
    try:
        departures, arrivals = await asyncio.gather(
            container.airlabs.schedules(iata=iata, icao=icao, direction="departures"),
            container.airlabs.schedules(iata=iata, icao=icao, direction="arrivals"),
        )
    except ProviderError as exc:
        raise UpstreamError(f"Flight schedules are temporarily unavailable ({exc}).") from exc

    def sort_key(field: str):
        return lambda row: row.get(field) or ""

    result = {
        "airport": container.reference.public_airport(airport),
        "departures": sorted(departures, key=sort_key("dep_time")),
        "arrivals": sorted(arrivals, key=sort_key("arr_time")),
        "fetched_at": time.time(),
        "time_zone_note": "Times are local airport time.",
        "source": "AirLabs",
    }
    await set_json(
        container.cache, cache_key, result, container.settings.airlabs_cache_minutes * 60
    )
    return result


COVERAGE_RADIUS_KM = 278  # 150 NM


def assess_coverage(
    *, nearby: int, regional: int, available: bool, scheduled: bool
) -> dict[str, Any]:
    """Tell an empty sky apart from missing receiver coverage.

    Crowd-sourced ADS-B networks only see aircraft near volunteer receivers. If the
    wider region (150 NM) also shows little or no traffic, an empty airport view
    most likely reflects missing coverage rather than an absence of flights.
    """
    if not available:
        level, message = "unavailable", "Live data is unavailable, so traffic cannot be assessed."
    elif regional >= 15:
        level = "good"
        message = (
            "Receiver coverage around this airport looks good."
            if nearby
            else "Regional coverage looks good, so the airport appears genuinely quiet right now."
        )
    elif regional > 0:
        level = "limited"
        message = (
            f"Only {regional} aircraft {'is' if regional == 1 else 'are'} visible within "
            "150 NM. Receiver coverage here is "
            "limited, so some flights near this airport are probably not shown."
        )
    else:
        level = "none"
        message = "No aircraft are visible within 150 NM. " + (
            "This airport has scheduled service, so this almost certainly reflects missing "
            "receiver coverage rather than empty airspace."
            if scheduled
            else "This may reflect missing receiver coverage rather than empty airspace."
        )
    return {"level": level, "regional_aircraft": regional, "radius_nm": 150, "message": message}


@router.get("/{code}/weather", summary="Latest METAR and TAF for an airport")
async def airport_weather(
    code: AirportCode, container: Annotated[Container, Depends(get_container)]
) -> dict[str, Any]:
    airport = _airport_or_404(container, code)
    station = airport.get("icao") or airport["ident"]
    (metar, metar_ok), (taf, taf_ok) = await asyncio.gather(
        container.enrichment.metar(station), container.enrichment.taf(station)
    )
    if not metar_ok and not taf_ok:
        raise UpstreamError("Weather data is temporarily unavailable.")
    return {
        "station": station,
        "metar": metar,
        "taf": taf,
        "source": "NOAA Aviation Weather Center (aviationweather.gov)",
    }


@router.get(
    "/{code}/flights",
    summary="Recent arrivals and departures (OpenSky, registered clients only)",
    description=(
        "Flights recorded by OpenSky in the last 48 hours. OpenSky processes flight data in "
        "batches, so the most recent flights may not be listed yet. Requires OpenSky API "
        "credentials; returns `501 feature_unavailable` otherwise."
    ),
)
async def airport_flights(
    code: AirportCode, container: Annotated[Container, Depends(get_container)]
) -> dict[str, Any]:
    airport = _airport_or_404(container, code)
    icao = airport.get("icao")
    if not container.settings.has_opensky_credentials:
        raise FeatureUnavailableError(
            "Arrival and departure history requires OpenSky API credentials, "
            "which are not configured on this server."
        )
    if not icao:
        raise NotFoundError("This airport has no ICAO code, so flight history is unavailable.")

    cache_key = f"flights:{icao}"
    cached = await get_json(container.cache, cache_key)
    if cached is not None:
        return cached

    end = int(time.time())
    begin = end - 48 * 3600
    try:
        arrivals, departures = await asyncio.gather(
            container.opensky.fetch_airport_flights(icao, "arrival", begin, end),
            container.opensky.fetch_airport_flights(icao, "departure", begin, end),
        )
    except ProviderError as exc:
        raise UpstreamError(f"Flight history is temporarily unavailable ({exc}).") from exc

    def normalize(flight: dict[str, Any]) -> dict[str, Any]:
        return {
            "icao24": flight.get("icao24"),
            "callsign": (flight.get("callsign") or "").strip() or None,
            "departure_airport": flight.get("estDepartureAirport"),
            "arrival_airport": flight.get("estArrivalAirport"),
            "first_seen": flight.get("firstSeen"),
            "last_seen": flight.get("lastSeen"),
        }

    result = {
        "airport": icao,
        "window": {"begin": begin, "end": end},
        "arrivals": sorted(
            (normalize(f) for f in arrivals), key=lambda f: f["last_seen"] or 0, reverse=True
        ),
        "departures": sorted(
            (normalize(f) for f in departures), key=lambda f: f["first_seen"] or 0, reverse=True
        ),
        "source": "The OpenSky Network (estimated airports)",
    }
    await set_json(container.cache, cache_key, result, 1800)
    return result
