// Pages survive save and load (v3.2 "On Call", phase B unit 12): a save made
// during an On Call run keeps its open pages and the pager's schedule, and
// loading it picks them up where they were (src/sim/pager.js, SAVE AND LOAD
// in its header; src/persistence/save-load.js writes pagerSaveData() and
// calls restorePager() once the board is back).
//
// What is pinned here, from the backlog's B12 test list:
//   - ROUND TRIPS, each the same run twice: save, let the original carry on
//     for a while, then load the save and let it carry on again. The loaded
//     pager must equal the saved one (pages, schedule, stats, the runbook)
//     and the second stretch must equal the first FRAME BY FRAME: every
//     page's phase, seconds left, capacity, crashes and restart progress, and
//     every node's effective capacity, routability, instance count (the
//     surge instance included) and drawn satellites. Mid-warning, mid-failing,
//     mid-crash, mid-restart while the surge instance boots and mid-roll once
//     it is up, a restart the runbook started (it closes as the runbook's),
//     a page the runbook held (phase C unit 5: it stays held and the
//     player's through the load, the runbook never touching it),
//     and Node down, down and repairing slowly, and (phase C unit 3) in its
//     warning (pulled on the original's frame, the outage at the pull) and
//     repaired in place (in rotation through the load). One of them runs a schedule
//     slot inside the stretch, with Math.random pinned the same for both,
//     so the next page opens at the same second on the same node with the
//     same id.
//   - the cards and rings come back on the next frame, for the restored page
//     objects and nodes; a card the replaced run had under a restored page's
//     id (its result line) gives way to the restored page's own card
//   - a Classic run's save never has pages, whatever STATE holds; loading a
//     Classic save resets the pager (off in a Classic tab; on in an On Call
//     tab, with nothing open and the next slot a minute after the load, never
//     the Classic save's stale slot); an On Call save in a Classic tab
//     restores nothing
//   - OLD SAVES: fixtures written by saveGameState() as it was before this
//     unit (commit 1fb0027, in headless Chromium: what a browser puts in
//     localStorage), tests/fixtures/save-v2.0-*.json. A Classic survival save
//     loads as before (and so does the same file with its `pager` taken out,
//     a save from before the pager existed); an On Call save of that format
//     (STATE spread, pages included) brings its two pages back. The save's
//     version stays "2.0": the pager is an optional field, read defensively,
//     so nothing needed a bump.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { STATE } from "../../src/state.js";
import { CONFIG } from "../../src/config.js";
import { resetGame } from "../../game.js";
import { createConnection, createService } from "../../src/sim/topology.js";
import { loadGameState, saveGameState } from "../../src/persistence/save-load.js";
import { instanceCount, refreshSatellites, toggleAutoscaling } from "../../src/sim/autoscaling.js";
import { isRoutable } from "../../src/sim/circuit-breaker.js";
import {
    buyRunbook,
    openDownPage,
    openLeakPage,
    pagerSaveData,
    repairNow,
    repairSlowly,
    replaceNode,
    restartNode,
    restorePager,
    setOnCallPreview,
    updatePager,
} from "../../src/sim/pager.js";
import { getOnCallCards, getPageRings, syncOnCallUI } from "../../src/ui/oncall-ui.js";
import { mulberry32 } from "../helpers/reference-board.mjs";
import { REAL_RANDOM } from "../helpers/campaign-play.mjs";

const T = globalThis.THREE;
const DT = 0.1;
const LEAK = CONFIG.pager.leak;
const DOWN = CONFIG.pager.down;
const SAVE_KEY = "serverSurvivalSave";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixture = (name) => JSON.parse(readFileSync(resolve(root, "tests", "fixtures", name), "utf8"));
const CLASSIC_FIXTURE = "save-v2.0-classic-survival.json";
const ONCALL_FIXTURE = "save-v2.0-oncall-open-pages.json";

// A survival run the way the game starts one, On Call through the preview
// switch unless `preview: false` (Classic). The clock starts at 6:40, past
// both unlocks. In On Call the scheduler's next slot is far off but a number
// a save keeps (Infinity is written as null); a Classic run's stays where
// resetGame put it, as in the game. A nonzero animationId keeps resetGame and
// loadGameState from starting the real requestAnimationFrame loop.
function startRun({ preview = true } = {}) {
    setOnCallPreview(preview);
    STATE.animationId = STATE.animationId || 1;
    resetGame("survival");
    STATE.timeScale = 1;
    STATE.money = 1e6;
    STATE.elapsedGameTime = 400;
    if (preview) STATE.pager.nextPageAt = 5000;
}

function build(type, x, z) {
    const before = STATE.services.length;
    createService(type, new T.Vector3(x, 0, z));
    expect(STATE.services.length, `${type} was placed`).toBe(before + 1);
    return STATE.services[STATE.services.length - 1];
}

// Monitoring (so a leak is heard at its warning), a Load Balancer in front of
// a lone Compute and an ASG fleet of two, and a Database behind them.
function buildBoard() {
    const monitor = build("monitor", -48, -48);
    const alb = build("alb", -16, 0);
    const lone = build("compute", 0, -8);
    const fleet = build("compute", 0, 8);
    const db = build("db", 16, 0);
    createConnection("internet", alb.id);
    for (const c of [lone, fleet]) {
        createConnection(alb.id, c.id);
        createConnection(c.id, db.id);
    }
    if (!fleet.asgEnabled) expect(toggleAutoscaling(fleet)).toBe(true);
    fleet.instances = 2;
    fleet.asgCooldown = Infinity;
    refreshSatellites(fleet);
    return { monitor, alb, lone, fleet, db };
}

// The pager's own clock, without traffic: phases move, nothing else does.
function advance(sec, each = null) {
    const n = Math.round(sec / DT);
    for (let i = 0; i < n; i++) {
        STATE.elapsedGameTime += DT;
        updatePager(DT);
        if (each) each();
    }
}

// Everything the simulation reads of the pager and the paged nodes.
function view() {
    return {
        t: STATE.elapsedGameTime,
        enabled: STATE.pager.enabled,
        nextPageAt: STATE.pager.nextPageAt,
        seq: STATE.pager.seq,
        stats: { ...STATE.pager.stats },
        runbook: STATE.pager.runbook,
        runbookOffered: STATE.pager.runbookOffered,
        pages: STATE.pager.pages.map((p) => ({ ...p })),
        nodes: STATE.services.map((s) => ({
            id: s.id,
            page: s.page ? s.page.id : null,
            pageIsListed: s.page ? STATE.pager.pages.includes(s.page) : null,
            capacity: s.getEffectiveCapacity(),
            routable: isRoutable(s),
            instances: instanceCount(s),
            satellites: s.satellites ? s.satellites.length : 0,
        })),
    };
}

const node = (id) => STATE.services.find((s) => s.id === id);

// The same run twice from one save (see the header): save, carry on for
// `seconds` recording every frame, load the save, carry on again. With
// `seed`, Math.random is pinned to the same sequence for both stretches.
function roundTrip(seconds, { seed = null } = {}) {
    saveGameState();
    const saved = view();
    const stretch = () => {
        if (seed !== null) Math.random = mulberry32(seed);
        const frames = [];
        advance(seconds, () => frames.push(view()));
        return frames;
    };
    const first = stretch();
    loadGameState();
    expect(globalThis.alertCalls ?? []).toHaveLength(0);
    const loaded = view();
    const second = stretch();
    return { saved, loaded, first, second };
}

function expectSameRun({ saved, loaded, first, second }) {
    expect(loaded).toEqual(saved);
    expect(second.length).toBe(first.length);
    for (let i = 0; i < first.length; i++) {
        if (JSON.stringify(second[i]) !== JSON.stringify(first[i])) {
            // Report the first frame that differs, not 600 of them.
            expect(second[i], `frame ${i} at ${first[i].t.toFixed(1)} s`).toEqual(first[i]);
        }
    }
}

const phasesSeen = (frames, id) => [
    ...new Set(frames.map((f) => f.pages.find((p) => p.id === id)?.phase ?? "closed")),
];

beforeEach(() => {
    try {
        localStorage.removeItem(SAVE_KEY);
    } catch {
        /* storage unavailable */
    }
    if (globalThis.alertCalls) globalThis.alertCalls.length = 0;
    startRun();
});

afterEach(() => {
    Math.random = REAL_RANDOM;
    vi.restoreAllMocks();
});

afterAll(() => {
    setOnCallPreview(false);
    resetGame("survival");
});

// ============================================================== round trips

describe("a save keeps the open pages, and a load picks them up where they were", () => {
    it("mid-warning: the warning, the failures and the crash after the load are the original's, frame by frame", () => {
        const { lone } = buildBoard();
        const page = openLeakPage(lone);
        advance(20);
        expect(page.phase).toBe("warning");
        expect(page.left).toBeCloseTo(LEAK.warningSec - 20, 6);
        const trip = roundTrip(LEAK.warningSec + LEAK.rampSec + LEAK.oomSec);
        expect(trip.saved.pages).toHaveLength(1);
        expectSameRun(trip);
        expect(phasesSeen(trip.second, page.id)).toEqual(["warning", "failing", "crashed"]);
        // The page sits on the RESTORED node, which is a new object.
        const restored = node(lone.id);
        expect(restored).not.toBe(lone);
        expect(restored.page).toBe(STATE.pager.pages[0]);
    });

    it("mid-failing: capacity keeps falling from where it was, then the crash", () => {
        const { lone } = buildBoard();
        const page = openLeakPage(lone);
        advance(LEAK.warningSec + 10);
        expect(page.phase).toBe("failing");
        expect(page.factor).toBeLessThan(1);
        const trip = roundTrip(LEAK.rampSec + LEAK.oomSec);
        expectSameRun(trip);
        const savedNode = trip.saved.nodes.find((n) => n.id === lone.id);
        expect(savedNode.capacity).toBeLessThan(lone.config.capacity);
        expect(trip.loaded.nodes.find((n) => n.id === lone.id).capacity).toBe(savedNode.capacity);
        expect(phasesSeen(trip.second, page.id)).toEqual(["failing", "crashed", "warning"]);
    });

    it("mid-crash: the node is offline after the load and comes back on the original's second", () => {
        const { lone } = buildBoard();
        const page = openLeakPage(lone);
        advance(LEAK.warningSec + LEAK.rampSec + 3);
        expect(page.phase).toBe("crashed");
        expect(page.crashes).toBe(1);
        const trip = roundTrip(LEAK.oomSec);
        expectSameRun(trip);
        const loadedNode = trip.loaded.nodes.find((n) => n.id === lone.id);
        expect(loadedNode.capacity).toBe(0);
        expect(loadedNode.routable).toBe(false);
        expect(trip.loaded.stats.crashes).toBe(1);
        expect(trip.loaded.pages[0].crashes).toBe(1);
        expect(phasesSeen(trip.second, page.id)).toEqual(["crashed", "warning"]);
    });

    it("mid-restart while the surge instance boots: it comes back booting, the roll and the retirement follow", () => {
        const { fleet } = buildBoard();
        const page = openLeakPage(fleet);
        advance(10);
        expect(restartNode(fleet)).toBe(true);
        expect(page.surge).toBe(true);
        advance(1);
        expect(page.surgeLeft).toBeGreaterThan(0);
        const trip = roundTrip(10 + 2 * LEAK.restartSec);
        expectSameRun(trip);
        const at = (v) => v.nodes.find((n) => n.id === fleet.id);
        // Two ready instances and the booting surge one, drawn as satellites.
        expect(at(trip.saved).instances).toBe(3);
        expect(at(trip.loaded).instances).toBe(3);
        expect(at(trip.loaded).satellites).toBe(2);
        expect(trip.loaded.pages[0]).toMatchObject({ phase: "restarting", rolling: true, surge: true });
        expect(trip.saved.pages[0].surgeLeft).toBeGreaterThan(0);
        // It rolled and retired the surge instance: the page closed as fixed.
        const end = trip.second.at(-1);
        expect(end.pages).toEqual([]);
        expect(end.stats.fixed).toBe(1);
        expect(at(end).instances).toBe(2);
        expect(at(end).satellites).toBe(1);
    });

    it("mid-roll, the surge instance up and one instance restarted: the roll carries on and never dips", () => {
        const { fleet } = buildBoard();
        openLeakPage(fleet);
        advance(10);
        const before = fleet.getEffectiveCapacity();
        restartNode(fleet);
        advance(3.5 + LEAK.restartSec + 1); // surge up, first instance back, into the second
        const page = fleet.page;
        expect(page.surgeLeft).toBe(0);
        expect(page.rolled).toBe(1);
        const trip = roundTrip(LEAK.restartSec + 1);
        expectSameRun(trip);
        expect(trip.loaded.pages[0]).toMatchObject({ rolled: 1, surge: true, surgeLeft: 0, offline: false });
        for (const f of trip.second) {
            const n = f.nodes.find((x) => x.id === fleet.id);
            expect(n.capacity).toBeGreaterThanOrEqual(before);
            expect(n.routable).toBe(true);
        }
        expect(trip.second.at(-1).pages).toEqual([]);
    });

    it("with the runbook: it stays bought, and a restart it started closes as the runbook's", () => {
        const { fleet } = buildBoard();
        expect(buyRunbook()).toBe(true);
        const page = openLeakPage(fleet);
        // C5: the runbook acts at the alert, which with the board's
        // Monitoring is the warning, on the frame the page is first ticked,
        // and only where there is a spare: the fleet of two, with room for
        // its surge instance. Saved while the surge instance boots.
        advance(1);
        expect(page.phase).toBe("restarting");
        expect(page.byRunbook).toBe(true);
        expect(page.surge).toBe(true);
        expect(page.surgeLeft).toBeGreaterThan(0);
        const trip = roundTrip(CONFIG.autoscaling.warmupSec + 2 * LEAK.restartSec);
        expectSameRun(trip);
        expect(trip.loaded.runbook).toBe(true);
        expect(trip.loaded.pages[0]).toMatchObject({ phase: "restarting", byRunbook: true, surge: true, offline: false });
        const end = trip.second.at(-1);
        expect(end.pages).toEqual([]);
        expect(end.stats.runbookFixes).toBe(1);
        expect(end.stats.fixed).toBe(1);
    });

    it("a page the runbook held (C5): still held after the load, the player's, on to its crash; the runbook never acts on it", () => {
        const { lone } = buildBoard();
        expect(buyRunbook()).toBe(true);
        const page = openLeakPage(lone);
        // A lone node: at the alert (the warning, with Monitoring) the runbook
        // finds no spare and holds.
        advance(5);
        expect(page).toMatchObject({ phase: "warning", runbookHeld: true, byRunbook: false });
        const trip = roundTrip(LEAK.warningSec + LEAK.rampSec + LEAK.oomSec);
        expectSameRun(trip);
        expect(trip.saved.pages[0].runbookHeld).toBe(true);
        expect(trip.loaded.pages[0]).toMatchObject({ phase: "warning", runbookHeld: true, byRunbook: false });
        // The loaded page runs on as the player's: failing, then the crash,
        // never restarting, and still held.
        expect(phasesSeen(trip.second, page.id)).toEqual(["warning", "failing", "crashed"]);
        const end = trip.second.at(-1);
        expect(end.pages[0]).toMatchObject({ runbookHeld: true, byRunbook: false, crashes: 1 });
        expect(end.stats.runbookFixes).toBe(0);
        // The card says so after the load.
        syncOnCallUI(0);
        const card = getOnCallCards().find((r) => r.page === STATE.pager.pages[0]);
        expect(card.held.hidden).toBe(false);
        expect(card.held.textContent).toBe("Runbook held: no spare capacity. Your call.");
    });

    it("Node down, one down and one repairing slowly: both stay offline and the repair finishes on time", () => {
        const { db, alb } = buildBoard();
        // Already pulled (C3's test hook); the warning has its own trips below.
        const down = openDownPage(db, { pulled: true });
        const slow = openDownPage(alb);
        expect(repairSlowly(alb)).toBe(true); // in the warning: pulled at once
        advance(20);
        const trip = roundTrip(DOWN.repairSlowSec - 20 + 1);
        expectSameRun(trip);
        expect(trip.loaded.pages.map((p) => [p.id, p.phase, p.repair])).toEqual([
            [down.id, "down", null],
            [slow.id, "repairing", "slow"],
        ]);
        for (const id of [db.id, alb.id]) {
            const n = trip.loaded.nodes.find((x) => x.id === id);
            expect(n.capacity).toBe(0);
            expect(n.routable).toBe(false);
        }
        const end = trip.second.at(-1);
        expect(end.pages.map((p) => p.id)).toEqual([down.id]);
        expect(end.nodes.find((n) => n.id === alb.id).routable).toBe(true);
    });

    it("C3: Node down mid-warning comes back failing its checks, in rotation, and is pulled on the original's frame", () => {
        const { db } = buildBoard();
        const outages = STATE.resilience.outages;
        const page = openDownPage(db);
        advance(7);
        expect(page.phase).toBe("warning");
        expect(page.offline).toBe(false);
        const trip = roundTrip(DOWN.warningSec - 7 + 2);
        expectSameRun(trip);
        expect(trip.saved.pages[0]).toMatchObject({ phase: "warning", offline: false, repair: null });
        expect(trip.loaded.pages[0].left).toBeCloseTo(DOWN.warningSec - 7, 6);
        // Shaped like a live page, field for field.
        expect(Object.keys(STATE.pager.pages[0] ?? page)).toEqual(Object.keys(page));
        const at = (v) => v.nodes.find((n) => n.id === db.id);
        expect(at(trip.loaded).routable).toBe(true);
        expect(at(trip.loaded).capacity).toBe(db.config.capacity);
        expect(phasesSeen(trip.second, page.id)).toEqual(["warning", "down"]);
        const pulledAt = (frames) => frames.find((f) => f.pages[0]?.phase === "down").t;
        expect(pulledAt(trip.second)).toBe(pulledAt(trip.first));
        expect(at(trip.second.at(-1)).routable).toBe(false);
        // One outage, at the pull: the saved run had none before it.
        expect(STATE.resilience.outages).toBe(outages + 1);
    });

    it("C3: a repair in place stays in rotation through the load and closes on time", () => {
        const { alb } = buildBoard();
        const page = openDownPage(alb);
        advance(4);
        expect(repairNow(alb)).toBe(true);
        advance(2);
        expect(page).toMatchObject({ phase: "repairing", repair: "now", offline: false });
        const trip = roundTrip(DOWN.repairNowSec);
        expectSameRun(trip);
        expect(trip.loaded.pages[0]).toMatchObject({ phase: "repairing", repair: "now", offline: false });
        for (const f of trip.second) {
            const n = f.nodes.find((x) => x.id === alb.id);
            expect(n.routable).toBe(true);
            expect(n.capacity).toBe(alb.config.capacity);
        }
        const end = trip.second.at(-1);
        expect(end.pages).toEqual([]);
        expect(end.stats.fixed).toBe(1);
        // A slow repair saved as not offline (a hand-edited file) is pulled:
        // only Repair now repairs in place.
        const save = JSON.parse(localStorage.getItem(SAVE_KEY));
        save.pager.pages[0].repair = "slow";
        loadGameState(save);
        expect(STATE.pager.pages[0]).toMatchObject({ phase: "repairing", repair: "slow", offline: true });
        expect(isRoutable(node(alb.id))).toBe(false);
    });

    it("the schedule: the next slot opens the same page at the same second after a load", () => {
        const { lone } = buildBoard();
        openLeakPage(lone);
        advance(5);
        STATE.pager.nextPageAt = STATE.elapsedGameTime + 12.25;
        STATE.pager.stats.fixed = 3; // a run with some history
        STATE.pager.stats.fixSecTotal = 81;
        const trip = roundTrip(20, { seed: 0x5eed });
        expectSameRun(trip);
        expect(trip.loaded.nextPageAt).toBe(trip.saved.nextPageAt);
        expect(trip.loaded.stats).toMatchObject({ opened: 1, fixed: 3, fixSecTotal: 81 });
        const end = trip.second.at(-1);
        expect(end.pages).toHaveLength(2);
        expect(end.pages[1].id).toBe(trip.saved.seq + 1);
        expect(end.stats.opened).toBe(2);
    });
});

// ========================================================= cards and rings

describe("the cards and rings come back with the pages", () => {
    it("draws a card and a ring for every restored page, and drops the replaced run's card under the same id", () => {
        const { lone, db } = buildBoard();
        const leak = openLeakPage(lone);
        const down = openDownPage(db);
        advance(LEAK.warningSec + 5);
        syncOnCallUI(0);
        expect(getOnCallCards()).toHaveLength(2);
        saveGameState();

        // The original run fixes the leak: its card shows the result line.
        expect(replaceNode(lone)).toBe(true);
        syncOnCallUI(0);
        const stale = getOnCallCards().find((r) => r.page === leak);
        expect(stale?.done).toBe(true);

        loadGameState();
        syncOnCallUI(0);
        const restored = STATE.pager.pages;
        expect(restored.map((p) => p.id)).toEqual([leak.id, down.id]);
        const cards = getOnCallCards();
        expect(cards).toHaveLength(2);
        for (const page of restored) {
            const rec = cards.find((r) => r.page.id === page.id);
            expect(rec.page).toBe(page); // the restored object, never the old one
            expect(rec.done).toBe(false);
        }
        const stack = document.getElementById("oncall-stack");
        expect(stack.hidden).toBe(false);
        expect(stack.querySelectorAll(".oc-card")).toHaveLength(2);
        const leakCard = cards.find((r) => r.page.kind === "leak");
        expect(leakCard.root.className).toContain("oc-phase-failing");
        expect(leakCard.restart.disabled).toBe(false);
        // The rings sit on the restored nodes.
        const rings = getPageRings();
        expect(rings.map((r) => r.serviceId).sort()).toEqual([lone.id, db.id].sort());
        for (const ring of rings) expect(ring.service).toBe(node(ring.serviceId));

        // And the buttons act on the restored node.
        leakCard.restart.click();
        expect(node(lone.id).page.phase).toBe("restarting");
    });
});

// ================================================================== Classic

describe("Classic and the switch", () => {
    it("a Classic run's save never has pages, even one forced open", () => {
        startRun({ preview: false });
        const { lone } = buildBoard();
        expect(STATE.pager.enabled).toBe(false);
        openLeakPage(lone); // the scheduler never would; a save still must not keep it
        expect(STATE.pager.pages).toHaveLength(1);
        saveGameState();
        const save = JSON.parse(localStorage.getItem(SAVE_KEY));
        expect(save.pager.enabled).toBe(false);
        expect(save.pager.pages).toEqual([]);
        expect(pagerSaveData().pages).toEqual([]);
    });

    it("loading a Classic save resets the pager: off in a Classic tab, on with nothing open in an On Call tab", () => {
        startRun({ preview: false });
        buildBoard();
        STATE.elapsedGameTime = 500;
        saveGameState();
        const save = JSON.parse(localStorage.getItem(SAVE_KEY));
        // A Classic run's slot never moved: 3:00, long gone at 8:20.
        expect(save.pager.nextPageAt).toBe(CONFIG.pager.unlockSec);

        startRun({ preview: false });
        loadGameState();
        expect(STATE.pager).toMatchObject({ enabled: false, pages: [], seq: 0, runbook: false });
        expect(STATE.services.every((s) => !s.page)).toBe(true);

        startRun({ preview: true });
        loadGameState();
        expect(STATE.pager.enabled).toBe(true);
        expect(STATE.pager.pages).toEqual([]);
        // The next slot a minute after the load, not the stale 3:00 at once.
        expect(STATE.pager.nextPageAt).toBe(500 + CONFIG.pager.minIntervalSec);
        expect(restorePager(save.pager)).toEqual([]);
    });

    it("an On Call save loaded in a Classic tab restores nothing", () => {
        const { lone, fleet, db } = buildBoard();
        openLeakPage(lone);
        openLeakPage(fleet);
        restartNode(fleet); // a surge instance, booting
        openDownPage(db);
        saveGameState();
        expect(JSON.parse(localStorage.getItem(SAVE_KEY)).pager.pages).toHaveLength(3);

        startRun({ preview: false });
        loadGameState();
        expect(STATE.pager.enabled).toBe(false);
        expect(STATE.pager.pages).toEqual([]);
        expect(STATE.services.every((s) => !s.page)).toBe(true);
        const restoredFleet = node(fleet.id);
        expect(instanceCount(restoredFleet)).toBe(2); // no surge instance
        expect(restoredFleet.satellites).toHaveLength(1);
        expect(isRoutable(node(db.id))).toBe(true);
    });

    it("a damaged page is dropped, never forced: an unknown node, kind or phase, a type that cannot have it, a second page on one node", () => {
        const { lone, fleet, db } = buildBoard();
        const leak = openLeakPage(lone);
        saveGameState();
        const save = JSON.parse(localStorage.getItem(SAVE_KEY));
        const good = save.pager.pages[0];
        save.pager.pages.push(
            { ...good, id: 50, serviceId: "svc_gone" },
            { ...good, id: 51, serviceId: fleet.id, kind: "slow" },
            { ...good, id: 52, serviceId: fleet.id, phase: "melting" },
            { ...good, id: 53, serviceId: db.id }, // a Database never leaks
            { ...good, id: 54 }, // the lone Compute already has its page
            null,
        );
        save.pager.seq = 1;
        loadGameState(save);
        expect(STATE.pager.pages.map((p) => [p.id, p.serviceId])).toEqual([[leak.id, lone.id]]);
        expect(STATE.pager.seq).toBe(1);
        expect(STATE.services.filter((s) => s.page)).toHaveLength(1);
    });
});

// ================================================================ old saves

describe("old saves load as before", () => {
    it("a Classic survival save written before this unit loads: the board, the money, a clean pager", () => {
        startRun({ preview: false });
        const save = fixture(CLASSIC_FIXTURE);
        expect(save.version).toBe("2.0");
        loadGameState(save);
        expect(globalThis.alertCalls ?? []).toHaveLength(0);
        expect(STATE.services.map((s) => s.type)).toEqual(["alb", "compute", "compute", "db", "monitor"]);
        expect(STATE.connections).toHaveLength(save.connections.length);
        expect(STATE.money).toBe(1105);
        expect(STATE.elapsedGameTime).toBe(250);
        expect(STATE.pager).toMatchObject({ enabled: false, pages: [], seq: 0 });
        expect(STATE.pager.nextPageAt).toBe(250 + CONFIG.pager.minIntervalSec);
    });

    it("the same save from before the pager existed (no `pager` at all) loads the same, in a Classic or an On Call tab", () => {
        const save = fixture(CLASSIC_FIXTURE);
        delete save.pager;
        startRun({ preview: false });
        loadGameState(structuredClone(save));
        expect(STATE.services).toHaveLength(5);
        expect(STATE.pager).toMatchObject({ enabled: false, pages: [] });

        startRun({ preview: true });
        loadGameState(structuredClone(save));
        expect(globalThis.alertCalls ?? []).toHaveLength(0);
        expect(STATE.services).toHaveLength(5);
        expect(STATE.pager).toMatchObject({ enabled: true, pages: [], seq: 0, runbook: false });
        expect(STATE.pager.nextPageAt).toBe(250 + CONFIG.pager.minIntervalSec);
    });

    it("an On Call save written before this unit (its pages in the STATE spread) brings its two pages back", () => {
        const save = fixture(ONCALL_FIXTURE);
        const [leakData, downData] = save.pager.pages;
        loadGameState(save);
        expect(globalThis.alertCalls ?? []).toHaveLength(0);
        expect(STATE.pager.enabled).toBe(true);
        expect(STATE.pager.nextPageAt).toBe(312.5);
        expect(STATE.pager.seq).toBe(2);
        expect(STATE.pager.stats.opened).toBe(2);
        const [leak, down] = STATE.pager.pages;
        // C5 added runbookHeld to a leak page: a page saved before it loads
        // as not held, the field's default, and otherwise as it was saved.
        expect(leakData).not.toHaveProperty("runbookHeld");
        expect(leak).toEqual({ ...leakData, runbookHeld: false });
        expect(down).toEqual(downData);
        // Shaped like a live page, field for field, so the next save writes
        // the same file (with the new field last).
        expect(Object.keys(leak)).toEqual([...Object.keys(leakData), "runbookHeld"]);
        expect(Object.keys(down)).toEqual(Object.keys(downData));
        expect(node(leakData.serviceId).page).toBe(leak);
        expect(node(downData.serviceId).page).toBe(down);
        expect(isRoutable(node(downData.serviceId))).toBe(false);
        syncOnCallUI(0);
        expect(getOnCallCards().map((r) => r.page)).toEqual(expect.arrayContaining([leak, down]));
        expect(getPageRings()).toHaveLength(2);
        // It carries on: 12 s left in its fall, then the crash.
        advance(leakData.left + DT);
        expect(leak.phase).toBe("crashed");

        // The same file in a Classic tab: nothing restored.
        startRun({ preview: false });
        loadGameState(fixture(ONCALL_FIXTURE));
        expect(STATE.pager.enabled).toBe(false);
        expect(STATE.pager.pages).toEqual([]);
    });
});
