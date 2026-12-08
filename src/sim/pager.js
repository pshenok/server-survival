// The On Call pager (v3.2 "On Call", phase A unit 5): SURVIVAL's incidents.
//
// The rule of the release: the board fails a little before it fails a lot,
// and anything that breaks stays broken until you act. This file is the
// "stays broken" half. It schedules pages; this unit has one kind, the
// MEMORY LEAK, on Compute and Container nodes. The fixes are the plain
// functions restartNode() and replaceNode(), which a bot (the headless
// harness's PagerBot) or a page card (src/ui/oncall-ui.js, phase B) calls.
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
//                 on the page, the scaler keeps scaling its own instances
//                 (up to its cap, which the surge does not take a place in)
//                 while it is up, and an ASG switched off mid-restart takes
//                 it away (the restart goes on as a lone node's). See
//                 sim/autoscaling.js's header for what counts it.
//                 NO HEADROOM: a fleet already at the ASG's maxInstances
//                 (ready + warming) has no room to boot a surge instance,
//                 so it rolls without one (phase A's roll, unchanged): one
//                 instance out at a time while the rest carry the traffic.
//                 At the ASG's 75% target the four left of a fleet of five
//                 run at about 94% for each 6 s (a fleet of 2 with no surge
//                 would run its survivor at 150%: phase A's finding, in the
//                 tests/sim/pager.test.mjs header), and the restarting
//                 instance still counts in totalLoad's denominator, so the
//                 scaler reads the fleet as quieter than it is and may
//                 retire an instance mid-roll. The card's Restart label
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
// How it reaches the simulation (three hooks, all no-ops for a node without
// a page, so campaign and sandbox are untouched by construction; the pager
// only ever opens pages in survival):
//   - Service.getEffectiveCapacity() asks pagerCapacityUnits(): the node's
//     capacity in units of one READY instance, summed PER INSTANCE, so a
//     rolling restart can take exactly one instance out.
//   - isRoutable() (sim/circuit-breaker.js) skips a node whose page has it
//     offline: `page.offline`, a DEDICATED flag like the GPU's modelLoading,
//     never isDisabled, which the random-event system re-enables at will.
//   - Service.update()'s SQS pull loop does not pull into an offline node.
//
// State: STATE.pager (plain data, so a save stays serializable; resetPager()
// rebuilds it on resetGame and on loadGameState) and service.page, the open
// page of that node or null. One page per node, never two. A page that
// closes keeps a note of how (page.closed: "restart", "replace", or "dropped"
// when its node was demolished) and when (page.closedAt), so the card that
// showed it can say "Fixed in 12s" after it has left STATE.pager.pages.
//
// Randomness: the schedule draws Math.random exactly twice per slot (which
// node, then the gap to the next slot; only the gap when no node qualifies),
// so a harness that pins Math.random pins the pager too.

import { CONFIG } from "../config.js";
import { STATE } from "../state.js";
// Runtime-only cycle (pager.js -> actions.js -> ... -> Service.js ->
// pager.js): hoisted function declarations, only dereferenced at runtime,
// long after every module has evaluated (the established pattern).
import { failRequest, flashMoney } from "../core/actions.js";
import { FAIL_REASONS } from "../core/failure-reasons.js";
import { instanceCount, refreshSatellites, warmupFor } from "./autoscaling.js";
import { initBreaker } from "./circuit-breaker.js";

const LEAK = "leak";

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
    return { opened: 0, fixed: 0, fixSecTotal: 0, crashes: 0 };
}

/**
 * A new run's pager: nothing open, the first slot at the unlock time. Called
 * by resetGame() (after the clock is rewound) and by loadGameState() (after
 * it is restored): a loaded run's next page comes minIntervalSec after the
 * load, not at once. A save holds no live pages yet (unit 11 of the plan
 * adds that), so loading clears them, like the rolling metrics windows.
 * On when CONFIG.pager.enabled or the preview switch says so, and then only
 * in a survival run (both callers set STATE.gameMode first).
 */
function resetPager() {
    const cfg = CONFIG.pager;
    const now = STATE.elapsedGameTime || 0;
    for (const s of STATE.services) {
        const hadSurge = !!s.page?.surge;
        s.page = null;
        if (hadSurge) refreshSatellites(s); // the surge instance goes with it
    }
    STATE.pager = {
        enabled: (!!cfg?.enabled || onCallPreview) && STATE.gameMode === "survival",
        nextPageAt: now >= cfg.unlockSec ? now + cfg.minIntervalSec : cfg.unlockSec,
        pages: [],
        seq: 0,
        stats: freshStats(),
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
    return !!page && page.phase !== "crashed" && isFleet(service);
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
    };
    pager.pages.push(page);
    pager.stats.opened++;
    service.page = page;
    return page;
}

/**
 * The capacity hook (Service.getEffectiveCapacity): the node's capacity in
 * units of one ready instance, or null when no page touches it, which keeps
 * the unpaged path byte-identical. 0 means offline.
 */
function pagerCapacityUnits(service) {
    const page = service.page;
    if (!page) return null;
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

// Close a page. `how` is "restart" or "replace" for a fix, null when the
// node is gone (demolished): that page is dropped, not counted as fixed.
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
    // A fleet that shrank to one instance mid-roll, with no surge instance
    // to stand in, has nothing left to carry the traffic: the restart takes
    // the node out.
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
    closePage(page, service, "restart");
}

function advancePage(page, dt) {
    const service = serviceById(page.serviceId);
    if (!service) {
        closePage(page, null, null);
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

/**
 * One frame of the pager, from animate() after the random events, on the
 * game-scaled dt. Survival only, and only while STATE.pager.enabled.
 */
function updatePager(dt) {
    const pager = STATE.pager;
    if (!pager?.enabled || STATE.gameMode !== "survival" || !(dt > 0)) return;

    for (const page of pager.pages.slice()) advancePage(page, dt);

    if ((STATE.elapsedGameTime || 0) >= pager.nextPageAt) {
        const candidates = STATE.services.filter(
            (s) => !s.page && CONFIG.pager.leak.types.includes(s.type)
        );
        if (candidates.length > 0) {
            openLeakPage(candidates[Math.floor(Math.random() * candidates.length)]);
        }
        pager.nextPageAt += drawGapSec();
    }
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

export {
    isOnCallPreview,
    openLeakPage,
    pagerCapacityUnits,
    readOnCallSwitch,
    replaceCost,
    replaceNode,
    resetPager,
    restartNode,
    restartRolls,
    restartSurges,
    setOnCallPreview,
    updatePager,
};
