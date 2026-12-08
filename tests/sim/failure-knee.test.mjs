// Step 4 of the failure-knee work (#74; v3.2 "On Call", phase A unit 2): the
// knee itself, the only step of the spec that changes the simulation.
//
// docs/superpowers/specs/2026-08-05-failure-knee-design.md, sections 2-4.
// In survival, a non-exempt node rolls against kneeFailChance(smoothedLoad x 2):
// nothing below 90% of rated capacity, a quadratic toe to 20% at 120%, then
// the shipped curve exactly. Campaign, sandbox and the queue-fed types keep
// calculateFailChanceBasedOnLoad(totalLoad), byte for byte.
//
// This file holds the spec's Step 4 test list:
//   - the campaign switch in BOTH directions (inertness alone passes on a
//     broken gate, so the old curve must also be shown still firing)
//   - kneeFailChance(u) === calculateFailChanceBasedOnLoad(u / 2), u >= 1.2
//   - the exemption: an SQS at util 1.00 for 60 s loses zero messages
//   - zero breaker trips at the target band
//   - the leak battery at 20 rps / 120 s
//   - THE STOP-THE-LINE GATE: time to death on the standard survival ramp
//   - the band width and the runway, which this step measures and does NOT
//     meet (see the todo entries at the bottom and the table below)
// The 25 level proofs are the rest of the list. They run unchanged where they
// live (beatability.test.mjs, campaign-stars.test.mjs, chapter5, ai-wave,
// multi-region and the other level files), because campaign keeps the
// shipped curve.
//
// ---------------------------------------------------------------------------
// MEASURED 2026-12-08 on top of 34e07d2. "legacy" is the shipped curve, run
// in this same file by exempting every type (identical to main: its eight
// times to death reproduce idle-player.test.mjs's recorded v3.1 baseline to
// the tenth of a second).
//
// Time to death, idle reference board, the B1 survival-run harness (real
// resetGame, ramp, events, dt 0.1, $500 in the bank), 8 seeds:
//   seed     legacy   knee     first drop -> rep 50 (legacy / knee)
//   0x5eed    54.9     46.2      5.7 /  5.2
//   0x1234   115.5    111.9     35.3 / 15.3
//   0xabcd   112.8     70.2     43.4 /  7.4
//   0x0f0f   128.7    118.9     31.6 / 54.9
//   0x7777   111.3    109.2     35.5 / 30.0
//   0xbeef    73.6     72.1      5.5 /  5.4
//   0xc0de   116.1     94.4     53.1 / 16.6
//   0x2468    83.3     85.3     24.1 / 18.7
//   median   112.0     89.8     33.4 / 15.9
// Gate: 89.8 / 112.0 = 0.802, i.e. -19.8%: INSIDE the +/-20% budget, by
// 0.2 s. The mean moves less (99.5 -> 88.5 s, -11.1%). The knee is HARSHER,
// not softer: the shipped roll reads totalLoad after the finished job has
// left processing, so on a capacity-4 Compute it only starts failing at about
// 125% of capacity, while the knee starts at 90% on the full count.
//
// Band width (readable = drops but min reputation >= 80 for 60 s; collapse =
// min reputation < 0), reference board at fixed RPS, 8-seed medians:
//   legacy: readable at 5 and 6 rps, collapse from 8 rps -> 1/8 = 12.5%
//   knee:   readable at 6 rps only, collapse from 8 rps  -> 0/8 = 0%
// Target >= 20%: NOT MET. The parked attempt of 2026-08-11 (7f0f6c1) found
// the same 0% at every onset from 0.90 to 1.25: Compute, DB, ALB and WAF have
// unbounded queues, so a board is bistable in arrival rate (a finite queue
// and ~0 drops, or a queue that grows without limit) and no failure curve can
// create a stationary "fails a little" state. The lever is a bounded queue.
//
// Runway (first drop -> reputation 50) on the ramp: median 33.4 s legacy,
// 15.9 s knee; no seed reaches 60 s on either curve. At a fixed 7 rps it is
// 20-40 s. Target >= 60 s: NOT MET, for the same reason.
//
// SS_SWEEP=1 re-measures the band-width table (about 10 s).
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from "vitest";
import { STATE, CONFIG, resetWorld, place, connect, step, run } from "../helpers/sim-world.mjs";
import {
  SEEDS,
  buildReferenceBoard,
  medianOf,
  mulberry32,
  REFERENCE_MIX,
  sweepAt,
  totalFailures,
} from "../helpers/reference-board.mjs";
import { formatGameTime, runSurvival } from "../helpers/survival-run.mjs";
import { Request } from "../../src/entities/Request.js";
import {
  KNEE_EXEMPT_TYPES,
  calculateFailChanceBasedOnLoad,
  kneeFailChance,
  spawnRequest,
} from "../../src/core/actions.js";
import { FAIL_REASONS } from "../../src/core/failure-reasons.js";

const SWEEP = process.env.SS_SWEEP === "1";
const SHORT_TIMEOUT_MS = 20_000;
const GATE_TIMEOUT_MS = 60_000;

// main's median time to death over the 8 SEEDS, recorded by the B1 harness
// (idle-player.test.mjs, v3.1 baseline). Printed beside the live legacy run.
const MAIN_MEDIAN_TTD_SEC = 112.0;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => resetWorld());

// Run `fn` with the shipped curve everywhere, survival included: every type
// is temporarily exempt from the knee. That is main's code path exactly, so
// the gate compares the two curves under the same game, not a fresh run with
// a number remembered from an older one.
function withLegacyCurve(fn) {
  const saved = [...KNEE_EXEMPT_TYPES];
  for (const type of Object.keys(CONFIG.services)) KNEE_EXEMPT_TYPES.add(type);
  try {
    return fn();
  } finally {
    KNEE_EXEMPT_TYPES.clear();
    saved.forEach((t) => KNEE_EXEMPT_TYPES.add(t));
  }
}

// Pin a node's two load signals independently, so a test can put the
// smoothed axis (the knee's) and the instantaneous one (the shipped curve's)
// on opposite sides of their onsets. The setter swallows Service.update's own
// EWMA write.
function pinLoads(service, { smoothedUtil = null, totalLoad = null }) {
  if (smoothedUtil !== null) {
    Object.defineProperty(service, "smoothedLoad", {
      get: () => smoothedUtil / 2,
      set: () => {},
      configurable: true,
    });
  }
  if (totalLoad !== null) {
    Object.defineProperty(service, "totalLoad", {
      get: () => totalLoad,
      configurable: true,
    });
  }
}

function injectTo(service, type = "READ") {
  const req = new Request(type);
  STATE.requests.push(req);
  req.flyTo(service);
  return req;
}

describe("the knee curve (spec section 2)", () => {
  it("lives in the one CONFIG.load block, with the spec's constants", () => {
    const { failureOnsetUtil, toeTopUtil, toeHeight, ringRed } = CONFIG.load;
    expect(failureOnsetUtil).toBe(0.9);
    expect(toeTopUtil).toBe(1.2);
    expect(toeHeight).toBe(0.2);
    // Same point on two scales: the ring goes red where drops begin.
    expect(failureOnsetUtil / 2).toBe(ringRed);
  });

  it("is zero through 90% of capacity, then a quadratic toe to 20% at 120%", () => {
    expect(kneeFailChance(0)).toBe(0);
    expect(kneeFailChance(0.5)).toBe(0);
    expect(kneeFailChance(0.9)).toBe(0);
    expect(kneeFailChance(1.0)).toBeCloseTo(0.2 / 9, 12); // 2.2%
    expect(kneeFailChance(1.05)).toBeCloseTo(0.05, 12);
    expect(kneeFailChance(1.1)).toBeCloseTo(0.2 * (2 / 3) ** 2, 12); // 8.9%
    expect(kneeFailChance(1.2 - 1e-9)).toBeCloseTo(0.2, 6); // continuous at the top
    expect(kneeFailChance(1.2)).toBeCloseTo(0.2, 12);
  });

  it("is monotone and stays a probability", () => {
    let prev = 0;
    for (let u = 0; u <= 4; u += 0.001) {
      const p = kneeFailChance(u);
      expect(p).toBeGreaterThanOrEqual(prev);
      expect(p).toBeLessThanOrEqual(1);
      prev = p;
    }
    expect(kneeFailChance(10)).toBe(1);
  });

  it("mid-band treads water: at util 1.10 reputation sits at break-even", () => {
    // Derivation (a) of toeHeight 0.20. +0.1 per success against -1 per
    // failure breaks even at a failure rate of 0.1 / 1.1.
    const { SUCCESS_REPUTATION: win, FAIL_REPUTATION: loss } = CONFIG.survival.SCORE_POINTS;
    const breakEven = win / (win - loss);
    const p = kneeFailChance(1.1);
    expect(p).toBeLessThan(breakEven);
    expect(breakEven - p).toBeLessThan(0.003);
  });

  it("IS the shipped curve above the toe: kneeFailChance(u) === calculateFailChanceBasedOnLoad(u / 2) for all u >= 1.2", () => {
    // Derivation (b): every constant tuned against the old curve
    // (tripErrorRate, queuePressureThreshold) stays valid by inspection.
    // Exact, not close: up to util 2.0 the shipped curve is <= 1 and the two
    // agree to the last bit; past it the shipped curve exceeds 1 and the roll
    // clamps both (Math.min(1, ...) in Service.update), so the knee clamps.
    for (let i = 0; i <= 8000; i++) {
      const u = 1.2 + i * 0.0001; // 1.2 .. 2.0
      expect(kneeFailChance(u)).toBe(calculateFailChanceBasedOnLoad(u / 2));
    }
    for (let u = 2.0; u <= 6; u += 0.001) {
      expect(kneeFailChance(u)).toBe(Math.min(1, calculateFailChanceBasedOnLoad(u / 2)));
    }
  });
});

describe("the switch, in both directions (spec section 3)", () => {
  // One Compute with a DB behind it, the two load signals pinned on opposite
  // sides of their onsets, 20 READs pushed straight at the Compute. Every
  // request ends: served by the DB, or dropped by the Compute's roll.
  function rollAt(mode, loads) {
    resetWorld({ gameMode: mode });
    const compute = place("compute");
    const db = place("db");
    connect(compute, db);
    pinLoads(compute, loads);
    // Pinned after the board, so the ids keep their own entropy.
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x5eed));
    for (let i = 0; i < 20; i++) injectTo(compute);
    run(10);
    vi.restoreAllMocks();
    return {
      dropped: STATE.failuresByReason[FAIL_REASONS.OVERLOADED] || 0,
      served: STATE.requestsProcessed,
    };
  }

  // Smoothed axis at util 1.5 (knee: 50% drops); instantaneous at 0.3
  // (shipped curve: none).
  const SMOOTHED_HOT = { smoothedUtil: 1.5, totalLoad: 0.3 };
  // Smoothed axis idle (knee: none); instantaneous at 1.0 (shipped: all).
  const RAW_HOT = { smoothedUtil: 0, totalLoad: 1.0 };

  it("survival rolls the knee on the smoothed axis", () => {
    const hot = rollAt("survival", SMOOTHED_HOT);
    expect(hot.dropped).toBeGreaterThan(4);
    expect(hot.dropped).toBeLessThan(16);
    expect(hot.dropped + hot.served).toBe(20);
    // ...and ignores the instantaneous one.
    const raw = rollAt("survival", RAW_HOT);
    expect(raw.dropped).toBe(0);
    expect(raw.served).toBe(20);
  });

  it("the knee is INERT in campaign and sandbox", () => {
    for (const mode of ["campaign", "sandbox"]) {
      const r = rollAt(mode, SMOOTHED_HOT);
      expect(r.dropped, mode).toBe(0);
      expect(r.served, mode).toBe(20);
    }
  });

  it("...and the shipped curve still FIRES in campaign and sandbox", () => {
    // The direction inertness alone cannot show: a gate that skipped the roll
    // outside survival would pass the test above and leave 16 of the 25
    // levels unlosable.
    for (const mode of ["campaign", "sandbox"]) {
      const r = rollAt(mode, RAW_HOT);
      expect(r.dropped, mode).toBe(20);
      expect(r.served, mode).toBe(0);
    }
  });
});

describe("queue-fed types are exempt (spec section 4)", () => {
  it("the exempt set is exactly the five backlog-measured types", () => {
    expect([...KNEE_EXEMPT_TYPES].sort()).toEqual(["dlq", "gpu", "infgw", "sqs", "stream"]);
  });

  it("an SQS held at util 1.00 for 60 s in survival loses zero messages", () => {
    // Its rated depth (capacity 50) parked with no consumer: each parked job
    // re-rolls the failure dice every frame. On the knee that is 2.2% per
    // job per frame, all of it gone within a minute; exempt, it holds.
    resetWorld({ gameMode: "survival" });
    const sqs = place("sqs");
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x5eed));
    const depth = CONFIG.services.sqs.capacity;
    for (let i = 0; i < depth; i++) injectTo(sqs);
    run(1); // in flight 0.5 s, then queued and parked
    run(60);

    expect(totalFailures()).toBe(0);
    expect(sqs.processing.length + sqs.queue.length).toBe(depth);
    const util = sqs.smoothedLoad * 2;
    expect(util).toBeCloseTo(1.0, 3);
    // The knee would be live at this utilization; the exemption is what
    // keeps it off.
    expect(kneeFailChance(util)).toBeGreaterThan(0.02);
  });
});

describe("the breaker at the target band", () => {
  // A Compute held inside the band on the smoothed axis, fed 4 READ/s (well
  // under its throughput, so the real queue stays empty and only the knee
  // drops anything) for 120 s, 8 seeds. Health stays above the critical line
  // over that span, so no health penalty is mixed in.
  function holdInBand(util, seed) {
    resetWorld({ gameMode: "survival" });
    const compute = place("compute");
    const db = place("db");
    connect(compute, db);
    pinLoads(compute, { smoothedUtil: util });
    vi.spyOn(Math, "random").mockImplementation(mulberry32(seed));
    const dt = 0.1;
    const interval = 1 / 4;
    let acc = 0;
    for (let i = 0; i < 1200; i++) {
      acc += dt;
      while (acc >= interval - 1e-9) {
        acc -= interval;
        injectTo(compute);
      }
      STATE.elapsedGameTime += dt;
      step(dt);
    }
    vi.restoreAllMocks();
    expect(compute.health).toBeGreaterThan(CONFIG.survival.degradation.criticalHealth);
    return {
      trips: STATE.resilience.trips,
      dropped: STATE.failuresByReason[FAIL_REASONS.OVERLOADED] || 0,
      served: STATE.requestsProcessed,
    };
  }

  it("drops what the curve says and never trips, from 90% to 120% of capacity", () => {
    const rows = [];
    for (const util of [0.95, 1.05, 1.1, 1.15, 1.2]) {
      let trips = 0;
      let dropped = 0;
      let rolled = 0;
      for (const seed of SEEDS) {
        const r = holdInBand(util, seed);
        trips += r.trips;
        dropped += r.dropped;
        rolled += r.dropped + r.served;
      }
      const rate = dropped / rolled;
      const p = kneeFailChance(util);
      rows.push(`util ${util.toFixed(2)}  curve ${(p * 100).toFixed(1)}%  measured ${(rate * 100).toFixed(1)}%  trips ${trips}`);
      expect(trips, `util ${util}`).toBe(0);
      // The drops are visible, and they are the curve's: within four
      // standard errors of the binomial over ~3,700 rolls.
      expect(dropped, `util ${util}`).toBeGreaterThan(0);
      expect(Math.abs(rate - p)).toBeLessThan(4 * Math.sqrt((p * (1 - p)) / rolled) + 0.002);
    }
    console.log("\nknee at the target band, 8 seeds x 120 s at 4 rps\n" + rows.join("\n"));
  }, SHORT_TIMEOUT_MS);
});

describe("the leak battery: 20 rps for 120 s on the knee", () => {
  it("every request ends in finishRequest, failRequest or removeRequest", () => {
    // The cardinal invariant, deep past collapse on the curve this step adds:
    // the reference board in survival at 20 rps, then traffic stops and the
    // world must drain to nothing with every spawned request counted once.
    vi.useFakeTimers(); // failRequest fades out on a 500 ms timer
    resetWorld({ money: 1e9, gameMode: "survival" });
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x5eed));
    const { compute } = buildReferenceBoard();
    STATE.trafficDistribution = { ...REFERENCE_MIX };
    STATE.currentRPS = 20;

    const dt = 0.1;
    let spawned = 0;
    let peakUtil = 0;
    for (let i = 0; i < 1200; i++) {
      STATE.elapsedGameTime += dt;
      STATE.services.forEach((s) => s.update(dt));
      STATE.requests.slice().forEach((r) => r.update(dt));
      STATE.spawnTimer += dt;
      while (STATE.spawnTimer >= 1 / STATE.currentRPS) {
        STATE.spawnTimer -= 1 / STATE.currentRPS;
        spawnRequest();
        spawned++;
      }
      STATE.reputation = Math.min(100, STATE.reputation);
      peakUtil = Math.max(peakUtil, compute.smoothedLoad * 2);
      vi.advanceTimersByTime(100); // one 1x frame of wall time
    }
    // It really ran on the knee, far past its toe.
    expect(peakUtil).toBeGreaterThan(CONFIG.load.toeTopUtil);
    expect(STATE.failuresByReason[FAIL_REASONS.OVERLOADED]).toBeGreaterThan(0);

    STATE.currentRPS = 0;
    run(30);
    vi.advanceTimersByTime(2000);

    expect(STATE.requests).toHaveLength(0);
    for (const s of STATE.services) {
      expect(s.queue, `${s.type} queue`).toHaveLength(0);
      expect(s.processing, `${s.type} processing`).toHaveLength(0);
      expect(s.incomingCount, `${s.type} incoming`).toBe(0);
    }
    const blocked =
      STATE.score.maliciousBlocked / CONFIG.survival.SCORE_POINTS.MALICIOUS_BLOCKED_SCORE;
    expect(spawned).toBeGreaterThan(2000);
    expect(STATE.requestsProcessed + totalFailures() + blocked).toBe(spawned);
  }, SHORT_TIMEOUT_MS);
});

// ---------------------------------------------------------------------------
// THE STOP-THE-LINE GATE (spec, "The biggest surviving risk"): time to death
// on the standard survival ramp, fixed reference board, 8 seeds, within
// +/-20% of main's. Both curves are played here on the same harness.
// ---------------------------------------------------------------------------
function rampRun(seed) {
  let firstDropAt = null;
  let rep50At = null;
  const r = runSurvival({
    seed,
    onFrame: (state) => {
      if (firstDropAt === null && totalFailures() > 0) firstDropAt = state.elapsedGameTime;
      if (rep50At === null && firstDropAt !== null && state.reputation <= 50) {
        rep50At = state.elapsedGameTime;
      }
    },
  });
  return {
    seed,
    endSec: r.endSec,
    survived: r.survived,
    runwaySec: firstDropAt !== null && rep50At !== null ? rep50At - firstDropAt : null,
  };
}

describe("THE STOP-THE-LINE GATE: time to death within +/-20% of main", () => {
  let knee;
  let legacy;

  beforeAll(() => {
    knee = SEEDS.map(rampRun);
    legacy = withLegacyCurve(() => SEEDS.map(rampRun));
  }, GATE_TIMEOUT_MS);

  it("the idle reference board dies within 20% of the shipped curve's time, 8 seeds", () => {
    const med = (runs) => medianOf(runs.map((r) => r.endSec));
    const kneeMed = med(knee);
    const legacyMed = med(legacy);
    const runway = (runs) => medianOf(runs.map((r) => r.runwaySec ?? 0));
    const rows = SEEDS.map(
      (s, i) =>
        `0x${s.toString(16).padStart(4, "0")}  legacy ${formatGameTime(legacy[i].endSec)}` +
        `  knee ${formatGameTime(knee[i].endSec)}` +
        `  runway ${(legacy[i].runwaySec ?? 0).toFixed(1)} / ${(knee[i].runwaySec ?? 0).toFixed(1)} s`
    );
    console.log(
      "\ntime to death, idle reference board, 8 seeds\n" +
        rows.join("\n") +
        `\nmedian  legacy ${legacyMed.toFixed(1)} s (main recorded ${MAIN_MEDIAN_TTD_SEC.toFixed(1)} s)` +
        `  knee ${kneeMed.toFixed(1)} s  ratio ${(kneeMed / legacyMed).toFixed(3)}` +
        `\nmedian runway (first drop -> rep 50)  legacy ${runway(legacy).toFixed(1)} s  knee ${runway(knee).toFixed(1)} s`
    );

    expect(knee.every((r) => !r.survived)).toBe(true);
    expect(legacy.every((r) => !r.survived)).toBe(true);
    expect(kneeMed / legacyMed).toBeGreaterThanOrEqual(0.8);
    expect(kneeMed / legacyMed).toBeLessThanOrEqual(1.2);
  }, GATE_TIMEOUT_MS);
});

// ---------------------------------------------------------------------------
// Measured, NOT met at step 4 (see the header). Recorded as todo so the
// requirement stays visible; SS_SWEEP=1 re-measures the band table.
// ---------------------------------------------------------------------------
describe("the readable band (measured; targets not met by the knee alone)", () => {
  it.todo(
    "band width >= 20% of collapse RPS over 8 seeds: NOT MET, knee 0% (readable 6 rps, collapse 8 rps) vs legacy 12.5% (5-6 rps, 8 rps)"
  );
  it.todo(
    ">= 60 s runway from first drop to reputation 50: NOT MET, ramp median knee 15.9 s vs legacy 33.4 s, best seed 54.9 s"
  );

  it.skipIf(!SWEEP)("SS_SWEEP: band width over 8 seeds, knee vs legacy", () => {
    const RPS = [4, 5, 6, 7, 8, 9, 10, 12];
    const measure = () =>
      RPS.map((rps) => {
        const runs = SEEDS.map((seed) => sweepAt({ rps, seed, seconds: 60 }));
        return {
          rps,
          medFailures: medianOf(runs.map((r) => r.failures)),
          medMinRep: medianOf(runs.map((r) => r.minReputation)),
        };
      });
    const width = (table) => {
      const readable = table.filter((r) => r.medFailures > 0 && r.medMinRep >= 80);
      const collapsed = table.filter((r) => r.medMinRep < 0);
      const w = readable.length
        ? Math.max(...readable.map((r) => r.rps)) - Math.min(...readable.map((r) => r.rps))
        : 0;
      const c = collapsed.length ? Math.min(...collapsed.map((r) => r.rps)) : Infinity;
      return { readable: readable.map((r) => r.rps), collapse: c, fraction: w / c };
    };
    const kneeTable = measure();
    const legacyTable = withLegacyCurve(measure);
    const fmt = (label, table) => {
      const w = width(table);
      return (
        `${label}\n` +
        table
          .map((r) => `  rps ${String(r.rps).padStart(2)}  medFail ${String(r.medFailures).padStart(6)}  medMinRep ${r.medMinRep.toFixed(1).padStart(7)}`)
          .join("\n") +
        `\n  readable [${w.readable.join(", ")}]  collapse ${w.collapse} rps  width ${(w.fraction * 100).toFixed(1)}%`
      );
    };
    console.log("\n" + fmt("knee", kneeTable) + "\n" + fmt("legacy", legacyTable));
    expect(kneeTable).toHaveLength(RPS.length);
  }, 300_000);
});
