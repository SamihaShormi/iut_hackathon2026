import { sendDiscordMessage } from '../bot/index.js';

export async function dispatchDiscordAlert(alert) {
  if (!alert) return;

  const severity = alert.severity || 'ALERT';
  const room = alert.room ? ` in ${alert.room}` : '';
  const condition = alert.condition ? `\n${alert.condition}` : '';
  const message = `[${severity}] Office alert${room}\n${alert.message}${condition}`;
  await sendDiscordMessage(message);
}
