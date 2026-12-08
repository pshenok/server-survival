// The On Call pager (v3.2 "On Call", phase A unit 5): SURVIVAL's incidents.
//
// The rule of the release: the board fails a little before it fails a lot,
// and anything that breaks stays broken until you act. This file is the
// "stays broken" half. It schedules pages of two kinds: the MEMORY LEAK on
// Compute and Container nodes (from 3:00), and NODE DOWN on any service on
// the request path (from 5:00, phase B unit 8; it is what replaces the
// SERVICE_OUTAGE random event in On Call). The fixes are plain functions,
// restartNode() and replaceNode() for a leak, repairNow() and repairSlowly()
// for a node that is down, which a bot (the headless harness's PagerBot) or
// a page card (src/ui/oncall-ui.js) calls.
//
// OFF FOR PLAYERS (CONFIG.pager.enabled stays false) until On Call ships.
// The one way in is the PREVIEW SWITCH: `?oncall=1` in the page URL turns the
// pager on for SURVIVAL runs in that tab. It is read once, when this module
// loads (boot), and never persisted; resetPager() folds it in. Campaign and
// sandbox never page, whatever the URL: resetPager() leaves the pager off
// outside survival, and updatePager() checks the mode again every frame.
//
// A leak page, in game seconds (CONFIG.pager.leak):
//
//   warning     45 s   the notice. NO effect on the node at all.
//   failing     20 s   the node's capacity falls linearly to `floor` (25%)
//                      of itself. Nothing is failed by the pager here: a
//                      node with less capacity queues, its smoothed load
//                      climbs and the failure knee does the rest.
//   crashed      8 s   out of memory. The node is offline and EVERYTHING on
//                      it (queue, processing, and requests in the air to it)
//                      fails through failRequest(OOM) directly, never
//                      failOrPark: a DLQ must not hide a crash. It counts as
//                      an outage (STATE.resilience.outages), so the
//                      failover_proven trophy keeps a source.
//   then back to warning: the node comes back with its memory free and the
//   same leak, so the cycle repeats. A page never resolves itself, and
//   auto-repair (which restores HEALTH) does not touch it.
//
// The fixes:
//
//   restartNode   free. On an ASG fleet of 2+ ready instances it ROLLS,
//                 the way a real rolling update does with maxSurge 1:
//                   1. SURGE. One extra instance boots first, with the
//                      fleet's normal warmup (3 s Compute, 8 s Container)
//                      and billed like any instance while it exists. Nobody
//                      is out yet, and the leak holds where it was when
//                      Restart was pressed (page.frozenFactor).
//                   2. ROLL. Once it is ready, one original instance at a
//                      time is out for restartSec (6 s) while the surge
//                      instance stands in for it, so the node keeps the
//                      capacity it had, stays routable and finishes its
//                      in-flight work (zero downtime).
//                   3. The surge instance retires when the last instance is
//                      back, and the leak is gone.
//                 Ready capacity never drops below what the fleet had when
//                 Restart was pressed, and totalLoad's denominator (the
//                 ASG's `instances`) stays the count of instances actually
//                 serving. The surge instance is not the scaler's: it lives
//                 on the page, the scaler keeps scaling OUT its own
//                 instances (up to its cap, which the surge does not take a
//                 place in) while it is up, and an ASG switched off
//                 mid-restart takes it away (the restart goes on as a lone
//                 node's). The readings show it as "+1" beside the fleet
//                 ("AUTO 5/5 +1"). See sim/autoscaling.js's header for what
//                 counts it.
//                 NO SCALE-IN while any restart runs (phase C unit 2,
//                 sim/autoscaling.js): scale-in protection during a
//                 deployment, so the scaler never retires an instance
//                 mid-roll.
//                 NO HEADROOM: a fleet already at the ASG's maxInstances
//                 (ready + warming) has no room to boot a surge instance,
//                 so it rolls without one (phase A's roll, unchanged): one
//                 instance out at a time while the rest carry the traffic.
//                 At the ASG's 75% target the four left of a fleet of five
//                 run at about 94% for each 6 s (a fleet of 2 with no surge
//                 would run its survivor at 150%: phase A's finding, in the
//                 tests/sim/pager.test.mjs header), and the restarting
//                 instance still counts in totalLoad's denominator, so the
//                 scaler reads the fleet as quieter than it is (before
//                 phase C unit 2 it could retire an instance mid-roll on
//                 that reading; now scale-in waits for the restart to
//                 end). The card's Restart label
//                 says which one the player is about to get
//                 (restartSurges()).
//                 On a lone node the whole node is offline for 6 s:
//                 unroutable, so upstream traffic with no other path fails,
//                 and what is already in its queue waits for it (the GPU
//                 model-load and outage precedent), so nothing is killed by
//                 the restart itself. Either way the leak is gone when the
//                 restart ends.
//   replaceNode   the node's build price. A fresh node in the same place:
//                 same id, links, tier and ASG settings, no downtime, leak
//                 gone at once (also mid-crash: the replacement is up). Fresh
//                 means fresh: full health, and a closed circuit breaker, or
//                 an old node's tripped breaker would keep the new one out
//                 of rotation for seconds, which is downtime by another name.
//
// A NODE DOWN page (CONFIG.pager.down; phase C unit 3 gave it its middle,
// "probe, page, pull"): a node fails its health checks before the load
// balancer pulls it, and the player is paged while it still serves.
//
//   warning     20 s   (down.warningSec) FAILING HEALTH CHECKS: three failed
//                      probes, 10 s apart (the first when the page opens, the
//                      third at the pull; downProbes() counts them for the
//                      card). The node serves normally the whole time: in
//                      rotation, full capacity, nothing swept, nothing failed.
//   down               PULLED: the node is offline (`page.offline`, the same
//                      hook as the crash) and stays down until it is
//                      repaired. Whatever was on it (its queue, its work in
//                      progress, a GPU's batch, an Inference Gateway's
//                      deadline entries, a Stream's partitions) and whatever
//                      was in the air to it ends at once, and so does anything
//                      that lands on it later: a request fails through
//                      failRequest(NO_ROUTE) directly, never failOrPark, so a
//                      DLQ cannot hide it. A MALICIOUS one is removed instead,
//                      the region outage's rule (core/events.js
//                      terminateInDeadRegion): an attack that died on a dead
//                      node did not breach anything.
//   repairing          a repair under way, for `left` seconds, by `repair`.
//
// THE OUTAGE (STATE.resilience.outages) is counted AT THE PULL, never for a
// node that stayed in rotation, so failover_proven keeps its source in On
// Call and a page answered inside its warning is not an outage. The fixes:
//
//   repairNow     the repair price (Math.ceil of the build price times
//                 CONFIG.survival.degradation.repairCostPercent, the same
//                 number as the health Repair), done in repairNowSec (5 s).
//                 IN THE WARNING it is a repair in place: the pull is
//                 cancelled, the node never leaves rotation (page.offline
//                 stays false through the repair), and the page closes 5 s
//                 later. After the pull the node is back up 5 s later. It
//                 also speeds up a slow repair that has more than 5 s left.
//   repairSlowly  free, back up in repairSlowSec (60 s). IN THE WARNING it
//                 pulls the node at once (the pull above, outage and all) and
//                 the 60 s start then: one clock. With a healthy sibling that
//                 is the right answer; with none it is an outage chosen.
//   No answer: the node is pulled when the warning runs out.
//   Either way the node comes back repaired: full health and a closed
//   breaker (a tripped breaker would keep it out longer than the repair
//   said, Replace's reasoning).
//
// openDownPage(service, { pulled: true }) opens a page already pulled, as a
// Node down page was before the warning existed: a test hook (the down
// battery and the cardinal-invariant tests); the scheduler never uses it.
//
// Nothing here knows about redundancy, on purpose: routing decides what a
// down node costs. Every routing site skips an offline node (isRoutable), so
// with a sibling of the same role that upstream already routes to, the
// traffic goes there and the free repair costs nothing the player can see;
// a single point of failure has no such path, and its traffic fails until
// the node is back. Paying is the way to make that shorter. (A front door
// that is the only one of its type still receives its traffic, the entry
// picker's no-alternative rule in core/actions.js, and fails it: a dead
// front door is closed, not open. The CDN is the one exception, phase C
// unit 4: it is a shortcut for STATIC, not a door of its own, so a pulled
// CDN is skipped and STATIC takes the DNS/WAF path, as with Classic's
// SERVICE_OUTAGE. A pulled lone WAF still fails what reaches it, and READ,
// WRITE and MALICIOUS never go to a CDN.)
//
// How it reaches the simulation (four hooks, all no-ops for a node without
// a page, so campaign and sandbox are untouched by construction; the pager
// only ever opens pages in survival):
//   - Service.getEffectiveCapacity() asks pagerCapacityUnits(): the node's
//     capacity in units of one READY instance, summed PER INSTANCE, so a
//     rolling restart can take exactly one instance out. A Node down page
//     whose node is still in rotation (its warning, a repair in place) has
//     no say (null), as a leak's warning has none.
//   - isRoutable() (sim/circuit-breaker.js) skips a node whose page has it
//     offline: `page.offline`, a DEDICATED flag like the GPU's modelLoading,
//     never isDisabled, which the random-event system re-enables at will.
//   - Service.update()'s SQS pull loop does not pull into an offline node.
//   - routeRequestToEntry()'s STATIC step (core/actions.js) skips a CDN
//     whose page has it offline (phase C unit 4), so STATIC enters by the
//     DNS/WAF path instead; isRoutable alone would not do it, since the
//     entry picker falls back to a lone CDN that is not routable. No other
//     step changes.
//
// State: STATE.pager (plain data, so a save stays serializable; resetPager()
// rebuilds it on resetGame and on loadGameState, and restorePager() puts a
// save's open pages back: SAVE AND LOAD, below) and service.page, the open
// page of that node or null. One page per node, never two, whatever its
// kind. A page that closes keeps a note of how (page.closed: "restart",
// "replace", "repair", "runbook" when the Auto-restart runbook restarted it,
// or "dropped" when its node was demolished) and when
// (page.closedAt), so the card that showed it can say "Fixed in 12s" after
// it has left STATE.pager.pages.
//
// The schedule (the unlock schedule of phase B unit 10, its numbers in
// CONFIG.pager): one slot every 60-80 s from 3:00. A slot picks a page kind,
// among the kinds already unlocked that have a node free of pages, by
// CONFIG.pager.mix, then a node of that kind. The leak is in play from the
// first slot (3:00), Node down from 5:00 (down.unlockSec), and from 10:00
// (twoAtOnceSec) a slot opens TWO pages at once, the second drawn after the
// first has landed, so on another node. Never two pages on one node.
//
// Randomness: the schedule draws Math.random exactly twice per slot (what
// and where, then the gap to the next slot; only the gap when no node
// qualifies), three times for a two-at-once slot (what and where twice,
// then the gap; the second pick is skipped when no node is left for it), so
// a harness that pins Math.random pins the pager too. A pick draws the kind
// by its weight and, rescaled inside that kind's share, the node; with one
// kind in play that is the plain node draw, so the schedule before 5:00, or
// with mix.down at 0, is the leak-only one.
//
// The rest of Survival's incidents in On Call: of the four random events
// only TRAFFIC_BURST still fires (CONFIG.pager.randomEventTypes; the other
// three are retired by core/events.js retiredByOnCall, Node down being the
// outage), and at 2x the request rate for its 30 s instead of Classic's 3x
// (CONFIG.pager.burstMultiplier, core/events.js trafficBurstMultiplier;
// phase C unit 6), with its own warning, "TRAFFIC BURST: 2x requests for
// 30s", and no emoji on its toast or the event bar (addInterventionWarning's
// `icon: false`). A rolled burst lands CONFIG.pager.burstHeadsUpSec (30 s)
// after its roll, and a player with a live Monitoring node is told at the
// roll, "Monitoring: TRAFFIC BURST in 30s (2x requests for 30s)"; without one
// nothing is said (core/events.js scheduleBurst). Classic and campaign levels
// 14 and 25 keep all four, the burst at 3x and at its roll, with their icons.
//
// WHEN THE PLAYER HEARS OF A PAGE (phase B unit 9): Monitoring decides.
// pageNotice() is the rule the page card (src/ui/oncall-ui.js) follows; the
// page itself runs exactly the same either way, and nothing here stores it.
//   - With a Monitoring node (hasMonitoring(), core/metrics.js: placed and
//     not knocked out) every page reaches the player when it opens: a leak at
//     its warning.
//   - Without one a leak is SILENT through its first warning: nothing fails
//     yet, so nobody notices. Once failures start, the customers find it,
//     and the card says so ("Customers found it first") and how late that
//     was: the warning's length, the time between when Monitoring would have
//     paged and when the failures began. Every phase after that first
//     warning is heard, late, while the page is open: the failures, the
//     crash, the warnings after a crash, a restart.
//   - Node down is heard at once either way, from its warning: failing
//     health checks page you with or without Monitoring (a dead node is
//     loud, and so is one about to be pulled).
// It reads the board every time it is asked, so placing or removing
// Monitoring mid-page changes what the card shows on the next frame: placed,
// a silent leak's card arrives and a late card turns into the on-time one;
// removed during a leak's first warning, its card leaves until the failures
// bring it back late.
//
// THE AUTO-RESTART RUNBOOK (phase B unit 11, CONFIG.pager.runbook): a
// one-off purchase, $200, in On Call only.
//   - OFFERED once the first leak page has reached the player
//     (runbookOffered(): a leak with a pageNotice, so a leak that is still
//     silent for want of Monitoring does not give itself away through the
//     offer). The flag latches for the run; the page card's stack shows the
//     control from then on (src/ui/oncall-ui.js).
//   - BOUGHT with buyRunbook(), which needs a Load Balancer on the board
//     (health checks are the load balancer's job) and the money
//     (runbookBlocker() says which is missing). It is the player's for the
//     rest of the run, whatever happens to that Load Balancer later.
//   - ONCE BOUGHT it answers a leak AT THE ALERT (phase C unit 5): the first
//     frame its page has reached the player (pageNotice: at its warning with
//     Monitoring, at its first failing frame without one), so it acts when
//     a good player would, never on a page that is still silent. And only
//     WHERE THERE IS A SPARE: restartSurges(), an ASG fleet of 2+ ready
//     instances with room under the ASG's cap for the surge instance. There
//     it restarts the node through restartNode(), the button's own rolling
//     restart with its surge instance, and the page closes as fixed by the
//     runbook (page.closed "runbook", stats.runbookFixes). Anywhere else (a
//     lone node, a fleet at the cap, a crashed node) it HOLDS: the page is
//     marked page.runbookHeld, which latches, the runbook never touches it
//     again, and the card says so ("Runbook held: no spare capacity. Your
//     call."): the page is the player's until it closes. A restart the
//     player already started is left alone. The runbook acts on the frame
//     of the alert, after that frame's slot, so a page that opens heard
//     (Monitoring on the board) is restarted on the frame it opens; bought
//     after an alert, it answers that page on the next frame.
//     (Until phase C unit 5 it acted on any leaking node once its capacity
//     had fallen to 50%, CONFIG.pager.runbook.triggerFactor, now deleted: on
//     a lone node that restart was 6 s offline, and its roll held the leaked
//     instances at 50% until their turn. Both ended runs; see the B11 and
//     C5 tables in tests/sim/pager.test.mjs.)
//   - THE MIX SHIFTS toward Node down: each kind's weight in a slot's draw
//     is CONFIG.pager.mix times runbook.mixShift (1:1 becomes 1:2). The draw
//     itself is unchanged: the same number of Math.random calls per slot.
//   - SAVED with the run (SAVE AND LOAD, below): resetPager(saved) keeps the
//     purchase and the offer when a loaded On Call run turns the pager on
//     again. A Classic run never has one: buyRunbook() refuses while the
//     pager is off, and only updatePager(), which never runs then, would act
//     on it.
//
// SAVE AND LOAD (phase B unit 12): a save made during an On Call run keeps
// its pages, and loading it picks them up where they were.
//   - SAVE. pagerSaveData() is the save's `pager` (persistence/save-load.js
//     saveGameState): the schedule (nextPageAt, the next slot's game time,
//     and seq, the page counter), the stats, the runbook's two flags, and
//     every open page as the plain data it already is: its kind, its node's
//     id, its phase and the seconds left in it (`left`; with the phase's
//     length that is the seconds into it), a leak's capacity (`factor`) and
//     crashes, a restart's progress (rolling or not, the surge instance and
//     its warmup left, the instances already rolled, the leak the rest keep,
//     whether the runbook started it), whether the runbook held it (phase C
//     unit 5: a held page stays the player's after a load; a page saved
//     before that field existed loads as not held, and a runbook owned in
//     that run answers it on the next frame) and a Node down's warning, its pull
//     (`offline`: a repair in place keeps the node in rotation) and its
//     repair under way.
//     A Classic run (the pager off) saves no pages, whatever STATE holds.
//     The save's version stays "2.0": `pager` is an optional field, read
//     defensively, and saves before this unit already carried STATE.pager
//     (spread with the rest of STATE) in this same shape.
//   - LOAD. loadGameState() calls resetPager(saved) first, which decides
//     whether the loaded run pages at all (the mode and the preview switch,
//     as for a new run) and keeps the runbook; then, once the board is back,
//     restorePager(saved), which puts each page back on its node by id with
//     everything above, a surge instance included (booting or ready: unlike
//     the scaler's own warming instances, which a load drops, it is the
//     restart's progress, and the card counts it down). The schedule and the
//     stats carry on from the save. The cards and rings come back on the next
//     rendered frame (src/ui/oncall-ui.js reads STATE.pager).
//   - NOT RESTORED, on purpose: an old save without a pager, a Classic run's
//     save (its schedule never ran, so its slot time is stale), and any save
//     loaded where the pager is off (a tab without the preview switch, or a
//     mode that never pages) load as before: no page open and the next slot
//     minIntervalSec after the load. A page that does not fit the restored
//     board (no node with its id, a type that never has that kind of page, a
//     node that already has one, an unknown kind or phase: a damaged or
//     hand-edited file) is dropped, never forced. The save's requests are
//     not kept (a save never kept any), so a restored crash or Node down has
//     nothing on it to end; the outage it counted is in the save's run, and
//     a load restarts the resilience counters as before.

import { CONFIG, TRAFFIC_TYPES } from "../config.js";
import { STATE } from "../state.js";
// Runtime-only cycles (pager.js -> actions.js -> ... -> Service.js ->
// pager.js, and metrics.js -> events.js -> ... -> pager.js): hoisted function
// declarations, only dereferenced at runtime, long after every module has
// evaluated (the established pattern).
import { failRequest, flashMoney, removeRequest } from "../core/actions.js";
import { hasMonitoring } from "../core/metrics.js";
import { FAIL_REASONS } from "../core/failure-reasons.js";
import { instanceCount, refreshSatellites, warmupFor } from "./autoscaling.js";
import { initBreaker } from "./circuit-breaker.js";

const LEAK = "leak";
const DOWN = "down";
// The order a slot's draw walks the kinds in (see "Randomness" above).
const KINDS = [LEAK, DOWN];

/** Whether a page URL's query string carries the preview switch, ?oncall=1. */
function readOnCallSwitch(search) {
    try {
        return new URLSearchParams(search || "").get("oncall") === "1";
    } catch {
        return false;
    }
}

// The preview switch, read once at boot (see the header).
let onCallPreview = readOnCallSwitch(globalThis.location?.search);

/** The preview switch as read at boot. */
function isOnCallPreview() {
    return onCallPreview;
}

/**
 * Set the preview switch for this tab. Boot reads the URL by itself; this is
 * for tests. Like the URL, it takes effect at the next run (resetPager).
 */
function setOnCallPreview(on) {
    onCallPreview = !!on;
}

function freshStats() {
    return { opened: 0, fixed: 0, fixSecTotal: 0, crashes: 0, runbookFixes: 0 };
}

// Take every node's page off it (resetPager, and restorePager's clean slate).
function unlinkPages() {
    for (const s of STATE.services) {
        const hadSurge = !!s.page?.surge;
        s.page = null;
        if (hadSurge) refreshSatellites(s); // the surge instance goes with it
    }
}

/**
 * A new run's pager: nothing open, the first slot at the unlock time. Called
 * by resetGame() (after the clock is rewound) and by loadGameState() (after
 * it is restored): a loaded run's next page comes minIntervalSec after the
 * load, not at once, unless restorePager() then puts the save's own schedule
 * and pages back (an On Call save; see SAVE AND LOAD in the header).
 * On when CONFIG.pager.enabled or the preview switch says so, and then only
 * in a survival run (both callers set STATE.gameMode first).
 *
 * `saved` is the save's own STATE.pager (loadGameState passes it): a loaded
 * On Call run keeps its Auto-restart runbook, bought or offered. Nothing is
 * kept when the pager comes back off (a Classic load, or a tab without the
 * preview switch): Classic never has a runbook.
 */
function resetPager(saved = null) {
    const cfg = CONFIG.pager;
    const now = STATE.elapsedGameTime || 0;
    unlinkPages();
    const enabled = (!!cfg?.enabled || onCallPreview) && STATE.gameMode === "survival";
    const runbook = enabled && saved?.runbook === true;
    STATE.pager = {
        enabled,
        nextPageAt: now >= cfg.unlockSec ? now + cfg.minIntervalSec : cfg.unlockSec,
        pages: [],
        seq: 0,
        stats: freshStats(),
        runbook,
        runbookOffered: runbook || (enabled && saved?.runbookOffered === true),
    };
}

function serviceById(id) {
    return STATE.services.find((s) => s.id === id) || null;
}

function isFleet(service) {
    return !!service.asgEnabled && (service.instances || 1) >= 2;
}

/**
 * Whether Restart would roll on this node right now: an ASG fleet of 2+ ready
 * instances, and not mid-crash (a crashed node is already down, so its
 * restart is the plain offline one). restartNode() decides with this, and the
 * page card labels its Restart button with it, so the label is the truth.
 */
function restartRolls(service) {
    const page = service?.page;
    return !!page && page.kind === LEAK && page.phase !== "crashed" && isFleet(service);
}

/**
 * Whether a rolling Restart would boot its surge instance first: it rolls
 * (restartRolls), and the ASG has room for one more instance under
 * maxInstances (ready + warming). At the cap it rolls without one, one
 * instance out at a time, and the card's label says "no headroom".
 */
function restartSurges(service) {
    return restartRolls(service) && instanceCount(service) < CONFIG.autoscaling.maxInstances;
}

/**
 * Open a memory-leak page on `service` (the scheduler's own path; exported
 * for tests and for the debug and UI work that follows). Returns the page,
 * or null when the node cannot leak or already has a page.
 */
function openLeakPage(service) {
    const pager = STATE.pager;
    if (!pager || !service || service.page) return null;
    if (!CONFIG.pager.leak.types.includes(service.type)) return null;
    const page = {
        id: ++pager.seq,
        kind: LEAK,
        serviceId: service.id,
        openedAt: STATE.elapsedGameTime || 0,
        phase: "warning",
        left: CONFIG.pager.leak.warningSec, // seconds left in this phase
        factor: 1, // the leak's share of capacity left, per instance
        offline: false,
        crashes: 0,
        // A restart in progress: rolling (a fleet) or not (a lone node),
        // with a surge instance or not (none at the ASG's cap), the surge
        // instance's warmup left (0 once it is ready), instances already
        // restarted, and the leak factor the instances still waiting their
        // turn keep until then.
        rolling: false,
        surge: false,
        surgeLeft: 0,
        rolled: 0,
        frozenFactor: 1,
        // The restart under way is the Auto-restart runbook's (B11), not the
        // player's: the page then closes as "runbook".
        byRunbook: false,
        // The runbook met this page's alert with no spare and held (phase C
        // unit 5): it never acts on it, and the page is the player's.
        runbookHeld: false,
    };
    pager.pages.push(page);
    pager.stats.opened++;
    service.page = page;
    return page;
}

/** Whether a Node down page can land on this node (CONFIG.pager.down). */
function canGoDown(service) {
    return !!service && !CONFIG.pager.down.excludeTypes.includes(service.type);
}

/**
 * Open a Node down page on `service` (the scheduler's own path; exported for
 * tests, the debug hook and the UI). The node starts failing its health
 * checks: the page's warning, with the node still serving, and the pull when
 * it runs out (see the header). `pulled: true` opens it already pulled (the
 * node offline at once, what was on it or on its way to it ended, the outage
 * counted): a test hook, never the scheduler's. Returns the page, or null
 * when the node's type never goes down or it already has a page.
 */
function openDownPage(service, { pulled = false } = {}) {
    const pager = STATE.pager;
    if (!pager || !service || service.page) return null;
    if (!canGoDown(service)) return null;
    const page = {
        id: ++pager.seq,
        kind: DOWN,
        serviceId: service.id,
        openedAt: STATE.elapsedGameTime || 0,
        // "warning" (failing health checks, still in rotation) for `left`
        // seconds, then "down" (pulled) until a repair is chosen, then
        // "repairing" for `left` seconds, by `repair` ("now" or "slow").
        phase: "warning",
        left: CONFIG.pager.down.warningSec,
        offline: false,
        repair: null,
    };
    pager.pages.push(page);
    pager.stats.opened++;
    service.page = page;
    if (pulled) pullNode(service, page);
    return page;
}

// The pull (see the header): the node leaves rotation, what was on it or in
// the air to it ends, and the outage is counted, here and nowhere else.
function pullNode(service, page) {
    page.phase = "down";
    page.left = 0;
    page.offline = true;
    if (STATE.resilience) STATE.resilience.outages++;
    for (const req of STATE.requests.slice()) {
        if (req.isMoving && req.target === service) endOnDownNode(req);
    }
    sweepDownNode(service);
}

// The health checks: DOWN_PROBES failed probes across the warning, evenly
// spaced, the first when the page opens and the last at the pull.
const DOWN_PROBES = 3;

/**
 * How many of a Node down page's health checks have failed, { failed, of }:
 * 1 of 3 when the page opens, 2 of 3 halfway through its warning (10 s), and
 * all 3 from the pull on. The page card says it; the page runs on its clock
 * alone. Null for anything but a Node down page.
 */
function downProbes(page) {
    if (!page || page.kind !== DOWN) return null;
    if (page.phase !== "warning") return { failed: DOWN_PROBES, of: DOWN_PROBES };
    const warningSec = CONFIG.pager.down.warningSec;
    const every = warningSec / (DOWN_PROBES - 1);
    const into = warningSec - page.left;
    const failed = 1 + Math.floor(into / every + 1e-9);
    return { failed: Math.max(1, Math.min(DOWN_PROBES - 1, failed)), of: DOWN_PROBES };
}

/**
 * The capacity hook (Service.getEffectiveCapacity): the node's capacity in
 * units of one ready instance, or null when no page touches it, which keeps
 * the unpaged path byte-identical. 0 means offline.
 */
function pagerCapacityUnits(service) {
    const page = service.page;
    if (!page) return null;
    // Pulled (down, or repaired after the pull): offline. Still in rotation
    // (the warning, a repair in place): no effect, like a leak's warning.
    if (page.kind === DOWN) return page.offline ? 0 : null;
    const n = service.instances || 1;
    switch (page.phase) {
        case "failing":
            return n * page.factor;
        case "crashed":
            return 0;
        case "restarting": {
            if (!page.rolling) return 0;
            // The surge instance is still booting: nobody is out yet, and the
            // leak holds where it was when Restart was pressed.
            if (page.surge && page.surgeLeft > 0) return n * page.frozenFactor;
            const surge = page.surge ? 1 : 0;
            if (n + surge < 2) return 0;
            // One instance is out, and a ready surge instance (fresh) stands
            // in for it. The ones already restarted are fresh; the rest keep
            // the leak they had when the restart began.
            const others = n - 1;
            const fresh = Math.min(page.rolled, others);
            return surge + fresh + (others - fresh) * page.frozenFactor;
        }
        default:
            return null; // warning: the notice has no effect
    }
}

// Kill one request that is on, or on its way to, a crashed node. A request
// in the air holds an incomingCount slot on its target: give it back and
// freeze the flight first, exactly like the region outage does.
function failOnCrashedNode(req) {
    if (req.isMoving && req.target && typeof req.target.incomingCount === "number") {
        req.target.incomingCount = Math.max(0, req.target.incomingCount - 1);
    }
    req.isMoving = false;
    failRequest(req, FAIL_REASONS.OOM);
}

// Everything sitting on the node. Run every frame of a crash, so a request
// that lands during it (in the air before the crash, or from a path that
// skips routing) fails on the next frame instead of waiting in a dead queue.
function sweepCrashedNode(service) {
    if (service.queue.length === 0 && service.processing.length === 0) return;
    const caught = [
        ...service.queue.splice(0),
        ...service.processing.splice(0).map((job) => job.req),
    ];
    for (const req of caught) failOnCrashedNode(req);
}

// End one request that is on, or on its way to, a node that is down: the
// crash's rule (give an in-flight request's incomingCount slot back, freeze
// it), then failRequest directly, never failOrPark. A MALICIOUS request is
// removed instead: the attack died on a dead node, it breached nothing (the
// region outage's rule, core/events.js terminateInDeadRegion).
function endOnDownNode(req) {
    if (req.isMoving && req.target && typeof req.target.incomingCount === "number") {
        req.target.incomingCount = Math.max(0, req.target.incomingCount - 1);
    }
    req.isMoving = false;
    if (req.type === TRAFFIC_TYPES.MALICIOUS) removeRequest(req);
    else failRequest(req, FAIL_REASONS.NO_ROUTE);
}

// Everything a down node holds: its queue and work in progress, and the
// backlogs the tick-nodes keep beside them (a GPU's batch, an Inference
// Gateway's deadline entries, a Stream's partitions). Run when it goes down
// and every frame after, so a request that lands on it (from a path that
// skips routing, like a front door with no alternative) ends on the next
// frame instead of waiting in a dead queue.
function sweepDownNode(service) {
    const caught = [
        ...service.queue.splice(0),
        ...service.processing.splice(0).map((job) => job.req),
        ...(service.batch ? service.batch.splice(0) : []),
        ...(service.pending ? service.pending.splice(0).map((entry) => entry.req) : []),
        ...(service.partitions ? service.partitions.flatMap((part) => part.splice(0)) : []),
    ];
    for (const req of caught) endOnDownNode(req);
}

function crash(service, page, overshoot) {
    const leak = CONFIG.pager.leak;
    page.phase = "crashed";
    page.left = leak.oomSec + overshoot;
    page.factor = leak.floor;
    page.offline = true;
    page.crashes++;
    STATE.pager.stats.crashes++;
    if (STATE.resilience) STATE.resilience.outages++;
    for (const req of STATE.requests.slice()) {
        if (req.isMoving && req.target === service) failOnCrashedNode(req);
    }
    sweepCrashedNode(service);
}

// Close a page. `how` is "restart", "replace", "repair" or "runbook" for a
// fix, null when the node is gone (demolished): that page is dropped, not
// counted as fixed.
function closePage(page, service, how) {
    const pager = STATE.pager;
    pager.pages = pager.pages.filter((p) => p !== page);
    page.offline = false;
    page.closed = how || "dropped";
    page.closedAt = STATE.elapsedGameTime || 0;
    if (service && service.page === page) {
        service.page = null;
        // A restart's surge instance lives on the page: it retires with it.
        if (page.surge) refreshSatellites(service);
    }
    if (how) {
        pager.stats.fixed++;
        pager.stats.fixSecTotal += (STATE.elapsedGameTime || 0) - page.openedAt;
        if (how === "runbook") pager.stats.runbookFixes++;
    }
}

// One frame of a restart: the surge instance's warmup, then the roll (or
// the lone node's offline restart), then the close.
function advanceRestart(page, service, dt) {
    const leak = CONFIG.pager.leak;
    // The ASG was switched off mid-restart: the group, and its surge
    // instance with it, is gone, and what is left is a lone node.
    if (page.surge && !service.asgEnabled) {
        page.surge = false;
        page.surgeLeft = 0;
        refreshSatellites(service);
    }
    if (page.surge && page.surgeLeft > 0) {
        page.surgeLeft -= dt;
        if (page.surgeLeft > 0) return;
        // Ready: the roll starts, with what is left of this frame.
        dt = -page.surgeLeft;
        page.surgeLeft = 0;
        refreshSatellites(service);
    }
    // A fleet that shrank to one instance mid-roll (its ASG switched off;
    // the scaler no longer scales in during a restart), with no surge
    // instance to stand in, has nothing left to carry the traffic: the
    // restart takes the node out.
    if (page.rolling) page.offline = (service.instances || 1) + (page.surge ? 1 : 0) < 2;
    page.left -= dt;
    if (page.left > 0) return;
    if (page.rolling) {
        page.rolled++;
        if (page.rolled < (service.instances || 1)) {
            page.left += leak.restartSec;
            return;
        }
    }
    closePage(page, service, page.byRunbook ? "runbook" : "restart");
}

// The Auto-restart runbook (see the header): once bought, it meets each leak
// at its alert, the first frame its page has reached the player
// (pageNotice), and restarts it through restartNode(), the button's own
// rolling restart, only where there is a spare (restartSurges). Anywhere
// else it holds, once: page.runbookHeld latches and the page is the
// player's. A page still silent (no alert yet), already restarting (the
// player's restart, or its own) or held is left alone. Draws nothing.
function runbookAnswers(pager) {
    if (!pager.runbook) return;
    for (const page of pager.pages) {
        if (page.kind !== LEAK || page.runbookHeld || page.phase === "restarting") continue;
        if (!pageNotice(page)) continue;
        const service = serviceById(page.serviceId);
        if (!service) continue;
        if (!restartSurges(service)) page.runbookHeld = true;
        else if (restartNode(service)) page.byRunbook = true;
    }
}

/**
 * Whether the Auto-restart runbook has held this leak page: it met the
 * page's alert with no spare (a lone node, a fleet at the ASG's cap, a
 * crashed node), so the page is the player's. The page card says so while
 * the page waits for the player (not once the player's own restart runs).
 */
function runbookHeld(page) {
    return !!page && page.kind === LEAK && page.runbookHeld === true;
}

// One frame of a Node down page: the warning counts down to the pull; once
// pulled, whatever landed on the node ends; a repair under way counts down.
// A node still in rotation (the warning, a repair in place) is never swept.
// A repaired node comes back fresh: full health and a closed breaker (see
// the header).
function advanceDown(page, service, dt) {
    if (page.phase === "warning") {
        page.left -= dt;
        if (page.left <= 0) pullNode(service, page);
        return;
    }
    if (page.offline) sweepDownNode(service);
    if (page.phase !== "repairing") return;
    page.left -= dt;
    if (page.left > 0) return;
    service.health = 100;
    service.updateHealthVisual?.();
    initBreaker(service);
    closePage(page, service, "repair");
}

function advancePage(page, dt) {
    const service = serviceById(page.serviceId);
    if (!service) {
        closePage(page, null, null);
        return;
    }
    if (page.kind === DOWN) {
        advanceDown(page, service, dt);
        return;
    }
    if (page.phase === "restarting") {
        advanceRestart(page, service, dt);
        return;
    }
    const leak = CONFIG.pager.leak;
    page.left -= dt;
    switch (page.phase) {
        case "warning":
            if (page.left <= 0) {
                page.phase = "failing";
                page.left += leak.rampSec;
                page.factor = 1 - (1 - leak.floor) * (1 - page.left / leak.rampSec);
            }
            break;
        case "failing":
            if (page.left <= 0) crash(service, page, page.left);
            else page.factor = 1 - (1 - leak.floor) * (1 - page.left / leak.rampSec);
            break;
        case "crashed":
            sweepCrashedNode(service);
            if (page.left <= 0) {
                // Back up with its memory free, and still leaking.
                page.phase = "warning";
                page.left += leak.warningSec;
                page.factor = 1;
                page.offline = false;
            }
            break;
    }
}

function drawGapSec() {
    const cfg = CONFIG.pager;
    return cfg.minIntervalSec + Math.random() * (cfg.maxIntervalSec - cfg.minIntervalSec);
}

// Whether a page kind is in the schedule at this game time: the leak from the
// first slot (CONFIG.pager.unlockSec), Node down from its own unlock.
function kindUnlocked(kind, now) {
    if (kind === DOWN) return now >= CONFIG.pager.down.unlockSec;
    return true;
}

function eligible(kind, service) {
    if (kind === DOWN) return canGoDown(service);
    return CONFIG.pager.leak.types.includes(service.type);
}

// A kind's weight in a slot's draw: CONFIG.pager.mix, shifted by the
// runbook's mixShift once it is bought (toward Node down: see the header).
function kindWeight(kind) {
    const base = CONFIG.pager.mix?.[kind] ?? 1;
    if (!STATE.pager?.runbook) return base;
    return base * (CONFIG.pager.runbook?.mixShift?.[kind] ?? 1);
}

/**
 * What a slot opens: { kind, service }, or null when no unlocked kind with a
 * weight has a node free of pages. Draws Math.random once, and only when
 * there is something to draw (see "Randomness" in the header).
 */
function drawPage(now) {
    const pools = [];
    for (const kind of KINDS) {
        const weight = kindWeight(kind);
        if (!(weight > 0) || !kindUnlocked(kind, now)) continue;
        const nodes = STATE.services.filter((s) => !s.page && eligible(kind, s));
        if (nodes.length > 0) pools.push({ kind, weight, nodes });
    }
    if (pools.length === 0) return null;
    const total = pools.reduce((sum, p) => sum + p.weight, 0);
    const r = Math.random();
    let start = 0;
    for (let i = 0; i < pools.length; i++) {
        const pool = pools[i];
        const last = i === pools.length - 1;
        const end = last ? 1 : start + pool.weight / total;
        if (last || r < end) {
            // r rescaled inside this kind's share picks the node: with one
            // kind in play (start 0, end 1) it is r itself.
            const u = (r - start) / (end - start);
            const index = Math.min(pool.nodes.length - 1, Math.floor(u * pool.nodes.length));
            return { kind: pool.kind, service: pool.nodes[index] };
        }
        start = end;
    }
    return null;
}

/**
 * One frame of the pager, from animate() after the random events, on the
 * game-scaled dt. Survival only, and only while STATE.pager.enabled.
 */
function updatePager(dt) {
    const pager = STATE.pager;
    if (!pager?.enabled || STATE.gameMode !== "survival" || !(dt > 0)) return;

    for (const page of pager.pages.slice()) advancePage(page, dt);

    const now = STATE.elapsedGameTime || 0;
    if (now >= pager.nextPageAt) {
        // One page a slot, two at once from twoAtOnceSec (10:00), each on a
        // node free of pages: the second draw sees the first page's node as
        // taken, so never two on one node.
        const count = slotPages(pager.nextPageAt);
        for (let i = 0; i < count; i++) {
            const pick = drawPage(now);
            if (!pick) break;
            if (pick.kind === DOWN) openDownPage(pick.service);
            else openLeakPage(pick.service);
        }
        pager.nextPageAt += drawGapSec();
    }
    // The runbook meets this frame's alerts, those of the pages that just
    // opened included (see the header).
    runbookAnswers(pager);
    runbookOffered(); // latches the offer once a leak has reached the player
}

/**
 * How many pages a slot due at game time `slotSec` opens: one, or two from
 * CONFIG.pager.twoAtOnceSec (10:00) on. The slot's own time decides, not the
 * frame's, so a slot is two-at-once exactly when it is due at or after
 * 10:00.
 */
function slotPages(slotSec) {
    const from = CONFIG.pager.twoAtOnceSec ?? Infinity;
    return slotSec >= from ? 2 : 1;
}

/**
 * Restart a paged node (free). A fleet of 2+ ready instances rolls one
 * instance at a time, after booting a surge instance when the ASG has room
 * for one (restartSurges); anything else is offline for restartSec, a crashed
 * node included (it is already down; the restart is what clears the leak).
 * Returns false when there is no leak page to fix or a restart is running.
 */
function restartNode(service) {
    const page = service?.page;
    if (!page || page.kind !== LEAK || page.phase === "restarting") return false;
    const rolling = restartRolls(service);
    const surge = rolling && restartSurges(service);
    page.frozenFactor = page.phase === "failing" ? page.factor : 1;
    page.phase = "restarting";
    page.left = CONFIG.pager.leak.restartSec;
    page.rolling = rolling;
    page.surge = surge;
    page.surgeLeft = surge ? warmupFor(service) : 0;
    page.rolled = 0;
    page.offline = !rolling;
    if (surge) refreshSatellites(service);
    return true;
}

/** What replaceNode() charges: the node's build price, today. */
function replaceCost(service) {
    return CONFIG.services[service.type]?.cost ?? 0;
}

/**
 * Replace a paged node with a fresh one in the same place, at its build
 * price. Same object, so the id, links, tier, ASG settings and fleet stay;
 * the leak goes, health is full, the breaker is closed, and the node is up
 * at once. Returns false when there is no leak page or the money is not
 * there (the money counter flashes, as a placement does).
 */
function replaceNode(service) {
    const page = service?.page;
    if (!page || page.kind !== LEAK) return false;
    const cost = replaceCost(service);
    if (STATE.money < cost) {
        flashMoney();
        return false;
    }
    STATE.money -= cost;
    if (STATE.finances) {
        STATE.finances.expenses.services += cost;
        STATE.finances.expenses.byService[service.type] =
            (STATE.finances.expenses.byService[service.type] || 0) + cost;
    }
    service.health = 100;
    service.updateHealthVisual?.();
    initBreaker(service);
    closePage(page, service, "replace");
    return true;
}

/**
 * What repairNow() charges: the health Repair's price (Service.repair), the
 * build price times CONFIG.survival.degradation.repairCostPercent, rounded up.
 */
function repairNowCost(service) {
    const pct = CONFIG.survival.degradation?.repairCostPercent || 0.15;
    const cost = service?.config?.cost ?? CONFIG.services[service?.type]?.cost ?? 0;
    return Math.ceil(cost * pct);
}

/**
 * Whether "Repair now" would do anything for this node: it is failing its
 * health checks (the warning: a repair in place), it is down, or a slow
 * repair is under way with more than repairNowSec left (paying speeds it up).
 * The page card enables its button with this.
 */
function canRepairNow(service) {
    const page = service?.page;
    if (!page || page.kind !== DOWN) return false;
    if (page.phase === "warning" || page.phase === "down") return true;
    return page.repair === "slow" && page.left > CONFIG.pager.down.repairNowSec;
}

/**
 * Repair a Node down page's node now, at repairNowCost(): done in
 * repairNowSec. In the warning the node is repaired in place: the pull is
 * cancelled and it never leaves rotation (page.offline stays false). After
 * the pull it is back up in repairNowSec. Returns false when there is
 * nothing it would speed up (canRepairNow) or the money is not there (the
 * money counter flashes, as a placement does).
 */
function repairNow(service) {
    if (!canRepairNow(service)) return false;
    const cost = repairNowCost(service);
    if (STATE.money < cost) {
        flashMoney();
        return false;
    }
    STATE.money -= cost;
    if (STATE.finances) {
        STATE.finances.expenses.repairs += cost;
        STATE.finances.expenses.byService[service.type] =
            (STATE.finances.expenses.byService[service.type] || 0) + cost;
    }
    // In the warning page.offline is false and stays so: a repair in place.
    const page = service.page;
    page.phase = "repairing";
    page.repair = "now";
    page.left = CONFIG.pager.down.repairNowSec;
    return true;
}

/**
 * Repair a Node down page's node for free: back up in repairSlowSec. In the
 * warning it pulls the node at once (the pull, outage and all) and the 60 s
 * start then. Returns false when the node is neither failing its checks nor
 * down, or a repair is already under way.
 */
function repairSlowly(service) {
    const page = service?.page;
    if (!page || page.kind !== DOWN) return false;
    if (page.phase !== "warning" && page.phase !== "down") return false;
    if (page.phase === "warning") pullNode(service, page);
    page.phase = "repairing";
    page.repair = "slow";
    page.left = CONFIG.pager.down.repairSlowSec;
    return true;
}

/**
 * Whether, and how, the player has heard of `page` (WHEN THE PLAYER HEARS
 * OF A PAGE, in the header): null while it is silent, else { late,
 * lateSec }. `late` is true when the customers found it first, with no
 * Monitoring on the board, and `lateSec` is then how long after Monitoring
 * would have paged that was (the warning's length); on time it is
 * { late: false, lateSec: 0 }. Reads the board each call and stores nothing,
 * so the page runs the same whatever it says.
 */
function pageNotice(page) {
    if (!page) return null;
    if (page.kind !== LEAK || hasMonitoring()) return { late: false, lateSec: 0 };
    // No Monitoring: a leak is silent until its first failures.
    if (page.phase === "warning" && !page.crashes) return null;
    return { late: true, lateSec: Math.round(CONFIG.pager.leak.warningSec) };
}

// ------------------------------------------------- the Auto-restart runbook

/** What buyRunbook() charges (CONFIG.pager.runbook.cost). */
function runbookCost() {
    return CONFIG.pager.runbook?.cost ?? 0;
}

/**
 * Whether the Auto-restart runbook is on offer in this run: the pager is on
 * and a leak page has reached the player (pageNotice), now or earlier in the
 * run (the flag latches), or the runbook is already bought. updatePager()
 * asks every frame and the page card's stack asks every rendered frame, so a
 * leak heard while the game is paused (Monitoring placed mid-warning) offers
 * it at once too.
 */
function runbookOffered() {
    const pager = STATE.pager;
    if (!pager?.enabled || STATE.gameMode !== "survival") return false;
    if (!pager.runbookOffered && pager.pages.some((p) => p.kind === LEAK && pageNotice(p))) {
        pager.runbookOffered = true;
    }
    return !!pager.runbookOffered || !!pager.runbook;
}

/**
 * Why the runbook cannot be bought right now, or null when it can: "off" (no
 * On Call run: Classic, campaign, sandbox), "owned" (bought already),
 * "no-lb" (no Load Balancer on the board: health checks are its job), or
 * "no-money". The control in the on-call stack says the reason.
 */
function runbookBlocker() {
    const pager = STATE.pager;
    if (!pager?.enabled || STATE.gameMode !== "survival") return "off";
    if (pager.runbook) return "owned";
    const needs = CONFIG.pager.runbook?.needsType || "alb";
    if (!STATE.services.some((s) => s.type === needs)) return "no-lb";
    if (STATE.money < runbookCost()) return "no-money";
    return null;
}

/**
 * Buy the Auto-restart runbook (see the header). Returns false, changing
 * nothing, when runbookBlocker() names a reason; short of money, the money
 * counter flashes, as a placement does. The price is its own line in the
 * finances (expenses.runbook), not a service's.
 */
function buyRunbook() {
    const why = runbookBlocker();
    if (why) {
        if (why === "no-money") flashMoney();
        return false;
    }
    const cost = runbookCost();
    STATE.money -= cost;
    if (STATE.finances) {
        STATE.finances.expenses.runbook = (STATE.finances.expenses.runbook || 0) + cost;
    }
    STATE.pager.runbook = true;
    STATE.pager.runbookOffered = true;
    return true;
}

// ------------------------------------------------------- save and load (B12)

const LEAK_PHASES = ["warning", "failing", "crashed", "restarting"];
const DOWN_PHASES = ["warning", "down", "repairing"];

// A number from a save, or `fallback` when it is missing or not a finite
// number (Infinity, the parked scheduler's slot, is written as null).
function savedNumber(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clampFactor(value) {
    return Math.min(1, Math.max(CONFIG.pager.leak.floor, savedNumber(value, 1)));
}

/**
 * The pager's part of a save (SAVE AND LOAD in the header): what
 * persistence/save-load.js saveGameState() writes as the save's `pager`.
 * Fresh copies, so the save never holds the live pages; a page is flat plain
 * data, so a shallow copy is the whole of it. A Classic run (the pager off)
 * saves no pages.
 */
function pagerSaveData() {
    const pager = STATE.pager;
    if (!pager) return null;
    const on = !!pager.enabled;
    return {
        enabled: on,
        nextPageAt: pager.nextPageAt,
        pages: on ? pager.pages.map((page) => ({ ...page })) : [],
        seq: pager.seq,
        stats: { ...freshStats(), ...pager.stats },
        runbook: !!pager.runbook,
        runbookOffered: !!pager.runbookOffered,
    };
}

// One saved page rebuilt on its restored node, or null when it does not fit
// the board (see the header). The id is settled by restorePager().
function restoredPage(data, now) {
    if (!data || typeof data !== "object") return null;
    const service = serviceById(data.serviceId);
    if (!service || service.page) return null;
    const left = Math.max(0, savedNumber(data.left, 0));
    // The fields in the order openLeakPage/openDownPage write them, so a
    // restored page is shaped like a live one.
    const head = (kind) => ({
        id: data.id,
        kind,
        serviceId: service.id,
        openedAt: savedNumber(data.openedAt, now),
    });
    if (data.kind === DOWN) {
        if (!canGoDown(service) || !DOWN_PHASES.includes(data.phase)) return null;
        const warning = data.phase === "warning";
        const repairing = data.phase === "repairing";
        const repair = repairing ? (data.repair === "now" ? "now" : "slow") : null;
        // In rotation exactly when the live page would be: its warning, and a
        // Repair now started in it (a repair in place, saved as not offline).
        // A slow repair always pulled the node first, and a save from before
        // the warning existed has every down page offline.
        const inRotation = warning || (repair === "now" && data.offline === false);
        let pageLeft = 0;
        if (warning) pageLeft = Math.min(left, CONFIG.pager.down.warningSec);
        else if (repairing) pageLeft = left;
        return {
            ...head(DOWN),
            phase: data.phase,
            left: pageLeft,
            offline: !inRotation,
            repair,
        };
    }
    if (data.kind !== LEAK) return null;
    if (!CONFIG.pager.leak.types.includes(service.type) || !LEAK_PHASES.includes(data.phase)) {
        return null;
    }
    const restarting = data.phase === "restarting";
    const rolling = restarting && data.rolling === true;
    // The surge instance belongs to the ASG: a node restored without one has
    // none (advanceRestart's rule for an ASG switched off mid-restart).
    const surge = rolling && data.surge === true && !!service.asgEnabled;
    const surgeLeft = surge ? Math.max(0, savedNumber(data.surgeLeft, 0)) : 0;
    let factor = 1;
    if (data.phase === "failing") factor = clampFactor(data.factor);
    else if (data.phase === "crashed") factor = CONFIG.pager.leak.floor;
    else if (restarting) factor = clampFactor(data.factor);
    // Offline exactly when the live page would be: a crash, a lone node's
    // restart, and a roll left with nothing to carry the traffic once its
    // surge instance is up (advanceRestart works it out again every frame).
    let offline = false;
    if (data.phase === "crashed") offline = true;
    else if (restarting && !rolling) offline = true;
    else if (rolling && !(surge && surgeLeft > 0)) offline = (service.instances || 1) + (surge ? 1 : 0) < 2;
    return {
        ...head(LEAK),
        phase: data.phase,
        left,
        factor,
        offline,
        crashes: Math.max(0, Math.floor(savedNumber(data.crashes, 0))),
        rolling,
        surge,
        surgeLeft,
        rolled: restarting ? Math.max(0, Math.floor(savedNumber(data.rolled, 0))) : 0,
        frozenFactor: restarting ? clampFactor(data.frozenFactor) : 1,
        byRunbook: restarting && data.byRunbook === true,
        // Held in any phase (a held page the player restarted keeps it).
        runbookHeld: data.runbookHeld === true,
    };
}

/**
 * Put a save's On Call run back (SAVE AND LOAD in the header): its schedule,
 * its stats and its open pages, each on its node where it was. loadGameState()
 * calls it after resetPager(saved) and after the board is restored, so every
 * page finds its node by id. Does nothing (the pager stays as resetPager left
 * it) when the pager is off for the loaded run, or when `saved` is missing or
 * not an On Call run's. Returns the pages it restored.
 */
function restorePager(saved) {
    const pager = STATE.pager;
    if (!pager?.enabled || !saved || typeof saved !== "object" || saved.enabled !== true) return [];
    const now = STATE.elapsedGameTime || 0;
    unlinkPages(); // a clean slate, as resetPager left it
    // The parked scheduler (Infinity) comes back as null: resetPager's slot,
    // minIntervalSec after the load, stands.
    pager.nextPageAt = savedNumber(saved.nextPageAt, pager.nextPageAt);
    const stats = freshStats();
    for (const key of Object.keys(stats)) {
        stats[key] = Math.max(0, savedNumber(saved.stats?.[key], 0));
    }
    pager.stats = stats;

    const pages = [];
    for (const data of Array.isArray(saved.pages) ? saved.pages : []) {
        const page = restoredPage(data, now);
        if (!page) continue;
        // Claimed at once, so a second saved page on the same node is dropped.
        serviceById(page.serviceId).page = page;
        pages.push(page);
    }
    // Ids: the saved one when it is a positive whole number no other page
    // took, else a fresh one past every id in play; seq carries on from the
    // save, never under an id it holds, so the next page is newer than all.
    const taken = new Set();
    let seq = Math.max(0, Math.floor(savedNumber(saved.seq, 0)));
    for (const page of pages) {
        if (Number.isInteger(page.id) && page.id > 0 && !taken.has(page.id)) {
            taken.add(page.id);
            seq = Math.max(seq, page.id);
        } else {
            page.id = null;
        }
    }
    for (const page of pages) if (page.id === null) page.id = ++seq;
    pager.seq = seq;
    pager.pages = pages;
    for (const page of pages) {
        // A restart's surge instance is drawn with the fleet.
        if (page.surge) refreshSatellites(serviceById(page.serviceId));
    }
    return pages;
}

export {
    buyRunbook,
    canGoDown,
    canRepairNow,
    downProbes,
    isOnCallPreview,
    openDownPage,
    openLeakPage,
    pageNotice,
    pagerCapacityUnits,
    pagerSaveData,
    readOnCallSwitch,
    repairNow,
    repairNowCost,
    repairSlowly,
    replaceCost,
    replaceNode,
    resetPager,
    restartNode,
    restorePager,
    restartRolls,
    restartSurges,
    runbookBlocker,
    runbookCost,
    runbookHeld,
    runbookOffered,
    setOnCallPreview,
    updatePager,
};
