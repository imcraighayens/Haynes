// quik1-push: sends Quik1 client web push notifications.
// Called only by the database (x-hook-secret) for: event | release.
//
// The lock screen never shows a name, an amount, a reference or the reason for the
// alert. The wording below is fixed per kind; nothing from a client record or a
// staff message is copied into a notification. The detail is inside the app, behind
// the client's PIN or Face ID.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SB_URL, SB_SERVICE, { auth: { persistSession: false } });

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

const TEXT: Record<string, { title: string; body: string }> = {
  request: { title: "Quik1", body: "Your request has an update. Open Quik1 to see it." },
  payout: { title: "Quik1", body: "Your account has an update. Open Quik1 to see it." },
  payment: { title: "Quik1", body: "Your account has an update. Open Quik1 to see it." },
  message: { title: "Quik1", body: "You have a new message. Open Quik1 to read it." },
  access: { title: "Quik1", body: "Your sign-in has an update. Open Quik1." },
  reminder: { title: "Quik1", body: "You have a reminder. Open Quik1 to see it." },
  welcome: { title: "Quik1 alerts are on", body: "This phone will get your Quik1 updates." },
};
// Sent whatever the hour: a person just did something and the client is waiting on it.
const ANY_HOUR = new Set(["request", "payout", "message", "access", "welcome", "reminder"]);
// Sent without a live sign-in: a PIN change is exactly when the client is signed out.
const NO_SESSION = new Set(["access"]);

// Only real push services. A stored endpoint is never trusted as an arbitrary URL.
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)?push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];
function pushHostOk(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

let secrets: Record<string, string> | null = null;
async function getSecrets() {
  if (secrets) return secrets;
  const { data, error } = await db.rpc("ledger_push_secrets");
  if (error) throw error;
  secrets = data as Record<string, string>;
  webpush.setVapidDetails("mailto:admin@ecoloan.co.za", secrets.ledger_vapid_public, secrets.ledger_vapid_private);
  return secrets;
}

// South Africa is UTC+2 all year.
function quiet() {
  const h = (new Date().getUTCHours() + 2) % 24;
  return h >= 20 || h < 6;
}

type Sub = { id: string; borrower_id: string; endpoint: string; p256dh: string; auth: string };

async function subsFor(clientId: string, kind: string): Promise<Sub[]> {
  const { data } = await db.from("q1_push_subscriptions")
    .select("id, borrower_id, endpoint, p256dh, auth")
    .eq("client_id", clientId).is("disabled_at", null);
  const subs = ((data ?? []) as Sub[]).filter((s) => pushHostOk(s.endpoint));
  if (!subs.length || NO_SESSION.has(kind)) return subs;
  // A phone only gets alerts while its owner is signed in. Signing out or a staff
  // revoke ends the session, and the alerts stop with it.
  const ids = [...new Set(subs.map((s) => s.borrower_id))];
  const { data: live } = await db.from("q1_sessions").select("borrower_id")
    .in("borrower_id", ids).is("revoked_at", null).gt("expires_at", new Date().toISOString());
  const signedIn = new Set((live ?? []).map((r: { borrower_id: string }) => r.borrower_id));
  return subs.filter((s) => signedIn.has(s.borrower_id));
}

async function send(subs: Sub[], kind: string) {
  const t = TEXT[kind] ?? TEXT.message;
  const payload = JSON.stringify({ title: t.title, body: t.body, tag: "quik1-" + kind });
  let ok = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: "high" });
      ok++;
      await db.from("q1_push_subscriptions").update({ last_ok_at: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("q1_push_subscriptions").update({ disabled_at: new Date().toISOString() }).eq("id", s.id);
      console.error("push failed", code);
    }
  }));
  return ok;
}

async function doEvent(id: number) {
  const { data: ev } = await db.from("q1_push_events").select("*").eq("id", id).single();
  if (!ev || ev.pushed_at || !TEXT[ev.kind]) return { skipped: true };
  if (quiet() && !ANY_HOUR.has(ev.kind)) {
    await db.from("q1_push_events").update({ held: true }).eq("id", id);
    return { held: true };
  }
  const sent = await send(await subsFor(ev.client_id, ev.kind), ev.kind);
  await db.from("q1_push_events").update({ pushed_at: new Date().toISOString(), sent }).eq("id", id);
  return { sent };
}

// One alert per client for whatever was held overnight.
async function doRelease() {
  const { data: evs } = await db.from("q1_push_events").select("id, client_id, kind").eq("held", true).is("pushed_at", null).order("at");
  if (!evs?.length) return { released: 0 };
  const byClient = new Map<string, string>();
  for (const e of evs) if (!byClient.has(e.client_id)) byClient.set(e.client_id, e.kind);
  let sent = 0;
  for (const [clientId, kind] of byClient) sent += await send(await subsFor(clientId, kind), kind);
  await db.from("q1_push_events").update({ pushed_at: new Date().toISOString() }).in("id", evs.map((e) => e.id));
  return { released: evs.length, sent };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const s = await getSecrets();
    const hook = req.headers.get("x-hook-secret");
    if (!hook || hook !== s.ledger_push_hook) return json({ error: "auth" }, 401);
    const body = await req.json().catch(() => ({}));
    if (body.mode === "event") return json(await doEvent(Number(body.id)));
    if (body.mode === "release") return json(await doRelease());
    return json({ error: "mode" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "server" }, 500);
  }
});
