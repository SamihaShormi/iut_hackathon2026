function getApiBaseUrl() {
  if (window.location.protocol === 'file:') {
    return 'http://127.0.0.1:4000';
  }

  const origin = window.location.origin || 'http://127.0.0.1:4000';
  return origin.replace(/:\d+$/, ':4000');
}

function normalizeRoom(room) {
  const normalizedRoom = String(room || '').trim().toLowerCase().replace(/\s+/g, '');
  const roomMap = {
    drawing: 'Drawing Room',
    drawingroom: 'Drawing Room',
    work1: 'Work Room 1',
    workroom1: 'Work Room 1',
    work2: 'Work Room 2',
    workroom2: 'Work Room 2'
  };

  return roomMap[normalizedRoom] || room || 'Unknown Room';
}

function normalizeTimestamp(value) {
  if (!value) {
    return new Date();
  }

  if (typeof value === 'number') {
    return new Date(value > 9999999999 ? value : value * 1000);
  }

  const numericValue = Number(value);
  if (Number.isFinite(numericValue)) {
    return new Date(numericValue > 9999999999 ? numericValue : numericValue * 1000);
  }

  const parsedDate = new Date(value);
  return Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
}

function normalizeStatus(status) {
  if (typeof status === 'string') {
    return status.toLowerCase() === 'on' || status.toLowerCase() === 'true';
  }

  return Boolean(status);
}

function normalizeDevice(device) {
  const roomName = normalizeRoom(device.room);
  const isFan = String(device.type).toLowerCase() === 'fan';
  const changedAt = normalizeTimestamp(device.changedAt || device.lastChanged || device.timestamp);

  return {
    id: device.id,
    name: `${roomName} - ${isFan ? 'Fan' : 'Light'} ${String(device.id).split('-').pop()}`,
    room: roomName,
    type: isFan ? 'Fan' : 'Light',
    status: normalizeStatus(device.status),
    wattOn: Number(device.powerRating || (isFan ? 60 : 15)),
    changedAt
  };
}

function normalizeAlerts(alerts = {}) {
  const alertList = Array.isArray(alerts) ? alerts : Object.values(alerts);

  return alertList.map((alert) => {
    const since = normalizeTimestamp(alert.since || alert.createdAt || alert.updatedAt);
    const severity = alert.severity || (alert.type === 'AFTER_HOURS' || alert.type === 'ROOM_POWER' ? 'MEDIUM' : 'HIGH');

    return {
      id: alert.id,
      room: alert.room === 'All Rooms' ? alert.room : normalizeRoom(alert.room),
      message: alert.message || (severity === 'HIGH' ? 'High power usage has been detected.' : 'Medium power usage has been detected.'),
      condition: alert.condition || alert.type || 'ACTIVE',
      severity,
      since,
      durationMs: alert.durationMs || Date.now() - since.getTime()
    };
  });
}

export function createDashboardAdapter({ onStateChange, onAlertsChange }) {
  let socket = null;

  async function refreshFromApi() {
    const baseUrl = getApiBaseUrl();
    const [stateResponse, powerResponse] = await Promise.all([
      fetch(`${baseUrl}/api/state`),
      fetch(`${baseUrl}/api/power`)
    ]);

    if (!stateResponse.ok || !powerResponse.ok) {
      throw new Error('Failed to load live dashboard data.');
    }

    const state = await stateResponse.json();
    const power = await powerResponse.json();
    const devices = Object.values(state.devices || {}).map(normalizeDevice);
    const alerts = normalizeAlerts(state.activeAlerts || {});

    onStateChange({ devices, power });
    onAlertsChange(alerts);
  }

  function connectSocket() {
    if (typeof window.io === 'undefined') {
      console.warn('Socket.IO client is unavailable; live socket updates are disabled.');
      return;
    }

    const baseUrl = getApiBaseUrl();
    socket = window.io(baseUrl, { transports: ['websocket'] });

    socket.on('connect', () => {
      console.log('Socket connected');
    });

    socket.on('device:update', (payload) => {
      const devices = Object.values(payload.devices || {}).map(normalizeDevice);
      const alerts = normalizeAlerts(payload.activeAlerts || {});
      onStateChange({ devices, power: payload.power || null });
      onAlertsChange(alerts);
    });

    socket.on('power:update', (power) => {
      onStateChange({ power });
    });

    socket.on('alert:new', (alerts) => {
      onAlertsChange(normalizeAlerts(alerts || {}));
    });
  }

  return { connectSocket, refreshFromApi };
}
