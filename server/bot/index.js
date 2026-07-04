import { Client, GatewayIntentBits } from "discord.js";

const token = process.env.DISCORD_BOT_TOKEN;
const defaultChannelId = process.env.DISCORD_CHANNEL_ID;
const prefix = process.env.DISCORD_COMMAND_PREFIX || "!";

let discordClient = null;
let monitoringService = null;

export async function initializeBot(service) {
  console.log("Initializing bot...");
  console.log("Discord token exists:", Boolean(token));
  monitoringService = service;

  if (!token) {
    console.log("Discord bot token missing. Add DISCORD_BOT_TOKEN in .env");
    return;
  }

  discordClient = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent
    ]
  });

  discordClient.once("ready", () => {
    console.log(`Discord bot logged in as ${discordClient.user.tag}`);
  });

  discordClient.on("messageCreate", async (discordMessage) => {
    if (discordMessage.author.bot) return;
    if (!discordMessage.content.startsWith(prefix)) return;

    const [command, ...args] = discordMessage.content
      .slice(prefix.length)
      .trim()
      .split(/\s+/);

    await handleCommand(command?.toLowerCase(), args, discordMessage);
  });

  try {
    console.log("Trying Discord login...");
    await discordClient.login(token);
    console.log("Discord login call finished");
  } catch (error) {
    console.error("Discord login failed:", error.message);
  }
}

async function handleCommand(command, args, discordMessage) {
  if (command === "help") {
    return sendDiscordMessage("Available commands: !help, !status, !room <drawing|work1|work2>, !usage", {
      replyTo: discordMessage
    });
  }

  if (command === "status") {
    return sendDiscordMessage(buildStatusResponse(), {
      replyTo: discordMessage
    });
  }

  if (command === "room") {
    return sendDiscordMessage(buildRoomResponse(args.join(" ")), {
      replyTo: discordMessage
    });
  }

  if (command === "usage") {
    return sendDiscordMessage(buildUsageResponse(), {
      replyTo: discordMessage
    });
  }

  return sendDiscordMessage("Unknown command. Try !help.", {
    replyTo: discordMessage
  });
}

export async function sendDiscordMessage(message, options = {}) {
  if (!discordClient) {
    console.log("Discord client is not initialized");
    return;
  }

  if (options.replyTo) {
    return options.replyTo.reply(message);
  }

  const channelId = options.channelId || defaultChannelId;

  if (!channelId) {
    console.log("Discord channel ID missing. Add DISCORD_CHANNEL_ID in .env");
    return;
  }

  const channel = await discordClient.channels.fetch(channelId);
  return channel.send(message);
}

function getSnapshot() {
  return monitoringService?.getSnapshot?.() || { devices: {}, activeAlerts: {} };
}

function getPowerSummary() {
  return monitoringService?.getPowerSummary?.() || { total: 0, byRoom: {} };
}

function normalizeRoomQuery(roomQuery) {
  const normalized = String(roomQuery || "").trim().toLowerCase().replace(/\s+/g, "");
  const aliases = {
    drawing: "Drawing Room",
    drawingroom: "Drawing Room",
    work1: "Work Room 1",
    workroom1: "Work Room 1",
    work2: "Work Room 2",
    workroom2: "Work Room 2"
  };
  return aliases[normalized] || null;
}

function groupDevicesByRoom() {
  return Object.values(getSnapshot().devices || {}).reduce((rooms, device) => {
    const roomName = device.room || "Unknown Room";
    if (!rooms[roomName]) {
      rooms[roomName] = [];
    }
    rooms[roomName].push(device);
    return rooms;
  }, {});
}

function summarizeRoom(roomName, devices) {
  const activeFans = devices.filter((device) => device.status && String(device.type).toLowerCase() === "fan").length;
  const activeLights = devices.filter((device) => device.status && String(device.type).toLowerCase() === "light").length;
  const totalPower = devices.reduce((sum, device) => sum + (device.status ? Number(device.powerRating || 0) : 0), 0);

  if (activeFans === 0 && activeLights === 0) {
    return `${roomName}: all off.`;
  }

  const fanText = `${activeFans} ${activeFans === 1 ? "fan" : "fans"} ON`;
  const lightText = `${activeLights} ${activeLights === 1 ? "light" : "lights"} ON`;
  return `${roomName}: ${fanText}, ${lightText} (${totalPower}W).`;
}

function buildStatusResponse() {
  const rooms = groupDevicesByRoom();
  const summaries = ["Drawing Room", "Work Room 1", "Work Room 2"]
    .filter((roomName) => rooms[roomName])
    .map((roomName) => summarizeRoom(roomName, rooms[roomName]));

  if (summaries.length === 0) {
    return "I do not have live office device data yet. Start the backend and simulator, then try again.";
  }

  return `Here is the live office status: ${summaries.join(" ")}`;
}

function buildRoomResponse(roomQuery) {
  const roomName = normalizeRoomQuery(roomQuery);
  if (!roomName) {
    return "Tell me which room to check: !room drawing, !room work1, or !room work2.";
  }

  const rooms = groupDevicesByRoom();
  const devices = rooms[roomName] || [];
  if (devices.length === 0) {
    return `I could not find live data for ${roomName} yet.`;
  }

  const deviceLines = devices
    .sort((first, second) => String(first.id).localeCompare(String(second.id)))
    .map((device) => `${device.type} ${String(device.id).split("-").pop()}: ${device.status ? "ON" : "OFF"} (${device.status ? device.powerRating : 0}W)`);

  return `${summarizeRoom(roomName, devices)}\n${deviceLines.join("\n")}`;
}

function buildUsageResponse() {
  const power = getPowerSummary();
  const roomBreakdown = Object.entries(power.byRoom || {})
    .map(([roomName, watts]) => `${roomName}: ${watts}W`)
    .join(", ");
  const estimatedKwh = ((Number(power.total || 0) * 8) / 1000).toFixed(2);

  return `Total power right now: ${power.total || 0}W. Estimated usage for an 8-hour office day: ${estimatedKwh} kWh. ${roomBreakdown || "No room is drawing power right now."}`;
}
