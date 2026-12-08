// Step 5 of the failure-knee work (#74; v3.2 "On Call", phase A unit 3): in
// survival the Auto-Scaling Group reads smoothedLoad, not totalLoad.
//
// docs/superpowers/specs/2026-08-05-failure-knee-design.md, section 7, and
// its Step 5 test list:
//   - scale-out begins before util 0.90 on a rising survival ramp
//   - at most one scaling action per 20 s at a steady 5 rps (the 1<->2 flap)
//   - campaign ASG decisions unchanged: Level 16 replays its fleet exactly
//   - the fleet_of_four proof (achievements-proofs.test.mjs) still holds
//
// What shipped, in src/sim/autoscaling.js (scalingRules):
//   campaign, sandbox  totalLoad vs targetUtil 0.7 / scaleInUtil 0.3, held
//                      sustainSec 2 s both ways. Unchanged.
//   survival           smoothedLoad vs survivalTargetUtil 0.375 /
//                      survivalScaleInUtil 0.20 (the spec's pair), plus:
//                      (1) retire a ready instance only if the fleet left
//                          behind would still read under 0.20,
//                      (2) scale out after 0.5 s over the target, not 2 s,
//                      (3) scale in after 10 s under the threshold,
//   every mode         (4) smoothedLoad is rescaled by old/new whenever the
//                          ready fleet changes size.
// (1)-(4) are not in the spec. Its pair alone failed both of its own tests,
// measured below; each addition is there for a number in this table.
//
// ---------------------------------------------------------------------------
// MEASURED 2026-12-08, reference board + ASG on its Compute, survival mode.
//
// Steady RPS, 180 s: scaling actions per run, and how many seeds "flap"
// (two actions less than 20 s apart). The first two rows ran the 5 gate
// seeds, the rest 16:
//                            4 rps        5 rps         6 rps        7 rps
//   main (totalLoad 0.7/0.3) 0, none      0-3, 1        4-10, all    13-17, all
//   spec pair only           0-4, 2       5-15, all     13-16, all   6-18, all
//   + guard (1)              0-2, 1       1-3, 1        1-3, 2       1-3, 9
//   + rescale (4)            0-2, 2       1-3, 1        1, none      1-3, 3
//   + holds (2), (3) shipped 0-2, none    1, none       1, none      1-2, 2*
//   * two scale-outs 1->2->3 from the cold start, no scale-in.
// main's flap at 6-7 rps: it boots a second instance only once the node is
// already dropping requests, then reads the noisy totalLoad of the pair under
// 0.3 and retires it 5-10 s later.
// The spec pair flaps for the reason guard (1) states: 0.20 x 2 > 0.375. The
// overshoot rescale (4) removes is 1->2->3->2 at 6-7 rps: after a boot became
// ready the mean still held the single instance's load for ~2.5 s.
//
// First boot on the plain RPS ramp (traffic shifts, random events and DDoS
// spikes off), Compute utilization = smoothedLoad x 2 at that frame, and how
// many of 32 seeds reach 0.90 at or before it:
//   main                     1.27-1.97, 32 of 32
//   spec pair (2 s hold)     0.76-1.11, 14 of 32
//   1 s hold                 0.76-1.02,  5 of 32
//   0.5 s hold (shipped)     0.75-0.89,  0 of 32
//
// Survival time to game over, the idle-player arm (b) board (reference board
// + ASG + auto-repair, nobody playing, all events on), 8 SEEDS: main median
// 1:49 (1:55 on the 5 gate seeds), largest fleet 2 on every seed; shipped
// 4:34 (4:24), fleets of 4-5. idle-player.test.mjs prints it on every run.
// Boards without an ASG do not move: the knee's stop-the-line gate in
// failure-knee.test.mjs plays the idle board, which has none.
//
// SS_SWEEP=1 widens the ramp to 32 seeds and the steady runs to 16.
// ---------------------------------------------------------------------------

import { describe, it, expect, afterEach, afterAll, vi } from "vitest";
import { STATE, CONFIG, resetWorld, place, connect } from "../helpers/sim-world.mjs";
import {
  SEEDS,
  buildReferenceBoard,
  frame,
  mulberry32,
  REFERENCE_MIX,
  totalFailures,
} from "../helpers/reference-board.mjs";
import { runSurvival } from "../helpers/survival-run.mjs";
import { REAL_RANDOM, play, svc } from "../helpers/campaign-play.mjs";
import {
  instanceCount,
  scalingRules,
  toggleAutoscaling,
  updateAutoscaling,
  warmingCount,
} from "../../src/sim/autoscaling.js";

const SWEEP = process.env.SS_SWEEP === "1";
const ASG = CONFIG.autoscaling;
const SHORT_TIMEOUT_MS = 20_000;
const RUN_TIMEOUT_MS = 60_000;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Math.random = REAL_RANDOM;
});
afterAll(() => resetWorld());

// The same fixed generator failure-knee.test.mjs widens its seeds with, so a
// sweep here never picks its own seeds.
function seedsOf(count) {
  const next = mulberry32(0x5eed32);
  const extra = Array.from({ length: Math.max(0, count - SEEDS.length) }, () =>
    Math.floor(next() * 0x10000)
  );
  return [...SEEDS, ...extra].slice(0, count);
}

// ------------------------------------------------------------- the engine

// Pin both load signals. smoothedLoad is a plain field (Service.update writes
// it, updateAutoscaling alone never does, except to rescale it); totalLoad is
// a getter, so it is shadowed on the instance.
function pin(service, { smoothed = null, total = null }) {
  if (smoothed !== null) service.smoothedLoad = smoothed;
  if (total !== null) {
    Object.defineProperty(service, "totalLoad", { get: () => total, configurable: true });
  }
}

function tick(service, seconds, dt = 0.1) {
  for (let i = 0; i < Math.round(seconds / dt); i++) updateAutoscaling(service, dt);
}

function asgIn(gameMode) {
  resetWorld({ gameMode });
  const c = place("compute");
  toggleAutoscaling(c);
  return c;
}

describe("the switch (spec section 7)", () => {
  it("survival reads smoothedLoad against its own pair; campaign and sandbox keep totalLoad and 0.7 / 0.3", () => {
    expect(ASG.survivalTargetUtil).toBe(0.375);
    expect(ASG.survivalScaleInUtil).toBe(0.2);
    expect(ASG.targetUtil).toBe(0.7);
    expect(ASG.scaleInUtil).toBe(0.3);
    // In smoothedLoad 0.5 is 100% of capacity: 75% and 40%, and the target
    // sits under the knee's onset, which is what buys the warmup its lead.
    expect(ASG.survivalTargetUtil * 2).toBeLessThan(CONFIG.load.failureOnsetUtil);

    const c = asgIn("survival");
    pin(c, { smoothed: 0.31, total: 0.77 });
    expect(scalingRules(c)).toMatchObject({
      util: 0.31,
      targetUtil: 0.375,
      scaleInUtil: 0.2,
      scaleOutSustainSec: ASG.survivalSustainSec,
      scaleInSustainSec: ASG.survivalScaleInSustainSec,
      guardRetire: true,
    });
    for (const mode of ["campaign", "sandbox"]) {
      STATE.gameMode = mode;
      expect(scalingRules(c)).toMatchObject({
        util: 0.77,
        targetUtil: 0.7,
        scaleInUtil: 0.3,
        scaleOutSustainSec: ASG.sustainSec,
        scaleInSustainSec: ASG.sustainSec,
        guardRetire: false,
      });
    }
  });

  it("survival scales on the smoothed signal and ignores the instantaneous one", () => {
    const hot = asgIn("survival");
    pin(hot, { smoothed: 0.4, total: 0 });
    tick(hot, ASG.survivalSustainSec + 0.1);
    expect(warmingCount(hot)).toBe(1);

    const spiky = asgIn("survival");
    pin(spiky, { smoothed: 0.3, total: 1.5 });
    tick(spiky, 30);
    expect(instanceCount(spiky)).toBe(1);
  });

  it("...and campaign and sandbox give the opposite answers to the same two pins", () => {
    // Both directions, as for the knee: inertness alone passes on a broken
    // switch, so the shipped rule must also be shown still firing.
    for (const mode of ["campaign", "sandbox"]) {
      const quietNow = asgIn(mode);
      pin(quietNow, { smoothed: 0.4, total: 0 });
      tick(quietNow, 30);
      expect(instanceCount(quietNow)).toBe(1);

      const hotNow = asgIn(mode);
      pin(hotNow, { smoothed: 0, total: 0.9 });
      tick(hotNow, ASG.sustainSec - 0.3);
      expect(instanceCount(hotNow)).toBe(1); // the 2 s hold is still theirs
      tick(hotNow, 0.5);
      expect(warmingCount(hotNow)).toBe(1);
    }
  });
});

describe("survival's holds", () => {
  it("scales out after survivalSustainSec over the target, and a dip restarts the hold", () => {
    expect(ASG.survivalSustainSec).toBe(0.5);
    const c = asgIn("survival");
    pin(c, { smoothed: 0.38 });
    tick(c, 0.3);
    pin(c, { smoothed: 0.37 }); // under the target: the streak is gone
    tick(c, 0.1);
    pin(c, { smoothed: 0.38 });
    tick(c, 0.4);
    expect(instanceCount(c)).toBe(1);
    tick(c, 0.2);
    expect(warmingCount(c)).toBe(1);
  });

  it("does not scale out at exactly the target (strict >)", () => {
    const c = asgIn("survival");
    pin(c, { smoothed: ASG.survivalTargetUtil });
    tick(c, 30);
    expect(instanceCount(c)).toBe(1);
  });

  it("scales in only after survivalScaleInSustainSec under the threshold", () => {
    expect(ASG.survivalScaleInSustainSec).toBe(10);
    const c = asgIn("survival");
    c.instances = 3;
    pin(c, { smoothed: 0.1 }); // the two left behind would read 0.15
    tick(c, ASG.survivalScaleInSustainSec - 0.2);
    expect(c.instances).toBe(3);
    tick(c, 0.4);
    expect(c.instances).toBe(2);
  });
});

describe("survival's retire guard: the fleet left behind must still be quiet", () => {
  it("a two-instance fleet under 0.20 does not retire into one instance over the target", () => {
    // 0.19 on two instances is 0.38 on one: over 0.375. Without the guard
    // this is the flap: retire, read 0.38, boot again.
    const c = asgIn("survival");
    c.instances = 2;
    pin(c, { smoothed: 0.19 });
    tick(c, 120);
    expect(c.instances).toBe(2);
    expect(c.asgBelow).toBe(0); // inside the band, not a scale-in streak
  });

  it("retires once the single instance left would read under 0.20 too", () => {
    const c = asgIn("survival");
    c.instances = 2;
    pin(c, { smoothed: 0.09 });
    tick(c, ASG.survivalScaleInSustainSec + 0.2);
    expect(c.instances).toBe(1);
  });

  it("binds at every fleet size: n retires below 0.20 x (n - 1) / n", () => {
    for (const n of [3, 4, 5]) {
      const edge = (ASG.survivalScaleInUtil * (n - 1)) / n;
      const holds = asgIn("survival");
      holds.instances = n;
      pin(holds, { smoothed: edge + 0.005 });
      tick(holds, 60);
      expect(holds.instances, `fleet of ${n} just over its edge`).toBe(n);

      const retires = asgIn("survival");
      retires.instances = n;
      pin(retires, { smoothed: edge - 0.005 });
      tick(retires, ASG.survivalScaleInSustainSec + 0.2);
      expect(retires.instances, `fleet of ${n} just under its edge`).toBe(n - 1);
    }
  });

  it("does not guard cancelling a warming boot, which changes no capacity", () => {
    const c = asgIn("survival");
    c.warming.push({ remaining: 1000 });
    pin(c, { smoothed: 0.15 });
    tick(c, ASG.survivalScaleInSustainSec + 0.2);
    expect(warmingCount(c)).toBe(0);
    expect(c.instances).toBe(1);
  });

  it("is survival's alone: campaign still retires a two-instance fleet at 0.29", () => {
    const c = asgIn("campaign");
    c.instances = 2;
    pin(c, { total: 0.29 });
    tick(c, ASG.sustainSec + 0.2);
    expect(c.instances).toBe(1);
  });
});

describe("queue pressure is the same second signal in survival", () => {
  function sqsFed() {
    resetWorld({ gameMode: "survival" });
    const sqs = place("sqs");
    const c = place("compute");
    toggleAutoscaling(c);
    connect(sqs, c);
    return { sqs, c };
  }
  const fill = (sqs, f) => {
    sqs.queue = new Array(Math.round((sqs.config.maxQueueSize || 20) * f)).fill(null);
    sqs.processing = [];
  };
  const T = () => ASG.queuePressureThreshold;

  it("scales out on pressure past the threshold while the smoothed util reads 0", () => {
    const { sqs, c } = sqsFed();
    pin(c, { smoothed: 0 });
    fill(sqs, T()); // exactly at the threshold: strict >
    tick(c, 30);
    expect(instanceCount(c)).toBe(1);
    fill(sqs, T() + 0.1);
    tick(c, ASG.survivalSustainSec + 0.1);
    expect(warmingCount(c)).toBe(1);
  });

  it("holds the fleet until pressure drops under half the threshold", () => {
    const { sqs, c } = sqsFed();
    c.instances = 3;
    pin(c, { smoothed: 0 });
    fill(sqs, T() / 2); // not under half: strict <
    tick(c, 60);
    expect(c.instances).toBe(3);
    fill(sqs, T() / 2 - 0.02);
    tick(c, ASG.survivalScaleInSustainSec + 0.2);
    expect(c.instances).toBe(2);
  });
});

describe("smoothedLoad follows the ready fleet, in every mode", () => {
  for (const mode of ["survival", "campaign", "sandbox"]) {
    it(`${mode}: each boot that becomes ready divides it by the new fleet size`, () => {
      const c = asgIn(mode);
      // Mid-band in every mode's rules, so nothing scales while we look.
      pin(c, { smoothed: 0.4, total: 0.5 });
      c.warming.push({ remaining: 0.05 });
      c.asgCooldown = 1000;
      updateAutoscaling(c, 0.1);
      expect(c.instances).toBe(2);
      expect(c.smoothedLoad).toBeCloseTo(0.2, 12);

      c.warming.push({ remaining: 0.05 });
      updateAutoscaling(c, 0.1);
      expect(c.instances).toBe(3);
      expect(c.smoothedLoad).toBeCloseTo(0.4 / 3, 12);
    });
  }

  it("a retire puts the work back on fewer instances", () => {
    const c = asgIn("survival");
    c.instances = 4;
    pin(c, { smoothed: 0.1 }); // three left behind would read 0.133: retire
    tick(c, ASG.survivalScaleInSustainSec + 0.2);
    expect(c.instances).toBe(3);
    expect(c.smoothedLoad).toBeCloseTo((0.1 * 4) / 3, 12);
  });

  it("turning ASG off folds the whole fleet's load onto one instance", () => {
    const c = asgIn("sandbox");
    c.instances = 4;
    pin(c, { smoothed: 0.1 });
    toggleAutoscaling(c);
    expect(c.instances).toBe(1);
    expect(c.smoothedLoad).toBeCloseTo(0.4, 12);
  });

  it("is what Service.update's mean converges to on the new fleet", () => {
    // The point of the rescale: right after a fleet change the mean already
    // reads the new fleet's load instead of drifting there over ~2.5 s.
    resetWorld({ gameMode: "survival" });
    const c = place("compute");
    toggleAutoscaling(c);
    // Six jobs in the node, whatever the fleet: on one instance of capacity
    // 4 that is totalLoad 6 / 8, on two 6 / 16.
    Object.defineProperty(c, "totalLoad", {
      get() {
        return 6 / (c.config.capacity * (c.instances || 1) * 2);
      },
      configurable: true,
    });
    c.smoothedLoad = 6 / 8; // settled on one instance
    c.warming.push({ remaining: 0.05 });
    c.asgCooldown = 1000;
    updateAutoscaling(c, 0.1);
    expect(c.instances).toBe(2);
    expect(c.smoothedLoad).toBeCloseTo(c.totalLoad, 12);
  });
});

// ----------------------------------------------------- the survival ramp

// The reference board with its Compute on ASG.
function asgBoard() {
  const nodes = buildReferenceBoard();
  if (!toggleAutoscaling(nodes.compute)) throw new Error("ASG did not turn on");
  return nodes;
}

// The RPS ramp alone: traffic shifts, random events and DDoS spikes step the
// load (a shift at 0:40 raises Compute's share of the mix by up to a third in
// one frame), and a step is not a ramp. Restored whatever happens.
function withPlainRamp(fn) {
  const s = CONFIG.survival;
  const saved = [s.trafficShift.enabled, s.randomEvents.enabled, s.maliciousSpike.enabled];
  s.trafficShift.enabled = false;
  s.randomEvents.enabled = false;
  s.maliciousSpike.enabled = false;
  try {
    return fn();
  } finally {
    [s.trafficShift.enabled, s.randomEvents.enabled, s.maliciousSpike.enabled] = saved;
  }
}

function firstBoot(seed) {
  return withPlainRamp(() => {
    let boot = null;
    let peakBefore = 0;
    let failuresBefore = 0;
    runSurvival({
      seed,
      capSec: 150,
      board: asgBoard,
      onFrame: (state) => {
        if (boot) return;
        const c = state.services.find((s) => s.type === "compute");
        const util = c.smoothedLoad * 2;
        if (c.warming.length > 0) {
          boot = { t: state.elapsedGameTime, util, rps: state.currentRPS };
        } else {
          peakBefore = Math.max(peakBefore, util);
          failuresBefore = totalFailures();
        }
      },
    });
    return { seed, boot, peakBefore, failuresBefore };
  });
}

describe("on the survival ramp, scale-out begins before util 0.90", () => {
  it("the first boot comes while the Compute is still under the knee's 90% onset", () => {
    const seeds = SWEEP ? seedsOf(32) : SEEDS.slice(0, 5);
    const runs = seeds.map(firstBoot);
    console.log(
      "\nfirst boot on the plain ramp (util = smoothedLoad x 2):\n" +
        runs
          .map(
            (r) =>
              `  0x${r.seed.toString(16).padStart(4, "0")}  t ${r.boot?.t.toFixed(1)} s` +
              `  ${r.boot?.rps.toFixed(1)} rps  util ${r.boot?.util.toFixed(2)}` +
              `  peak before ${r.peakBefore.toFixed(2)}  failures before ${r.failuresBefore}`
          )
          .join("\n")
    );
    for (const r of runs) {
      expect(r.boot, `seed ${r.seed} never scaled out`).not.toBeNull();
      expect(r.peakBefore).toBeLessThan(CONFIG.load.failureOnsetUtil);
      expect(r.boot.util).toBeLessThan(CONFIG.load.failureOnsetUtil);
      // ...and over the target, so it is the utilization that booted it.
      expect(r.boot.util).toBeGreaterThan(ASG.survivalTargetUtil * 2);
      // Under the onset the knee drops nothing, so nothing has failed yet.
      expect(r.failuresBefore).toBe(0);
    }
  }, RUN_TIMEOUT_MS);
});

// ------------------------------------------------------ the steady flap

// Hold the board at one RPS in survival (no ramp, no events) and list the
// game times of every scaling action the Compute's fleet takes.
function scalingActionsAt(rps, seed, seconds = 180, dt = 0.1) {
  resetWorld({ money: 1e9, gameMode: "survival" });
  vi.spyOn(Math, "random").mockImplementation(mulberry32(seed));
  try {
    const { compute } = asgBoard();
    STATE.currentRPS = rps;
    STATE.trafficDistribution = { ...REFERENCE_MIX };
    const times = [];
    let last = compute.lastScaleAt;
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      frame(dt);
      if (compute.lastScaleAt !== last) {
        last = compute.lastScaleAt;
        times.push(last);
      }
    }
    return times;
  } finally {
    vi.restoreAllMocks();
  }
}

describe("at a steady 5 rps the 1<->2 flap is gone", () => {
  // 4 and 6 rps ride along: the flap lived across that whole range.
  for (const rps of [4, 5, 6]) {
    it(`${rps} rps: at most one scaling action per 20 s, for 180 s`, () => {
      const seeds = SWEEP ? seedsOf(16) : SEEDS.slice(0, 5);
      const runs = seeds.map((seed) => ({ seed, times: scalingActionsAt(rps, seed) }));
      console.log(
        `\nscaling actions at a steady ${rps} rps:\n` +
          runs
            .map((r) => `  0x${r.seed.toString(16).padStart(4, "0")}  ${r.times.map((t) => t.toFixed(1)).join(", ") || "none"}`)
            .join("\n")
      );
      for (const { seed, times } of runs) {
        for (let i = 1; i < times.length; i++) {
          expect(times[i] - times[i - 1], `seed ${seed}: ${times.join(", ")}`).toBeGreaterThanOrEqual(20);
        }
      }
      if (rps >= 5) {
        // ...and not by standing still: at 5 rps the Compute sits at about
        // 63% of capacity and the mean's jitter reaches 75%, so every seed
        // grows to two instances once and stays there.
        expect(runs.every((r) => r.times.length >= 1)).toBe(true);
      }
    }, RUN_TIMEOUT_MS);
  }
});

// ------------------------------------------------- campaign is unchanged

// Level 16 is the campaign's ASG level: its pre-built Compute is the one the
// player turns AUTO on (it is not in the palette). Its fleet decisions were
// recorded on e977d04, BEFORE this step, with the same harness and seeds:
// "time:ready+warming" at every change of the fleet.
const L16_MAIN = {
  1: { outcome: "win", elapsed: 67.0, failures: 31, fleet: "62.6:1+1 65.6:2+0" },
  2: { outcome: "win", elapsed: 69.0, failures: 34, fleet: "18.9:1+1 21.9:2+0 26.6:1+0 63.5:1+1 66.5:2+0" },
  3: { outcome: "win", elapsed: 71.0, failures: 47, fleet: "27.0:1+1 30.0:2+0 38.2:1+0 57.0:1+1 60.0:2+0 62.7:1+0" },
  42: { outcome: "win", elapsed: 61.0, failures: 12, fleet: "31.7:1+1 34.7:2+0 38.1:1+0" },
};

function playL16(seed, { auto }) {
  const changes = [];
  const r = play(16, seed, () => {
    const c = svc("compute");
    if (auto) toggleAutoscaling(c);
    const update = c.update.bind(c);
    let key = `${c.instances}+${c.warming.length}`;
    c.update = (dt) => {
      update(dt);
      const now = `${c.instances}+${c.warming.length}`;
      if (now !== key) {
        changes.push(`${STATE.elapsedGameTime.toFixed(1)}:${now}`);
        key = now;
      }
    };
  });
  return { ...r, fleet: changes.join(" ") };
}

describe("campaign ASG decisions are unchanged: Level 16", () => {
  for (const [seed, main] of Object.entries(L16_MAIN)) {
    it(`seed ${seed}: AUTO on wins with main's exact fleet`, () => {
      const r = playL16(Number(seed), { auto: true });
      expect(r.outcome).toBe(main.outcome);
      expect(r.elapsed).toBeCloseTo(main.elapsed, 6);
      expect(r.failures).toBe(main.failures);
      expect(r.fleet).toBe(main.fleet);
    }, SHORT_TIMEOUT_MS);
  }

  it("...and AUTO off still loses: the lesson is load-bearing", () => {
    for (const seed of [1, 2, 3]) {
      expect(playL16(seed, { auto: false }).outcome).toBe("lose");
    }
  }, RUN_TIMEOUT_MS);
});
