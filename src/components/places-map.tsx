"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import * as React from "react";
import {
  AttributionControl,
  LngLatBounds,
  MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from "maplibre-gl";
import { MapPinOff } from "lucide-react";
import { useTheme } from "@/components/theme";
import {
  ATTRIBUTION_GEOAPIFY,
  ATTRIBUTION_OPENFREEMAP,
  ATTRIBUTION_OSM,
  type BBox,
  type DiscoveredPlace,
} from "@/lib/places-types";
import { cn } from "@/lib/utils";

const INDIA_CENTER: [number, number] = [78.9629, 20.5937];
const OPENFREEMAP_LIGHT = "https://tiles.openfreemap.org/styles/liberty";
const OPENFREEMAP_DARK = "https://tiles.openfreemap.org/styles/dark";

const SOURCE_PLACES = "quorum-places";
const LAYER_CLUSTERS = "quorum-place-clusters";
const LAYER_CLUSTER_COUNT = "quorum-place-cluster-count";
const LAYER_POINTS = "quorum-place-points";
const SOURCE_ROUTES = "quorum-routes";
const LAYER_ROUTES = "quorum-routes-line";
const SOURCE_BOUNDS = "quorum-city-bounds";
const LAYER_BOUNDS = "quorum-city-bounds-line";

export interface MapStop {
  id: string;
  order: number;
  title: string;
  lat: number;
  lng: number;
  subtitle?: string | null;
}

export interface MapRouteLine {
  id: string;
  coordinates: [number, number][];
  estimated?: boolean;
}

function resolveStyleUrl(theme: "light" | "dark"): string {
  const custom = process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim();
  if (custom) return custom;
  return theme === "dark" ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT;
}

type PointCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: { type: "Point"; coordinates: [number, number] };
    properties: Record<string, string | number>;
  }>;
};

type LineStringCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: { type: "LineString"; coordinates: [number, number][] };
    properties: Record<string, string | number>;
  }>;
};

function buildPlacesGeoJSON(
  places: DiscoveredPlace[],
  selectedPlaceId?: string | null,
  savedPlaceIds?: Set<string>,
): PointCollection {
  return {
    type: "FeatureCollection",
    features: places.map((place) => ({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [place.lng, place.lat],
      },
      properties: {
        id: place.id,
        name: place.name,
        subtitle:
          place.zone === "nearby" && typeof place.distanceKm === "number"
            ? `${place.subtitle ?? place.category} · Nearby (${place.distanceKm} km)`
            : (place.subtitle ?? place.category),
        address: place.address ?? "",
        selected: selectedPlaceId === place.id ? 1 : 0,
        saved: savedPlaceIds?.has(place.id) ? 1 : 0,
      },
    })),
  };
}

function buildRoutesGeoJSON(lines: MapRouteLine[]): LineStringCollection {
  return {
    type: "FeatureCollection",
    features: lines
      .filter((line) => line.coordinates.length >= 2)
      .map((line) => ({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: line.coordinates,
        },
        properties: {
          id: line.id,
          estimated: line.estimated ? 1 : 0,
        },
      })),
  };
}

function buildBoundsGeoJSON(bbox: BBox | null | undefined): LineStringCollection {
  if (!bbox) return { type: "FeatureCollection", features: [] };
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: [
            [minLon, minLat],
            [maxLon, minLat],
            [maxLon, maxLat],
            [minLon, maxLat],
            [minLon, minLat],
          ],
        },
        properties: {},
      },
    ],
  };
}

function createPopupContent(title: string, subtitle?: string | null, address?: string | null): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "space-y-1 max-w-[220px]";

  const heading = document.createElement("p");
  heading.className = "text-sm font-bold leading-snug";
  heading.textContent = title;
  wrap.appendChild(heading);

  if (subtitle) {
    const badge = document.createElement("p");
    badge.className = "font-mono text-[10px] font-semibold uppercase tracking-wider opacity-75";
    badge.textContent = subtitle;
    wrap.appendChild(badge);
  }

  if (address) {
    const addr = document.createElement("p");
    addr.className = "text-xs leading-snug opacity-80";
    addr.textContent = address;
    wrap.appendChild(addr);
  }

  return wrap;
}

export function PlacesMap({
  center,
  bbox,
  showBoundaryOutline = false,
  places = [],
  stops = [],
  routes = [],
  selectedPlaceId = null,
  savedPlaceIds,
  onSelectPlace,
  showGeoapifyAttribution = true,
  className,
  heightClass = "h-[420px]",
}: {
  center?: { lat: number; lng: number } | null;
  bbox?: BBox | null;
  showBoundaryOutline?: boolean;
  places?: DiscoveredPlace[];
  stops?: MapStop[];
  routes?: MapRouteLine[];
  selectedPlaceId?: string | null;
  savedPlaceIds?: Set<string>;
  onSelectPlace?: (placeId: string) => void;
  showGeoapifyAttribution?: boolean;
  className?: string;
  heightClass?: string;
}) {
  const { resolved: theme } = useTheme();
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<MapLibreMap | null>(null);
  const popupRef = React.useRef<Popup | null>(null);
  const stopMarkersRef = React.useRef<Marker[]>([]);
  const styleRef = React.useRef<string>("");
  const lastFitKeyRef = React.useRef<string>("");
  const onSelectPlaceRef = React.useRef(onSelectPlace);
  const latestRef = React.useRef({
    places,
    routes,
    bbox,
    showBoundaryOutline,
    selectedPlaceId,
    savedPlaceIds,
    theme,
  });

  const [mapError, setMapError] = React.useState<string | null>(null);

  React.useEffect(() => {
    onSelectPlaceRef.current = onSelectPlace;
  }, [onSelectPlace]);

  React.useEffect(() => {
    latestRef.current = {
      places,
      routes,
      bbox,
      showBoundaryOutline,
      selectedPlaceId,
      savedPlaceIds,
      theme,
    };
  }, [places, routes, bbox, showBoundaryOutline, selectedPlaceId, savedPlaceIds, theme]);

  const installLayers = React.useCallback((map: MapLibreMap) => {
    const snap = latestRef.current;
    const stroke = snap.theme === "dark" ? "#f5eedc" : "#16130f";

    if (!map.getSource(SOURCE_BOUNDS)) {
      map.addSource(SOURCE_BOUNDS, {
        type: "geojson",
        data: buildBoundsGeoJSON(snap.showBoundaryOutline ? snap.bbox : null),
      });
    }
    if (!map.getLayer(LAYER_BOUNDS)) {
      map.addLayer({
        id: LAYER_BOUNDS,
        type: "line",
        source: SOURCE_BOUNDS,
        paint: {
          "line-color": "#9280e3",
          "line-width": 2,
          "line-dasharray": [4, 3],
          "line-opacity": 0.75,
        },
      });
    }

    if (!map.getSource(SOURCE_ROUTES)) {
      map.addSource(SOURCE_ROUTES, {
        type: "geojson",
        data: buildRoutesGeoJSON(snap.routes),
      });
    }
    if (!map.getLayer(LAYER_ROUTES)) {
      map.addLayer({
        id: LAYER_ROUTES,
        type: "line",
        source: SOURCE_ROUTES,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": ["case", ["==", ["get", "estimated"], 1], "#a1a1b0", "#8bcf8b"],
          "line-width": ["case", ["==", ["get", "estimated"], 1], 3, 4],
          "line-dasharray": [2, 2],
        },
      });
    }

    if (!map.getSource(SOURCE_PLACES)) {
      map.addSource(SOURCE_PLACES, {
        type: "geojson",
        data: buildPlacesGeoJSON(snap.places, snap.selectedPlaceId, snap.savedPlaceIds),
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 50,
      });
    }
    if (!map.getLayer(LAYER_CLUSTERS)) {
      map.addLayer({
        id: LAYER_CLUSTERS,
        type: "circle",
        source: SOURCE_PLACES,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": [
            "step",
            ["get", "point_count"],
            "#8bcf8b",
            10,
            "#fdd775",
            30,
            "#f7a6c0",
          ],
          "circle-radius": ["step", ["get", "point_count"], 17, 10, 21, 30, 25],
          "circle-stroke-width": 2.5,
          "circle-stroke-color": stroke,
        },
      });
    }
    if (!map.getLayer(LAYER_CLUSTER_COUNT)) {
      map.addLayer({
        id: LAYER_CLUSTER_COUNT,
        type: "symbol",
        source: SOURCE_PLACES,
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": "#17171d",
        },
      });
    }
    if (!map.getLayer(LAYER_POINTS)) {
      map.addLayer({
        id: LAYER_POINTS,
        type: "circle",
        source: SOURCE_PLACES,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": [
            "case",
            ["==", ["get", "selected"], 1],
            "#9280e3",
            ["==", ["get", "saved"], 1],
            "#8bcf8b",
            "#fdd775",
          ],
          "circle-radius": ["case", ["==", ["get", "selected"], 1], 10, ["==", ["get", "saved"], 1], 8.5, 7],
          "circle-stroke-width": ["case", ["==", ["get", "selected"], 1], 3, 2],
          "circle-stroke-color": stroke,
        },
      });
    }
  }, []);

  // Initialize MapLibre once.
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initialStyle = resolveStyleUrl(latestRef.current.theme);
    styleRef.current = initialStyle;

    const customAttribution = [
      `<a href="${ATTRIBUTION_OPENFREEMAP.href}" target="_blank" rel="noreferrer">${ATTRIBUTION_OPENFREEMAP.label}</a>`,
      `<a href="${ATTRIBUTION_OSM.href}" target="_blank" rel="noreferrer">${ATTRIBUTION_OSM.label}</a>`,
      showGeoapifyAttribution
        ? `<a href="${ATTRIBUTION_GEOAPIFY.href}" target="_blank" rel="noreferrer">${ATTRIBUTION_GEOAPIFY.label}</a>`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");

    let map: MapLibreMap;
    try {
      // MapLibre GL v6 resolves its worker relative to import.meta.url, which 404s under Next.js Turbopack.
      setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.js`);
      map = new MapLibreMap({
        container,
        style: initialStyle,
        center: center ? [center.lng, center.lat] : INDIA_CENTER,
        zoom: center ? 11 : 4,
        attributionControl: false,
      });
    } catch {
      const id = window.setTimeout(() => {
        setMapError("Interactive map couldn’t initialize in this browser (WebGL may be disabled).");
      }, 0);
      return () => window.clearTimeout(id);
    }

    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: true, showZoom: true }), "top-right");
    map.addControl(new AttributionControl({ compact: false, customAttribution }), "bottom-right");

    const onStyleLoad = () => {
      setMapError(null);
      installLayers(map);
    };

    map.on("style.load", onStyleLoad);

    map.on("error", () => {
      // Ignore transient tile errors after initial style load.
      if (!map.isStyleLoaded()) {
        setMapError("Couldn’t load map tiles from OpenFreeMap. Check your connection and try again.");
      }
    });

    map.on("click", LAYER_CLUSTERS, async (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature) return;
      const clusterId = Number(feature.properties?.cluster_id);
      if (!Number.isFinite(clusterId)) return;
      const source = map.getSource(SOURCE_PLACES) as GeoJSONSource | undefined;
      if (!source) return;
      try {
        const zoom = await source.getClusterExpansionZoom(clusterId);
        const coords =
          feature.geometry.type === "Point"
            ? (feature.geometry.coordinates as [number, number])
            : [event.lngLat.lng, event.lngLat.lat];
        map.easeTo({ center: coords as [number, number], zoom: Math.min(18, zoom) });
      } catch {
        /* ignore if cluster disappeared mid-zoom */
      }
    });

    map.on("click", LAYER_POINTS, (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature || feature.geometry.type !== "Point") return;
      const coords = feature.geometry.coordinates.slice() as [number, number];
      const props = feature.properties ?? {};
      const id = String(props.id ?? "");
      const name = String(props.name ?? "Place");
      const subtitle = props.subtitle ? String(props.subtitle) : null;
      const address = props.address ? String(props.address) : null;

      popupRef.current?.remove();
      popupRef.current = new Popup({ offset: 14, maxWidth: "240px" })
        .setLngLat(coords)
        .setDOMContent(createPopupContent(name, subtitle, address))
        .addTo(map);

      if (id && onSelectPlaceRef.current) onSelectPlaceRef.current(id);
    });

    const pointerOn = () => {
      map.getCanvas().style.cursor = "pointer";
    };
    const pointerOff = () => {
      map.getCanvas().style.cursor = "";
    };
    map.on("mouseenter", LAYER_CLUSTERS, pointerOn);
    map.on("mouseleave", LAYER_CLUSTERS, pointerOff);
    map.on("mouseenter", LAYER_POINTS, pointerOn);
    map.on("mouseleave", LAYER_POINTS, pointerOff);

    return () => {
      popupRef.current?.remove();
      popupRef.current = null;
      stopMarkersRef.current.forEach((m) => m.remove());
      stopMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // Intentionally initialize map once; updates sync via effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [installLayers, showGeoapifyAttribution]);

  // Swap OpenFreeMap style when theme changes.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const nextStyle = resolveStyleUrl(theme);
    if (styleRef.current === nextStyle) return;
    styleRef.current = nextStyle;
    map.setStyle(nextStyle);
  }, [theme]);

  // Sync discovered places (clustered GeoJSON source).
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource(SOURCE_PLACES) as GeoJSONSource | undefined;
    if (!source) return;
    source.setData(buildPlacesGeoJSON(places, selectedPlaceId, savedPlaceIds));
  }, [places, selectedPlaceId, savedPlaceIds]);

  // Sync routes & boundary outline.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const routeSource = map.getSource(SOURCE_ROUTES) as GeoJSONSource | undefined;
    if (routeSource) routeSource.setData(buildRoutesGeoJSON(routes));
    const boundsSource = map.getSource(SOURCE_BOUNDS) as GeoJSONSource | undefined;
    if (boundsSource) boundsSource.setData(buildBoundsGeoJSON(showBoundaryOutline ? bbox : null));
  }, [routes, bbox, showBoundaryOutline]);

  // Sync numbered itinerary stop markers.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    stopMarkersRef.current.forEach((m) => m.remove());
    stopMarkersRef.current = stops.map((stop) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className =
        "flex size-8 items-center justify-center rounded-full border-2 border-[#17171d] bg-[#9280e3] font-mono text-xs font-bold text-[#17171d] shadow-[0_4px_12px_rgba(0,0,0,0.3)] transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#fdd775]";
      el.textContent = String(stop.order);
      el.setAttribute("aria-label", `Stop ${stop.order}: ${stop.title}`);
      const popup = new Popup({ offset: 18, maxWidth: "240px" }).setDOMContent(
        createPopupContent(`${stop.order}. ${stop.title}`, stop.subtitle),
      );
      return new Marker({ element: el })
        .setLngLat([stop.lng, stop.lat])
        .setPopup(popup)
        .addTo(map);
    });
    return () => {
      stopMarkersRef.current.forEach((m) => m.remove());
      stopMarkersRef.current = [];
    };
  }, [stops]);

  // Fit viewport smoothly whenever the selected city boundary or stop set changes.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const key = bbox
      ? `bbox:${bbox.map((n) => n.toFixed(3)).join(",")}`
      : stops.length > 0
        ? `stops:${stops.map((s) => `${s.id}:${s.lat.toFixed(3)},${s.lng.toFixed(3)}`).join(";")}`
        : center
          ? `center:${center.lat.toFixed(3)},${center.lng.toFixed(3)}`
          : "india";
    if (lastFitKeyRef.current === key) return;
    lastFitKeyRef.current = key;

    if (bbox) {
      map.fitBounds(
        [
          [bbox[0], bbox[1]],
          [bbox[2], bbox[3]],
        ],
        { padding: 36, maxZoom: 13, duration: 500 },
      );
    } else if (stops.length >= 2) {
      const bounds = new LngLatBounds();
      for (const stop of stops) bounds.extend([stop.lng, stop.lat]);
      map.fitBounds(bounds, { padding: 52, maxZoom: 15, duration: 500 });
    } else if (stops.length === 1) {
      map.easeTo({ center: [stops[0].lng, stops[0].lat], zoom: 14, duration: 500 });
    } else if (center) {
      map.easeTo({ center: [center.lng, center.lat], zoom: 11, duration: 500 });
    } else {
      map.easeTo({ center: INDIA_CENTER, zoom: 4, duration: 500 });
    }
  }, [bbox, center, stops]);

  // Focus and popup when user clicks a place in the list.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPlaceId) return;
    const place = places.find((p) => p.id === selectedPlaceId);
    if (!place) return;
    map.easeTo({
      center: [place.lng, place.lat],
      zoom: Math.max(map.getZoom(), 14),
      duration: 450,
    });
    popupRef.current?.remove();
    popupRef.current = new Popup({ offset: 14, maxWidth: "240px" })
      .setLngLat([place.lng, place.lat])
      .setDOMContent(
        createPopupContent(
          place.name,
          place.zone === "nearby" && typeof place.distanceKm === "number"
            ? `${place.subtitle ?? place.category} · Nearby (${place.distanceKm} km)`
            : (place.subtitle ?? place.category),
          place.address,
        ),
      )
      .addTo(map);
  }, [selectedPlaceId, places]);

  return (
    <div className={cn("relative overflow-hidden rounded-2xl border-2 border-line bg-muted shadow-hard", className)}>
      <div ref={containerRef} className={cn("w-full", heightClass)} />
      {mapError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-card/95 px-6 text-center">
          <MapPinOff className="size-7 text-muted-foreground" aria-hidden />
          <p className="font-bold">Map unavailable</p>
          <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">{mapError}</p>
        </div>
      ) : null}
    </div>
  );
}
