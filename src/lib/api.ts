import type {
  AppNotification,
  AppStateSnapshot,
  AuthSession,
  Bus,
  BusTrip,
  Driver,
  HardwareDevice,
  Route,
  SimulatedScanRecord,
  Student,
  SystemSetting,
} from '../types';

let unauthorizedHandler: ((message: string) => void) | null = null;

export function setUnauthorizedHandler(handler: ((message: string) => void) | null) {
  unauthorizedHandler = handler;
}

async function apiRequest<T>(path: string, token?: string, options?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const resp = await fetch(path, { ...options, headers });
  const text = await resp.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = { error: text };
  }
  if (!resp.ok) {
    const errMsg =
      (parsed && typeof parsed === 'object' && 'error' in parsed && typeof (parsed as { error: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : null) || `Request failed (${resp.status})`;
    if (resp.status === 401 && token && unauthorizedHandler) {
      unauthorizedHandler(errMsg);
    }
    throw new Error(errMsg);
  }
  return parsed as T;
}

export const apiClient = {
  loginWithCredentials(username: string, password: string) {
    return apiRequest<AuthSession>('/api/auth/login', undefined, {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },

  loginAdminPortal(password: string) {
    return apiRequest<AuthSession>('/api/auth/admin-login', undefined, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  exchangeFirebaseToken(idToken: string) {
    return apiRequest<AuthSession>('/api/auth/firebase-session', undefined, {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });
  },

  getState(token: string) {
    return apiRequest<AppStateSnapshot>('/api/state', token);
  },

  createStudent(token: string, payload: Record<string, unknown>) {
    return apiRequest<Student>('/api/students', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateStudent(token: string, id: string, payload: Record<string, unknown>) {
    return apiRequest<Student>(`/api/students/${encodeURIComponent(id)}`, token, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteStudent(token: string, id: string) {
    return apiRequest<{ ok: boolean }>(`/api/students/${encodeURIComponent(id)}`, token, {
      method: 'DELETE',
    });
  },

  createBus(token: string, payload: Record<string, unknown>) {
    return apiRequest<Bus>('/api/buses', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createDriver(token: string, payload: Record<string, unknown>) {
    return apiRequest<Driver>('/api/drivers', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createRoute(token: string, payload: Record<string, unknown>) {
    return apiRequest<Route>('/api/routes', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  registerDevice(token: string, payload: { id: string; label: string; busId: string }) {
    return apiRequest<{ device: HardwareDevice; oneTimeDeviceSecret: string }>('/api/devices', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  setRegistrationMode(token: string, deviceId: string, enabled: boolean) {
    return apiRequest<HardwareDevice>(`/api/devices/${encodeURIComponent(deviceId)}/registration-mode`, token, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    });
  },

  createTrip(token: string, payload: Record<string, unknown>) {
    return apiRequest<BusTrip>('/api/trips', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  startTrip(token: string, tripId: string) {
    return apiRequest<BusTrip>(`/api/trips/${encodeURIComponent(tripId)}/start`, token, { method: 'POST' });
  },

  completeTrip(token: string, tripId: string) {
    return apiRequest<BusTrip>(`/api/trips/${encodeURIComponent(tripId)}/complete`, token, { method: 'POST' });
  },

  checkTripDeadline(token: string, tripId: string) {
    return apiRequest<{ alerts: AppNotification[] }>(`/api/trips/${encodeURIComponent(tripId)}/check-deadline`, token, {
      method: 'POST',
    });
  },

  sendNotification(token: string, payload: Record<string, unknown>) {
    return apiRequest<AppNotification>('/api/notifications', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  dismissNotification(token: string, id: string) {
    return apiRequest<AppNotification>(`/api/notifications/${encodeURIComponent(id)}/dismiss`, token, {
      method: 'POST',
    });
  },

  undismissNotification(token: string, id: string) {
    return apiRequest<AppNotification>(`/api/notifications/${encodeURIComponent(id)}/undismiss`, token, {
      method: 'POST',
    });
  },

  resolveNotification(token: string, id: string, resolutionNote: string) {
    return apiRequest<AppNotification>(`/api/notifications/${encodeURIComponent(id)}/resolve`, token, {
      method: 'POST',
      body: JSON.stringify({ resolutionNote }),
    });
  },

  markNotificationRead(token: string, id: string) {
    return apiRequest<AppNotification>(`/api/notifications/${encodeURIComponent(id)}/read`, token, {
      method: 'POST',
    });
  },

  updateSettings(token: string, settings: Partial<SystemSetting>) {
    return apiRequest<SystemSetting>('/api/settings', token, {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
  },

  importFirestoreState(token: string, payload: Record<string, unknown>) {
    return apiRequest<{ ok: boolean; changed: boolean }>('/api/sync/firestore-import', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  triggerSimulatedScan(
    token: string,
    payload: { outcome: 'VERIFIED' | 'NOT VERIFIED'; studentId?: string; deviceId?: string }
  ) {
    return apiRequest<SimulatedScanRecord>('/api/scanner-simulation/scan', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  confirmSimulatedBoarding(token: string, scanId: string) {
    return apiRequest<{ scan: SimulatedScanRecord; boardingRecordId: string }>(
      `/api/scanner-simulation/${encodeURIComponent(scanId)}/confirm-boarding`,
      token,
      { method: 'POST' }
    );
  },

  clearSimulatedScans(token: string) {
    return apiRequest<{ ok: boolean }>('/api/scanner-simulation/clear', token, {
      method: 'DELETE',
    });
  },

  getMapsConfig(token: string) {
    return apiRequest<{ apiKey: string }>('/api/maps/config', token);
  },

  updateMobileLocation(
    token: string,
    payload: {
      latitude: number;
      longitude: number;
      accuracyMeters?: number;
      speedKmh?: number;
      heading?: number;
      busId?: string;
    }
  ) {
    return apiRequest<{ ok: boolean }>('/api/mobile-location', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  stopMobileLocation(token: string) {
    return apiRequest<{ ok: boolean }>('/api/mobile-location', token, {
      method: 'DELETE',
    });
  },
};
