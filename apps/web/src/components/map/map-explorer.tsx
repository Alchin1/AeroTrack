"use client";

import { clsx } from "clsx";
import { History, Keyboard, Layers, Maximize, Minimize, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge, buttonClasses } from "@/components/ui/primitives";
import { useAircraftDetails } from "@/hooks/use-aircraft-details";
import { REGIONAL_MIN_ZOOM, useRegionalTraffic } from "@/hooks/use-regional-traffic";
import { useTrafficFeed } from "@/hooks/use-traffic-feed";
import {
  activeFilterCount,
  DEFAULT_FILTERS,
  extrapolate,
  flightPhase,
  greatCircle,
  matchesFilters,
  type AircraftFilters,
} from "@/lib/aircraft";
import { apiGet } from "@/lib/api";
import { setPreferences, usePreferences } from "@/lib/preferences";
import type { Aircraft, PlatformStatus, PlaybackFrame } from "@/lib/types";
import { recordRecentView } from "@/lib/user-data";
import { AircraftPanel } from "./aircraft-panel";
import { AirportMiniPanel } from "./airport-mini-panel";
import { AltitudeLegend } from "./altitude-legend";
import { FeedStatusBadge, RegionalStatusBadge } from "./feed-status";
import { FilterPanel } from "./filter-panel";
import { LayersPanel } from "./layers-panel";
import { LiveMap, type AirportPoint, type LiveMapHandle, type MapView } from "./live-map";
import { MapSearch, type MapSearchHandle } from "./map-search";
import { PlaybackBar } from "./playback-bar";
import { ShortcutsDialog } from "./shortcuts-dialog";

const DEFAULT_VIEW: MapView = { longitude: 10, latitude: 30, zoom: 2.2 };

function readInitialUrlState() {
  const params = new URLSearchParams(window.location.search);
  const num = (key: string) => {
    const value = params.get(key);
    return value !== null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  };
  const lat = num("lat");
  const lon = num("lon");
  const zoom = num("z");
  const icao = params.get("ac")?.toLowerCase() ?? null;
  return {
    view:
      lat !== null && lon !== null && Math.abs(lat) <= 85 && Math.abs(lon) <= 180
        ? { latitude: lat, longitude: lon, zoom: Math.min(Math.max(zoom ?? 6, 1), 16) }
        : null,
    icao: icao && /^[0-9a-f]{6}$/.test(icao) ? icao : null,
    airline:
      params
        .get("airline")
        ?.toUpperCase()
        .replace(/[^A-Z]/g, "")
        .slice(0, 3) ?? "",
  };
}

function writeUrl(view: MapView | null, icao: string | null, airline: string) {
  const params = new URLSearchParams();
  if (view) {
    params.set("lat", view.latitude.toFixed(3));
    params.set("lon", view.longitude.toFixed(3));
    params.set("z", view.zoom.toFixed(1));
  }
  if (icao) params.set("ac", icao);
  if (airline) params.set("airline", airline);
  window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params}`);
}

type SidePanel = "filters" | "layers" | null;

export default function MapExplorer() {
  const preferences = usePreferences();
  const { user } = useAuth();
  const [initial] = useState(readInitialUrlState);
  const mapRef = useRef<LiveMapHandle>(null);
  const searchRef = useRef<MapSearchHandle>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<MapView | null>(initial.view);

  const [panel, setPanel] = useState<SidePanel>(initial.airline ? "filters" : null);
  const [filters, setFilters] = useState<AircraftFilters>({ ...DEFAULT_FILTERS, airline: initial.airline });
  const [selectedIcao, setSelectedIcao] = useState<string | null>(initial.icao);
  const [selectedAirport, setSelectedAirport] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [airports, setAirports] = useState<AirportPoint[]>([]);
  const [mapReady, setMapReady] = useState(false);

  // Playback state
  const [playback, setPlayback] = useState(false);
  const [timeline, setTimeline] = useState<number[]>([]);
  const [retention, setRetention] = useState(120);
  const [frameIndex, setFrameIndex] = useState(0);
  const [playbackMode, setPlaybackMode] = useState<{ mode: "snapshots" | "regional"; window: number }>({
    mode: "snapshots",
    window: 930,
  });
  const [frame, setFrame] = useState<Aircraft[]>([]);
  const [loadedFrameAt, setLoadedFrameAt] = useState<number | null>(null);
  const frameLoading = playback && timeline.length > 0 && timeline[frameIndex] !== loadedFrameAt;

  const feed = useTrafficFeed(!playback);
  // When the global feed is unavailable (e.g. the provider blocks this host), fall
  // back to regional live traffic for the area being viewed.
  const [view, setView] = useState<MapView>(initial.view ?? DEFAULT_VIEW);
  const globalDown =
    !playback &&
    !feed.loading &&
    feed.aircraft.length === 0 &&
    feed.status?.state !== "demo" &&
    (feed.status?.state === "unavailable" || Boolean(feed.error));
  const regional = useRegionalTraffic(globalDown, view);
  const liveAircraft = globalDown ? regional.aircraft : feed.aircraft;
  const sourceAircraft = playback ? frame : liveAircraft;
  const visibleAircraft = useMemo(
    () => sourceAircraft.filter((a) => matchesFilters(a, filters)),
    [sourceAircraft, filters],
  );
  const filterCount = activeFilterCount(filters);
  const selectedRegional = globalDown ? regional.aircraft.find((a) => a.icao24 === selectedIcao) : undefined;
  const rawDetails = useAircraftDetails(
    selectedIcao,
    playback ? null : (feed.status?.data_time ?? null),
    selectedRegional?.callsign ?? null,
  );
  // Aircraft known only from regional data get their live state from that feed.
  const details = useMemo(() => {
    if (!rawDetails.details || rawDetails.details.state || !selectedRegional) return rawDetails;
    const hint = regional.hints[selectedRegional.icao24];
    return {
      ...rawDetails,
      details: {
        ...rawDetails.details,
        tracked: true,
        state: { ...selectedRegional, phase: flightPhase(selectedRegional) },
        registry:
          rawDetails.details.registry ??
          (hint?.registration || hint?.type
            ? {
                registration: hint.registration,
                type: hint.type,
                icao_type: hint.type,
                manufacturer: null,
                owner: null,
                owner_country: null,
                operator_code: null,
              }
            : null),
      },
    };
  }, [rawDetails, selectedRegional, regional.hints]);

  // Airports for map markers (one cached request).
  useEffect(() => {
    apiGet<{
      fields: string[];
      rows: [string, string | null, string | null, string, string, number, number][];
    }>("/api/v1/airports/map")
      .then((data) =>
        setAirports(
          data.rows
            .filter((r) => r[4] !== "small")
            .map(([code, , , name, type, lat, lon]) => ({ code, name, type, lat, lon })),
        ),
      )
      .catch(() => setAirports([]));
  }, []);

  // Keep shareable state in the URL.
  const syncUrl = useCallback(
    () => writeUrl(viewRef.current, selectedIcao, filters.airline),
    [selectedIcao, filters.airline],
  );
  useEffect(() => syncUrl(), [syncUrl]);
  const onViewChange = useCallback(
    (view: MapView) => {
      viewRef.current = view;
      setView(view);
      syncUrl();
    },
    [syncUrl],
  );

  // Fly to an aircraft requested via URL once it appears in the feed.
  const flewToInitial = useRef(false);
  useEffect(() => {
    if (flewToInitial.current || !mapReady || !initial.icao || initial.view) return;
    const target = liveAircraft.find((a) => a.icao24 === initial.icao);
    if (target) {
      flewToInitial.current = true;
      mapRef.current?.flyTo(target.longitude, target.latitude, 7);
    }
  }, [liveAircraft, initial.icao, initial.view, mapReady]);

  // Record recently viewed aircraft.
  const detailsLabel = details.details?.state?.callsign ?? details.details?.registry?.registration ?? null;
  useEffect(() => {
    if (!selectedIcao || !details.details) return;
    recordRecentView(
      { item_type: "aircraft", item_ref: selectedIcao, label: detailsLabel },
      Boolean(user),
    ).catch(() => undefined);
  }, [selectedIcao, details.details, detailsLabel, user]);

  const selectAircraft = useCallback((icao: string | null) => {
    setSelectedIcao(icao);
    setFollowing(false);
    if (icao) setSelectedAirport(null);
  }, []);

  const selectAirport = useCallback((code: string) => {
    setSelectedAirport(code);
    setSelectedIcao(null);
  }, []);

  // Follow mode: keep the camera on the selected aircraft.
  useEffect(() => {
    if (!following || !selectedIcao) return;
    const center = () => {
      const target = liveAircraft.find((a) => a.icao24 === selectedIcao);
      if (!target) return;
      const [lat, lon] = extrapolate(target, Date.now() / 1000);
      mapRef.current?.flyTo(lon, lat);
    };
    center();
    const id = setInterval(center, 4000);
    return () => clearInterval(id);
  }, [following, selectedIcao, liveAircraft]);

  // Trail and scheduled route for the selected aircraft.
  const trail = useMemo<[number, number][]>(
    () => (preferences.showTrails ? details.track.map((p) => [p.longitude, p.latitude]) : []),
    [details.track, preferences.showTrails],
  );
  const route = useMemo<[number, number][]>(() => {
    const r = details.details?.route;
    if (!r?.origin?.latitude || !r.origin.longitude || !r.destination?.latitude || !r.destination.longitude)
      return [];
    return greatCircle(
      [r.origin.latitude, r.origin.longitude],
      [r.destination.latitude, r.destination.longitude],
      96,
    );
  }, [details.details?.route]);

  // ------------------------------------------------------------- playback
  const enterPlayback = useCallback(async () => {
    setPlayback(true);
    setFollowing(false);
    try {
      // Regional recordings only cover areas that were viewed, so ask for this view.
      const bounds = mapRef.current?.getBounds();
      const bbox = bounds
        ? {
            lamin: Math.max(-90, bounds.south).toFixed(3),
            lamax: Math.min(90, bounds.north).toFixed(3),
            lomin: Math.max(-180, bounds.west).toFixed(3),
            lomax: Math.min(180, bounds.east).toFixed(3),
          }
        : undefined;
      const [timeline, status] = await Promise.all([
        apiGet<{
          times: number[];
          retention_minutes: number;
          mode: "snapshots" | "regional";
          window_seconds: number;
        }>("/api/v1/history/timeline", bbox),
        apiGet<PlatformStatus>("/api/v1/status"),
      ]);
      setRetention(status.capabilities.position_retention_minutes ?? timeline.retention_minutes);
      setPlaybackMode({ mode: timeline.mode, window: timeline.window_seconds });
      const times = timeline.times;
      setTimeline(times);
      setFrameIndex(Math.max(0, times.length - 1));
    } catch {
      setTimeline([]);
    }
  }, []);

  const exitPlayback = useCallback(() => {
    setPlayback(false);
    setTimeline([]);
    setFrame([]);
    feed.refresh();
  }, [feed]);

  useEffect(() => {
    if (!playback || timeline.length === 0) return;
    const at = timeline[frameIndex];
    const controller = new AbortController();
    apiGet<PlaybackFrame>(
      "/api/v1/history/frame",
      { at: at + 1, window: playbackMode.window },
      { signal: controller.signal },
    )
      .then((data) =>
        setFrame(
          data.items.map((item) => ({
            icao24: item.icao24,
            callsign: item.callsign,
            origin_country: null,
            longitude: item.longitude,
            latitude: item.latitude,
            baro_altitude: item.altitude,
            geo_altitude: null,
            velocity: item.velocity,
            true_track: item.true_track,
            vertical_rate: null,
            on_ground: false,
            squawk: null,
            category: null,
            time_position: item.time,
            last_contact: item.time,
            position_source: null,
          })),
        ),
      )
      .catch(() => undefined)
      .finally(() => !controller.signal.aborted && setLoadedFrameAt(at));
    return () => controller.abort();
  }, [playback, timeline, frameIndex, playbackMode.window]);

  // ------------------------------------------------------------ fullscreen
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    else rootRef.current?.requestFullscreen().catch(() => undefined);
  }, []);

  // ------------------------------------------------------------- shortcuts
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (target.closest("input, textarea, select, [contenteditable=true]")) return;
      switch (event.key) {
        case "/":
          event.preventDefault();
          searchRef.current?.focus();
          break;
        case "f":
          setPanel((p) => (p === "filters" ? null : "filters"));
          break;
        case "l":
          setPanel((p) => (p === "layers" ? null : "layers"));
          break;
        case "g":
          setPreferences({ projection: preferences.projection === "globe" ? "mercator" : "globe" });
          break;
        case "h":
          setPreferences({ showHeatmap: !preferences.showHeatmap });
          break;
        case "p":
          if (playback) exitPlayback();
          else enterPlayback();
          break;
        case "+":
        case "=":
          mapRef.current?.zoomBy(1);
          break;
        case "-":
          mapRef.current?.zoomBy(-1);
          break;
        case "?":
          setShortcutsOpen(true);
          break;
        case "Escape":
          if (panel) setPanel(null);
          else if (selectedIcao) selectAircraft(null);
          else if (selectedAirport) setSelectedAirport(null);
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    preferences.projection,
    preferences.showHeatmap,
    playback,
    panel,
    selectedIcao,
    selectedAirport,
    enterPlayback,
    exitPlayback,
    selectAircraft,
  ]);

  const toolButton = (active: boolean) =>
    clsx(
      "pointer-events-auto relative flex size-10 items-center justify-center rounded-md border shadow-panel backdrop-blur transition-colors",
      active ? "border-accent bg-accent text-white" : "border-border bg-surface/95 text-muted hover:text-fg",
    );

  const showDetailsPanel = Boolean(selectedIcao);

  return (
    <div ref={rootRef} className="relative h-[calc(100dvh-3.5rem)] w-full overflow-hidden bg-bg">
      <LiveMap
        ref={mapRef}
        aircraft={visibleAircraft}
        airports={airports}
        preferences={preferences}
        initialView={initial.view ?? DEFAULT_VIEW}
        selectedIcao={selectedIcao}
        trail={trail}
        route={route}
        frozen={playback}
        onSelectAircraft={selectAircraft}
        onSelectAirport={selectAirport}
        onViewChange={onViewChange}
        onReady={() => setMapReady(true)}
      />

      {feed.status?.state === "demo" && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center">
          <p className="mt-2 rounded-md border border-warning/40 bg-warning/15 px-3 py-1 text-xs font-medium text-warning backdrop-blur">
            Demonstration mode: aircraft shown are simulated, not real traffic.
          </p>
        </div>
      )}

      <div className="pointer-events-none absolute inset-0 z-10 flex flex-col gap-3 p-3 sm:flex-row sm:items-start sm:justify-between">
        {/* Left column: search, status, tools, side panel */}
        <div className="flex w-full flex-col gap-2 sm:w-[360px]">
          <div className="pointer-events-auto">
            <MapSearch
              ref={searchRef}
              aircraft={liveAircraft}
              onSelectAircraft={(a) => {
                selectAircraft(a.icao24);
                mapRef.current?.flyTo(a.longitude, a.latitude, 7);
              }}
              onSelectAirport={(a) => {
                selectAirport(a.code);
                mapRef.current?.flyTo(a.lon, a.lat, 9);
              }}
              onSelectAirline={(airline) => {
                setFilters((f) => ({ ...f, airline: airline.icao }));
                setPanel("filters");
              }}
            />
          </div>
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            {playback ? (
              <div className="flex items-center gap-2 rounded-md border border-cyan/40 bg-surface/95 px-3 py-1.5 text-[12px] shadow-panel">
                <span className="size-2 rounded-full bg-cyan" />{" "}
                <span className="font-medium text-fg">Playback</span>
                <span className="text-muted">Live updates paused</span>
              </div>
            ) : globalDown ? (
              <RegionalStatusBadge
                active={regional.active}
                status={regional.status}
                error={regional.error}
                count={regional.aircraft.length}
              />
            ) : (
              <FeedStatusBadge status={feed.status} error={feed.error} count={feed.aircraft.length} />
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className={toolButton(panel === "filters")}
              onClick={() => setPanel(panel === "filters" ? null : "filters")}
              aria-pressed={panel === "filters"}
              aria-label="Filters"
              title="Filters (F)"
            >
              <SlidersHorizontal className="size-4" aria-hidden />
              {filterCount > 0 && (
                <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-cyan text-[10px] font-semibold text-bg">
                  {filterCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={toolButton(panel === "layers")}
              onClick={() => setPanel(panel === "layers" ? null : "layers")}
              aria-pressed={panel === "layers"}
              aria-label="Map layers"
              title="Layers (L)"
            >
              <Layers className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className={toolButton(preferences.projection === "globe")}
              onClick={() =>
                setPreferences({ projection: preferences.projection === "globe" ? "mercator" : "globe" })
              }
              aria-pressed={preferences.projection === "globe"}
              aria-label="3D globe view"
              title="3D globe (G)"
            >
              <span className="text-[11px] font-semibold">3D</span>
            </button>
            <button
              type="button"
              className={toolButton(playback)}
              onClick={() => (playback ? exitPlayback() : enterPlayback())}
              aria-pressed={playback}
              aria-label="Historical playback"
              title="Playback (P)"
            >
              <History className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              className={toolButton(fullscreen)}
              onClick={toggleFullscreen}
              aria-pressed={fullscreen}
              aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title="Fullscreen"
            >
              {fullscreen ? (
                <Minimize className="size-4" aria-hidden />
              ) : (
                <Maximize className="size-4" aria-hidden />
              )}
            </button>
            <button
              type="button"
              className={clsx(toolButton(false), "hidden sm:flex")}
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Shortcuts (?)"
            >
              <Keyboard className="size-4" aria-hidden />
            </button>
          </div>
          {panel && (
            <section
              aria-label={panel === "filters" ? "Filters" : "Map layers"}
              className="pointer-events-auto max-h-[calc(100dvh-14rem)] animate-fade-in overflow-y-auto rounded-lg border border-border bg-surface/98 p-4 shadow-panel"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-fg">
                  {panel === "filters" ? "Filters" : "Map layers"}
                </h2>
                <div className="flex items-center gap-2">
                  {panel === "filters" && filterCount > 0 && <Badge tone="cyan">{filterCount} active</Badge>}
                  <button
                    type="button"
                    className={buttonClasses("ghost", "icon", "size-7")}
                    onClick={() => setPanel(null)}
                    aria-label="Close panel"
                  >
                    <X className="size-4" aria-hidden />
                  </button>
                </div>
              </div>
              {panel === "filters" ? (
                <FilterPanel
                  filters={filters}
                  onChange={setFilters}
                  aircraft={sourceAircraft}
                  matchCount={visibleAircraft.length}
                />
              ) : (
                <LayersPanel preferences={preferences} />
              )}
            </section>
          )}
        </div>

        {/* Right column: selection details */}
        {(showDetailsPanel || selectedAirport) && (
          <div className="pointer-events-none fixed inset-x-2 bottom-2 z-20 flex max-h-[58dvh] sm:static sm:inset-auto sm:max-h-[calc(100dvh-5rem)] sm:w-[400px]">
            {showDetailsPanel && selectedIcao ? (
              <AircraftPanel
                icao24={selectedIcao}
                state={details}
                following={following}
                onToggleFollow={() => setFollowing((f) => !f)}
                onClose={() => selectAircraft(null)}
                playback={playback}
              />
            ) : selectedAirport ? (
              <AirportMiniPanel
                key={selectedAirport}
                code={selectedAirport}
                onClose={() => setSelectedAirport(null)}
              />
            ) : null}
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 p-3">
        {playback && (
          <PlaybackBar
            times={timeline}
            index={frameIndex}
            onIndexChange={setFrameIndex}
            onExit={exitPlayback}
            loading={frameLoading}
            retentionMinutes={retention}
            mode={playbackMode.mode}
          />
        )}
      </div>
      <div className="pointer-events-none absolute bottom-12 left-3 z-10 hidden md:block">
        <div className="pointer-events-auto">
          <AltitudeLegend />
        </div>
      </div>

      {globalDown && !regional.active && (
        <div className="pointer-events-none absolute inset-x-0 bottom-24 z-10 flex justify-center p-4">
          <div className="pointer-events-auto max-w-md rounded-lg border border-border bg-surface/98 p-5 text-center shadow-panel">
            <p className="text-sm font-medium text-fg">Zoom in to load live traffic</p>
            <p className="mt-1 text-[13px] text-muted">
              The worldwide feed is unavailable on this server, so live aircraft are loaded region by region.
            </p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className={buttonClasses("primary", "sm")}
                onClick={() => mapRef.current?.flyTo(view.longitude, view.latitude, REGIONAL_MIN_ZOOM + 1.5)}
              >
                Zoom in here
              </button>
              {[
                { label: "London", lon: -0.3, lat: 51.5 },
                { label: "New York", lon: -73.9, lat: 40.7 },
                { label: "Dubai", lon: 55.3, lat: 25.2 },
              ].map((place) => (
                <button
                  key={place.label}
                  type="button"
                  className={buttonClasses("secondary", "sm")}
                  onClick={() => mapRef.current?.flyTo(place.lon, place.lat, 7)}
                >
                  {place.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
