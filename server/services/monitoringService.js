import { EventEmitter } from 'node:events';
import { createDeviceStore } from '../store/deviceStore.js';

const ROOMS = [
  { id: 'drawing', name: 'Drawing Room' },
  { id: 'work1', name: 'Work Room 1' },
  { id: 'work2', name: 'Work Room 2' }
];

const OFFICE_OPEN_HOUR = 9;
const OFFICE_CLOSE_HOUR = 17;
const LONG_RUNNING_SECONDS = 2 * 60 * 60;
const MEDIUM_ROOM_POWER_THRESHOLD = 120;

const DEVICE_TEMPLATES = [
  { room: 'drawing', type: 'fan', powerRating: 60, suffix: 'fan-1' },
  { room: 'drawing', type: 'fan', powerRating: 60, suffix: 'fan-2' },
  { room: 'drawing', type: 'light', powerRating: 15, suffix: 'light-1' },
  { room: 'drawing', type: 'light', powerRating: 15, suffix: 'light-2' },
  { room: 'drawing', type: 'light', powerRating: 15, suffix: 'light-3' },
  { room: 'work1', type: 'fan', powerRating: 60, suffix: 'fan-1' },
  { room: 'work1', type: 'fan', powerRating: 60, suffix: 'fan-2' },
  { room: 'work1', type: 'light', powerRating: 15, suffix: 'light-1' },
  { room: 'work1', type: 'light', powerRating: 15, suffix: 'light-2' },
  { room: 'work1', type: 'light', powerRating: 15, suffix: 'light-3' },
  { room: 'work2', type: 'fan', powerRating: 60, suffix: 'fan-1' },
  { room: 'work2', type: 'fan', powerRating: 60, suffix: 'fan-2' },
  { room: 'work2', type: 'light', powerRating: 15, suffix: 'light-1' },
  { room: 'work2', type: 'light', powerRating: 15, suffix: 'light-2' },
  { room: 'work2', type: 'light', powerRating: 15, suffix: 'light-3' }
];

function buildInitialState() {
  const devices = {};
  DEVICE_TEMPLATES.forEach((template) => {
    const roomId = template.room;
    const deviceId = `${roomId}-${template.type}-${template.suffix.split('-').pop()}`;
    devices[deviceId] = {
      id: deviceId,
      room: getRoomName(roomId),
      type: template.type.charAt(0).toUpperCase() + template.type.slice(1),
      status: false,
      powerRating: template.powerRating,
      lastChanged: Math.floor(Date.now() / 1000)
    };
  });

  return { devices, activeAlerts: {} };
}

function getRoomName(roomId) {
  const normalizedRoom = String(roomId || '').trim().toLowerCase().replace(/\s+/g, '');
  const aliases = {
    drawing: 'drawing',
    drawingroom: 'drawing',
    work1: 'work1',
    workroom1: 'work1',
    work2: 'work2',
    workroom2: 'work2'
  };
  const canonicalRoomId = aliases[normalizedRoom] || roomId;
  return ROOMS.find((room) => room.id === canonicalRoomId)?.name || roomId;
}

function normalizeDeviceType(type) {
  return String(type || '').toLowerCase() === 'fan' ? 'Fan' : 'Light';
}

function normalizeStatus(status) {
  if (typeof status === 'string') {
    return status.toLowerCase() === 'on' || status.toLowerCase() === 'true';
  }

  return Boolean(status);
}

function normalizeTimestamp(timestamp) {
  if (!timestamp) {
    return Math.floor(Date.now() / 1000);
  }

  if (timestamp instanceof Date) {
    return Math.floor(timestamp.getTime() / 1000);
  }

  if (typeof timestamp === 'number') {
    return timestamp > 9999999999 ? Math.floor(timestamp / 1000) : timestamp;
  }

  const numericTimestamp = Number(timestamp);
  if (Number.isFinite(numericTimestamp)) {
    return numericTimestamp > 9999999999 ? Math.floor(numericTimestamp / 1000) : numericTimestamp;
  }

  const parsedDate = Date.parse(timestamp);
  return Number.isNaN(parsedDate) ? Math.floor(Date.now() / 1000) : Math.floor(parsedDate / 1000);
}

function timestampToIso(timestamp) {
  return new Date(normalizeTimestamp(timestamp) * 1000).toISOString();
}

function getDeviceLabel(device) {
  const type = normalizeDeviceType(device.type);
  const index = String(device.id || '').split('-').pop();
  return `${type} ${index}`;
}

function getPowerForDevice(device) {
  return device.status ? device.powerRating : 0;
}

export function createMonitoringService({ notifier } = {}) {
  const store = createDeviceStore(buildInitialState());
  const emitter = new EventEmitter();
  const notifiedAlertIds = new Set();

  function emitChange() {
    emitter.emit('state:changed', store.getSnapshot());
  }

  function getSnapshot() {
    return store.getSnapshot();
  }

  function getPowerSummary() {
    const snapshot = store.getSnapshot();
    const byRoom = {};
    let total = 0;

    Object.values(snapshot.devices).forEach((device) => {
      const power = getPowerForDevice(device);
      total += power;
      byRoom[device.room] = (byRoom[device.room] || 0) + power;
    });

    return {
      total,
      byRoom: Object.fromEntries(Object.entries(byRoom).map(([room, power]) => [room, power]))
    };
  }

  function upsertDevice(devicePayload) {
    const deviceType = normalizeDeviceType(devicePayload.type);
    const updatedDevice = store.upsertDevice({
      id: devicePayload.deviceId || devicePayload.id,
      room: getRoomName(devicePayload.room),
      type: deviceType,
      status: normalizeStatus(devicePayload.status),
      powerRating: Number(devicePayload.powerRating || (deviceType === 'Fan' ? 60 : 15)),
      lastChanged: normalizeTimestamp(devicePayload.timestamp || devicePayload.lastChanged)
    });

    emitChange();
    return updatedDevice;
  }

  function syncDevices(devices) {
    const entries = Object.entries(devices || {}).reduce((acc, [deviceId, payload]) => {
      const deviceType = normalizeDeviceType(payload.type);
      acc[deviceId] = {
        id: deviceId,
        room: getRoomName(payload.room),
        type: deviceType,
        status: normalizeStatus(payload.status),
        powerRating: Number(payload.powerRating || (deviceType === 'Fan' ? 60 : 15)),
        lastChanged: normalizeTimestamp(payload.lastChanged || payload.timestamp)
      };
      return acc;
    }, {});

    store.replaceDevices(entries);
    emitChange();
    return store.getSnapshot();
  }

  function resolveAlert(alertId) {
    const alert = store.removeAlert(alertId);
    if (alert) {
      notifiedAlertIds.delete(alertId);
      emitChange();
    }
    return alert;
  }

  function evaluateAlerts() {
    const snapshot = store.getSnapshot();
    const now = new Date();
    const hour = now.getHours();
    const isAfterHours = hour < OFFICE_OPEN_HOUR || hour >= OFFICE_CLOSE_HOUR;
    const activeDevices = Object.values(snapshot.devices).filter((device) => device.status);
    const currentAlerts = snapshot.activeAlerts || {};
    const nextAlerts = {};

    function addAlert(alert) {
      const existingAlert = currentAlerts[alert.id] || {};
      nextAlerts[alert.id] = {
        ...existingAlert,
        ...alert,
        createdAt: existingAlert.createdAt || alert.createdAt || new Date().toISOString(),
        resolved: false
      };
    }

    if (isAfterHours && activeDevices.length > 0) {
      const earliestActiveTime = Math.min(...activeDevices.map((device) => normalizeTimestamp(device.lastChanged)));
      addAlert({
        id: 'after-hours',
        type: 'AFTER_HOURS',
        severity: 'MEDIUM',
        room: 'All Rooms',
        message: 'Medium power usage has been detected.',
        condition: 'Devices active outside office hours',
        createdAt: timestampToIso(earliestActiveTime)
      });
    }

    activeDevices.forEach((device) => {
      const durationSeconds = Math.floor((Date.now() / 1000) - normalizeTimestamp(device.lastChanged));
      if (durationSeconds >= LONG_RUNNING_SECONDS) {
        addAlert({
          id: `long-running-${device.id}`,
          type: 'LONG_RUNNING',
          severity: 'HIGH',
          room: getRoomName(device.room),
          message: 'High power usage has been detected.',
          condition: `${getDeviceLabel(device)} active over 2 hours`,
          createdAt: timestampToIso(device.lastChanged)
        });
      }
    });

    const roomMap = Object.values(snapshot.devices).reduce((acc, device) => {
      const roomName = getRoomName(device.room);
      if (!acc[roomName]) {
        acc[roomName] = [];
      }
      acc[roomName].push({ ...device, room: roomName });
      return acc;
    }, {});

    Object.entries(roomMap).forEach(([roomName, devices]) => {
      const activeInRoom = devices.filter((device) => device.status);
      const roomPower = activeInRoom.reduce((sum, device) => sum + getPowerForDevice(device), 0);

      if (activeInRoom.length > 0 && roomPower >= MEDIUM_ROOM_POWER_THRESHOLD) {
        const earliestActiveTime = Math.min(...activeInRoom.map((device) => normalizeTimestamp(device.lastChanged)));
        addAlert({
          id: `room-power-${roomName.toLowerCase().replace(/\s+/g, '-')}`,
          type: 'ROOM_POWER',
          severity: 'MEDIUM',
          room: roomName,
          message: 'Medium power usage has been detected.',
          condition: `${roomPower} W currently in use`,
          createdAt: timestampToIso(earliestActiveTime)
        });
      }

      if (activeInRoom.length === devices.length && devices.length > 0) {
        const earliestActiveTime = Math.min(...activeInRoom.map((device) => normalizeTimestamp(device.lastChanged)));
        const durationSeconds = Math.floor((Date.now() / 1000) - earliestActiveTime);
        if (durationSeconds >= LONG_RUNNING_SECONDS) {
          addAlert({
            id: `room-fully-active-${roomName.toLowerCase().replace(/\s+/g, '-')}`,
            type: 'ROOM_FULLY_ACTIVE',
            severity: 'HIGH',
            room: roomName,
            message: 'High power usage has been detected.',
            condition: 'All devices active over 2 hours',
            createdAt: timestampToIso(earliestActiveTime)
          });
        }
      }
    });

    store.replaceAlerts(nextAlerts);
    for (const alertId of [...notifiedAlertIds]) {
      if (!nextAlerts[alertId]) {
        notifiedAlertIds.delete(alertId);
      }
    }

    emitChange();
    return store.getSnapshot();
  }

  async function dispatchAlert(alert) {
    if (typeof notifier === 'function') {
      try {
        await notifier(alert);
      } catch (error) {
        console.error('Alert dispatch failed:', error);
      }
    }
  }

  function handleDeviceUpdate(payload) {
    const updatedDevice = upsertDevice(payload);
    const snapshot = evaluateAlerts();

    const activeAlerts = Object.values(snapshot.activeAlerts);
    activeAlerts.forEach((alert) => {
      if (!notifiedAlertIds.has(alert.id)) {
        dispatchAlert(alert);
        notifiedAlertIds.add(alert.id);
      }
    });

    return { device: updatedDevice, snapshot };
  }

  return {
    evaluateAlerts,
    getPowerSummary,
    getSnapshot,
    handleDeviceUpdate,
    on: emitter.on.bind(emitter),
    resolveAlert,
    syncDevices,
    upsertDevice
  };
}
