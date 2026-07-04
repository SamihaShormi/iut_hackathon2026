import test from 'node:test';
import assert from 'node:assert/strict';
import { createMonitoringService } from '../services/monitoringService.js';

test('device updates produce a power summary and active alerts', () => {
  const service = createMonitoringService();
  const result = service.handleDeviceUpdate({
    deviceId: 'drawing_fan1',
    room: 'drawing',
    type: 'fan',
    status: true,
    powerRating: 60,
    timestamp: 1
  });

  const power = service.getPowerSummary();

  assert.equal(result.device.status, true);
  assert.equal(power.total, 60);
  assert.equal(power.byRoom['Drawing Room'], 60);
});

test('long-running devices produce UI-ready high alerts', () => {
  const service = createMonitoringService();
  const twoHoursAgo = Math.floor(Date.now() / 1000) - 7300;
  const result = service.handleDeviceUpdate({
    deviceId: 'work1-fan-1',
    room: 'work1',
    type: 'fan',
    status: true,
    powerRating: 60,
    timestamp: twoHoursAgo
  });

  const alerts = Object.values(result.snapshot.activeAlerts);
  const highAlert = alerts.find((alert) => alert.id === 'long-running-work1-fan-1');

  assert.equal(highAlert.severity, 'HIGH');
  assert.equal(highAlert.room, 'Work Room 1');
  assert.equal(highAlert.message, 'High power usage has been detected.');
  assert.equal(highAlert.condition, 'Fan 1 active over 2 hours');
});
