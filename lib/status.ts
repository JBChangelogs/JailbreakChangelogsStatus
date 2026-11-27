export const MAX_BEATS = 100;

export type BeatStatus = 0 | 1 | 2 | 3;

export type Heartbeat = {
  status: BeatStatus;
  time: string;
  msg: string;
  ping: number | null;
  health: "" | "ok" | "degraded" | "down";
  replicas?: Replicas | null;
};

export type Replicas = { healthy: number; total: number };

export const UPTIME_WINDOWS = [
  { key: "24h", label: "24 hours" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "365d", label: "1 year" },
  { key: "all", label: "All time" },
] as const;

export type UptimeWindow = (typeof UPTIME_WINDOWS)[number]["key"];

export type Maintenance = {
  id: number;
  title: string;
  description: string | null;
  end: string | null;
};

export type Monitor = {
  id: number;
  name: string;
  uptime24h: number | null;
  uptime?: Partial<Record<UptimeWindow, number | null>>;
  since?: string | null;
  replicas?: Replicas | null;
  heartbeats: Heartbeat[];
  maintenance: Maintenance | null;
};

export type Overall = "down" | "degraded" | "maintenance" | "operational";

export const STATUS_LABEL: Record<BeatStatus, string> = {
  0: "Down",
  1: "Up",
  2: "Pending",
  3: "Maintenance",
};

export const latest = (m: Monitor): Heartbeat | undefined => m.heartbeats.at(-1);

export function currentStatus(m: Monitor): BeatStatus | null {
  const beat = latest(m);
  if (!beat) return null;
  return beat.status === 1 && m.maintenance ? 3 : beat.status;
}

export function overallStatus(monitors: Monitor[]): Overall {
  const live = monitors.filter((m) => m.heartbeats.length > 0);
  const last = live.map((m) => latest(m)!);
  if (last.some((b) => b.status === 0)) return "down";
  if (last.some((b) => b.status === 2 || b.health === "degraded")) return "degraded";
  if (live.some((m) => latest(m)!.status === 3 || m.maintenance)) return "maintenance";
  return "operational";
}

export function activeMaintenance(monitors: Monitor[]) {
  const byId = new Map<number, { window: Maintenance; names: string[] }>();
  for (const m of monitors) {
    if (!m.maintenance) continue;
    const entry = byId.get(m.maintenance.id) ?? { window: m.maintenance, names: [] };
    entry.names.push(m.name);
    byId.set(m.maintenance.id, entry);
  }
  return [...byId.values()];
}

export function padBeats(beats: Heartbeat[]): (Heartbeat | null)[] {
  const recent = beats.slice(-MAX_BEATS);
  return [...Array(MAX_BEATS - recent.length).fill(null), ...recent];
}

export const GROUPS: { name: string; monitors: string[] }[] = [
  { name: "Website", monitors: ["Website", "Testing Website", "Rybbit"] },
  { name: "APIs", monitors: ["API", "Inventories API", "Image Scans"] },
  { name: "Bots", monitors: ["Discord Bot", "Inventory Bots", "Robbery Tracking Bots"] },
];

export function groupMonitors(monitors: Monitor[]) {
  const groups = [...GROUPS.map((g) => ({ name: g.name, monitors: [] as Monitor[] })), { name: "Other", monitors: [] as Monitor[] }];
  for (const m of monitors) {
    const i = GROUPS.findIndex((g) => g.monitors.includes(m.name));
    groups[i === -1 ? groups.length - 1 : i].monitors.push(m);
  }
  GROUPS.forEach((g, i) => groups[i].monitors.sort((a, b) => g.monitors.indexOf(a.name) - g.monitors.indexOf(b.name)));
  return groups.filter((g) => g.monitors.length > 0);
}

const STATUS_WORDS = new Set(["up", "down", "pending", "degraded", "ok", "maintenance"]);
const capitalize = (s: string) => (/^[a-z]+:\/\//.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1));

const SECRETS = [
  /\b[a-z][\w+.-]*:\/\/\S+/gi,
  /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g,
  /(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{1,4}(?![\w:])/gi,
  /\b[\w-]+(?:\.[\w-]+)+:\d{2,5}\b/g,
  /\b[\w-]+(?:\.[\w-]+)*\.(?:internal|local|lan|svc)\b/gi,
  /(?<!\S)\/[\w.-]+(?:\/[\w.-]*)+/g,
  /\[Errno -?\d+\]/gi,
];

// Belt and braces only: the API should already send public-safe messages.
export function redact(msg: string): string {
  if (/Traceback|Caused by|\w+Error\(|\w+\(host=/.test(msg)) return "Connection error";
  let out = msg;
  for (const re of SECRETS) out = out.replace(re, " ");
  out = out.replace(/\s{2,}/g, " ").replace(/^[\s\-–,:;.]+|[\s\-–,:;(]+$/g, "").replace(/\(\s*\)/g, "").trim();
  return out.length > 140 ? `${out.slice(0, 139).trimEnd()}…` : out;
}

export function formatMsg(msg: string): { scope: string | null; text: string } {
  const parts = redact(msg).split(/:\s+/).filter(Boolean);
  if (parts.length > 1 && STATUS_WORDS.has(parts[0].toLowerCase())) parts.shift();
  const text = capitalize(parts.pop() ?? "");
  return { scope: parts.length ? parts.map(capitalize).join(" › ") : null, text };
}

export const formatUptime = (u: number | null) => (u === null ? "—" : `${(u * 100).toFixed(2)}%`);

export function uptimeWindows(m: Pick<Monitor, "uptime" | "uptime24h">) {
  return UPTIME_WINDOWS.map(({ key, label }) => ({
    key, label, value: m.uptime?.[key] ?? (key === "24h" ? m.uptime24h : null),
  })).filter((w) => w.key === "24h" || w.value !== null);
}

export function averageUptime(monitors: Monitor[]): Pick<Monitor, "uptime" | "uptime24h"> {
  const uptime: Partial<Record<UptimeWindow, number | null>> = {};
  for (const { key } of UPTIME_WINDOWS) {
    const vals = monitors.flatMap((m) => uptimeWindows(m).filter((w) => w.key === key && w.value !== null).map((w) => w.value!));
    uptime[key] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  }
  return { uptime, uptime24h: uptime["24h"] ?? null };
}

/** Start of the current run of the same status. `exact` is false when the run reaches past the oldest beat we have. */
export function statusSince(m: Monitor): { time: string; exact: boolean } | null {
  if (m.since) return { time: m.since, exact: true };
  const { heartbeats: beats } = m;
  if (!beats.length) return null;
  const i = runAt(beats, beats.length - 1).first;
  return { time: beats[i].time, exact: i > 0 };
}

export function runAt(beats: Heartbeat[], i: number) {
  let first = i;
  while (first > 0 && beats[first - 1].status === beats[i].status) first--;
  let next = i + 1;
  while (next < beats.length && beats[next].status === beats[i].status) next++;
  return { first, start: beats[first].time, end: beats[next]?.time ?? null };
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const [d, h, m] = [Math.floor(s / 86_400), Math.floor(s / 3_600) % 24, Math.floor(s / 60) % 60];
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  return m ? `${m}m` : `${s}s`;
}
