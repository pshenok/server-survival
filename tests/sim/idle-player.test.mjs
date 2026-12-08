// The idle player: what a SURVIVAL run does today when nobody touches the
// board (v3.2 "On Call", phase A unit 1).
//
// This records the v3.1 outcome so the On Call units that follow (the failure
// knee, ASG on smoothedLoad, the pager) are measured against a number instead
// of a memory. It does NOT assert what those units are meant to achieve; it
// asserts only that the measurement itself is sound (deterministic, seeded,
// well-formed) and prints the table on every run.
//
// Two arms, each left untouched to a 25:00 cap, on the harness in
// tests/helpers/survival-run.mjs (real resetGame, animate()'s frame order,
// dt 0.1, Math.random pinned per seed, the reference board GRANTED with the
// $500 survival start budget in the bank, REFERENCE_MIX):
//   (a) the idle reference board
//   (b) the reference board + ASG on its Compute + auto-repair on
//
// The gate runs the first 5 of reference-board.mjs's SEEDS. SS_SWEEP=1 runs
// all 8 (the knee step 4 time-to-death gate is defined over 8 seeds).
//
// ---------------------------------------------------------------------------
// v3.1 BASELINE, measured 2026-12-08 on 40d2243 with SS_SWEEP=1.
// The first 5 rows are the gate seeds. Every run ended on reputation.
//
// (a) idle reference board
//   seed    game over  minRep  fail/min  fails  served  peakRPS
//   0x5eed    0:54.9     -0.4    126.8    116     223      5.4
//   0x1234    1:55.5     -1.8     59.7    115     404      9.6
//   0xabcd    1:52.8     -2.8     68.1    128     354      9.4
//   0x0f0f    2:08.7     -0.1     62.5    134     493     10.6
//   0x7777    1:51.3     -0.3     64.7    120     337      9.3
//   0xbeef    1:13.6     -0.5     88.9    109     296      6.7
//   0xc0de    1:56.1     -0.9     64.6    125     385      9.6
//   0x2468    1:23.3     -0.4     77.8    108     205      7.4
//   median time to game over: 1:52.8 (112.8 s) over the 5 gate seeds,
//                             1:52.0 (112.0 s) over all 8
//
// (b) reference board + ASG on Compute + auto-repair
//   seed    game over  minRep  fail/min  fails  served  peakRPS
//   0x5eed    0:54.9     -0.4    126.8    116     223      5.4
//   0x1234    1:55.2     -0.1     58.9    113     401      9.5
//   0xabcd    2:16.0     -1.9     64.0    145     545     11.1
//   0x0f0f    2:08.7     -0.1     62.5    134     493     10.6
//   0x7777    1:49.5     -0.6     65.8    120     334      9.2
//   0xbeef    1:14.1     -0.5     89.1    110     306      6.7
//   0xc0de    1:48.6     -0.4     66.3    120     340      9.1
//   0x2468    1:32.6     -1.2     73.9    114     245      8.0
//   median time to game over: 1:55.2 (115.2 s) over the 5 gate seeds,
//                             1:49.0 (109.0 s) over all 8
//   largest ready fleet: 2 instances on every seed
//
// What the table says:
//   - Neither arm comes near the 25:00 cap. Every run ends on reputation
//     between 0:54 and 2:16, never on money. This idle board is not the
//     "leave it for two hours" board of #74: one tier-1 Compute stops keeping
//     up at about 9-10 rps, and the ramp gets there at about 2:00. On arm (a)
//     every failure is Compute's: OVERLOADED rolls, then CIRCUIT_OPEN once its
//     breaker trips (plus at most 2 QUEUE_FULL). Three seeds die earlier to a
//     random event: 0x5eed to a TRAFFIC_BURST at 0:30, 0xbeef to one at 1:00,
//     0x2468 to a CAPACITY_DROP at 1:00.
//   - Health is not what kills these runs. On arm (a) the lowest health on
//     the board at game over is 59-89, above the critical line of 40, so
//     auto-repair has nothing to save.
//   - ASG barely helps. It compares raw totalLoad with 0.7 (140% of rated
//     capacity), so it scales out only after Compute is already dropping
//     requests, and the second instance is retired a few seconds later when
//     the noisy signal dips under 0.3 (the 1<->2 flap of the knee spec,
//     section 7). Meanwhile the breaker trips.
//   - So a bot comparison that needs a run past 10:00 (the On Call pager
//     unlocks at 3:00) cannot use either board as it plays today.
//
// Since knee step 4 (unit 2) survival rolls the failure knee, so the tables
// this file prints no longer match the v3.1 baseline above, which stays as
// the record of main before it. Arm (a) on the knee, all 8 seeds: median time
// to game over 1:29.8 (89.8 s). That -19.8% is seed noise, not a harder
// game: these times are lumpy and an 8-seed median swings from 0.80 to 1.22
// of main's on the same code. Over 128 seeds the knee moves mean time to
// death by 0.0 +/- 1.7 s. The tables and the stop-the-line gate (32 seeds,
// means) are in failure-knee.test.mjs.
//
// Since knee step 5 (unit 3) a survival ASG scales on smoothedLoad (75% of
// capacity out, 40% in, see asg-smoothed-load.test.mjs), which moves arm (b)
// and leaves arm (a), which has no ASG, where step 4 put it. Arm (b), all 8
// seeds, measured 2026-12-08 with SS_SWEEP=1:
//   0x5eed 4:07.2  0x1234 6:21.8  0xabcd 2:37.4  0x0f0f 4:24.4
//   0x7777 5:04.6  0xbeef 2:37.8  0xc0de 6:25.7  0x2468 4:44.4
//   median time to game over 4:34.4 (274.4 s) over all 8, 4:24.4 over the 5
//   gate seeds (main: 1:49.0 and 1:55.2); largest ready fleet 4-5 (main: 2).
// Every run still ends on reputation, none near 10:00, so the bot comparison
// of unit 5 still needs a board or a player that outlasts the ramp.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  CONFIG,
  IdleBot,
  STATE,
  SURVIVAL_DT,
  formatGameTime,
  formatRun,
  runSurvival,
} from "../helpers/survival-run.mjs";
import {
  SEEDS,
  buildReferenceBoard,
  medianOf,
} from "../helpers/reference-board.mjs";
import { connect, place, resetWorld } from "../helpers/sim-world.mjs";
import { calculateTargetRPS, smoothTowardsRPS } from "../../game.js";
import { toggleAutoscaling } from "../../src/sim/autoscaling.js";
import { FAIL_REASONS } from "../../src/core/failure-reasons.js";

const SWEEP = process.env.SS_SWEEP === "1";
const RUN_SEEDS = SWEEP ? SEEDS : SEEDS.slice(0, 5);
const CAP_SEC = 25 * 60;

// Explicit budgets. Today every run here ends inside 2:15 of game time and
// the whole file takes well under a second; these caps are sized for a later
// unit whose boards survive much longer, and still catch a hang.
const ARM_TIMEOUT_MS = SWEEP ? 300_000 : 60_000;
const SHORT_TIMEOUT_MS = 20_000;

function referenceBoardWithAsg() {
  const nodes = buildReferenceBoard();
  if (!toggleAutoscaling(nodes.compute)) {
    throw new Error("ASG did not turn on for the reference Compute");
  }
  return nodes;
}

// The reference board with its Compute taken out: nothing can serve a
// READ, WRITE, UPLOAD or SEARCH.
function boardWithoutCompute() {
  const waf = place("waf");
  const alb = place("alb");
  const cache = place("cache");
  const db = place("db");
  const s3 = place("s3");
  const search = place("search");
  const cdn = place("cdn");
  connect("internet", waf);
  connect(waf, alb);
  connect(cache, db);
  connect("internet", cdn);
  connect(cdn, s3);
  return { waf, alb, cache, db, s3, search, cdn };
}

const ARMS = {
  idle: {
    label: "(a) idle reference board",
    board: buildReferenceBoard,
    autoRepair: false,
  },
  asg: {
    label: "(b) reference board + ASG on Compute + auto-repair",
    board: referenceBoardWithAsg,
    autoRepair: true,
  },
};

// Watches a run without touching it: proves arm (b) really ran with its ASG
// and auto-repair on, so a silently dead toggle cannot pass as a baseline.
function observer() {
  const seen = { maxInstances: 0, asgFrames: 0, autoRepairFrames: 0, frames: 0 };
  const onFrame = (state) => {
    seen.frames++;
    const compute = state.services.find((s) => s.type === "compute");
    if (compute?.asgEnabled) seen.asgFrames++;
    if (compute && compute.instances > seen.maxInstances) {
      seen.maxInstances = compute.instances;
    }
    if (state.autoRepairEnabled) seen.autoRepairFrames++;
  };
  return { seen, onFrame };
}

function playArm(arm, seed) {
  const { seen, onFrame } = observer();
  const report = runSurvival({
    seed,
    capSec: CAP_SEC,
    board: arm.board,
    autoRepair: arm.autoRepair,
    bot: IdleBot,
    onFrame,
  });
  return { report, seen };
}

function printTable(label, runs) {
  const over = runs.filter((r) => !r.survived).map((r) => r.endSec);
  const med = over.length
    ? `${formatGameTime(medianOf(over))} (${medianOf(over).toFixed(1)} s)`
    : "n/a";
  console.log(
    `\n${label} — ${runs.length} seeds, cap ${CAP_SEC / 60}:00\n` +
      runs.map(formatRun).join("\n") +
      `\n  median time to game over: ${med}, ${over.length}/${runs.length} runs ended`
  );
}

// Structural checks only: what a report must look like for ANY outcome.
function expectWellFormed(r) {
  expect(r.endSec).toBeGreaterThan(0);
  expect(r.endSec).toBeLessThanOrEqual(CAP_SEC + SURVIVAL_DT);
  expect(r.survived).toBe(r.endReason === null);
  if (r.survived) {
    expect(r.timeToGameOverSec).toBeNull();
    expect(r.endSec).toBeCloseTo(CAP_SEC, 6);
  } else {
    expect(r.timeToGameOverSec).toBe(r.endSec);
    if (r.endReason === "reputation") expect(r.endReputation).toBeLessThanOrEqual(0);
    else expect(r.endMoney).toBeLessThanOrEqual(-1000);
  }
  expect(r.minReputation).toBeLessThanOrEqual(r.endReputation);
  expect(r.failuresByMinute.reduce((a, b) => a + b, 0)).toBe(r.failures);
  const frames = Math.round(r.endSec / SURVIVAL_DT);
  expect(r.failuresByMinute.length).toBe(Math.ceil(frames / (60 / SURVIVAL_DT)));
  expect(r.failuresPerMin).toBeCloseTo(r.failures / (r.endSec / 60), 9);
  expect(r.decisions).toEqual([]); // IdleBot decides nothing
}

const results = {};

beforeAll(() => {
  for (const [key, arm] of Object.entries(ARMS)) {
    results[key] = RUN_SEEDS.map((seed) => playArm(arm, seed));
  }
}, ARM_TIMEOUT_MS);

afterAll(() => resetWorld());

describe("the idle player today (v3.1 baseline, recorded, not a target)", () => {
  it("(a) the idle reference board: one well-formed run per seed", () => {
    const runs = results.idle.map((x) => x.report);
    printTable(ARMS.idle.label, runs);
    expect(runs.length).toBe(RUN_SEEDS.length);
    runs.forEach(expectWellFormed);
  }, SHORT_TIMEOUT_MS);

  it("(b) + ASG + auto-repair: one well-formed run per seed, with both really on", () => {
    const runs = results.asg.map((x) => x.report);
    printTable(ARMS.asg.label, runs);
    console.log(
      `  largest ready fleet per seed: ${results.asg.map((x) => x.seen.maxInstances).join(", ")}`
    );
    expect(runs.length).toBe(RUN_SEEDS.length);
    runs.forEach(expectWellFormed);
    for (const { report, seen } of results.asg) {
      const frames = Math.round(report.endSec / SURVIVAL_DT);
      expect(seen.frames).toBe(frames);
      expect(seen.asgFrames).toBe(frames);
      expect(seen.autoRepairFrames).toBe(frames);
    }
    // ...and for arm (a), neither.
    for (const { seen } of results.idle) {
      expect(seen.asgFrames).toBe(0);
      expect(seen.autoRepairFrames).toBe(0);
      expect(seen.maxInstances).toBe(1);
    }
  }, SHORT_TIMEOUT_MS);

  it("is deterministic: replaying a seed after other runs gives the same report", () => {
    // Replayed AFTER every other run in this file, so state that leaked from
    // one run into the next would show up here as a mismatch.
    for (const key of Object.keys(ARMS)) {
      const first = results[key][0];
      const again = playArm(ARMS[key], RUN_SEEDS[0]);
      expect(again.report).toEqual(first.report);
      expect(again.seen).toEqual(first.seen);
    }
  }, ARM_TIMEOUT_MS);

  it("the seed is actually wired: different seeds give different runs", () => {
    const runs = results.idle.map((x) => x.report);
    const distinct = new Set(runs.map((r) => `${r.endSec}|${r.failures}|${r.processed}`));
    expect(distinct.size).toBeGreaterThan(1);
  }, SHORT_TIMEOUT_MS);
});

describe("the survival-run harness", () => {
  it("prints game time rounded to tenths, never a 60th second", () => {
    expect(formatGameTime(1499.9999999997312)).toBe("25:00.0");
    expect(formatGameTime(119.99999999999746)).toBe("2:00.0");
    expect(formatGameTime(119.96)).toBe("2:00.0");
    expect(formatGameTime(112)).toBe("1:52.0");
    expect(formatGameTime(54.9)).toBe("0:54.9");
  });

  it("SANITY: a board with no Compute loses quickly, and to the missing route", () => {
    const idleMedian = medianOf(results.idle.map((x) => x.report.endSec));
    const runs = [];
    for (const seed of RUN_SEEDS) {
      const r = runSurvival({ seed, capSec: CAP_SEC, board: boardWithoutCompute });
      runs.push(r);
      expect(r.endReason).toBe("reputation");
      // Measured 0:47-0:58 over all 8 seeds: about 100 NO_ROUTE drops at
      // -1 reputation each, at the ramp's opening 1-5 rps.
      expect(r.endSec).toBeLessThan(75);
      // It is the missing Compute that kills it: every failure is NO_ROUTE.
      expect(Object.keys(STATE.failuresByReason)).toEqual([FAIL_REASONS.NO_ROUTE]);
    }
    expect(medianOf(runs.map((r) => r.endSec))).toBeLessThan(idleMedian);
  }, ARM_TIMEOUT_MS);

  it("calls the bot once per simulated second, between frames, with the live STATE", () => {
    const calls = [];
    const r = runSurvival({
      seed: RUN_SEEDS[0],
      capSec: 30,
      bot: (state, ctx) => {
        calls.push({ t: ctx.t, live: state === STATE, elapsed: state.elapsedGameTime });
        if (ctx.t === 7) ctx.decide("probe");
      },
    });
    expect(r.survived).toBe(true);
    expect(calls.map((c) => c.t)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(calls.every((c) => c.live)).toBe(true);
    for (const c of calls) expect(c.elapsed).toBeCloseTo(c.t, 6);
    expect(r.decisions).toEqual([{ t: 7, kind: "probe" }]);
  }, SHORT_TIMEOUT_MS);

  it("a bot's action takes effect on the next frame, and game over stops the run", () => {
    // Reputation at zero is animate()'s game-over line. The bot crosses it at
    // t=10; the very next frame must end the run on reputation, and the bot
    // must not be called again.
    let lastCall = 0;
    const r = runSurvival({
      seed: RUN_SEEDS[0],
      capSec: 60,
      bot: (state, ctx) => {
        lastCall = ctx.t;
        if (ctx.t === 10) state.reputation = -5;
      },
    });
    expect(r.endReason).toBe("reputation");
    expect(r.endSec).toBeCloseTo(10 + SURVIVAL_DT, 6);
    expect(lastCall).toBe(10);
    expect(STATE.isRunning).toBe(false);
  }, SHORT_TIMEOUT_MS);

  it("the money line ends a run too", () => {
    const r = runSurvival({
      seed: RUN_SEEDS[0],
      capSec: 60,
      bot: (state, ctx) => {
        // Well past the line, so one frame of income cannot lift it back.
        if (ctx.t === 5) state.money = -5000;
      },
    });
    expect(r.endReason).toBe("money");
    expect(r.endSec).toBeCloseTo(5 + SURVIVAL_DT, 6);
  }, SHORT_TIMEOUT_MS);

  it("plays game.js's own interpolated ramp from the survival opening RPS", () => {
    // resetGame("survival") opens at 0.5 rps; each frame then smooths toward
    // calculateTargetRPS on the same dt. Re-running those two exported
    // functions by hand must land exactly where the harness did.
    let seen = null;
    runSurvival({
      seed: RUN_SEEDS[0],
      capSec: 40,
      bot: (state, ctx) => {
        if (ctx.t === 40) seen = state.currentRPS;
      },
    });
    let rps = 0.5;
    let t = 0;
    for (let i = 0; i < 400; i++) {
      t += SURVIVAL_DT;
      rps = Math.min(smoothTowardsRPS(rps, calculateTargetRPS(t), SURVIVAL_DT), CONFIG.survival.maxRPS);
    }
    expect(seen).not.toBeNull();
    expect(seen).toBeCloseTo(rps, 9);
    expect(seen).toBeGreaterThan(0.5);
  }, SHORT_TIMEOUT_MS);
});
