// The survival-run harness (v3.2 "On Call", phase A unit 1).
//
// reference-board.mjs holds the board at ONE fixed RPS and measures a minute.
// That answers "where does this board break", not "how long does a run last",
// and the On Call work is judged on the second question: time to game over,
// how low reputation sinks, how many failures a minute the player sees, and
// how many decisions a player has to make. So this file plays a whole
// SURVIVAL run, start to game over, with nobody at the keyboard unless a test
// plugs a bot in.
//
// It plays the game, not a model of it:
//
//   - The run starts through the REAL resetGame("survival"), so every per-run
//     field the game resets (events, shifts, spikes, metrics, resilience, and
//     whatever later units add) is reset here the same way, for free.
//   - Each frame is survivalFrame() below: the sim-relevant work of game.js
//     animate(), in animate()'s order, with animate()'s scaling. The ramp is
//     the real calculateTargetRPS + smoothTowardsRPS from game.js (the
//     interpolated milestones of #245, not a stepped copy), and the events,
//     shifts, spikes, inference staging and auto-repair are the real functions.
//   - The game-over rule is animate()'s: reputation <= 0 or money <= -1000.
//
// What it pins, so a run is a measurement and not an anecdote:
//
//   - dt is 0.1 game seconds per frame (SURVIVAL_DT), always.
//   - Math.random is mulberry32(seed) for the whole run, pinned AFTER the reset
//     and BEFORE the board, so service ids, the traffic mix, the event rolls
//     and every failure roll come from the seed. Same seed, same run.
//   - The board is GRANTED, not bought: it is built with a bottomless wallet,
//     then the run starts with `money` in the bank (default: the survival
//     start budget). The reference board costs more than that budget, and the
//     question here is how long a board lasts, not whether it was affordable.
//   - The traffic mix defaults to REFERENCE_MIX, for the reason that file
//     gives: a balance tweak to survival's starting mix must not silently move
//     every baseline. Pass mix: CONFIG.survival.trafficDistribution for the
//     shipped opening mix.
//
// Where this differs from animate(), on purpose:
//
//   - DOM-only and camera-only steps are skipped (HUD text, rings, health
//     list, event-bar timer, finance panel, smart hints, metrics panel,
//     failure badges, tooltip refresh, keyboard pan). None of them writes sim
//     state. metricsTick IS kept: it is observation, but a later bot reads it.
//   - The autoscaler is not a separate step: animate() has none. It runs
//     inside Service.update (updateAutoscaling), so it runs here the same way.
//   - Achievements are not ticked. A test that needs them can do it from
//     onFrame.
//
// The bot hook: bot(STATE, ctx) runs once per simulated second, after that
// second's last frame and only while the run is alive, with the LIVE STATE.
// That is where a player would act: between frames. ctx.t is the whole number
// of seconds elapsed; ctx.decide(kind) records one player decision with its
// time, so a later unit can report decisions per 10 minutes without each bot
// inventing its own counter.
//
// The On Call pager (src/sim/pager.js, phase A unit 5) is ticked where
// animate() ticks it, after the random events. It is OFF in the game for
// players (CONFIG.pager.enabled; only the ?oncall=1 preview switch turns it
// on in a browser tab), so a run follows the game unless it says otherwise: `pager: true` turns it on for that run only (after the
// reset, through STATE.pager.enabled), `pager: false` forces it off, and
// leaving it out keeps whatever the game's reset chose. The players that
// ship here: IdleBot, who never touches the board, PagerBot, who answers
// every page, the memory leak and (phase B unit 8) Node down, and (phase B
// unit 11) RunbookPagerBot and RunbookTrustingBot, PagerBot until they buy
// the Auto-restart runbook, which then answers leaks for them.

import { STATE, CONFIG, resetWorld } from "./sim-world.mjs";
import {
  buildReferenceBoard,
  mulberry32,
  REFERENCE_MIX,
  totalFailures,
} from "./reference-board.mjs";
import { vi } from "vitest";
import { calculateTargetRPS, resetGame, smoothTowardsRPS } from "../../game.js";
import { spawnRequest } from "../../src/core/actions.js";
import {
  updateInferenceStaging,
  updateMaliciousSpike,
  updateRandomEvents,
  updateTrafficShift,
} from "../../src/core/events.js";
import { getAutoRepairUpkeep, processAutoRepair } from "../../src/core/economy.js";
import { metricsTick } from "../../src/core/metrics.js";
import {
  buyRunbook,
  repairNow,
  repairSlowly,
  replaceNode,
  restartNode,
  restartRolls,
  runbookBlocker,
  updatePager,
} from "../../src/sim/pager.js";
import { isRoutable } from "../../src/sim/circuit-breaker.js";

export { STATE, CONFIG };

// Pinned frame length. 0.1 s is also animate()'s own ceiling on one frame at
// 1x (it clamps the raw dt to 100 ms before applying timeScale).
export const SURVIVAL_DT = 0.1;

// animate()'s game-over thresholds (game.js, the survival block after the
// failures panel). Named here so a report can say WHICH line was crossed.
export const GAME_OVER_REPUTATION = 0;
export const GAME_OVER_MONEY = -1000;

// The player who never touches the board.
export const IdleBot = () => {};

// How long PagerBot takes to answer a page, in game seconds after it opens.
// The plan asks for "within 10 s of the warning"; 5 s is the middle of that
// window, and a FIXED delay keeps the bot from drawing on Math.random, so an
// IdleBot run and a PagerBot run of one seed share every draw up to the
// first fix.
export const PAGER_BOT_REACT_SEC = 5;

/**
 * Whether `service` has a REDUNDANT SIBLING right now: another node of its
 * type, routable, that something upstream of `service` (a node, or the
 * Internet) is also wired to, so that upstream already has somewhere else to
 * send the traffic. A player's reading of the board, for PagerBot's Node
 * down answer; the sim itself never asks it (routing decides what a down
 * node costs, see src/sim/pager.js).
 */
export function hasRedundantSibling(service, state = STATE) {
  const upstreams = [
    state.internetNode,
    ...state.services.filter((s) => s !== service),
  ].filter((u) => u?.connections?.includes(service.id));
  return state.services.some(
    (s) =>
      s !== service &&
      s.type === service.type &&
      isRoutable(s) &&
      upstreams.some((u) => u.connections.includes(s.id))
  );
}

// The player who answers every page, the plan's way. A memory leak: Restart
// when the paged node is an ASG fleet of 2+ ready instances (a rolling
// restart is free, keeps the node routable and, with its surge instance, its
// capacity; at the ASG's cap it has no surge and the instances left must
// carry the load: see the go/no-go notes in tests/sim/pager.test.mjs),
// otherwise Replace (no downtime, the build price), and Restart anyway when
// Replace is not affordable. Node down: Repair slowly (free) when the node
// has a redundant sibling, otherwise Repair now (5 s, the repair price), and
// slowly anyway when that is not affordable. One decision per fix, recorded
// through ctx.decide.
export function PagerBot(state, ctx) {
  answerPages(state, ctx);
}

// The players who buy the Auto-restart runbook (phase B unit 11). Until they
// own it they are PagerBot. They buy it at the first second they can
// (runbookBlocker() is null: an On Call run, a Load Balancer on the board,
// the money) once a leak page has opened, which is when the stack offers it
// to a player with Monitoring; PagerBot hears every page when it opens, so
// that is their offer too. The purchase is one decision, "runbook". After it
// they answer Node down as PagerBot does, and differ on the leaks:
//   RunbookPagerBot leaves a leak to the runbook where the runbook's restart
//     rolls (restartRolls: an ASG fleet of 2+ ready instances, no downtime),
//     and still answers a leak on a lone node itself (Replace), because there
//     the runbook's restart is 6 s offline. The player the measurement in
//     tests/sim/pager.test.mjs (B11) is about.
//   RunbookTrustingBot leaves every leak to the runbook, lone nodes too.
export function RunbookPagerBot(state, ctx) {
  buyRunbookOnce(state, ctx);
  answerPages(state, ctx, (page, service) => !(state.pager?.runbook && restartRolls(service)));
}

export function RunbookTrustingBot(state, ctx) {
  buyRunbookOnce(state, ctx);
  answerPages(state, ctx, () => !state.pager?.runbook);
}

function buyRunbookOnce(state, ctx) {
  const pager = state.pager;
  if (!pager || pager.runbook) return;
  if (pager.pages.some((p) => p.kind === "leak")) ctx.leakSeen = true;
  if (ctx.leakSeen && runbookBlocker() === null && buyRunbook()) ctx.decide("runbook");
}

// PagerBot's answers to the open pages. `answerLeak(page, service)`, when
// given, says whether to answer a leak page (else it is left alone).
function answerPages(state, ctx, answerLeak = null) {
  for (const page of [...(state.pager?.pages || [])]) {
    if (page.phase === "restarting" || page.phase === "repairing") continue;
    if (state.elapsedGameTime - page.openedAt < PAGER_BOT_REACT_SEC - 1e-6) continue;
    const service = state.services.find((s) => s.id === page.serviceId);
    if (!service) continue;
    if (page.kind === "leak" && answerLeak && !answerLeak(page, service)) continue;
    if (page.kind === "down") {
      const spare = hasRedundantSibling(service, state);
      if (!spare && repairNow(service)) ctx.decide("repair-now");
      else if (repairSlowly(service)) ctx.decide("repair-slow");
      continue;
    }
    const fleet = service.asgEnabled && (service.instances || 1) >= 2;
    if (fleet && restartNode(service)) ctx.decide("restart");
    else if (!fleet && replaceNode(service)) ctx.decide("replace");
    else if (restartNode(service)) ctx.decide("restart");
  }
}

/**
 * One frame of animate()'s simulation work, in animate()'s order.
 * Returns the game-over reason ("reputation" | "money") on the frame the run
 * ends, null otherwise. Like animate(), it sets STATE.isRunning = false then.
 */
export function survivalFrame(dt = SURVIVAL_DT) {
  STATE.elapsedGameTime += dt;
  // window.campaign.tick(dt) comes next in animate(); a survival run has no
  // active campaign, so it is a no-op and is not called.

  STATE.services.forEach((s) => s.update(dt));
  // animate() iterates the live array, as this does. That visits exactly the
  // requests present when the loop starts: forEach never reaches elements
  // appended after it begins, and removeRequest() swaps in a filtered copy
  // rather than splicing this one.
  STATE.requests.forEach((r) => r.update(dt));

  STATE.spawnTimer += dt;
  const effectiveRPS =
    STATE.currentRPS * (STATE.intervention?.trafficBurstMultiplier || 1.0);
  if (effectiveRPS > 0) {
    const spawnInterval = 1 / effectiveRPS;
    while (STATE.spawnTimer >= spawnInterval) {
      STATE.spawnTimer -= spawnInterval;
      spawnRequest();
    }
    // The survival ramp, exactly as animate() applies it: inside the
    // effectiveRPS > 0 branch, after the spawner, on game-scaled dt.
    if (STATE.gameMode === "survival") {
      const targetRPS = calculateTargetRPS(STATE.elapsedGameTime);
      STATE.currentRPS = smoothTowardsRPS(STATE.currentRPS, targetRPS, dt);
      STATE.currentRPS = Math.min(STATE.currentRPS, CONFIG.survival.maxRPS);
    }
  }

  updateMaliciousSpike(dt);
  updateInferenceStaging();
  updateTrafficShift(dt);
  updateRandomEvents(dt);
  updatePager(dt);
  processAutoRepair(dt);
  metricsTick(dt);

  // Auto-repair is billed in animate(), not in processAutoRepair().
  const autoRepairCost = getAutoRepairUpkeep();
  if (autoRepairCost > 0 && STATE.upkeepEnabled) {
    const cost = autoRepairCost * dt;
    STATE.money -= cost;
    if (STATE.finances) STATE.finances.expenses.autoRepair += cost;
  }

  STATE.reputation = Math.min(100, STATE.reputation);

  if (STATE.gameMode === "survival") {
    if (STATE.reputation <= GAME_OVER_REPUTATION) {
      STATE.isRunning = false;
      return "reputation";
    }
    if (STATE.money <= GAME_OVER_MONEY) {
      STATE.isRunning = false;
      return "money";
    }
  }
  return null;
}

/**
 * Start a survival run the way the game does, with a board on it, and pin
 * Math.random to the seed. Returns the board builder's result (the reference
 * board returns its nodes by role) and the function that unpins Math.random;
 * call it when the run is over. runSurvival() does all of this for you; this
 * is for a test that drives survivalFrame() itself.
 */
export function startSurvivalRun({
  seed = 0x5eed,
  board = buildReferenceBoard,
  mix = REFERENCE_MIX,
  money = CONFIG.survival.startBudget,
  autoRepair = false,
  pager,
} = {}) {
  // resetWorld destroys the last run's entities properly (resetGame only
  // drops them from the scene groups); resetGame then applies the real
  // survival start on top.
  resetWorld({ money: 1e9, gameMode: "survival" });
  // A nonzero animationId keeps resetGame from starting the real
  // requestAnimationFrame loop beside this one.
  const prevAnimationId = STATE.animationId;
  STATE.animationId = prevAnimationId || 1;
  resetGame("survival");
  STATE.animationId = prevAnimationId;
  if (pager !== undefined) STATE.pager.enabled = !!pager;
  // resetGame parks the clock at timeScale 0, as a real run waits for Play.
  // The breaker, autoscaler and metrics freeze at 0, so press Play.
  STATE.timeScale = 1;
  // The bottomless wallet the board is built from (see the header).
  STATE.money = 1e9;

  // Pinned AFTER the reset, so whatever the reset draws cannot shift the
  // stream, and BEFORE the board, so service ids come from the seed too.
  const random = vi.spyOn(Math, "random").mockImplementation(mulberry32(seed));
  const restoreRandom = () => random.mockRestore();
  try {
    const nodes = board();
    // A silently empty board would report a run that only measures the
    // Internet node failing its own traffic.
    if (!STATE.services.length) {
      throw new Error("survival run: the board did not build");
    }
    STATE.money = money;
    STATE.trafficDistribution = { ...mix };
    STATE.autoRepairEnabled = !!autoRepair;
    if (!STATE.currentRPS) throw new Error("survival run: no starting RPS");
    return { nodes, restoreRandom };
  } catch (err) {
    restoreRandom();
    throw err;
  }
}

/**
 * Play one survival run to game over or to capSec, whichever comes first.
 *
 * Report (raw numbers; format them for printing, compare them for
 * determinism):
 *   survived            reached capSec without a game over
 *   endSec              game time when the run ended (game over or cap)
 *   timeToGameOverSec   endSec if it ended in a game over, else null
 *   endReason           "reputation" | "money" | null
 *   minReputation       lowest reputation seen at the end of any frame
 *   failures            STATE.failures summed over traffic types
 *   failuresPerMin      failures / minutes played
 *   failuresByMinute    failures in each game minute, [0] = 0:00-0:59
 *   decisions           [{ t, kind }] recorded by the bot through ctx.decide
 *   pages               the pager's run tally: { opened, fixed, fixSecTotal,
 *                       crashes } (all 0 while the pager is off)
 */
export function runSurvival({
  seed = 0x5eed,
  capSec = 25 * 60,
  board = buildReferenceBoard,
  mix = REFERENCE_MIX,
  money = CONFIG.survival.startBudget,
  autoRepair = false,
  pager,
  bot = null,
  onFrame = null,
} = {}) {
  const { nodes, restoreRandom } = startSurvivalRun({
    seed,
    board,
    mix,
    money,
    autoRepair,
    pager,
  });
  try {
    const dt = SURVIVAL_DT;
    const framesPerSecond = Math.round(1 / dt);
    const framesPerMinute = framesPerSecond * 60;
    const totalFrames = Math.round(capSec / dt);

    const decisions = [];
    const ctx = {
      nodes,
      t: 0,
      decide(kind = "action") {
        decisions.push({ t: ctx.t, kind });
      },
    };

    let endReason = null;
    let minReputation = STATE.reputation;
    let minMoney = STATE.money;
    let peakRPS = STATE.currentRPS;
    let lastFailures = totalFailures();
    const failuresByMinute = [];

    for (let n = 1; n <= totalFrames; n++) {
      endReason = survivalFrame(dt);

      if (STATE.reputation < minReputation) minReputation = STATE.reputation;
      if (STATE.money < minMoney) minMoney = STATE.money;
      if (STATE.currentRPS > peakRPS) peakRPS = STATE.currentRPS;

      const failures = totalFailures();
      const minute = Math.floor((n - 1) / framesPerMinute);
      while (failuresByMinute.length <= minute) failuresByMinute.push(0);
      failuresByMinute[minute] += failures - lastFailures;
      lastFailures = failures;

      if (onFrame) onFrame(STATE, n);
      if (endReason) break;

      if (bot && n % framesPerSecond === 0) {
        ctx.t = n / framesPerSecond;
        bot(STATE, ctx);
      }
    }

    const endSec = STATE.elapsedGameTime;
    const failures = totalFailures();
    return {
      seed,
      capSec,
      survived: endReason === null,
      endSec,
      timeToGameOverSec: endReason ? endSec : null,
      endReason,
      minReputation,
      endReputation: STATE.reputation,
      minMoney,
      endMoney: STATE.money,
      failures,
      failuresPerMin: endSec > 0 ? failures / (endSec / 60) : 0,
      failuresByMinute,
      processed: STATE.requestsProcessed,
      score: STATE.score.total,
      peakRPS,
      decisions,
      pages: { ...STATE.pager.stats },
    };
  } finally {
    restoreRandom();
  }
}

/** Game seconds as m:ss.s, the precision a ±20% time-to-death gate needs. */
export function formatGameTime(sec) {
  // Round to tenths first: elapsedGameTime sums 0.1 per frame and drifts just
  // under whole minutes (1499.99999... at the 25:00 cap), which would print
  // as "24:60.0".
  const tenths = Math.round(sec * 10);
  const m = Math.floor(tenths / 600);
  const rest = ((tenths - m * 600) / 10).toFixed(1).padStart(4, "0");
  return `${m}:${rest}`;
}

/** One row of a printable outcome table. */
export function formatRun(r) {
  const seed = `0x${r.seed.toString(16).padStart(4, "0")}`;
  const end = r.survived
    ? `survived ${formatGameTime(r.endSec)}`
    : `over ${formatGameTime(r.endSec)} (${r.endReason})`;
  return (
    `${seed}  ${end.padEnd(26)}` +
    ` minRep ${r.minReputation.toFixed(1).padStart(6)}` +
    ` fail/min ${r.failuresPerMin.toFixed(1).padStart(6)}` +
    ` fails ${String(r.failures).padStart(5)}` +
    ` served ${String(r.processed).padStart(6)}` +
    ` peakRPS ${r.peakRPS.toFixed(1).padStart(5)}`
  );
}
