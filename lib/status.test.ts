import { test } from "node:test";
import assert from "node:assert/strict";
import { activeMaintenance, averageUptime, currentStatus, formatDuration, formatMsg, formatUptime, groupMonitors, overallStatus, padBeats, redact, runAt, statusSince, uptimeWindows, type Heartbeat, type Monitor } from "./status.ts";

const beat = (status: Heartbeat["status"], health: Heartbeat["health"] = ""): Heartbeat => ({
  status, health, time: "2026-10-04T17:30:41.288+00:00", msg: "", ping: 50,
});
const mon = (id: number, beats: Heartbeat[], maintenance: Monitor["maintenance"] = null): Monitor => ({
  id, name: `M${id}`, uptime24h: 1, heartbeats: beats, maintenance,
});
const win = { id: 3, title: "DB", description: null, end: null };

test("overall banner priority", () => {
  assert.equal(overallStatus([]), "operational");
  assert.equal(overallStatus([mon(1, [beat(1)]), mon(2, [])]), "operational");
  assert.equal(overallStatus([mon(1, [beat(1)], win)]), "maintenance");
  assert.equal(overallStatus([mon(1, [beat(3)]), mon(2, [beat(1, "degraded")])]), "degraded");
  assert.equal(overallStatus([mon(1, [beat(2)]), mon(2, [beat(1), beat(0)])]), "down");
  assert.equal(overallStatus([mon(1, [beat(0), beat(1)])]), "operational");
  assert.equal(overallStatus([mon(1, [], win)]), "operational");
});

test("current status", () => {
  assert.equal(currentStatus(mon(1, [])), null);
  assert.equal(currentStatus(mon(1, [beat(1)], win)), 3);
  assert.equal(currentStatus(mon(1, [beat(0)], win)), 0);
});

test("maintenance grouped by id", () => {
  const got = activeMaintenance([mon(1, [], win), mon(2, [beat(1)]), mon(3, [], win)]);
  assert.deepEqual(got, [{ window: win, names: ["M1", "M3"] }]);
});

test("grouping keeps unknown monitors in Other and drops empty groups", () => {
  const named = (id: number, name: string) => ({ ...mon(id, []), name });
  const got = groupMonitors([named(1, "Website"), named(2, "Brand New"), named(3, "API")]);
  assert.deepEqual(got.map((g) => [g.name, g.monitors.map((m) => m.id)]), [["Website", [1]], ["APIs", [3]], ["Other", [2]]]);
  const site = groupMonitors([named(1, "Rybbit"), named(2, "Testing Website"), named(3, "Website")])[0];
  assert.deepEqual(site.monitors.map((m) => m.name), ["Website", "Testing Website", "Rybbit"]);
});

test("check messages are tidied for display", () => {
  assert.deepEqual(formatMsg("down: bots: no bots online"), { scope: "Bots", text: "No bots online" });
  assert.deepEqual(formatMsg("200 - OK"), { scope: null, text: "200 - OK" });
  assert.deepEqual(formatMsg("all 2 replicas ok"), { scope: null, text: "All 2 replicas ok" });
  assert.deepEqual(formatMsg("Under maintenance: Database upgrade"), { scope: "Under maintenance", text: "Database upgrade" });
  assert.deepEqual(formatMsg("down: https://x.io:8080 timed out"), { scope: null, text: "Timed out" });
});

test("padding and formatting", () => {
  const padded = padBeats([beat(1), beat(0)]);
  assert.equal(padded.length, 100);
  assert.equal(padded[97], null);
  assert.equal(padded[99]!.status, 0);
  assert.equal(padBeats(Array(120).fill(beat(1))).length, 100);
  assert.equal(formatUptime(0.99871), "99.87%");
  assert.equal(formatUptime(null), "—");
});

test("internals are redacted from messages", () => {
  assert.equal(redact("4/4 replicas not ok - 104.21.64.31"), "4/4 replicas not ok");
  assert.equal(redact("[Errno 101] Network is unreachable"), "Network is unreachable");
  assert.equal(redact("connect to api.railway.internal failed"), "connect to failed");
  assert.equal(redact("refused by db.example.com:5432"), "refused by");
  assert.equal(redact("fe80::1 and 2001:db8:0:0:0:0:2:1 down"), "and down");
  assert.equal(redact("missing /var/lib/app/data.json"), "missing");
  assert.equal(redact("HTTPSConnectionPool(host='x', port=443): Max retries"), "Connection error");
  assert.equal(redact("all 2 replicas ok"), "all 2 replicas ok");
  assert.equal(redact("200 - OK"), "200 - OK");
});

test("durations and status runs", () => {
  assert.equal(formatDuration(42_000), "42s");
  assert.equal(formatDuration(12 * 60_000), "12m");
  assert.equal(formatDuration(3 * 3_600_000 + 5 * 60_000), "3h 5m");
  assert.equal(formatDuration(2 * 86_400_000 + 4 * 3_600_000), "2d 4h");
  const at = (status: Heartbeat["status"], min: number): Heartbeat => ({ ...beat(status), time: `2026-11-27T05:${String(min).padStart(2, "0")}:00Z` });
  const beats = [at(1, 0), at(0, 1), at(0, 2), at(1, 3)];
  assert.deepEqual(runAt(beats, 2), { first: 1, start: beats[1].time, end: beats[3].time });
  assert.deepEqual(statusSince(mon(1, beats.slice(0, 3))), { time: beats[1].time, exact: true });
  assert.deepEqual(statusSince(mon(1, [at(0, 1), at(0, 2)])), { time: beats[1].time, exact: false });
  assert.deepEqual(statusSince({ ...mon(1, beats), since: "x" }), { time: "x", exact: true });
});

test("uptime windows fall back to uptime24h and average per window", () => {
  assert.deepEqual(uptimeWindows(mon(1, [])).map((w) => [w.key, w.value]), [["24h", 1]]);
  const a = { ...mon(1, []), uptime: { "24h": 1, "7d": 0.9 } };
  const b = { ...mon(2, []), uptime: { "24h": 0.5, "7d": null } };
  assert.deepEqual(uptimeWindows(averageUptime([a, b])).map((w) => [w.key, w.value]), [["24h", 0.75], ["7d", 0.9]]);
});
