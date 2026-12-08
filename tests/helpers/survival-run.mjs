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
// inventing its own counter. A bot with an eachFrame(STATE, ctx) property
// (ScriptBot's build script) also has that called after EVERY frame while the
// run is alive, before that second's bot call; what it buys it logs in
// ctx.builds, which the report returns as `builds`.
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
// the Auto-restart runbook, which then answers leaks for them. Phase C unit
// 1 adds PagerBot's reaction delay (makePagerBot({ reactSec })), a second
// way to hear a page (HEARING, below), and the competent player of the 20:00
// target: ScriptBot, who grows the on-call board from $500 on a fixed build
// script and answers what it hears, and ScriptIdle, the same script with
// nobody answering (THE BUILD SCRIPT, below).
//
// The boards the On Call tables play: onCallBoard() and
// redundantOnCallBoard(), here since phase C unit 1 so the build script
// wires its second ALB and Compute exactly as the redundant board does
// (wireOnCallRedundancy).
//
// HEARING. A bot answers a page reactSec after it HEARS of it, and there are
// two ways to hear:
//   "state"   the page is heard when it opens: the bot reads STATE.pager
//             itself, as a player with Monitoring would. PagerBot and the
//             runbook bots hear this way (every pinned table is theirs).
//   "notice"  the page is heard once pageNotice() (src/sim/pager.js) says it
//             reached the player: at once with Monitoring and for Node down,
//             at its first failures for a leak with no Monitoring on the
//             board. The bot looks once a second, so it hears at the first
//             of its seconds at which the notice is there, and answers
//             reactSec after that second. With Monitoring the two ways answer
//             at the same second (a page opened at 243.7 is answered at 249
//             either way). ScriptBot hears this way.

import { STATE, CONFIG, connect, place, resetWorld } from "./sim-world.mjs";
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
  pageNotice,
  repairNow,
  repairSlowly,
  replaceNode,
  restartNode,
  restartSurges,
  runbookBlocker,
  runbookCost,
  runbookOffered,
  updatePager,
} from "../../src/sim/pager.js";
import { isRoutable } from "../../src/sim/circuit-breaker.js";
import { toggleAutoscaling } from "../../src/sim/autoscaling.js";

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

// How long PagerBot takes to answer a page, in game seconds after it opens
// (after it hears of it, for a bot that hears through pageNotice). The plan
// asks for "within 10 s of the warning"; 5 s is the middle of that window,
// and a FIXED delay keeps the bot from drawing on Math.random, so an IdleBot
// run and a PagerBot run of one seed share every draw up to the first fix.
// It is the default of every bot's reactSec (makePagerBot, makeScriptBot);
// phase C measures other delays with that parameter, never by changing this.
export const PAGER_BOT_REACT_SEC = 5;

/**
 * Whether `service` has a REDUNDANT SIBLING right now: another node of its
 * type, routable, with no open page of its own, that something upstream of
 * `service` (a node, or the Internet) is also wired to, so that upstream
 * already has somewhere else to send the traffic. A player's reading of the
 * board, for the bots' Node down answer; the sim itself never asks it
 * (routing decides what a down node costs, see src/sim/pager.js).
 *
 * A sibling with a page of its own does not count (phase C unit 1): it is
 * routable now, but a leak is heading for its crash and a player cannot
 * lean on it for the 60 s of a free repair. (A sibling that is down is not
 * routable, so it never counted.)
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
      !s.page &&
      isRoutable(s) &&
      upstreams.some((u) => u.connections.includes(s.id))
  );
}

// Whether a leaking node is a fleet PagerBot restarts rather than replaces:
// an ASG fleet of 2+ ready instances.
const isFleet = (service) => !!service.asgEnabled && (service.instances || 1) >= 2;

/**
 * The player who answers every page, the plan's way, reactSec game seconds
 * after it hears of it (HEARING in the header; "state" unless `hearing`
 * says "notice"). A memory leak: Restart when the paged node is an ASG fleet
 * of 2+ ready instances (a rolling restart is free, keeps the node routable
 * and, with its surge instance, its capacity; at the ASG's cap it has no
 * surge and the instances left must carry the load: see the go/no-go notes
 * in tests/sim/pager.test.mjs), otherwise Replace (no downtime, the build
 * price), and Restart anyway when Replace is not affordable. Node down:
 * Repair slowly (free) when the node has a redundant sibling, otherwise
 * Repair now (5 s, the repair price), and slowly anyway when that is not
 * affordable. One decision per fix, recorded through ctx.decide.
 */
export function makePagerBot({ reactSec = PAGER_BOT_REACT_SEC, hearing = "state" } = {}) {
  return function PagerBot(state, ctx) {
    answerPages(state, ctx, { reactSec, hearing });
  };
}

// PagerBot as every pinned table plays it: 5 s, hearing a page when it opens.
export const PagerBot = makePagerBot();

// The players who buy the Auto-restart runbook (phase B unit 11). Until they
// own it they are PagerBot. They buy it at the first second they can
// (runbookBlocker() is null: an On Call run, a Load Balancer on the board,
// the money) once a leak page has opened, which is when the stack offers it
// to a player with Monitoring; PagerBot hears every page when it opens, so
// that is their offer too. The purchase is one decision, "runbook". After it
// they answer Node down as PagerBot does, and differ on the leaks:
//   RunbookPagerBot leaves a leak to the runbook where the runbook will take
//     it, and answers the rest itself, as PagerBot. Since phase C unit 5 the
//     runbook takes a leak at its alert only where there is a spare
//     (restartSurges: an ASG fleet of 2+ with room for the surge instance)
//     and holds everywhere else (page.runbookHeld), so the bot leaves a page
//     that is not held on a node where the restart surges, and answers a
//     lone node, a fleet at the cap and a held page. (Before C5 it left
//     every fleet of 2+ to the runbook, restartRolls, and answered lone
//     nodes, where the runbook's restart was 6 s offline.) The player the
//     measurement in tests/sim/pager.test.mjs (B11) is about.
//   RunbookTrustingBot leaves every leak to the runbook, lone nodes and held
//     pages too: what the runbook holds, nobody answers.
export function RunbookPagerBot(state, ctx) {
  buyRunbookOnce(state, ctx);
  answerPages(state, ctx, {
    answerLeak: (page, service) => !(state.pager?.runbook && !page.runbookHeld && restartSurges(service)),
  });
}

export function RunbookTrustingBot(state, ctx) {
  buyRunbookOnce(state, ctx);
  answerPages(state, ctx, { answerLeak: () => !state.pager?.runbook });
}

function buyRunbookOnce(state, ctx) {
  const pager = state.pager;
  if (!pager || pager.runbook) return;
  if (pager.pages.some((p) => p.kind === "leak")) ctx.leakSeen = true;
  if (ctx.leakSeen && runbookBlocker() === null && buyRunbook()) ctx.decide("runbook");
}

// When the bot heard of `page` (HEARING in the header), or null while it has
// not. "state" hears it when it opens; "notice" at the first of the bot's
// seconds at which pageNotice() has it, remembered per page for the run (a
// page once heard stays heard, even if Monitoring is removed after).
function heardAt(state, ctx, page, hearing) {
  if (hearing === "state") return page.openedAt;
  if (hearing !== "notice") throw new Error(`unknown hearing mode: ${hearing}`);
  const heard = (ctx.heardAt ??= new WeakMap());
  if (!heard.has(page)) {
    if (!pageNotice(page)) return null;
    heard.set(page, state.elapsedGameTime);
  }
  return heard.get(page);
}

// The bots' answers to the open pages, each reactSec after it was heard.
// Options:
//   reactSec     seconds from hearing to answering (PAGER_BOT_REACT_SEC)
//   hearing      "state" or "notice" (HEARING in the header)
//   answerLeak   (page, service) => whether to answer a leak page at all
//                (else it is left alone); every leak when not given
//   restartFirst (service) => whether a leak is Restarted rather than
//                Replaced: PagerBot's isFleet, ScriptBot's restartSurges.
//                Replace falls back to Restart when it is not affordable.
function answerPages(
  state,
  ctx,
  { reactSec = PAGER_BOT_REACT_SEC, hearing = "state", answerLeak = null, restartFirst = isFleet } = {}
) {
  for (const page of [...(state.pager?.pages || [])]) {
    if (page.phase === "restarting" || page.phase === "repairing") continue;
    const heard = heardAt(state, ctx, page, hearing);
    if (heard === null) continue;
    if (state.elapsedGameTime - heard < reactSec - 1e-6) continue;
    const service = state.services.find((s) => s.id === page.serviceId);
    if (!service) continue;
    if (page.kind === "leak" && answerLeak && !answerLeak(page, service)) continue;
    if (page.kind === "down") {
      const spare = hasRedundantSibling(service, state);
      if (!spare && repairNow(service)) ctx.decide("repair-now");
      else if (repairSlowly(service)) ctx.decide("repair-slow");
      continue;
    }
    const restart = restartFirst(service);
    if (restart && restartNode(service)) ctx.decide("restart");
    else if (!restart && replaceNode(service)) ctx.decide("replace");
    else if (restartNode(service)) ctx.decide("restart");
  }
}

// ---------------------------------------------------------------- the boards

/**
 * The on-call board: the reference board as a player who kept building would
 * have it by minute ten. Compute at tier 3 on an ASG, Database, Cache and
 * Search at tier 3 (auto-repair is the run's own switch: the On Call tables
 * turn it on). It is the board #74 is about: with the pager off and nobody at
 * the keyboard it survives the 25:00 cap on every gate seed (random events
 * off; see the go/no-go table in tests/sim/pager.test.mjs).
 */
export function onCallBoard() {
  const nodes = buildReferenceBoard();
  for (const key of ["compute", "db", "cache", "search"]) {
    nodes[key].upgrade();
    nodes[key].upgrade();
  }
  if (!toggleAutoscaling(nodes.compute)) throw new Error("ASG did not turn on");
  return nodes;
}

/**
 * Wire whatever of the on-call board's redundancy is on it: a second ALB
 * (`alb2`) behind the WAF, a second Compute (`c2`) with its own ASG, every
 * ALB wired to every Compute, and the second Compute to the Cache, Database,
 * S3 and Search the first one uses. Idempotent (a link already there is
 * left alone), so the build script calls it after each purchase and
 * redundantOnCallBoard() once with both: the links come out in the same
 * order either way.
 */
export function wireOnCallRedundancy({ waf, alb, compute, cache, db, s3, search, alb2 = null, c2 = null }) {
  if (alb2 && !waf.connections.includes(alb2.id)) connect(waf, alb2);
  const lbs = [alb, alb2].filter(Boolean);
  const computes = [compute, c2].filter(Boolean);
  for (const lb of lbs) {
    for (const c of computes) if (!lb.connections.includes(c.id)) connect(lb, c);
  }
  if (c2) {
    for (const x of [cache, db, s3, search]) if (!c2.connections.includes(x.id)) connect(c2, x);
    if (!c2.asgEnabled && !toggleAutoscaling(c2)) throw new Error("ASG did not turn on");
  }
}

/**
 * The on-call board with the redundancy Node down's lesson asks for, free
 * from 0:00: a second ALB behind the WAF and a second Compute (tier 3, its
 * own ASG), each ALB wired to both. (Its WAF, CDN, Cache, Database, S3 and
 * Search are still single.) The ceiling of the phase C tables.
 */
export function redundantOnCallBoard() {
  const nodes = onCallBoard();
  const c2 = place("compute");
  c2.upgrade();
  c2.upgrade();
  const alb2 = place("alb");
  wireOnCallRedundancy({ ...nodes, alb2, c2 });
  return { ...nodes, c2, alb2 };
}

// ------------------------------------------------------- THE BUILD SCRIPT

/**
 * ScriptBot's build script (phase C unit 1; DIRECTION.md "The competent
 * player"): what it buys, in this order, each at the FIRST FRAME the money
 * covers its price plus SCRIPT_BUFFER, and only once the step before it has
 * landed. No thresholds, no heuristic: the money and the order decide. A
 * step may land on the same frame as the one before it when the money
 * covers both. `ready` is a step's own precondition besides the money (the
 * runbook has to be on offer first). Prices are read from CONFIG at the
 * frame, so the script follows a price change instead of copying it.
 *   monitoring   a Monitoring node ($75): every page reaches the player on
 *                time (pageNotice)
 *   alb2         a second ALB behind the WAF ($50), wired to the Compute
 *   compute2     a second Compute ($60), tier 1, its ASG on, wired as
 *                redundantOnCallBoard wires it (wireOnCallRedundancy)
 *   runbook      the Auto-restart runbook ($200), once it is offered
 *   compute2-t2  the second Compute to tier 2 ($100)
 *   compute2-t3  and to tier 3 ($160)
 */
export const SCRIPT_BUFFER = 100;

export const BUILD_SCRIPT = [
  {
    step: "monitoring",
    price: () => CONFIG.services.monitor.cost,
    buy: (built) => {
      built.monitor = place("monitor");
      return true;
    },
  },
  {
    step: "alb2",
    price: () => CONFIG.services.alb.cost,
    buy: (built, nodes) => {
      built.alb2 = place("alb");
      wireOnCallRedundancy({ ...nodes, alb2: built.alb2 });
      return true;
    },
  },
  {
    step: "compute2",
    price: () => CONFIG.services.compute.cost,
    buy: (built, nodes) => {
      built.c2 = place("compute");
      wireOnCallRedundancy({ ...nodes, alb2: built.alb2, c2: built.c2 });
      return true;
    },
  },
  {
    step: "runbook",
    price: () => runbookCost(),
    ready: () => runbookOffered(),
    buy: () => buyRunbook(),
  },
  {
    step: "compute2-t2",
    price: () => CONFIG.services.compute.tiers[1].cost,
    buy: (built) => upgradeTo(built.c2, 2),
  },
  {
    step: "compute2-t3",
    price: () => CONFIG.services.compute.tiers[2].cost,
    buy: (built) => upgradeTo(built.c2, 3),
  },
];

function upgradeTo(service, tier) {
  service.upgrade();
  return service.tier === tier;
}

// One frame of the build script: every step whose turn it is, whose
// precondition holds and whose price plus SCRIPT_BUFFER the money covers, in
// order, until one is not. Each landed step is logged in ctx.builds as
// { step, t, money } (the game time, and the money left after it).
function buildScript(state, ctx) {
  const script = (ctx.script ??= { next: 0, built: {} });
  while (script.next < BUILD_SCRIPT.length) {
    const step = BUILD_SCRIPT[script.next];
    if (step.ready && !step.ready()) return;
    if (state.money < step.price() + SCRIPT_BUFFER) return;
    if (!step.buy(script.built, ctx.nodes)) {
      throw new Error(`build script: ${step.step} did not land`);
    }
    (ctx.builds ??= []).push({ step: step.step, t: state.elapsedGameTime, money: state.money });
    script.next++;
  }
}

/**
 * ScriptBot (phase C unit 1): the competent player of the 20:00 target. It
 * starts on the on-call board with $500 like every table, follows the build
 * script above every frame (runSurvival's eachFrame hook) and, once a
 * second, answers every page it has heard of through pageNotice ("notice":
 * with its Monitoring, at once), reactSec after hearing it:
 *   a leak       Restart where restartSurges() (a fleet with room for its
 *                surge instance), else Replace, and Restart when Replace is
 *                not affordable (so at the ASG's cap, and on a lone or
 *                crashed node, it pays for a fresh node)
 *   Node down    Repair slowly when the node has a redundant sibling (of its
 *                type, routable, wired to the same upstream, no open page:
 *                hasRedundantSibling), else Repair now, and slowly when that
 *                is not affordable
 * ScriptIdle (`answer: false`) builds the same script, runbook included, and
 * never answers a page.
 * Since phase C unit 5 the runbook it buys meets every leak at its alert,
 * which with the bot's Monitoring is the frame the page opens, 5 s before the
 * bot would answer: it restarts a fleet with room for its surge instance and
 * holds anything else, a held page being the bot's (a Replace, as above).
 */
export function makeScriptBot({ answer = true, reactSec = PAGER_BOT_REACT_SEC } = {}) {
  const bot = function ScriptBot(state, ctx) {
    if (answer) answerPages(state, ctx, { reactSec, hearing: "notice", restartFirst: restartSurges });
  };
  bot.eachFrame = buildScript;
  return bot;
}

export const ScriptBot = makeScriptBot();
export const ScriptIdle = makeScriptBot({ answer: false });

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
 *   builds              [{ step, t, money }] what the bot's eachFrame bought
 *                       (ScriptBot's build script; [] for every other bot)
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
      builds: [],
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

      if (bot?.eachFrame) bot.eachFrame(STATE, ctx);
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
      builds: ctx.builds.map((b) => ({ ...b })),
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
