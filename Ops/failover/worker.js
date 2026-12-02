// Points anonixx.com at the fallback host when the primary stops answering, and back once it recovers.
const API = "https://api.cloudflare.com/client/v4";
const PROBES = 3;
const PROBE_GAP_MS = 5000;
const PROBE_TIMEOUT_MS = 10000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function healthy(url) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      headers: { "Cache-Control": "no-cache", "User-Agent": "AnonixxFailover/1.0" },
      cf: { cacheTtl: 0 },
    });
    return res.ok;
  } catch {
    return false;
  }
}

// Healthy or down in every probe; anything mixed counts as unsure and changes nothing.
async function verdict(url) {
  let up = 0;
  for (let i = 0; i < PROBES; i++) {
    if (i) await sleep(PROBE_GAP_MS);
    if (await healthy(url)) up++;
  }
  return up === PROBES ? "up" : up === 0 ? "down" : "unsure";
}

async function cf(env, path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
  });
  const body = await res.json();
  if (!body.success) throw new Error(`Cloudflare API ${path}: ${JSON.stringify(body.errors)}`);
  return body.result;
}

async function records(env) {
  const names = env.HOSTS.split(",").map((h) => h.trim()).filter(Boolean);
  const found = await Promise.all(
    names.map((name) => cf(env, `/zones/${env.ZONE_ID}/dns_records?type=CNAME&name=${encodeURIComponent(name)}`)),
  );
  return found.flat();
}

async function pointTo(env, list, target) {
  const stale = list.filter((r) => r.content !== target);
  await Promise.all(
    stale.map((r) =>
      cf(env, `/zones/${env.ZONE_ID}/dns_records/${r.id}`, { method: "PATCH", body: JSON.stringify({ content: target }) }),
    ),
  );
  return stale.map((r) => r.name);
}

async function run(env) {
  const list = await records(env);
  if (!list.length) throw new Error(`No CNAME records found for ${env.HOSTS}`);
  const onPrimary = list.every((r) => r.content === env.PRIMARY_TARGET);
  const onFallback = list.every((r) => r.content === env.FALLBACK_TARGET);
  if (!onPrimary && !onFallback) return "records point elsewhere; left alone";

  const state = await verdict(env.PRIMARY_HEALTH_URL);
  if (state === "down" && onPrimary) {
    const moved = await pointTo(env, list, env.FALLBACK_TARGET);
    return `primary down: ${moved.join(", ")} -> ${env.FALLBACK_TARGET}`;
  }
  if (state === "up" && onFallback && env.AUTO_RETURN !== "0") {
    const moved = await pointTo(env, list, env.PRIMARY_TARGET);
    return `primary back: ${moved.join(", ")} -> ${env.PRIMARY_TARGET}`;
  }
  return `primary ${state}, serving from ${onPrimary ? "primary" : "fallback"}`;
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(run(env).then(console.log, (e) => console.error(e.message)));
  },
  // GET /status?key=<STATUS_KEY> runs one check by hand and reports what it did.
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!env.STATUS_KEY || url.searchParams.get("key") !== env.STATUS_KEY) return new Response("Not found", { status: 404 });
    try {
      return new Response(await run(env));
    } catch (e) {
      return new Response(e.message, { status: 500 });
    }
  },
};
