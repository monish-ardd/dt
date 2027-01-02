import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  APILoadingStatus,
  ColorScheme,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Bus as BusIcon,
  ExternalLink,
  LocateFixed,
  MapPin,
  Maximize2,
  MousePointerClick,
  Navigation,
  Radio,
  RefreshCw,
  Share2,
  Smartphone,
} from 'lucide-react';
import type { Bus, GpsLocation, MobileDeviceLocation, Route, RouteStop, UserRole } from '../types';
import { apiClient } from '../lib/api';
import { computeGpsState } from '../utils/safetyRules';

interface InteractiveMapProps {
  buses: Bus[];
  routes: Route[];
  gpsLocations: GpsLocation[];
  gpsTimeoutSeconds: number;
  selectedBusId?: string;
  authToken?: string;
  currentUserId?: string;
  userRole?: UserRole;
  mobileLocations?: MobileDeviceLocation[];
}

interface PhoneGpsFix {
  lat: number;
  lng: number;
  accuracyMeters: number;
  speedKmh: number | null;
  heading: number | null;
  updatedAt: string;
  source: 'gps' | 'manual';
}

interface LatLngPoint {
  lat: number;
  lng: number;
}

interface MapOverlayHandle {
  setMap: (map: null) => void;
}

type PhoneGpsStatus = 'locating' | 'live' | 'manual' | 'paused' | 'denied' | 'unavailable' | 'unsupported';

const CIT_CHENNAI_CENTER: LatLngPoint = { lat: 12.97141, lng: 80.04383 };

function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function StopAdvancedMarker({
  stop,
  routeCode,
  accentColor,
}: {
  stop: RouteStop;
  routeCode: string;
  accentColor: string;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  if (typeof stop.lat !== 'number' || typeof stop.lng !== 'number') return null;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: stop.lat, lng: stop.lng }}
        title={`${stop.name} (${stop.scheduledTime})`}
        onClick={() => setOpen((v) => !v)}
      >
        <div
          className="flex items-center justify-center w-6 h-6 rounded-full bg-white text-[10px] font-bold shadow-md border-2"
          style={{ borderColor: accentColor, color: accentColor }}
        >
          {stop.order}
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={220}>
          <div className="text-xs text-slate-800 space-y-0.5 p-0.5">
            <p className="font-semibold">{stop.name}</p>
            <p className="text-slate-600">
              {routeCode} · Scheduled {stop.scheduledTime}
            </p>
            <p className="font-mono text-[11px] text-slate-500">
              {stop.lat.toFixed(5)}, {stop.lng.toFixed(5)}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function BusAdvancedMarker({
  bus,
  gps,
}: {
  bus: Bus;
  gps: GpsLocation;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  if (typeof gps.latitude !== 'number' || typeof gps.longitude !== 'number') return null;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: gps.latitude, lng: gps.longitude }}
        title={`${bus.busNumber} · ${(gps.speedKmh ?? 0).toFixed(0)} km/h`}
        onClick={() => setOpen((v) => !v)}
      >
        <Pin background="#16a34a" borderColor="#14532d" glyphColor="#ffffff" scale={1.15} />
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={240}>
          <div className="text-xs text-slate-800 space-y-1 p-0.5">
            <p className="font-bold text-emerald-700">
              {bus.busNumber} (NEO-6M GPS ACTIVE)
            </p>
            <p className="font-mono text-[11px]">
              {gps.latitude.toFixed(5)}, {gps.longitude.toFixed(5)}
            </p>
            <p className="text-slate-600">
              Speed: {(gps.speedKmh ?? 0).toFixed(1)} km/h · {gps.satellites ?? 0} sats
            </p>
            <p className="text-[11px] text-slate-500">
              Updated {new Date(gps.updatedAt).toLocaleTimeString()}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function BusMobileTrackerMarker({
  busNumber,
  device,
  isSelf,
}: {
  busNumber: string;
  device: MobileDeviceLocation;
  isSelf: boolean;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: device.latitude, lng: device.longitude }}
        title={`${busNumber} Live Mobile GPS (${device.displayName})`}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="relative flex flex-col items-center">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[11px] font-bold shadow-lg border-2 border-white">
            <BusIcon className="w-3.5 h-3.5" />
            <span>{busNumber} LIVE</span>
          </div>
          <span className="w-2.5 h-2.5 -mt-1 rotate-45 bg-emerald-600 border-r border-b border-white" />
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={260}>
          <div className="text-xs text-slate-800 space-y-1 p-0.5">
            <p className="font-bold text-emerald-700">
              {busNumber} · Live Mobile GPS {isSelf ? '(Your Phone)' : ''}
            </p>
            <p className="text-slate-700">
              Tracked via {device.displayName} ({device.role})
            </p>
            <p className="font-mono text-[11px]">
              {device.latitude.toFixed(6)}, {device.longitude.toFixed(6)}
            </p>
            <p className="text-slate-600">
              {device.accuracyMeters ? `Accuracy: ±${Math.round(device.accuracyMeters)} m` : 'Live GPS'}
              {typeof device.speedKmh === 'number' ? ` · ${device.speedKmh.toFixed(1)} km/h` : ''}
            </p>
            <p className="text-[11px] text-slate-500">
              Updated {new Date(device.updatedAt).toLocaleTimeString()}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function SharedMobileMarker({ device }: { device: MobileDeviceLocation }) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: device.latitude, lng: device.longitude }}
        title={`${device.displayName} (${device.role} mobile)`}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex items-center gap-1 px-2 py-1 rounded-full bg-indigo-600 text-white text-[10px] font-semibold shadow-md border-2 border-white">
          <Smartphone className="w-3 h-3" />
          <span className="max-w-[80px] truncate">{device.displayName.split(' ')[0]}</span>
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={240}>
          <div className="text-xs text-slate-800 space-y-1 p-0.5">
            <p className="font-bold text-indigo-700">
              {device.displayName} ({device.role.toUpperCase()} Phone)
            </p>
            <p className="font-mono text-[11px]">
              {device.latitude.toFixed(5)}, {device.longitude.toFixed(5)}
            </p>
            <p className="text-slate-600">
              {device.accuracyMeters ? `±${Math.round(device.accuracyMeters)} m` : 'Live GPS'}
              {typeof device.speedKmh === 'number' ? ` · ${device.speedKmh.toFixed(1)} km/h` : ''}
            </p>
            <p className="text-[11px] text-slate-500">
              Updated {new Date(device.updatedAt).toLocaleTimeString()}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MyPhoneAdvancedMarker({ phone }: { phone: PhoneGpsFix }) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [open, setOpen] = useState(false);
  const isManual = phone.source === 'manual';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: phone.lat, lng: phone.lng }}
        title={isManual ? 'My Mobile Phone (Manual Map Pin)' : 'My Mobile Phone (Live GPS)'}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="relative flex items-center justify-center">
          <span
            className={`absolute w-9 h-9 rounded-full animate-ping ${
              isManual ? 'bg-indigo-500/30' : 'bg-blue-500/30'
            }`}
          />
          <span
            className={`relative w-5 h-5 rounded-full border-[3px] border-white shadow-lg flex items-center justify-center ${
              isManual ? 'bg-indigo-600' : 'bg-blue-600'
            }`}
          >
            {typeof phone.heading === 'number' && Number.isFinite(phone.heading) ? (
              <span
                className="w-0 h-0 border-l-[3px] border-r-[3px] border-b-[6px] border-l-transparent border-r-transparent border-b-white"
                style={{ transform: `rotate(${phone.heading}deg)` }}
              />
            ) : null}
          </span>
        </div>
      </AdvancedMarker>
      {open && marker && (
        <InfoWindow anchor={marker} onCloseClick={() => setOpen(false)} maxWidth={240}>
          <div className="text-xs text-slate-800 space-y-1 p-0.5">
            <p className={`font-bold ${isManual ? 'text-indigo-700' : 'text-blue-700'}`}>
              {isManual ? 'My Mobile Phone (Manual Map Pin)' : 'My Mobile Phone (Live GPS)'}
            </p>
            <p className="font-mono text-[11px]">
              {phone.lat.toFixed(6)}, {phone.lng.toFixed(6)}
            </p>
            <p className="text-slate-600">
              {isManual ? 'Placed via interactive map' : `Accuracy: ±${Math.round(phone.accuracyMeters)} m`}
              {!isManual && phone.speedKmh !== null ? ` · ${phone.speedKmh.toFixed(1)} km/h` : ''}
            </p>
            <p className="text-[11px] text-slate-500">
              Updated {new Date(phone.updatedAt).toLocaleTimeString()}
            </p>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function MapVectorOverlays({
  routes,
  visibleBuses,
  gpsLocations,
  gpsTimeoutSeconds,
  phoneFix,
  phoneTrail,
}: {
  routes: Route[];
  visibleBuses: Bus[];
  gpsLocations: GpsLocation[];
  gpsTimeoutSeconds: number;
  phoneFix: PhoneGpsFix | null;
  phoneTrail: LatLngPoint[];
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    if (!map || !mapsLib) return;

    const overlays: MapOverlayHandle[] = [];

    routes.forEach((route, idx) => {
      const path = route.stops
        .filter((s) => typeof s.lat === 'number' && typeof s.lng === 'number')
        .map((s) => ({ lat: s.lat!, lng: s.lng! }));
      if (path.length >= 2) {
        const line = new mapsLib.Polyline({
          path,
          geodesic: true,
          strokeColor: idx % 2 === 0 ? '#2563EB' : '#0EA5E9',
          strokeOpacity: 0.75,
          strokeWeight: 3,
          map,
        });
        overlays.push(line);
      }
    });

    visibleBuses.forEach((bus) => {
      const gps = gpsLocations.find((g) => g.busId === bus.id);
      if (computeGpsState(gps, gpsTimeoutSeconds) !== 'GPS ACTIVE' || !gps?.trail?.length) return;
      const trailPath = gps.trail.map((p) => ({ lat: p.lat, lng: p.lng }));
      if (trailPath.length >= 2) {
        overlays.push(
          new mapsLib.Polyline({
            path: trailPath,
            geodesic: true,
            strokeColor: '#16A34A',
            strokeOpacity: 0.85,
            strokeWeight: 3,
            map,
          })
        );
      }
    });

    if (phoneTrail.length >= 2) {
      overlays.push(
        new mapsLib.Polyline({
          path: phoneTrail,
          geodesic: true,
          strokeColor: '#2563EB',
          strokeOpacity: 0.85,
          strokeWeight: 3.5,
          map,
        })
      );
    }

    if (phoneFix) {
      overlays.push(
        new mapsLib.Circle({
          center: { lat: phoneFix.lat, lng: phoneFix.lng },
          radius: Math.max(8, Math.min(phoneFix.accuracyMeters, 2000)),
          strokeColor: '#2563EB',
          strokeOpacity: 0.45,
          strokeWeight: 1.5,
          fillColor: '#3B82F6',
          fillOpacity: 0.14,
          clickable: false,
          map,
        })
      );
    }

    return () => {
      for (const item of overlays) {
        item.setMap(null);
      }
    };
  }, [map, mapsLib, routes, visibleBuses, gpsLocations, gpsTimeoutSeconds, phoneFix, phoneTrail]);

  return null;
}

function MapCameraSync({
  phoneFix,
  primaryBusPoint,
  autoFollowPhone,
  centerRequestSeq,
  focusBusRequestSeq,
  fitFleetRequestSeq,
  fleetPoints,
}: {
  phoneFix: PhoneGpsFix | null;
  primaryBusPoint: LatLngPoint | null;
  autoFollowPhone: boolean;
  centerRequestSeq: number;
  focusBusRequestSeq: number;
  fitFleetRequestSeq: number;
  fleetPoints: LatLngPoint[];
}) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const didInitialCenter = useRef(false);

  useEffect(() => {
    if (!map) return;
    if (autoFollowPhone && phoneFix) {
      map.panTo({ lat: phoneFix.lat, lng: phoneFix.lng });
      if (!didInitialCenter.current) {
        const currentZoom = map.getZoom() ?? 13;
        if (currentZoom < 15) {
          map.setZoom(16);
        }
        didInitialCenter.current = true;
      }
      return;
    }
    if (!didInitialCenter.current && primaryBusPoint) {
      map.panTo(primaryBusPoint);
      map.setZoom(15);
      didInitialCenter.current = true;
    }
  }, [map, phoneFix, primaryBusPoint, autoFollowPhone]);

  useEffect(() => {
    if (!map || !phoneFix || centerRequestSeq === 0) return;
    map.panTo({ lat: phoneFix.lat, lng: phoneFix.lng });
    map.setZoom(16);
  }, [map, phoneFix, centerRequestSeq]);

  useEffect(() => {
    if (!map || !primaryBusPoint || focusBusRequestSeq === 0) return;
    map.panTo(primaryBusPoint);
    map.setZoom(16);
  }, [map, primaryBusPoint, focusBusRequestSeq]);

  useEffect(() => {
    if (!map || !coreLib || fitFleetRequestSeq === 0 || fleetPoints.length === 0) return;
    const bounds = new coreLib.LatLngBounds();
    for (const pt of fleetPoints) {
      bounds.extend(pt);
    }
    map.fitBounds(bounds, 48);
  }, [map, coreLib, fitFleetRequestSeq, fleetPoints]);

  return null;
}

function InnerGoogleMap({
  buses,
  routes,
  visibleBuses,
  gpsLocations,
  gpsTimeoutSeconds,
  phoneFix,
  phoneTrail,
  busMobileTrackers,
  unassignedMobileDevices,
  currentUserId,
  primaryBusPoint,
  autoFollowPhone,
  onUserPanMap,
  tapToPlaceMode,
  onMapTapPlacePin,
  centerRequestSeq,
  focusBusRequestSeq,
  fitFleetRequestSeq,
  fleetPoints,
  isDark,
}: {
  buses: Bus[];
  routes: Route[];
  visibleBuses: Bus[];
  gpsLocations: GpsLocation[];
  gpsTimeoutSeconds: number;
  phoneFix: PhoneGpsFix | null;
  phoneTrail: LatLngPoint[];
  busMobileTrackers: MobileDeviceLocation[];
  unassignedMobileDevices: MobileDeviceLocation[];
  currentUserId?: string;
  primaryBusPoint: LatLngPoint | null;
  autoFollowPhone: boolean;
  onUserPanMap: () => void;
  tapToPlaceMode: boolean;
  onMapTapPlacePin: (point: LatLngPoint) => void;
  centerRequestSeq: number;
  focusBusRequestSeq: number;
  fitFleetRequestSeq: number;
  fleetPoints: LatLngPoint[];
  isDark: boolean;
}) {
  const apiStatus = useApiLoadingStatus();

  useEffect(() => {
    if (apiStatus === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }, [apiStatus]);

  const initialCenter = useMemo<LatLngPoint>(() => {
    if (primaryBusPoint) return primaryBusPoint;
    if (phoneFix) return { lat: phoneFix.lat, lng: phoneFix.lng };
    if (fleetPoints.length > 0) return fleetPoints[0];
    return CIT_CHENNAI_CENTER;
  }, [primaryBusPoint, phoneFix, fleetPoints]);

  if (apiStatus === APILoadingStatus.FAILED || apiStatus === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center bg-slate-100 dark:bg-slate-950">
        <MapPin className="w-7 h-7 text-amber-600 mb-2" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
          Google Maps failed to initialize
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
          Check your Google Maps Platform API key configuration or quota status. Live GPS coordinates remain active in the readout below.
        </p>
      </div>
    );
  }

  return (
    <GoogleMap
      id="transitguard-live-map"
      mapId="DEMO_MAP_ID"
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      defaultCenter={initialCenter}
      defaultZoom={primaryBusPoint || phoneFix ? 16 : 13}
      gestureHandling="greedy"
      colorScheme={isDark ? ColorScheme.DARK : ColorScheme.LIGHT}
      mapTypeControl={true}
      streetViewControl={false}
      fullscreenControl={true}
      onDragstart={onUserPanMap}
      onClick={(ev) => {
        if (!tapToPlaceMode) return;
        const coords = ev.detail?.latLng;
        if (coords && typeof coords.lat === 'number' && typeof coords.lng === 'number') {
          onMapTapPlacePin({ lat: coords.lat, lng: coords.lng });
        }
      }}
      className="w-full h-full"
    >
      <MapVectorOverlays
        routes={routes}
        visibleBuses={visibleBuses}
        gpsLocations={gpsLocations}
        gpsTimeoutSeconds={gpsTimeoutSeconds}
        phoneFix={phoneFix}
        phoneTrail={phoneTrail}
      />
      <MapCameraSync
        phoneFix={phoneFix}
        primaryBusPoint={primaryBusPoint}
        autoFollowPhone={autoFollowPhone}
        centerRequestSeq={centerRequestSeq}
        focusBusRequestSeq={focusBusRequestSeq}
        fitFleetRequestSeq={fitFleetRequestSeq}
        fleetPoints={fleetPoints}
      />

      {routes.map((route, rIdx) => {
        const accentColor = rIdx % 2 === 0 ? '#2563EB' : '#0EA5E9';
        return route.stops.map((stop) => (
          <StopAdvancedMarker
            key={stop.id}
            stop={stop}
            routeCode={route.code}
            accentColor={accentColor}
          />
        ));
      })}

      {visibleBuses.map((bus) => {
        const gps = gpsLocations.find((g) => g.busId === bus.id);
        if (computeGpsState(gps, gpsTimeoutSeconds) !== 'GPS ACTIVE' || !gps) return null;
        return <BusAdvancedMarker key={bus.id} bus={bus} gps={gps} />;
      })}

      {busMobileTrackers.map((tracker) => {
        const matchedBus = buses.find((b) => b.id === tracker.busId);
        return (
          <BusMobileTrackerMarker
            key={`bus_mobile_${tracker.userId}_${tracker.busId}`}
            busNumber={matchedBus?.busNumber || tracker.busId || 'BUS'}
            device={tracker}
            isSelf={tracker.userId === currentUserId}
          />
        );
      })}

      {unassignedMobileDevices.map((device) => (
        <SharedMobileMarker key={device.userId} device={device} />
      ))}

      {phoneFix && <MyPhoneAdvancedMarker phone={phoneFix} />}
    </GoogleMap>
  );
}

export function InteractiveMap({
  buses,
  routes,
  gpsLocations,
  gpsTimeoutSeconds,
  selectedBusId,
  authToken,
  currentUserId,
  userRole,
  mobileLocations = [],
}: InteractiveMapProps) {
  const [focusedBusId, setFocusedBusId] = useState<string>(selectedBusId || 'all');
  const [broadcastBusId, setBroadcastBusId] = useState<string>(
    () => selectedBusId || buses[0]?.id || 'bus_01'
  );
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    () => (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
  );
  const [keyLoading, setKeyLoading] = useState<boolean>(
    () => !(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()
  );
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  const [trackingEnabled, setTrackingEnabled] = useState(true);
  const [autoFollowPhone, setAutoFollowPhone] = useState(() => userRole !== 'student');
  const [shareToFleet, setShareToFleet] = useState(false);
  const [tapToPlaceMode, setTapToPlaceMode] = useState(false);
  const [isPolicyBlocked, setIsPolicyBlocked] = useState(false);
  const [phoneStatus, setPhoneStatus] = useState<PhoneGpsStatus>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'locating' : 'unsupported'
  );
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneFix, setPhoneFix] = useState<PhoneGpsFix | null>(null);
  const [phoneTrail, setPhoneTrail] = useState<LatLngPoint[]>([]);
  const [watchGeneration, setWatchGeneration] = useState(0);
  const [centerRequestSeq, setCenterRequestSeq] = useState(0);
  const [focusBusRequestSeq, setFocusBusRequestSeq] = useState(0);
  const [fitFleetRequestSeq, setFitFleetRequestSeq] = useState(0);

  const lastShareAtRef = useRef<number>(0);
  const isEmbeddedFrame = useMemo(() => {
    try {
      return typeof window !== 'undefined' && window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  const applyGpsPosition = useCallback((pos: GeolocationPosition) => {
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;
    const speedKmh =
      typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0
        ? pos.coords.speed * 3.6
        : null;
    const heading =
      typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
        ? pos.coords.heading
        : null;

    const nextFix: PhoneGpsFix = {
      lat,
      lng,
      accuracyMeters: pos.coords.accuracy || 15,
      speedKmh,
      heading,
      updatedAt: new Date(pos.timestamp || Date.now()).toISOString(),
      source: 'gps',
    };

    setPhoneFix(nextFix);
    setPhoneStatus('live');
    setPhoneError(null);
    setIsPolicyBlocked(false);
    setTapToPlaceMode(false);
    setPhoneTrail((prev) => {
      const last = prev[prev.length - 1];
      const nextPt = { lat, lng };
      if (!last || haversineMeters(last, nextPt) >= 4) {
        return [...prev.slice(-59), nextPt];
      }
      return prev;
    });
  }, []);

  const applyGpsError = useCallback((err: GeolocationPositionError) => {
    const msg = (err.message || '').toLowerCase();
    const policyBlocked =
      msg.includes('permissions policy') || msg.includes('feature policy') || msg.includes('origin does not have permission');
    if (policyBlocked) {
      setIsPolicyBlocked(true);
    }

    if (err.code === err.PERMISSION_DENIED) {
      setPhoneStatus('denied');
      setPhoneError(
        policyBlocked
          ? 'Browser GPS is blocked inside the embedded preview frame. Open the app directly in a browser tab or tap the map to pin your CIT Chennai location.'
          : 'Location permission denied in browser settings. Enable Location for this site and tap Retry GPS, or tap the map to set a manual pin.'
      );
    } else if (err.code === err.TIMEOUT) {
      setPhoneStatus('unavailable');
      setPhoneError('GPS fix timed out. Move near a window or tap Retry GPS / Pin CIT Chennai.');
    } else {
      setPhoneStatus('unavailable');
      setPhoneError(err.message || 'Unable to read device GPS signal.');
    }
  }, []);

  const requestPhoneGpsFromGesture = useCallback(() => {
    setTrackingEnabled(true);
    setWatchGeneration((g) => g + 1);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setPhoneStatus('unsupported');
      setPhoneError('Geolocation is not supported by this browser.');
      return;
    }
    setPhoneStatus('locating');
    setPhoneError(null);
    navigator.geolocation.getCurrentPosition(
      applyGpsPosition,
      applyGpsError,
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 12000,
      }
    );
  }, [applyGpsPosition, applyGpsError]);

  const handlePlaceManualPin = useCallback((point: LatLngPoint) => {
    const nextFix: PhoneGpsFix = {
      lat: point.lat,
      lng: point.lng,
      accuracyMeters: 15,
      speedKmh: 0,
      heading: null,
      updatedAt: new Date().toISOString(),
      source: 'manual',
    };
    setPhoneFix(nextFix);
    setPhoneStatus('manual');
    setPhoneError(null);
    lastShareAtRef.current = 0;
    setPhoneTrail((prev) => {
      const last = prev[prev.length - 1];
      if (!last || haversineMeters(last, point) >= 4) {
        return [...prev.slice(-59), point];
      }
      return prev;
    });
  }, []);

  useEffect(() => {
    if (selectedBusId) {
      setBroadcastBusId(selectedBusId);
    } else if (!buses.some((b) => b.id === broadcastBusId) && buses[0]?.id) {
      setBroadcastBusId(buses[0].id);
    }
  }, [selectedBusId, buses, broadcastBusId]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const obs = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (mapsApiKey) {
      setKeyLoading(false);
      return;
    }
    if (!authToken) {
      setKeyLoading(false);
      return;
    }
    let cancelled = false;
    setKeyLoading(true);
    apiClient
      .getMapsConfig(authToken)
      .then((res) => {
        if (!cancelled && res.apiKey) {
          setMapsApiKey(res.apiKey);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setKeyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mapsApiKey, authToken]);

  useEffect(() => {
    if (!trackingEnabled) {
      setPhoneStatus((prev) => (prev === 'manual' ? 'manual' : 'paused'));
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setPhoneStatus('unsupported');
      setPhoneError('Geolocation is not supported by this browser.');
      return;
    }

    setPhoneStatus((prev) => (prev === 'live' || prev === 'manual' ? prev : 'locating'));

    const watchId = navigator.geolocation.watchPosition(
      applyGpsPosition,
      applyGpsError,
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 15000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [trackingEnabled, watchGeneration, applyGpsPosition, applyGpsError]);

  const canBroadcastBusTracker = userRole === 'admin' || userRole === 'driver';
  const targetBroadcastBusId = canBroadcastBusTracker ? broadcastBusId : undefined;

  useEffect(() => {
    if (!authToken || !shareToFleet || !phoneFix) return;
    const now = Date.now();
    if (now - lastShareAtRef.current < 2000) return;
    lastShareAtRef.current = now;

    apiClient
      .updateMobileLocation(authToken, {
        latitude: phoneFix.lat,
        longitude: phoneFix.lng,
        accuracyMeters: phoneFix.accuracyMeters,
        speedKmh: phoneFix.speedKmh ?? undefined,
        heading: phoneFix.heading ?? undefined,
        busId: targetBroadcastBusId,
      })
      .catch(() => {});
  }, [authToken, shareToFleet, phoneFix, targetBroadcastBusId]);

  const handleToggleShareToFleet = useCallback(() => {
    setShareToFleet((prev) => {
      const next = !prev;
      if (next) {
        lastShareAtRef.current = 0;
        if (!phoneFix) {
          requestPhoneGpsFromGesture();
        }
      } else if (authToken) {
        apiClient.stopMobileLocation(authToken).catch(() => {});
      }
      return next;
    });
  }, [authToken, phoneFix, requestPhoneGpsFromGesture]);

  const handleBroadcastBusChange = useCallback((nextBusId: string) => {
    setBroadcastBusId(nextBusId);
    lastShareAtRef.current = 0;
  }, []);

  const activeFilterBusId = selectedBusId || focusedBusId;

  const visibleBuses = useMemo(
    () => (activeFilterBusId === 'all' ? buses : buses.filter((b) => b.id === activeFilterBusId)),
    [buses, activeFilterBusId]
  );

  const visibleBusIds = useMemo(() => visibleBuses.map((b) => b.id), [visibleBuses]);

  const busMobileTrackers = useMemo(
    () =>
      mobileLocations.filter(
        (m) => Boolean(m.busId) && visibleBusIds.includes(m.busId!) && (m.role === 'driver' || m.role === 'admin')
      ),
    [mobileLocations, visibleBusIds]
  );

  const unassignedMobileDevices = useMemo(
    () =>
      mobileLocations.filter(
        (m) => m.userId !== currentUserId && (!m.busId || !visibleBusIds.includes(m.busId))
      ),
    [mobileLocations, currentUserId, visibleBusIds]
  );

  const primaryBusPoint = useMemo<LatLngPoint | null>(() => {
    for (const bus of visibleBuses) {
      const gps = gpsLocations.find((g) => g.busId === bus.id);
      if (
        computeGpsState(gps, gpsTimeoutSeconds) === 'GPS ACTIVE' &&
        typeof gps?.latitude === 'number' &&
        typeof gps?.longitude === 'number'
      ) {
        return { lat: gps.latitude, lng: gps.longitude };
      }
      const mobileTracker = busMobileTrackers.find((m) => m.busId === bus.id);
      if (mobileTracker) {
        return { lat: mobileTracker.latitude, lng: mobileTracker.longitude };
      }
    }
    return null;
  }, [visibleBuses, gpsLocations, gpsTimeoutSeconds, busMobileTrackers]);

  const fleetPoints = useMemo(() => {
    const pts: LatLngPoint[] = [];
    for (const r of routes) {
      for (const s of r.stops) {
        if (typeof s.lat === 'number' && typeof s.lng === 'number') {
          pts.push({ lat: s.lat, lng: s.lng });
        }
      }
    }
    for (const b of visibleBuses) {
      const g = gpsLocations.find((loc) => loc.busId === b.id);
      if (
        computeGpsState(g, gpsTimeoutSeconds) === 'GPS ACTIVE' &&
        typeof g?.latitude === 'number' &&
        typeof g?.longitude === 'number'
      ) {
        pts.push({ lat: g.latitude, lng: g.longitude });
      }
    }
    for (const t of busMobileTrackers) {
      pts.push({ lat: t.latitude, lng: t.longitude });
    }
    if (phoneFix) {
      pts.push({ lat: phoneFix.lat, lng: phoneFix.lng });
    }
    return pts;
  }, [routes, visibleBuses, gpsLocations, gpsTimeoutSeconds, busMobileTrackers, phoneFix]);

  const broadcastBusLabel = buses.find((b) => b.id === broadcastBusId)?.busNumber || 'BUS-101';
  const focusBusLabel = visibleBuses[0]?.busNumber || 'Bus';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold font-display">
            Live Tracking Map &amp; Mobile Phone GPS
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Shows your mobile phone’s live GPS coordinates alongside route stops, shared bus phone trackers, and NEO-6M telemetry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!selectedBusId && (
            <select
              aria-label="Filter map by bus"
              value={focusedBusId}
              onChange={(e) => setFocusedBusId(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="all">All Buses ({buses.length})</option>
              {buses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.busNumber}
                </option>
              ))}
            </select>
          )}

          {primaryBusPoint && (
            <button
              type="button"
              onClick={() => {
                setAutoFollowPhone(false);
                setFocusBusRequestSeq((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer whitespace-nowrap"
            >
              <BusIcon className="w-3.5 h-3.5" />
              Focus {focusBusLabel}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!phoneFix) {
                requestPhoneGpsFromGesture();
              }
              setAutoFollowPhone(true);
              setCenterRequestSeq((n) => n + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer whitespace-nowrap"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            Center on My Phone
          </button>

          <button
            type="button"
            onClick={() => setAutoFollowPhone((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap ${
              autoFollowPhone
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            {autoFollowPhone ? 'Following Phone' : 'Follow Phone'}
          </button>

          <button
            type="button"
            onClick={() => setTapToPlaceMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg cursor-pointer whitespace-nowrap ${
              tapToPlaceMode
                ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <MousePointerClick className="w-3.5 h-3.5" />
            {tapToPlaceMode ? 'Tap Map Active' : 'Tap Map to Pin'}
          </button>

          <button
            type="button"
            onClick={() => {
              setAutoFollowPhone(false);
              setFitFleetRequestSeq((n) => n + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            Fit All
          </button>

          {authToken && canBroadcastBusTracker && (
            <div className="inline-flex items-center gap-1.5">
              {userRole === 'admin' && buses.length > 0 && (
                <select
                  aria-label="Select bus for phone GPS broadcast"
                  value={broadcastBusId}
                  onChange={(e) => handleBroadcastBusChange(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {buses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.busNumber}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={handleToggleShareToFleet}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded-lg cursor-pointer whitespace-nowrap ${
                  shareToFleet
                    ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/70'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                {shareToFleet
                  ? `Broadcasting ${broadcastBusLabel} Live`
                  : `Broadcast Phone for ${broadcastBusLabel}`}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Explicit-height Google Map Container */}
      <div
        className={`relative h-[400px] sm:h-[460px] w-full bg-slate-100 dark:bg-slate-950 overflow-hidden ${
          tapToPlaceMode ? 'cursor-crosshair' : ''
        }`}
        data-testid="interactive-gps-map"
      >
        {tapToPlaceMode && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-10 rounded-full bg-indigo-600/95 text-white px-3.5 py-1 text-xs font-semibold shadow-md">
            Tap anywhere on the map to set your phone pin{shareToFleet && canBroadcastBusTracker ? ` for ${broadcastBusLabel}` : ''}
          </div>
        )}

        {keyLoading ? (
          <div className="h-full w-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
            Initializing Google Maps Platform...
          </div>
        ) : !mapsApiKey ? (
          <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center">
            <MapPin className="w-7 h-7 text-amber-600 mb-2" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              Google Maps API key not detected
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md">
              Restart the server or set VITE_GOOGLE_MAPS_API_KEY to load the interactive Google Map. Live mobile GPS coordinates continue updating below.
            </p>
          </div>
        ) : (
          <APIProvider apiKey={mapsApiKey} libraries={['maps', 'marker', 'core']} language="en" region="IN">
            <InnerGoogleMap
              buses={buses}
              routes={routes}
              visibleBuses={visibleBuses}
              gpsLocations={gpsLocations}
              gpsTimeoutSeconds={gpsTimeoutSeconds}
              phoneFix={phoneFix}
              phoneTrail={phoneTrail}
              busMobileTrackers={busMobileTrackers}
              unassignedMobileDevices={unassignedMobileDevices}
              currentUserId={currentUserId}
              primaryBusPoint={primaryBusPoint}
              autoFollowPhone={autoFollowPhone}
              onUserPanMap={() => setAutoFollowPhone(false)}
              tapToPlaceMode={tapToPlaceMode}
              onMapTapPlacePin={handlePlaceManualPin}
              centerRequestSeq={centerRequestSeq}
              focusBusRequestSeq={focusBusRequestSeq}
              fitFleetRequestSeq={fitFleetRequestSeq}
              fleetPoints={fleetPoints}
              isDark={isDark}
            />
          </APIProvider>
        )}

        {/* Map Legend Overlay */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-3 rounded-lg bg-white/95 dark:bg-slate-900/95 backdrop-blur px-3 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-sm">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600 ring-2 ring-blue-300" />
            My Mobile Phone
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
            Bus Live GPS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-blue-600 bg-white" />
            CIT Chennai Route Stop
          </span>
        </div>
      </div>

      {/* Live Mobile Phone + Per-Bus Telemetry Readout Strip */}
      <div className="divide-y divide-slate-200 dark:divide-slate-800">
        {(phoneStatus === 'denied' || phoneStatus === 'unavailable' || phoneStatus === 'unsupported') && (
          <div className="px-5 py-3 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/60 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-2.5 max-w-2xl">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {isPolicyBlocked || isEmbeddedFrame
                    ? 'Preview frame blocks phone GPS even when Location is ON'
                    : 'Browser blocked Location permission'}
                </p>
                <p className="text-amber-800 dark:text-amber-300">
                  {isPolicyBlocked || isEmbeddedFrame
                    ? 'Embedded iframes often block hardware GPS. Open the app directly in Chrome/Safari to allow real GPS, or tap Pin CIT Chennai / Tap Map to Pin right here.'
                    : 'Allow Location in your browser site settings (tap the lock icon in the address bar -> Location -> Allow), then tap Retry GPS — or use Pin CIT Chennai / Tap Map to Pin.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={typeof window !== 'undefined' ? window.location.href : '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold bg-amber-600 hover:bg-amber-700 text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Direct Tab for Phone GPS
              </a>
              <button
                type="button"
                onClick={() => {
                  handlePlaceManualPin(CIT_CHENNAI_CENTER);
                  setTapToPlaceMode(true);
                  setAutoFollowPhone(true);
                  setCenterRequestSeq((n) => n + 1);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold border border-indigo-500 bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                Pin CIT Chennai
              </button>
            </div>
          </div>
        )}

        <div className="px-5 py-3.5 bg-blue-50/50 dark:bg-blue-950/20 flex flex-wrap items-center justify-between gap-4 text-sm">
          <div className="flex items-center gap-3">
            <Smartphone
              className={`w-4 h-4 ${
                phoneStatus === 'live'
                  ? 'text-blue-600 dark:text-blue-400'
                  : phoneStatus === 'manual'
                  ? 'text-indigo-600 dark:text-indigo-400'
                  : phoneStatus === 'locating'
                  ? 'text-sky-600 animate-pulse'
                  : 'text-amber-600'
              }`}
            />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                My Mobile Phone{' '}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  · {phoneFix?.source === 'manual' ? 'Manual Map Pin' : 'Live Browser Geolocation'}
                  {shareToFleet && canBroadcastBusTracker ? ` · Broadcasting as ${broadcastBusLabel}` : ''}
                </span>
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {phoneFix
                  ? `Lat ${phoneFix.lat.toFixed(6)}, Lng ${phoneFix.lng.toFixed(6)}${
                      phoneFix.source === 'manual'
                        ? ' · Manual pin (CIT Chennai area)'
                        : ` · ±${Math.round(phoneFix.accuracyMeters)} m${
                            phoneFix.speedKmh !== null ? ` · ${phoneFix.speedKmh.toFixed(1)} km/h` : ''
                          }`
                    }`
                  : phoneError
                  ? phoneError
                  : phoneStatus === 'paused'
                  ? 'Phone GPS tracking paused.'
                  : 'Requesting live mobile GPS location...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                phoneStatus === 'live'
                  ? 'text-blue-700 dark:text-blue-400'
                  : phoneStatus === 'manual'
                  ? 'text-indigo-700 dark:text-indigo-400'
                  : phoneStatus === 'locating'
                  ? 'text-sky-700 dark:text-sky-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {phoneStatus === 'live'
                ? 'PHONE GPS LIVE'
                : phoneStatus === 'manual'
                ? 'MANUAL MAP PIN'
                : phoneStatus === 'locating'
                ? 'LOCATING...'
                : phoneStatus === 'paused'
                ? 'PAUSED'
                : phoneStatus === 'denied'
                ? 'PERMISSION DENIED'
                : 'GPS UNAVAILABLE'}
            </span>

            <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Updated: {phoneFix ? new Date(phoneFix.updatedAt).toLocaleTimeString() : 'Waiting'}
            </span>

            <button
              type="button"
              onClick={() => {
                if (phoneStatus === 'denied' || phoneStatus === 'unavailable' || phoneStatus === 'manual') {
                  requestPhoneGpsFromGesture();
                } else {
                  setTrackingEnabled((v) => !v);
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              {phoneStatus === 'denied' || phoneStatus === 'unavailable'
                ? 'Retry GPS'
                : phoneStatus === 'manual'
                ? 'Try Live GPS'
                : trackingEnabled
                ? 'Pause GPS'
                : 'Resume GPS'}
            </button>
          </div>
        </div>

        {/* Physical NEO-6M + Live Mobile Bus Tracker Rows */}
        {visibleBuses.length === 0 ? (
          <div className="p-5 text-sm text-slate-500 dark:text-slate-400">
            No buses match the selected filter.
          </div>
        ) : (
          visibleBuses.map((bus) => {
            const route = routes.find((r) => r.id === bus.routeId);
            const gps = gpsLocations.find((g) => g.busId === bus.id);
            const gpsState = computeGpsState(gps, gpsTimeoutSeconds);
            const isActive = gpsState === 'GPS ACTIVE';
            const mobileTracker = busMobileTrackers.find((m) => m.busId === bus.id);

            return (
              <div key={bus.id} className="px-5 py-3.5 space-y-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <Navigation
                      className={`w-4 h-4 ${
                        isActive || mobileTracker ? 'text-emerald-600' : 'text-amber-600'
                      }`}
                    />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {bus.busNumber}{' '}
                        <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                          · {route ? `${route.code} (${route.name})` : 'Unassigned route'}
                        </span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {isActive && gps?.latitude !== undefined && gps?.longitude !== undefined
                          ? `NEO-6M: Lat ${gps.latitude.toFixed(5)}, Lng ${gps.longitude.toFixed(5)} · ${(
                              gps.speedKmh ?? 0
                            ).toFixed(1)} km/h · ${gps.satellites ?? 0} sats`
                          : 'NEO-6M GPS UNAVAILABLE — Waiting for hardware GPS module fix'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs">
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        isActive
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {isActive ? <Radio className="w-3.5 h-3.5" /> : <MapPin className="w-3.5 h-3.5" />}
                      {gpsState}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Updated: {gps?.updatedAt ? new Date(gps.updatedAt).toLocaleTimeString() : 'Never'}
                    </span>
                  </div>
                </div>

                {mobileTracker && (
                  <div className="pl-7 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-700 dark:text-emerald-400">
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <Smartphone className="w-3.5 h-3.5" />
                      Mobile Bus Tracker LIVE ({mobileTracker.displayName}): Lat{' '}
                      {mobileTracker.latitude.toFixed(6)}, Lng {mobileTracker.longitude.toFixed(6)}
                      {mobileTracker.accuracyMeters ? ` · ±${Math.round(mobileTracker.accuracyMeters)} m` : ''}
                      {typeof mobileTracker.speedKmh === 'number'
                        ? ` · ${mobileTracker.speedKmh.toFixed(1)} km/h`
                        : ''}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Updated: {new Date(mobileTracker.updatedAt).toLocaleTimeString()}
                    </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
