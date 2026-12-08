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
//   - the band width and the runway, which the knee does NOT meet and which
//     move to the spec's step 4b (see the todo entries at the bottom and the
//     measurements below)
// The 25 level proofs are the rest of the list. They run unchanged where they
// live (beatability.test.mjs, campaign-stars.test.mjs, chapter5, ai-wave,
// multi-region and the other level files), because campaign keeps the
// shipped curve.
//
// ---------------------------------------------------------------------------
// MEASURED 2026-12-08. "legacy" is the shipped curve, run in this same file
// by exempting every type. That is main's code path: on reference-board.mjs's
// 8 SEEDS its times to death reproduce idle-player.test.mjs's recorded v3.1
// baseline to the tenth of a second (median 112.0 s).
//
// Time to death, idle reference board, the B1 survival-run harness (real
// resetGame, ramp, events, dt 0.1, $500 in the bank):
//                               legacy    knee    knee / legacy
//   32 gate seeds, mean          95.1 s   89.8 s   0.944
//   32 gate seeds, median        98.4 s   92.8 s   0.943
//   128 seeds, mean              96.2 s   96.2 s   paired  0.0 +/- 1.7 s (1 SE)
//   128 seeds, mean, dt 1/60     98.6 s   97.8 s   paired -0.8 +/- 1.8 s (1 SE)
// The knee's effect on time to death is WITHIN NOISE, about zero, at the
// harness's dt 0.1 and at dt 1/60 (1x at 60 fps) alike. The distribution is
// lumpy: ramp deaths bunch at about 100-130 s, with a tail of earlier deaths
// down to about 45 s (each early death in the B1 baseline traced to a random
// event, a TRAFFIC_BURST or a CAPACITY_DROP). A median of 8 falls between
// the lumps and swings with the seeds: the sixteen 8-seed blocks of the 128
// give median ratios from 0.80 to 1.22 on the same code. This file's first
// version gated on the 8-seed median, read 0.802 (-19.8%) and called the
// knee harsher; that was seed noise. So the gate runs 32 seeds and compares
// MEANS: the four 32-seed blocks of the 128 give mean ratios 0.944-1.027,
// and the gate's own 32 are the lowest of them. The gate is coarse by
// nature: on this idle board a run ends when the ramp outruns one tier-1
// Compute, whatever the curve, so even moving the onset to 0.60 (toe top
// 0.90) or to 1.30 (top 1.60) moved the 32-seed mean ratio only to 0.909 or
// 1.034 (a one-off check, not kept as a test).
//
// Why the two curves land so close: they differ in two ways that pull in
// opposite directions. Above its toe the knee is steeper per unit of
// SUSTAINED load: the shipped roll reads totalLoad after the finished job has
// left processing, one job short, so on a capacity-4 Compute it is util -
// 1.25 on the instantaneous count, where the knee is util - 1.00 on the
// smoothed one. Below the toe the knee ignores MOMENTARY spikes that the
// shipped curve punishes, as the band table shows.
//
// Band width (readable = drops but min reputation >= 80 for 60 s; collapse =
// min reputation < 0), reference board at fixed RPS, 8-seed medians of the
// failures in 60 s:
//   rps        5     6     7     8
//   legacy   1.5  26.5  95.5   176    readable 5-6, collapse 8 -> 12.5%
//   knee       0    11  91.5   167    readable 6,   collapse 8 ->  0%
// Target >= 20%: NOT MET on either curve. The knee's 0% against 12.5% is a
// 1-rps granularity effect, not a harsher curve: it drops FEWER requests at
// every one of those rates, and 5 rps leaves the readable set because the
// knee drops nothing there. The parked attempt of 2026-08-11 (7f0f6c1) found
// 0% at every onset from 0.90 to 1.25, because the curve is not the lever:
//   - Every Compute, DB, ALB and WAF queue is already bounded: Request.js
//     admits into service.queue only below maxQueueSize || 20 and fails the
//     rest as QUEUE_FULL.
//   - The roll keys on occupancy and runs only after a job has held its slot
//     for its whole processing time (Service.update). A dropped request has
//     already cost the node what a served one costs, so drops never relieve
//     load, and occupancy is a hockey stick in arrival rate near throughput:
//     any curve on it goes from nothing to collapse across about one rps.
//   - What finally sheds load is the breaker. On the knee at a fixed 7, 8 and
//     10 rps (8 seeds, 60 s each) the Compute queue averages 1.1, 1.9 and 3.6
//     and never reaches its cap of 20; the failures are OVERLOADED rolls and
//     CIRCUIT_OPEN (388/343, 642/693 and 992/1,399), with zero QUEUE_FULL.
// So the lever is admission (refuse at the door, so a drop frees capacity),
// not the curve. That is the spec's step 4b, which these two targets move to.
//
// Runway (first drop -> reputation 50) on the ramp, median over 128 seeds:
// 24.0 s legacy, 23.1 s knee (the 8-seed 33.4 / 15.9 the first version
// recorded was the same noise as above); 11 of 128 legacy runs and 4 of 128
// knee runs reach 60 s. Target >= 60 s: NOT MET on either curve, for the same
// reason; moved to step 4b.
//
// SS_SWEEP=1 re-measures the band-width table and the 128-seed time to death
// at dt 0.1 and dt 1/60 (about 50 s together).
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
import {
  formatGameTime,
  runSurvival,
  startSurvivalRun,
  survivalFrame,
} from "../helpers/survival-run.mjs";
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
// (idle-player.test.mjs, v3.1 baseline). Printed beside the live legacy run
// on the same 8 seeds, as the check that "legacy" here is main.
const MAIN_MEDIAN_TTD_SEC = 112.0;

// Extra seeds drawn from one fixed generator, so a gate can be widened
// without anyone choosing seeds. The gate's 32 are the 8 SEEDS plus the
// first 24 of these (fixed before measuring, not picked); SS_SWEEP plays 128.
function seedsOf(count) {
  const next = mulberry32(0x5eed32);
  const extra = Array.from({ length: Math.max(0, count - SEEDS.length) }, () =>
    Math.floor(next() * 0x10000)
  );
  return [...SEEDS, ...extra].slice(0, count);
}
const GATE_SEEDS = seedsOf(32);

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
// on the standard survival ramp, fixed reference board, within +/-20% of
// main's. Both curves are played here on the same harness.
// ---------------------------------------------------------------------------
const RUNWAY_REPUTATION = 50;

// One idle ramp run: when it ended, and the runway from the first dropped
// request to reputation 50. At the harness's dt 0.1 this is runSurvival, the
// B1 harness itself; another dt drives the same survivalFrame() directly
// (runSurvival pins dt), with the same start and the same game-over rule.
function rampRun(seed, dt = null) {
  let firstDropAt = null;
  let rep50At = null;
  const watch = (state) => {
    if (firstDropAt === null && totalFailures() > 0) firstDropAt = state.elapsedGameTime;
    if (rep50At === null && firstDropAt !== null && state.reputation <= RUNWAY_REPUTATION) {
      rep50At = state.elapsedGameTime;
    }
  };
  let endSec;
  let survived;
  if (dt === null) {
    const r = runSurvival({ seed, onFrame: watch });
    endSec = r.endSec;
    survived = r.survived;
  } else {
    const { restoreRandom } = startSurvivalRun({ seed });
    try {
      survived = true;
      const frames = Math.round((25 * 60) / dt);
      for (let n = 0; n < frames; n++) {
        const over = survivalFrame(dt);
        watch(STATE);
        if (over) {
          survived = false;
          break;
        }
      }
      endSec = STATE.elapsedGameTime;
    } finally {
      restoreRandom();
    }
  }
  return {
    seed,
    endSec,
    survived,
    runwaySec: firstDropAt !== null && rep50At !== null ? rep50At - firstDropAt : null,
  };
}

const meanOf = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const ends = (runs) => runs.map((r) => r.endSec);
const runways = (runs) => runs.map((r) => r.runwaySec ?? 0);

describe("THE STOP-THE-LINE GATE: time to death within +/-20% of main", () => {
  let knee;
  let legacy;

  beforeAll(() => {
    knee = GATE_SEEDS.map((seed) => rampRun(seed));
    legacy = withLegacyCurve(() => GATE_SEEDS.map((seed) => rampRun(seed)));
  }, GATE_TIMEOUT_MS);

  it("the idle reference board's mean time to death over 32 seeds is within 20% of the shipped curve's", () => {
    // MEANS over 32 seeds, not the median of 8: times to death are lumpy
    // (early event deaths, later ramp deaths) and an 8-seed median falls
    // between the lumps and swings from 0.80 to 1.22 on the same code (see
    // the header). The 8-seed median is still printed, beside main's
    // recorded number, as the check that "legacy" is main.
    const kneeMean = meanOf(ends(knee));
    const legacyMean = meanOf(ends(legacy));
    const ratio = kneeMean / legacyMean;
    const first8 = (runs) => runs.slice(0, SEEDS.length);
    const rows = GATE_SEEDS.map(
      (s, i) =>
        `0x${s.toString(16).padStart(4, "0")}  legacy ${formatGameTime(legacy[i].endSec)}` +
        `  knee ${formatGameTime(knee[i].endSec)}` +
        `  runway ${(legacy[i].runwaySec ?? 0).toFixed(1)} / ${(knee[i].runwaySec ?? 0).toFixed(1)} s`
    );
    console.log(
      `\ntime to death, idle reference board, ${GATE_SEEDS.length} seeds (dt 0.1)\n` +
        rows.join("\n") +
        `\nmean    legacy ${legacyMean.toFixed(1)} s  knee ${kneeMean.toFixed(1)} s  ratio ${ratio.toFixed(3)}  <- the gate` +
        `\nmedian  legacy ${medianOf(ends(legacy)).toFixed(1)} s  knee ${medianOf(ends(knee)).toFixed(1)} s` +
        `  ratio ${(medianOf(ends(knee)) / medianOf(ends(legacy))).toFixed(3)}` +
        `\nfirst 8 seeds, median  legacy ${medianOf(ends(first8(legacy))).toFixed(1)} s` +
        ` (main recorded ${MAIN_MEDIAN_TTD_SEC.toFixed(1)} s)  knee ${medianOf(ends(first8(knee))).toFixed(1)} s` +
        `\nmedian runway (first drop -> rep ${RUNWAY_REPUTATION})  legacy ${medianOf(runways(legacy)).toFixed(1)} s` +
        `  knee ${medianOf(runways(knee)).toFixed(1)} s`
    );

    expect(GATE_SEEDS).toHaveLength(32);
    expect(new Set(GATE_SEEDS).size).toBe(32);
    expect(knee.every((r) => !r.survived)).toBe(true);
    expect(legacy.every((r) => !r.survived)).toBe(true);
    expect(ratio).toBeGreaterThanOrEqual(0.8);
    expect(ratio).toBeLessThanOrEqual(1.2);
  }, GATE_TIMEOUT_MS);
});

// ---------------------------------------------------------------------------
// NOT met at step 4 and moved to the spec's step 4b (see the header): the
// lever is queue admission, not the failure curve. Recorded as todo so the
// requirements stay visible; SS_SWEEP=1 re-measures both.
// ---------------------------------------------------------------------------
describe("the readable band (moved to step 4b: admission, not the curve)", () => {
  it.todo(
    "step 4b: band width >= 20% of collapse RPS over 8 seeds (knee 0%, legacy 12.5%: readable 6 vs 5-6 rps, collapse 8 rps on both)"
  );
  it.todo(
    "step 4b: >= 60 s runway from first drop to reputation 50 (128-seed ramp median: knee 23.1 s, legacy 24.0 s)"
  );

  it.skipIf(!SWEEP)("SS_SWEEP: time to death over 128 seeds, dt 0.1 and dt 1/60", () => {
    const seeds = seedsOf(128);
    const lines = [];
    for (const [label, dt] of [
      ["dt 0.1", null],
      ["dt 1/60", 1 / 60],
    ]) {
      const k = seeds.map((seed) => rampRun(seed, dt));
      const l = withLegacyCurve(() => seeds.map((seed) => rampRun(seed, dt)));
      const diff = k.map((r, i) => r.endSec - l[i].endSec);
      const mean = meanOf(diff);
      const se = Math.sqrt(diff.reduce((s, d) => s + (d - mean) ** 2, 0) / (diff.length - 1) / diff.length);
      const blocks = (size, stat) => {
        const out = [];
        for (let i = 0; i + size <= seeds.length; i += size) {
          const kb = ends(k.slice(i, i + size));
          const lb = ends(l.slice(i, i + size));
          out.push(stat(kb) / stat(lb));
        }
        return `${Math.min(...out).toFixed(3)}-${Math.max(...out).toFixed(3)}`;
      };
      const reach60 = (runs) => runs.filter((r) => (r.runwaySec ?? 0) >= 60).length;
      lines.push(
        `${label}: mean legacy ${meanOf(ends(l)).toFixed(1)} s  knee ${meanOf(ends(k)).toFixed(1)} s` +
          `  paired diff ${mean.toFixed(1)} +/- ${se.toFixed(1)} s (1 SE)` +
          `\n  median legacy ${medianOf(ends(l)).toFixed(1)} s  knee ${medianOf(ends(k)).toFixed(1)} s` +
          `\n  8-seed blocks, median ratio ${blocks(8, medianOf)}; 32-seed blocks, mean ratio ${blocks(32, meanOf)}` +
          `\n  runway median legacy ${medianOf(runways(l)).toFixed(1)} s  knee ${medianOf(runways(k)).toFixed(1)} s;` +
          ` reaching 60 s: legacy ${reach60(l)}/128  knee ${reach60(k)}/128`
      );
      expect(k.every((r) => !r.survived)).toBe(true);
      expect(meanOf(ends(k)) / meanOf(ends(l))).toBeGreaterThanOrEqual(0.8);
      expect(meanOf(ends(k)) / meanOf(ends(l))).toBeLessThanOrEqual(1.2);
    }
    console.log("\ntime to death, idle reference board, 128 seeds\n" + lines.join("\n"));
  }, 300_000);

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
