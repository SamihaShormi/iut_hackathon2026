import { initializeBot } from "../bot/index.js";

export async function initializeDiscord(service) {
  console.log("Initializing Discord...");
  await initializeBot(service);
}
