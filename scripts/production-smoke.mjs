const base = (process.env.PRODUCTION_URL || "https://saudi-business-web.vercel.app").replace(/\/$/, "");
const attempts = Number(process.env.SMOKE_ATTEMPTS || 12);
const delayMs = Number(process.env.SMOKE_DELAY_MS || 15000);
// Health may wait through one backend retry after a cold start.
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS || 25000);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(path, { json = false } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(base + path, {
      signal: controller.signal,
      headers: { "User-Agent": "Saudi-Business-Production-Smoke/1.0", "Cache-Control": "no-cache" },
    });
    const body = json ? await response.json().catch(() => null) : await response.text();
    return { ok: response.ok, status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

async function check() {
  const home = await get("/");
  if (!home.ok) throw new Error(`home HTTP ${home.status}`);
  if (!home.body.includes("Command Center") && !home.body.includes("مركز التحكم")) {
    throw new Error("Business OS shell marker not deployed yet");
  }
  for (const path of ["/tools", "/tools/feasibility", "/tools/funding", "/login"]) {
    const response = await get(path);
    if (!response.ok) throw new Error(`${path} HTTP ${response.status}`);
  }
  const health = await get("/api/deployment-health", { json: true });
  if (!health.ok) throw new Error(`deployment health HTTP ${health.status}: ${JSON.stringify(health.body)}`);
  if (health.body?.status !== "ready" || health.body?.frontend !== "ready" || health.body?.backend !== "ready") {
    throw new Error(`deployment not ready: ${JSON.stringify(health.body)}`);
  }
  if (health.body?.backendHealth?.db_connected !== true) {
    throw new Error(`database not connected: ${JSON.stringify(health.body)}`);
  }
  console.log("Saudi Business production smoke: PASS");
  console.log(JSON.stringify(health.body, null, 2));
}

let last;
for (let i = 1; i <= attempts; i++) {
  try {
    await check();
    process.exit(0);
  } catch (error) {
    last = error;
    console.warn(`Attempt ${i}/${attempts}: ${error instanceof Error ? error.message : String(error)}`);
    if (i < attempts) await sleep(delayMs);
  }
}
throw last;
