// Auto-Scaling Group engine (#195, Wave 1 of #193) — the flagship compute
// mechanic. A Compute node with ASG enabled grows a fleet of instances under
// sustained load and shrinks it when the load passes:
//
//   util > targetUtil          held for sustainSec, cooldown elapsed -> boot
//     OR queue pressure high    ONE instance. It warms for warmupSec and
//                              carries NO traffic until then (the cold-start
//                              lesson: you pay for it from boot, you get
//                              capacity only later).
//   util < scaleInUtil         held for sustainSec, cooldown elapsed ->
//     AND queue pressure low    retire one instance immediately (newest
//                              first).
//
// Queue pressure (#220) is the second scaling signal: a fleet that PULLS from
// an upstream Queue caps its own intake at current capacity, so a saturated
// consumer reads comfortable utilization forever while the queue behind it
// grows without bound. The engine therefore also watches the fill ratio of
// every connected upstream SQS (max across queues) and scales out when it
// stays past cfg.queuePressureThreshold — the sim's version of SQS
// ApproximateNumberOfMessages target tracking. Both signals feed the SAME
// asgAbove accumulator, sustain window and cooldown; scale-in additionally
// requires the pressure to have dropped below HALF the threshold, otherwise
// the fleet would flap (drain a little, util still 0, retire the instance it
// just booted).
//
// The gap between the two thresholds is the hysteresis that stops a fleet
// from flapping; cooldownSec caps how fast the fleet can change at all.
//
// Survival scales on a different signal with different rules (#74 knee step
// 5): see scalingRules(). Campaign and sandbox keep the rules above exactly.
//
// The On Call pager's SURGE instance (src/sim/pager.js, phase B unit 7): a
// rolling Restart on a fleet boots one extra instance first, rolls the fleet
// while it stands in for the instance that is out, then retires it (maxSurge
// 1). It is not the scaler's: it lives on the node's page (page.surge, with
// page.surgeLeft its warmup), never in `instances`, so totalLoad's
// denominator never sees it, and neither does the scaler: its scale-in floor
// and its maxInstances cap count only its own instances (ready + warming).
// It needs headroom under the cap to BOOT (pager.js restartSurges(): at the
// cap a restart rolls without one), but once it is up the scaler still
// scales out to the cap if the load asks for it, as an autoscaler does
// during a real rolling update; for those seconds the fleet holds one
// instance more than maxInstances. Everything that counts what EXISTS
// counts it: upkeep, the satellites and the fleet badge (instanceCount,
// warmingCount). A node with no page, which is every node outside an On
// Call run, has none, so these lines are unchanged there.
//
// The readings print the surge instance BESIDE the fleet, never inside it
// (On Call phase C unit 2, fleetReading()): the AUTO label and the tooltip
// read "5/5 +1" and the metrics panel's badge "×5+1" for a fleet of five
// with its surge instance up, not "6/5", which read as the cap broken. The
// sim keeps max + 1 (counting the surge in the cap ended runs: B7's table in
// tests/sim/pager.test.mjs). No page, no "+1": every reading outside an On
// Call run is the plain count it was.
//
// NO SCALE-IN DURING A RESTART (On Call phase C unit 2): while a node's page
// is restarting it (service.page?.phase "restarting": a fleet's rolling
// restart, with its surge instance or without one at the cap, or a lone or
// crashed node's offline restart) the scaler does not scale in. A quiet
// reading feeds no scale-in streak while it lasts, so the first retire after
// the restart needs a fresh hold under the threshold. Scale-out runs as
// before. Why: the instance out for its restart still counts in totalLoad's
// denominator, so mid-roll the fleet reads quieter than it is, and at the
// cap (no surge to stand in) the scaler retired an instance mid-roll and
// ended a run (0x1234 at 15:22, B7). The real-world equivalent is scale-in
// protection during a deployment. A node with no page, which is every node
// outside an On Call run, never meets it: Classic, campaign and sandbox
// scale exactly as before.
//
// State lives on the Service instance (initAutoscaling seeds it for every
// service, so capacity/upkeep math is uniform):
//   asgEnabled  bool     — ASG mode on (Compute only)
//   instances   int      — READY instances, >= 1; capacity multiplier
//   warming     array    — {remaining} countdowns in game seconds
//   asgAbove/asgBelow    — how long util has held past a threshold
//   asgCooldown          — seconds left before another scaling action
//   lastScaleAt          — STATE.elapsedGameTime of the last action
//   satellites  array    — the ring of satellite meshes (visual only)
//
// All timers accumulate the game-scaled dt that Service.update() receives
// (same semantics as core/metrics.js), so pause freezes the fleet and
// fast-forward scales it — no wall clock anywhere.

import { CONFIG } from "../config.js";
import { STATE } from "../state.js";

// Satellite ring geometry (visual only).
const SAT_RADIUS = 3.4;
const SAT_WIDTH = 0.9;
const SAT_HEIGHT = 1.4;
const SAT_WARMING_OPACITY = 0.35;

// ASG is the "scale out instead of scale up" counterpart to the tier upgrades.
// Compute runs it (Serverless already auto-scales by construction), and so does
// the Container Cluster (#198) — the same fleet mechanic, but with a longer
// node-pool warmup (see warmupFor / CONFIG.autoscaling.containerWarmupSec).
function canAutoscale(service) {
    return service.type === "compute" || service.type === "container";
}

// Cold-start duration for a booting instance. Container's node pool warms
// notably longer than an ASG Compute's VM, so its scale-out lag is the
// distinguishing pain (#198).
function warmupFor(service) {
    const cfg = CONFIG.autoscaling;
    return service.type === "container"
        ? (cfg.containerWarmupSec ?? cfg.warmupSec)
        : cfg.warmupSec;
}

// Queue-depth signal (#220). Fill ratio of the fullest upstream SQS this
// fleet pulls from — discovery mirrors the compute pull loop in
// Service.update() (type + connection into this node), so the fleet scales
// on precisely the queues it is wired to drain. A queue's backlog lives in
// BOTH arrays: `processing` holds the jobs parked by the "requeue-next"
// wait-for-pull outcome, `queue` the overflow behind them.
//
// Deliberately NOT the pull loop's full isRoutable() gate: a drowning SQS
// trips its own breaker (its parked jobs re-roll load failures and a
// pull-drained queue never records a success), so requiring routability
// would blind the signal in exactly the backlog it exists to detect. Real
// queue metrics work the same way — ApproximateNumberOfMessages reports the
// backlog no matter how sick the consumers are. Only a disabled queue
// (outage event) is skipped: its backlog is frozen and no fleet size can
// drain it. Returns 0 when the node has no upstream SQS — i.e. for every
// ALB-push fleet, which keeps this signal a strict no-op for them.
function upstreamQueuePressure(service) {
    let pressure = 0;
    for (const s of STATE.services) {
        if (s.type !== "sqs" || s.isDisabled) continue;
        if (!s.connections.includes(service.id)) continue;
        const fill =
            (s.queue.length + s.processing.length) / (s.config.maxQueueSize || 20);
        if (fill > pressure) pressure = fill;
    }
    return pressure;
}

// What the engine scales on, by mode. A SWITCH on the mode, like the failure
// knee's in Service.update, never a gate:
//
//   campaign, sandbox   totalLoad vs targetUtil 0.7 / scaleInUtil 0.3, both
//                       held for sustainSec. Byte for byte what shipped:
//                       levels such as L16 were tuned against it, and the sim
//                       suite, which defaults to sandbox, is sandbox's spec.
//   survival            smoothedLoad vs survivalTargetUtil 0.375 (75% of
//                       rated capacity) / survivalScaleInUtil 0.20 (40%),
//                       with the three changes below.
//
// Why survival moved (knee spec section 7): totalLoad is instantaneous, its
// numerator is a whole job count, and 0.7 of it is 140% of rated capacity. A
// fleet scaled out only after its node was already dropping requests, and
// retired the new instance the moment the noisy signal dipped under 0.3: the
// 1<->2 flap. smoothedLoad is the same ratio through a 2.5 s trailing mean.
//
// The spec's two thresholds alone made the flap WORSE, not better: on the
// reference board at a steady 5 rps it went from 0-3 scaling actions in 180 s
// (5 seeds) to 5-15, as close as 5 s apart. Three changes fix that, and each
// is measured in tests/sim/asg-smoothed-load.test.mjs:
//
//   1. Retire a READY instance only if the fleet left behind would still read
//      under survivalScaleInUtil: util x n / (n - 1) < 0.20. The pair alone
//      cannot hold a fleet still: 0.20 x 2 = 0.40 is ABOVE the 0.375 target,
//      so a two-instance fleet under 0.20 retires into a single instance
//      that is already over the target and boots it straight back. Guarding
//      only against that (the smaller fleet must stay under the TARGET) did
//      not help: the jitter left in the mean carried the single instance back
//      over 0.375 within seconds (still 5-16 actions in 180 s). The smaller
//      fleet has to land under the low watermark, so in effect a fleet of n
//      retires below 0.20 x (n - 1) / n: 0.10 at two instances, 0.15 at
//      four. Cancelling a boot that is still warming changes no capacity, so
//      it is not guarded.
//   2. Scale out after survivalSustainSec 0.5 s over the target, not 2 s.
//      The signal is already a 2.5 s trailing mean (the Monitoring alert's
//      hold was cut from 3 s to 1 s for the same reason). With 2 s stacked on
//      top, the leftover jitter kept resetting the hold, and on the plain RPS
//      ramp the Compute reached the knee's 90% onset before its first boot
//      on 14 of 32 seeds (0 of 32 with 0.5 s).
//   3. Scale in after survivalScaleInSustainSec 10 s under the threshold:
//      out fast, in slow, as real target tracking does. A two-second dip of a
//      noisy mean is not a quiet period.
//
// The fourth piece lives in setReadyInstances(): smoothedLoad follows the
// fleet size, in every mode, because both signals are per READY instance.
function scalingRules(service) {
    const cfg = CONFIG.autoscaling;
    if (STATE.gameMode === "survival") {
        return {
            util: service.smoothedLoad || 0,
            targetUtil: cfg.survivalTargetUtil,
            scaleInUtil: cfg.survivalScaleInUtil,
            scaleOutSustainSec: cfg.survivalSustainSec,
            scaleInSustainSec: cfg.survivalScaleInSustainSec,
            guardRetire: true,
        };
    }
    return {
        util: service.totalLoad,
        targetUtil: cfg.targetUtil,
        scaleInUtil: cfg.scaleInUtil,
        scaleOutSustainSec: cfg.sustainSec,
        scaleInSustainSec: cfg.sustainSec,
        guardRetire: false,
    };
}

// What the fleet would read after the next scale-in. Retiring a ready
// instance spreads the same work over one fewer; cancelling a warming boot
// (scale-in pops those first) leaves the ready capacity as it is.
function utilAfterScaleIn(service, util) {
    const ready = service.instances || 1;
    if (service.warming.length > 0 || ready <= 1) return util;
    return (util * ready) / (ready - 1);
}

// Change the READY instance count. totalLoad divides by it, so it moves the
// moment the fleet does; smoothedLoad is that ratio's trailing mean, and on
// its own it would keep the old fleet's reading for seconds. After a boot
// became ready, survival's ASG then saw a node still over its target and
// booted a third instance it did not need (a 1->2->3->2 overshoot at 6-7 rps
// on the reference board), and the knee kept rolling the old load. Rescaling
// the mean by old/new keeps it the trailing mean of the work in the node over
// the capacity it has NOW. In campaign and sandbox smoothedLoad feeds only
// the load ring, the Monitoring alert and the run report, not the sim.
function setReadyInstances(service, next) {
    const prev = service.instances || 1;
    if (next === prev) return;
    if (service.smoothedLoad) service.smoothedLoad *= prev / next;
    service.instances = next;
}

// Seeded from the Service constructor for EVERY type. Non-compute services
// keep asgEnabled false and instances 1 forever, which makes the instance
// multiplier in getEffectiveCapacity/totalLoad a no-op for them.
function initAutoscaling(service) {
    service.asgEnabled = false;
    service.instances = 1;
    service.warming = [];
    service.asgAbove = 0;
    service.asgBelow = 0;
    service.asgCooldown = 0;
    service.lastScaleAt = 0;
    service.satellites = [];
}

// The pager's surge instance (see the header): 1 while a rolling restart
// has one, warming or ready, else 0. Plain data on the page, read here
// without importing the pager.
function surgeCount(service) {
    return service.page?.surge ? 1 : 0;
}

function surgeWarming(service) {
    return service.page?.surge && service.page.surgeLeft > 0 ? 1 : 0;
}

// What the scaler itself runs: ready + its own boots, never the surge. Its
// cap and its floor are on this.
function scalerCount(service) {
    return (service.instances || 1) + (service.warming ? service.warming.length : 0);
}

// Ready + warming + a restart's surge instance. Capacity counts only
// `instances`; upkeep counts this — real clouds bill an instance from boot,
// not from readiness.
function instanceCount(service) {
    return scalerCount(service) + surgeCount(service);
}

function warmingCount(service) {
    return (service.warming ? service.warming.length : 0) + surgeWarming(service);
}

/**
 * A fleet's size as the readings print it (see the header): `count`, the
 * scaler's own instances (ready + warming, what its cap is on), and `surge`,
 * 1 while a restart's surge instance exists (warming or ready), else 0. The
 * AUTO label and tooltip print "count/max", then " +1" with a surge; the
 * metrics badge "×count", then "+1". Digits and a sign only: no locale
 * string.
 */
function fleetReading(service) {
    return { count: scalerCount(service), surge: surgeCount(service) };
}

// Whether the scaler holds off scaling in: a restart is under way on the
// node (see the header). Plain data on the page, read without importing the
// pager; a node with no page is never held.
function scaleInHeld(service) {
    return service.page?.phase === "restarting";
}

// Toggle from the UI. Turning ASG OFF collapses the fleet back to a single
// instance immediately (any warming boot is cancelled) — the player gets an
// instant, legible result and stops paying for the fleet the same frame.
function toggleAutoscaling(service) {
    if (!canAutoscale(service)) return false;
    service.asgEnabled = !service.asgEnabled;
    if (!service.asgEnabled) {
        setReadyInstances(service, 1);
        service.warming = [];
    }
    service.asgAbove = 0;
    service.asgBelow = 0;
    service.asgCooldown = 0;
    refreshSatellites(service);
    return service.asgEnabled;
}

// The single call site is Service.update(); the gate lives here so the
// caller stays one unconditional line.
function updateAutoscaling(service, dt) {
    if (!service.asgEnabled || !canAutoscale(service)) return;
    // Paused: freeze the fleet exactly like the metrics buffers do. dt is
    // already 0 at timeScale 0, but the explicit guard keeps a future
    // unscaled caller from warming instances while the game is stopped.
    if (STATE.timeScale === 0) return;

    const cfg = CONFIG.autoscaling;
    let changed = false;

    // Cold start: warming instances become ready (and only then count
    // toward capacity).
    for (let i = service.warming.length - 1; i >= 0; i--) {
        service.warming[i].remaining -= dt;
        if (service.warming[i].remaining <= 0) {
            service.warming.splice(i, 1);
            setReadyInstances(service, (service.instances || 1) + 1);
            changed = true;
        }
    }

    service.asgCooldown = Math.max(0, service.asgCooldown - dt);

    // Utilization of the CURRENT ready fleet — both load signals divide by
    // the instance count, so a fleet at half load reads half no matter how
    // wide it is. That is what makes scale-in possible at all. Which signal,
    // which thresholds and which holds depend on the mode: scalingRules().
    const rules = scalingRules(service);
    const { util, targetUtil, scaleInUtil } = rules;
    // Second signal (#220): a pull-based fleet never looks busy however deep
    // the upstream queue gets, so queue pressure feeds the SAME accumulator
    // as utilization — one state machine, two reasons to grow. It is the
    // same in every mode.
    const pressureThreshold = cfg.queuePressureThreshold ?? 0.5;
    const queuePressure = upstreamQueuePressure(service);
    if (util > targetUtil || queuePressure > pressureThreshold) {
        service.asgAbove += dt;
        service.asgBelow = 0;
    } else if (
        !scaleInHeld(service) &&
        util < scaleInUtil &&
        queuePressure < pressureThreshold / 2 &&
        (!rules.guardRetire || utilAfterScaleIn(service, util) < scaleInUtil)
    ) {
        // Scale-in demands BOTH quiet: half the threshold is the queue-side
        // hysteresis gap — without it the fleet scales out on pressure,
        // drains a little, still reads util 0 and immediately retires the
        // instance it just booted. Survival also demands that the smaller
        // fleet would still be quiet (guard 1 in scalingRules); a fleet that
        // fails that check is inside the band and holds its size.
        service.asgBelow += dt;
        service.asgAbove = 0;
    } else {
        // Inside the hysteresis band — neither streak survives. So does a
        // quiet reading while a restart holds scale-in off (scaleInHeld,
        // see the header): asgBelow stays 0, so nothing retires.
        service.asgAbove = 0;
        service.asgBelow = 0;
    }

    if (service.asgCooldown <= 0) {
        // The scaler's own instances only (see the header): a restart's
        // surge instance never blocks a scale-out, and scale-in can never
        // retire it or count it toward minInstances.
        const total = scalerCount(service);
        if (service.asgAbove >= rules.scaleOutSustainSec && total < cfg.maxInstances) {
            service.warming.push({ remaining: warmupFor(service) });
            service.asgAbove = 0;
            service.asgCooldown = cfg.cooldownSec;
            service.lastScaleAt = STATE.elapsedGameTime || 0;
            changed = true;
        } else if (service.asgBelow >= rules.scaleInSustainSec && total > cfg.minInstances) {
            // Newest first: cancel a boot in progress before retiring a
            // healthy ready instance (and never drop below minInstances).
            if (service.warming.length > 0) service.warming.pop();
            else setReadyInstances(service, service.instances - 1);
            service.asgBelow = 0;
            service.asgCooldown = cfg.cooldownSec;
            service.lastScaleAt = STATE.elapsedGameTime || 0;
            changed = true;
        }
    }

    if (changed) refreshSatellites(service);
}

// Upkeep multiplier for the fleet: instance #1 at base price, every further
// instance (ready OR warming) at instanceUpkeepFactor of it.
function upkeepInstanceFactor(service) {
    const extra = instanceCount(service) - 1;
    if (extra <= 0) return 1;
    return 1 + extra * (CONFIG.autoscaling.instanceUpkeepFactor ?? 1);
}

// ---- Visuals: one satellite box per EXTRA instance, in a ring ----

function makeSatellite(service) {
    const geo = new THREE.BoxGeometry(SAT_WIDTH, SAT_HEIGHT, SAT_WIDTH);
    const mat = new THREE.MeshStandardMaterial({
        // Match the fleet to its parent so a Container's node pool reads as
        // Container-blue, not Compute-orange (#198).
        color: CONFIG.colors[service.type] ?? CONFIG.colors.compute,
        roughness: 0.2,
        transparent: true,
        opacity: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    // Child of the parent mesh, so dragging the node carries the fleet and
    // the raycast walk-up in input/handlers.js still resolves to the parent.
    service.mesh.add(mesh);
    return mesh;
}

function disposeSatellite(service, mesh) {
    service.mesh.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
}

// Rebuild the ring to match (instances + warming + surge - 1). Slots are
// fixed by maxInstances so existing boxes never shuffle when the fleet
// changes size (the one exception: a restart's surge instance on a fleet the
// scaler has also taken to the cap, when the ring spreads out by one slot for
// those seconds); warming instances (a warming surge included) take the last
// slots and render semi-transparent, a ready surge renders solid.
function refreshSatellites(service) {
    if (!service.mesh) return;
    if (!service.satellites) service.satellites = [];

    const want = Math.max(0, instanceCount(service) - 1);
    while (service.satellites.length > want) {
        disposeSatellite(service, service.satellites.pop());
    }
    while (service.satellites.length < want) {
        service.satellites.push(makeSatellite(service));
    }

    const slots = Math.max(1, (CONFIG.autoscaling.maxInstances || 5) - 1, want);
    const readyExtra = Math.max(
        0,
        (service.instances || 1) - 1 + surgeCount(service) - surgeWarming(service)
    );
    for (let i = 0; i < service.satellites.length; i++) {
        const angle = (i / slots) * Math.PI * 2;
        const sat = service.satellites[i];
        sat.position.set(
            Math.cos(angle) * SAT_RADIUS,
            -service.mesh.position.y + SAT_HEIGHT / 2 + 0.05,
            Math.sin(angle) * SAT_RADIUS
        );
        const isWarming = i >= readyExtra;
        sat.material.opacity = isWarming ? SAT_WARMING_OPACITY : 1;
        sat.userData.warming = isWarming;
    }
}

function disposeSatellites(service) {
    if (!service.satellites) return;
    service.satellites.forEach((sat) => {
        service.mesh.remove(sat);
        sat.geometry.dispose();
        sat.material.dispose();
    });
    service.satellites = [];
}

export {
    canAutoscale,
    disposeSatellites,
    fleetReading,
    initAutoscaling,
    instanceCount,
    refreshSatellites,
    scalingRules,
    toggleAutoscaling,
    updateAutoscaling,
    upkeepInstanceFactor,
    upstreamQueuePressure,
    warmingCount,
    warmupFor,
};
