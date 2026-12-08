// The on-call stack (v3.2 "On Call", phase B unit 6): src/ui/oncall-ui.js,
// the ?oncall=1 preview switch in src/sim/pager.js, and the camera pan it
// uses (panCameraToward, src/input/handlers.js).
//
// What is pinned here, from the backlog's B6 test list:
//   1. THE SWITCH. ?oncall=1 turns the pager on for survival runs in the tab,
//      read once at boot; without it (the shipped game) the pager and the
//      stack stay off; campaign and sandbox never page, whatever the URL.
//   2. CARDS. One per open page, newest first, at most three and a line for
//      the rest; the copy of each phase (warning, failing, crashed, and the
//      restart); Restart's label follows the board (a fleet rolls, at the
//      ASG's cap with "no headroom" for a surge instance (B7), a lone or
//      crashed node goes offline) and Replace follows the money; the buttons
//      call the pager, and the card closes with "Fixed in {s}s".
//   3. CHIPS under 768 px wide (and on a phone held sideways), expanding on a
//      tap; the CSS contract the headless browser check measured.
//   4. PAN. A tap moves the camera to the node, eased, without touching the
//      zoom or the rotation, in both views.
//   5. RING. A pulsing ring on the paged node, disposed when the page closes,
//      when the node is demolished and on resetGame. That a click never picks
//      it is in picking.test.mjs, beside the raycaster model.
//   6. LOCALES. A locale switch re-renders the cards at once; every new
//      string exists in all 11 locales, without emoji, and uk writes its
//      apostrophe as U+02BC.
// And from B8's (the Node down card):
//   7. NODE DOWN. Its title, body and two buttons: Repair now with its price
//      (the health Repair's), disabled with a reason without the money, and
//      Repair slowly, free; the repairing copy, the result line, the ring,
//      a locale switch, no emoji.
// happy-dom does no layout: real geometry (the card top-right at 1440x900,
// the chips clear of the toolbar, the money and the HUD tabs at 375x812) was
// checked in headless Chromium.
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { STATE } from "../../src/state.js";
import { CONFIG } from "../../src/config.js";
import { i18n } from "../../src/i18n.js";
import { camera, cameraTarget, resetGame } from "../../game.js";
import { createService, deleteObject } from "../../src/sim/topology.js";
import { refreshSatellites, toggleAutoscaling } from "../../src/sim/autoscaling.js";
import { orbitCamera, resetCamera, toggleView } from "../../src/input/handlers.js";
import {
    isOnCallPreview,
    openDownPage,
    openLeakPage,
    readOnCallSwitch,
    repairNowCost,
    replaceCost,
    setOnCallPreview,
    updatePager,
} from "../../src/sim/pager.js";
import { startCampaignLevel } from "../../src/ui/campaign-ui.js";
import {
    ONCALL_MAX_CARDS,
    ONCALL_RESULT_SEC,
    getOnCallCards,
    getPageRings,
    isCompactViewport,
    syncOnCallUI,
} from "../../src/ui/oncall-ui.js";

const T = globalThis.THREE;
const DT = 0.1;
const LEAK = CONFIG.pager.leak;
const DOWN = CONFIG.pager.down;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const css = readFileSync(resolve(root, "style.css"), "utf8");
const REAL = { w: window.innerWidth, h: window.innerHeight };
// What boot read from the fixture's URL, before any test set the switch.
const BOOT_PREVIEW = isOnCallPreview();

const stack = () => document.getElementById("oncall-stack");
const cardEls = () => [...stack().querySelectorAll(".oc-card")];
const cardOf = (page) => getOnCallCards().find((r) => r.page === page);

function quietly(fn) {
    // i18n.setLocale logs the whole translation table.
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
        return fn();
    } finally {
        spy.mockRestore();
    }
}

function viewport(w, h) {
    Object.defineProperty(window, "innerWidth", { value: w, configurable: true });
    Object.defineProperty(window, "innerHeight", { value: h, configurable: true });
}

// A survival run the way the game starts one, with the scheduler parked so a
// test opens exactly the pages it names. A nonzero animationId keeps
// resetGame from starting the real requestAnimationFrame loop.
function survivalRun({ preview = true } = {}) {
    setOnCallPreview(preview);
    STATE.animationId = STATE.animationId || 1;
    resetGame("survival");
    STATE.timeScale = 1;
    STATE.money = 1e6;
    STATE.pager.nextPageAt = Infinity;
}

function build(type, x, z = 0) {
    const before = STATE.services.length;
    createService(type, new T.Vector3(x, 0, z));
    expect(STATE.services.length, `${type} was placed`).toBe(before + 1);
    return STATE.services[STATE.services.length - 1];
}

// The pager's own clock, without traffic: phases move, nothing else does.
function advance(sec) {
    const n = Math.round(sec / DT);
    for (let i = 0; i < n; i++) {
        STATE.elapsedGameTime += DT;
        updatePager(DT);
    }
}

function fleetOf(service, n) {
    if (!service.asgEnabled) expect(toggleAutoscaling(service)).toBe(true);
    service.instances = n;
    service.asgCooldown = Infinity;
    refreshSatellites(service);
}

beforeEach(() => {
    viewport(1440, 900);
    survivalRun();
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (i18n.currentLocale !== "en") quietly(() => i18n.setLocale("en"));
    viewport(REAL.w, REAL.h);
    if (!STATE.services) STATE.services = [];
});

afterAll(() => {
    setOnCallPreview(false);
    resetGame("survival");
});

// ================================================================ the switch

describe("the preview switch", () => {
    it("is ?oncall=1 in the query string, and nothing else", () => {
        expect(readOnCallSwitch("?oncall=1")).toBe(true);
        expect(readOnCallSwitch("?arch=abc&oncall=1")).toBe(true);
        expect(readOnCallSwitch("?oncall=1&lang=de")).toBe(true);
        for (const off of ["", undefined, null, "?oncall=0", "?oncall=true", "?oncall", "?arch=oncall=1"]) {
            expect(readOnCallSwitch(off), String(off)).toBe(false);
        }
    });

    it("is off in a tab opened without it: the shipped game, pager and stack both off", () => {
        // The fixture's URL carries no switch, so boot read it as off.
        expect(location.search).toBe("");
        expect(BOOT_PREVIEW).toBe(false);
        survivalRun({ preview: BOOT_PREVIEW });
        expect(CONFIG.pager.enabled).toBe(false);
        expect(STATE.pager.enabled).toBe(false);

        // Even a page forced open (the pager's own scheduler never would) is
        // not drawn: Classic Survival shows nothing new.
        const compute = build("compute", 0);
        openLeakPage(compute);
        syncOnCallUI();
        expect(stack().hidden).toBe(true);
        expect(cardEls()).toEqual([]);
        expect(getPageRings()).toEqual([]);
    });

    it("is read once at boot: putting it in the URL later turns nothing on", () => {
        const before = location.pathname + location.search;
        try {
            history.replaceState(null, "", "/?oncall=1");
            expect(location.search).toBe("?oncall=1");
            survivalRun({ preview: false });
            expect(STATE.pager.enabled).toBe(false);
        } finally {
            history.replaceState(null, "", before);
        }
    });

    it("turns the pager on for a survival run, and CONFIG stays off", () => {
        survivalRun({ preview: true });
        expect(CONFIG.pager.enabled).toBe(false);
        expect(STATE.pager.enabled).toBe(true);
        // The real scheduler, from a fresh clock: the first page at 3:00.
        STATE.pager.nextPageAt = CONFIG.pager.unlockSec;
        build("compute", 0);
        advance(CONFIG.pager.unlockSec - 1);
        expect(STATE.pager.pages).toHaveLength(0);
        advance(1.2);
        expect(STATE.pager.pages).toHaveLength(1);
        syncOnCallUI();
        expect(cardEls()).toHaveLength(1);
    });

    it("never pages in sandbox or campaign, whatever the URL", () => {
        setOnCallPreview(true);
        resetGame("sandbox");
        expect(STATE.pager.enabled).toBe(false);

        // Level 14 runs survival's shifts and events: the nearest thing to a
        // survival run the campaign has.
        globalThis.localStorage.setItem(
            "serverSurvivalCampaignProgress",
            JSON.stringify({ version: 1, completed: {}, highestUnlocked: 25 })
        );
        vi.useFakeTimers({ shouldAdvanceTime: false });
        vi.spyOn(console, "warn").mockImplementation(() => {});
        startCampaignLevel(14);
        expect(STATE.gameMode).toBe("campaign");
        expect(STATE.pager.enabled).toBe(false);
        STATE.money = 1e6;
        build("compute", 0);
        STATE.elapsedGameTime = CONFIG.pager.unlockSec + 60;
        STATE.pager.nextPageAt = 0;
        updatePager(DT);
        // Forced on, the mode still keeps it out.
        STATE.pager.enabled = true;
        updatePager(DT);
        expect(STATE.pager.pages).toEqual([]);
        syncOnCallUI();
        expect(stack().hidden).toBe(true);
        expect(cardEls()).toEqual([]);
    });
});

// ================================================================== cards

describe("cards: one per open page", () => {
    it("newest first, at most three, and a line for the rest", () => {
        const nodes = [0, 8, 16, 24, 32].map((x) => build("compute", x));
        const pages = nodes.map((n) => openLeakPage(n));
        syncOnCallUI();
        expect(ONCALL_MAX_CARDS).toBe(3);
        expect(stack().hidden).toBe(false);
        expect(cardEls().map((c) => Number(c.dataset.pageId))).toEqual(
            pages.slice(2).reverse().map((p) => p.id)
        );
        expect(stack().querySelector(".oc-more").textContent).toBe(i18n.t("oncall_more", { n: 2 }));
        expect(stack().getAttribute("aria-label")).toBe(i18n.t("oncall_stack_label"));

        // Two pages: two cards, no line.
        survivalRun();
        const a = openLeakPage(build("compute", 0));
        const b = openLeakPage(build("container", 8));
        syncOnCallUI();
        expect(cardEls().map((c) => Number(c.dataset.pageId))).toEqual([b.id, a.id]);
        expect(stack().querySelector(".oc-more")).toBeNull();
    });

    it("no open page, no stack", () => {
        build("compute", 0);
        syncOnCallUI();
        expect(stack().hidden).toBe(true);
        expect(stack().children).toHaveLength(0);
    });

    it("the game does not pause for a page, a card, or a fix", () => {
        const compute = build("compute", 0);
        STATE.timeScale = 3;
        const page = openLeakPage(compute);
        syncOnCallUI();
        cardOf(page).head.click();
        cardOf(page).restart.click();
        syncOnCallUI();
        expect(STATE.timeScale).toBe(3);
        expect(STATE.isRunning).toBe(true);
    });
});

describe("cards: what they say in each phase", () => {
    it("the warning: leaking, still at full capacity, and the seconds until it fails", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.title.textContent).toBe("PAGE · Memory leak");
        expect(card.body.textContent).toBe(
            "Compute is leaking memory but still at full capacity. It starts failing in 45s."
        );
        expect(card.root.classList.contains("oc-phase-warning")).toBe(true);
        advance(10);
        syncOnCallUI(0);
        expect(card.body.textContent).toBe(
            "Compute is leaking memory but still at full capacity. It starts failing in 35s."
        );
    });

    it("the failing phase: the capacity left, falling", () => {
        const container = build("container", 0);
        const page = openLeakPage(container);
        advance(LEAK.warningSec + LEAK.rampSec / 2);
        expect(page.phase).toBe("failing");
        syncOnCallUI();
        const card = cardOf(page);
        const pct = Math.round(page.factor * 100);
        expect(pct).toBeGreaterThan(50);
        expect(pct).toBeLessThan(70);
        // {type} is the node's short name, as its label plate reads it.
        expect(card.body.textContent).toBe(`Cluster is at ${pct}% capacity and falling.`);
        expect(card.root.classList.contains("oc-phase-failing")).toBe(true);
        advance(5);
        syncOnCallUI(0);
        expect(card.body.textContent).toBe(
            `Cluster is at ${Math.round(page.factor * 100)}% capacity and falling.`
        );
        expect(Math.round(page.factor * 100)).toBeLessThan(pct);
    });

    it("the crash: out of memory, down, and when it comes back", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        advance(LEAK.warningSec + LEAK.rampSec + 1);
        expect(page.phase).toBe("crashed");
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.body.textContent).toBe(
            `Compute ran out of memory and is down. Back in ${Math.ceil(page.left)}s, still leaking.`
        );
        expect(Math.ceil(page.left)).toBe(LEAK.oomSec - 1);
        expect(card.root.classList.contains("oc-phase-crashed")).toBe(true);
    });
});

describe("cards: the two fixes", () => {
    it("Restart's label tells the truth: rolling on a fleet of 2+, offline on a lone or crashed node", () => {
        const lone = build("compute", 0);
        const fleet = build("compute", 12);
        fleetOf(fleet, 2);
        const lonePage = openLeakPage(lone);
        const fleetPage = openLeakPage(fleet);
        syncOnCallUI();
        expect(cardOf(lonePage).restartLabel.textContent).toBe("Restart · 6s offline");
        expect(cardOf(fleetPage).restartLabel.textContent).toBe("Restart · rolling");

        // The fleet scaled in to one instance: no longer a rolling restart.
        fleet.instances = 1;
        syncOnCallUI(0);
        expect(cardOf(fleetPage).restartLabel.textContent).toBe("Restart · 6s offline");
        fleet.instances = 2;

        // Mid-crash a fleet is already down: its restart is the offline one.
        advance(LEAK.warningSec + LEAK.rampSec + 1);
        expect(fleetPage.phase).toBe("crashed");
        syncOnCallUI(0);
        expect(cardOf(fleetPage).restartLabel.textContent).toBe("Restart · 6s offline");
    });

    it("at the ASG's cap Restart says it rolls with no headroom, and keeps saying it while it runs", () => {
        const max = CONFIG.autoscaling.maxInstances;
        const fleet = build("compute", 0);
        fleetOf(fleet, max - 1);
        const page = openLeakPage(fleet);
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.restartLabel.textContent).toBe("Restart · rolling");
        // The scaler boots one more: the fleet is at the cap.
        fleet.warming.push({ remaining: 2 });
        syncOnCallUI(0);
        expect(card.restartLabel.textContent).toBe("Restart · rolling, no headroom");
        expect(card.restart.getAttribute("title")).toBe("Restart · rolling, no headroom");
        card.restart.click();
        expect(page.surge).toBe(false);
        expect(card.restartLabel.textContent).toBe("Restart · rolling, no headroom");
        expect(card.body.textContent).toBe(`Compute: rolling restart, instance 1 of ${max - 1}.`);
    });

    it("Replace shows its price, and is disabled with a reason without the money", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        const cost = replaceCost(compute);
        STATE.money = cost;
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.replaceLabel.textContent).toBe(`Replace · $${cost}`);
        expect(card.replace.disabled).toBe(false);
        expect(card.reason.hidden).toBe(true);

        STATE.money = cost - 1;
        syncOnCallUI(0);
        expect(card.replace.disabled).toBe(true);
        expect(card.reason.hidden).toBe(false);
        expect(card.reason.textContent).toBe(`Not enough money: Replace costs $${cost}.`);
        expect(card.replace.getAttribute("title")).toBe(card.reason.textContent);
        // Restart is free, so it never waits on the money.
        expect(card.restart.disabled).toBe(false);
    });

    it("Restart calls the pager; the card follows the restart and closes with its result", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        advance(10);
        syncOnCallUI();
        const card = cardOf(page);
        card.restart.click();
        expect(page.phase).toBe("restarting");
        expect(card.restart.disabled).toBe(true);
        expect(card.body.textContent).toBe("Compute is restarting, offline for 6s more.");
        expect(card.root.classList.contains("oc-phase-restarting")).toBe(true);

        advance(LEAK.restartSec + 0.5);
        expect(compute.page).toBeNull();
        expect(page.closed).toBe("restart");
        syncOnCallUI(0);
        expect(card.root.classList.contains("oc-done")).toBe(true);
        expect(card.body.textContent).toBe(`Fixed in ${10 + LEAK.restartSec}s.`);
        expect(cardEls()).toEqual([card.root]);

        syncOnCallUI(ONCALL_RESULT_SEC + 0.1);
        expect(getOnCallCards()).toEqual([]);
        expect(stack().hidden).toBe(true);
    });

    it("a rolling restart says it boots its surge instance, then which instance is out", () => {
        const compute = build("compute", 0);
        fleetOf(compute, 3);
        const page = openLeakPage(compute);
        syncOnCallUI();
        cardOf(page).restart.click();
        expect(page.rolling).toBe(true);
        expect(page.surge).toBe(true);
        const warmup = CONFIG.autoscaling.warmupSec;
        expect(cardOf(page).body.textContent).toBe(
            `Compute: booting a surge instance first, ready in ${warmup}s.`
        );
        expect(cardOf(page).restartLabel.textContent).toBe("Restart · rolling");
        advance(warmup + 0.5);
        syncOnCallUI(0);
        expect(cardOf(page).body.textContent).toBe("Compute: rolling restart, instance 1 of 3.");
        advance(LEAK.restartSec);
        syncOnCallUI(0);
        expect(cardOf(page).body.textContent).toBe("Compute: rolling restart, instance 2 of 3.");
    });

    it("a roll that loses its fleet mid-restart says it is offline", () => {
        // The ASG switched off while the surge instance boots: the surge goes
        // and the restart finishes as a lone node's, and the card says so.
        const compute = build("compute", 0);
        fleetOf(compute, 2);
        const page = openLeakPage(compute);
        syncOnCallUI();
        cardOf(page).restart.click();
        expect(page.surge).toBe(true);
        expect(toggleAutoscaling(compute)).toBe(false);
        advance(DT);
        syncOnCallUI(0);
        expect(page.offline).toBe(true);
        expect(cardOf(page).body.textContent).toBe(
            `Compute is restarting, offline for ${LEAK.restartSec}s more.`
        );
        expect(cardOf(page).restartLabel.textContent).toBe(`Restart · ${LEAK.restartSec}s offline`);
    });

    it("Replace calls the pager: it pays, and the card closes at once with its result", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        advance(12);
        syncOnCallUI();
        const money = STATE.money;
        const card = cardOf(page);
        card.replace.click();
        expect(STATE.money).toBe(money - replaceCost(compute));
        expect(compute.page).toBeNull();
        expect(page.closed).toBe("replace");
        expect(card.root.classList.contains("oc-done")).toBe(true);
        expect(card.body.textContent).toBe("Fixed in 12s.");
    });

    it("a page dropped with its node takes its card at once, with no result line", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        syncOnCallUI();
        deleteObject(compute.id);
        advance(DT); // the pager drops the page on its next frame
        expect(page.closed).toBe("dropped");
        syncOnCallUI(0);
        expect(getOnCallCards()).toEqual([]);
        expect(stack().hidden).toBe(true);
    });

    it("a card whose node is gone goes even while the game is paused", () => {
        const compute = build("compute", 0);
        openLeakPage(compute);
        syncOnCallUI();
        deleteObject(compute.id); // paused: the pager does not run
        syncOnCallUI(0);
        expect(getOnCallCards()).toEqual([]);
    });
});

// ============================================================== node down

describe("the Node down card (B8)", () => {
    it("says the node is down until repaired, with Repair now's price and Repair slowly free", () => {
        const db = build("db", 0);
        const page = openDownPage(db);
        syncOnCallUI();
        const card = cardOf(page);
        const cost = repairNowCost(db);
        expect(card.root.classList.contains("oc-kind-down")).toBe(true);
        expect(card.root.classList.contains("oc-phase-down")).toBe(true);
        expect(card.title.textContent).toBe("PAGE · SQL DB is down"); // the label plate's name
        expect(card.body.textContent).toBe("It stays down until you repair it.");
        expect(card.repairNowLabel.textContent).toBe(`Repair now · $${cost}`);
        expect(card.repairSlowLabel.textContent).toBe(`Repair slowly · free · ${DOWN.repairSlowSec}s`);
        expect(card.repairNow.disabled).toBe(false);
        expect(card.repairSlow.disabled).toBe(false);
        expect(card.reason.hidden).toBe(true);
        expect(card.restart).toBeUndefined();
        expect(card.replace).toBeUndefined();
        // The title names the node, so the chip adds no second name.
        viewport(375, 812);
        syncOnCallUI(0);
        expect(card.root.classList.contains("oc-chip")).toBe(true);
        expect(card.type.textContent).toBe("");
    });

    it("Repair now follows the money: disabled with a reason without it", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        const cost = repairNowCost(compute);
        STATE.money = cost - 1;
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.repairNow.disabled).toBe(true);
        expect(card.reason.hidden).toBe(false);
        expect(card.reason.textContent).toBe(`Not enough money: Repair now costs $${cost}.`);
        expect(card.repairNow.getAttribute("title")).toBe(card.reason.textContent);
        // Repair slowly is free, so it never waits on the money.
        expect(card.repairSlow.disabled).toBe(false);
        STATE.money = cost;
        syncOnCallUI(0);
        expect(card.repairNow.disabled).toBe(false);
        expect(card.reason.hidden).toBe(true);
    });

    it("Repair slowly: the card says when it is back, and Repair now can still speed it up", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        const money = STATE.money;
        card.repairSlow.click();
        expect(page.phase).toBe("repairing");
        expect(STATE.money).toBe(money);
        expect(card.root.classList.contains("oc-phase-repairing")).toBe(true);
        expect(card.body.textContent).toBe(`Compute is being repaired. Back up in ${DOWN.repairSlowSec}s.`);
        expect(card.repairSlow.disabled).toBe(true);
        expect(card.repairNow.disabled).toBe(false);
        advance(20);
        syncOnCallUI(0);
        expect(card.body.textContent).toBe(
            `Compute is being repaired. Back up in ${DOWN.repairSlowSec - 20}s.`
        );
        // With 5 s or less to go, paying buys nothing: Repair now goes grey,
        // with no money reason.
        advance(DOWN.repairSlowSec - 20 - 4);
        syncOnCallUI(0);
        expect(card.repairNow.disabled).toBe(true);
        expect(card.reason.hidden).toBe(true);
    });

    it("Repair now pays, and the card closes with its result 5 s later", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        advance(7);
        syncOnCallUI();
        const card = cardOf(page);
        const money = STATE.money;
        card.repairNow.click();
        expect(STATE.money).toBe(money - repairNowCost(compute));
        expect(page.repair).toBe("now");
        expect(card.body.textContent).toBe(`Compute is being repaired. Back up in ${DOWN.repairNowSec}s.`);
        expect(card.repairNow.disabled).toBe(true);
        expect(card.repairSlow.disabled).toBe(true);
        advance(DOWN.repairNowSec + 0.5);
        expect(compute.page).toBeNull();
        expect(page.closed).toBe("repair");
        syncOnCallUI(0);
        expect(card.root.classList.contains("oc-done")).toBe(true);
        expect(card.title.textContent).toBe("PAGE · Compute is down");
        expect(card.body.textContent).toBe(`Fixed in ${7 + DOWN.repairNowSec}s.`);
        expect(card.repairNow.disabled).toBe(true);
        expect(card.repairSlow.disabled).toBe(true);
    });

    it("rings the down node, and the ring goes with the repair", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const [ring] = getPageRings();
        expect(ring.mesh.parent).toBe(compute.mesh);
        cardOf(page).repairNow.click();
        advance(DOWN.repairNowSec + 0.5);
        syncOnCallUI(0);
        expect(ring.material.disposed).toBe(true);
        expect(getPageRings()).toEqual([]);
    });

    it("sits in the stack beside a leak card, newest first", () => {
        const leak = openLeakPage(build("compute", 0));
        const down = openDownPage(build("alb", 12));
        syncOnCallUI();
        expect(cardEls().map((c) => Number(c.dataset.pageId))).toEqual([down.id, leak.id]);
        expect(cardOf(leak).restart).toBeDefined();
        expect(cardOf(down).repairNow).toBeDefined();
    });

    it("re-renders on a locale switch, with no emoji", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        quietly(() => i18n.setLocale("de"));
        const de = i18n.translations.de;
        expect(card.title.textContent).toBe(de.oncall_down_title.replace("{type}", "Compute"));
        expect(card.body.textContent).toBe(de.oncall_down_body);
        expect(card.repairNowLabel.textContent).toBe(
            de.oncall_repair_now.replace("{cost}", String(repairNowCost(compute)))
        );
        expect(card.repairSlowLabel.textContent).toBe(
            de.oncall_repair_slow.replace("{s}", String(DOWN.repairSlowSec))
        );
        card.repairSlow.click();
        STATE.money = 0;
        syncOnCallUI(0);
        expect(/\p{Extended_Pictographic}/u.test(stack().textContent)).toBe(false);
        expect(card.root.querySelectorAll("svg").length).toBeGreaterThan(0);
    });
});

// ================================================================== chips

describe("chips under 768 px", () => {
    it("the phone HUD's breakpoints: under 768 px wide, or 500 px tall or less", () => {
        viewport(375, 812);
        expect(isCompactViewport()).toBe(true);
        viewport(767, 1024);
        expect(isCompactViewport()).toBe(true);
        viewport(812, 375); // a phone held sideways
        expect(isCompactViewport()).toBe(true);
        viewport(768, 1024);
        expect(isCompactViewport()).toBe(false);
        viewport(1440, 900);
        expect(isCompactViewport()).toBe(false);
    });

    it("collapse to one line, expand on a tap, fold on the next", () => {
        viewport(375, 812);
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        expect(stack().classList.contains("oc-compact")).toBe(true);
        expect(card.root.classList.contains("oc-chip")).toBe(true);
        expect(card.root.classList.contains("oc-open")).toBe(false);
        expect(card.head.getAttribute("aria-expanded")).toBe("false");
        expect(card.type.textContent).toBe("Compute");

        card.head.click();
        expect(card.root.classList.contains("oc-open")).toBe(true);
        expect(card.head.getAttribute("aria-expanded")).toBe("true");
        card.head.click();
        expect(card.root.classList.contains("oc-open")).toBe(false);

        // Back on a desktop the same card is a full card.
        viewport(1440, 900);
        syncOnCallUI(0);
        expect(stack().classList.contains("oc-compact")).toBe(false);
        expect(card.root.classList.contains("oc-chip")).toBe(false);
        expect(card.head.getAttribute("aria-expanded")).toBe("true");
    });

    it("the CSS: a chip hides its detail until opened; the phone stack sits above the toolbar's band", () => {
        expect(css).toMatch(/\.oc-chip:not\(\.oc-open\):not\(\.oc-done\) \.oc-detail\s*\{\s*display:\s*none;/);
        const compact = css.match(/\.oncall-stack\.oc-compact\s*\{([^}]*)\}/)?.[1] || "";
        expect(compact).toMatch(/position:\s*fixed;/);
        expect(compact).toMatch(/bottom:\s*var\(--hud-bottom\);/);
        expect(compact).toMatch(/max-height:\s*calc\(100vh - var\(--hud-bottom\)/);
        // 44 px touch targets: the head (the chip itself) and both buttons.
        for (const sel of ["\\.oc-head", "\\.oc-btn"]) {
            const body = css.match(new RegExp(`\\n${sel}\\s*\\{([^}]*)\\}`))?.[1] || "";
            expect(body, sel).toMatch(/min-height:\s*44px;/);
        }
        // The stack is the first thing in the right column, out of every
        // other game's way until a page opens.
        const el = stack();
        expect(el.parentElement.id).toBe("hudRight");
        expect(el.parentElement.firstElementChild).toBe(el);
        expect(el.hasAttribute("data-i18n")).toBe(false);
    });
});

// ==================================================================== pan

describe("tapping a card pans the camera to the node", () => {
    afterEach(() => {
        camera.zoom = 1;
        resetCamera();
    });

    it("eases there, keeping the zoom and the rotation", () => {
        resetCamera();
        orbitCamera(0.6); // a player who turned the board
        camera.zoom = 1.7;
        const compute = build("compute", 24, -16);
        const page = openLeakPage(compute);
        syncOnCallUI();
        const offset = () => ({
            x: camera.position.x - cameraTarget.x,
            y: camera.position.y - cameraTarget.y,
            z: camera.position.z - cameraTarget.z,
        });
        const before = offset();
        expect(Math.hypot(cameraTarget.x - 24, cameraTarget.z + 16)).toBeGreaterThan(20);

        cardOf(page).body.click();
        syncOnCallUI(0.05); // part of the way: an ease, not a jump
        const partway = Math.hypot(cameraTarget.x - 24, cameraTarget.z + 16);
        expect(partway).toBeGreaterThan(1);
        expect(partway).toBeLessThan(25);
        syncOnCallUI(1);
        expect(cameraTarget.x).toBeCloseTo(24, 6);
        expect(cameraTarget.z).toBeCloseTo(-16, 6);
        expect(camera.zoom).toBe(1.7);
        const after = offset();
        expect(after.x).toBeCloseTo(before.x, 6);
        expect(after.y).toBeCloseTo(before.y, 6);
        expect(after.z).toBeCloseTo(before.z, 6);
    });

    it("in the top-down view too, with its spin kept", () => {
        resetCamera();
        toggleView();
        try {
            orbitCamera(0.4);
            const up = { ...camera.up };
            const compute = build("compute", -20, 28);
            const page = openLeakPage(compute);
            syncOnCallUI();
            cardOf(page).head.click();
            syncOnCallUI(1);
            expect(camera.position.x).toBeCloseTo(-20, 6);
            expect(camera.position.z).toBeCloseTo(28, 6);
            expect(camera.up.x).toBeCloseTo(up.x, 9);
            expect(camera.up.z).toBeCloseTo(up.z, 9);
        } finally {
            toggleView();
        }
    });

    it("a chip's tap pans too", () => {
        resetCamera();
        viewport(375, 812);
        const compute = build("compute", 16, 16);
        const page = openLeakPage(compute);
        syncOnCallUI();
        cardOf(page).head.click();
        syncOnCallUI(1);
        expect(cameraTarget.x).toBeCloseTo(16, 6);
        expect(cameraTarget.z).toBeCloseTo(16, 6);
    });

    it("the buttons fix without moving the camera", () => {
        resetCamera();
        const compute = build("compute", 24, 0);
        const page = openLeakPage(compute);
        syncOnCallUI();
        cardOf(page).restart.click();
        syncOnCallUI(1);
        expect(cameraTarget.x).toBe(0);
        expect(cameraTarget.z).toBe(0);
    });
});

// =================================================================== ring

describe("the paged node's ring", () => {
    function pagedCompute() {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        syncOnCallUI();
        const [ring] = getPageRings();
        expect(ring, "the paged node has a ring").toBeDefined();
        return { compute, page, ring };
    }

    it("hangs on the paged node while its page is open, pulses, and is never a click target", () => {
        const { compute, ring } = pagedCompute();
        expect(getPageRings()).toHaveLength(1);
        expect(ring.mesh.parent).toBe(compute.mesh);
        expect(Object.prototype.hasOwnProperty.call(ring.mesh, "raycast")).toBe(true);
        const hits = [];
        ring.mesh.raycast({}, hits);
        expect(hits).toEqual([]);
        const s0 = ring.mesh.scale.x;
        syncOnCallUI(0.2);
        expect(ring.mesh.scale.x).not.toBe(s0);
        expect(ring.mesh.scale.y).toBe(ring.mesh.scale.x);
        // No page, no ring.
        const other = build("compute", 12);
        syncOnCallUI(0);
        expect(other.mesh.children.some((c) => c.userData?.pageRing)).toBe(false);
    });

    it("is disposed when the page closes", () => {
        const { compute, ring } = pagedCompute();
        cardOf(compute.page).replace.click();
        expect(ring.material.disposed).toBe(true);
        expect(compute.mesh.children).not.toContain(ring.mesh);
        expect(getPageRings()).toEqual([]);
    });

    it("is disposed when the node is demolished, on the spot", () => {
        const { compute, ring } = pagedCompute();
        deleteObject(compute.id);
        expect(ring.material.disposed).toBe(true);
        expect(ring.mesh.parent).toBeNull();
        expect(getPageRings()).toEqual([]);
    });

    it("is disposed on resetGame, with every card", () => {
        const { ring } = pagedCompute();
        resetGame("survival");
        expect(ring.material.disposed).toBe(true);
        expect(getPageRings()).toEqual([]);
        expect(getOnCallCards()).toEqual([]);
        expect(stack().hidden).toBe(true);
        expect(stack().children).toHaveLength(0);
    });

    it("frames do not grow it: one ring per paged node", () => {
        const { compute } = pagedCompute();
        for (let i = 0; i < 30; i++) syncOnCallUI(0.05);
        expect(getPageRings()).toHaveLength(1);
        expect(compute.mesh.children.filter((c) => c.userData?.pageRing)).toHaveLength(1);
    });
});

// ================================================================ locales

describe("locales", () => {
    const KEYS = Object.keys(i18n.translations.en).filter((k) => k.startsWith("oncall_"));

    it("a locale switch re-renders every card at once", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        quietly(() => i18n.setLocale("de"));
        // No frame in between: the localeChanged event did it.
        expect(card.title.textContent).toBe(i18n.translations.de.oncall_leak_title);
        expect(card.body.textContent).toBe(
            i18n.translations.de.oncall_leak_warning.replace("{type}", "Compute").replace("{s}", "45")
        );
        expect(card.restartLabel.textContent).toBe(
            i18n.translations.de.oncall_restart_offline.replace("{s}", String(LEAK.restartSec))
        );
        quietly(() => i18n.setLocale("uk"));
        expect(card.title.textContent).toBe("ВИКЛИК · Витік памʼяті");
    });

    it("every new string is in all 11 locales, with no emoji", () => {
        expect(KEYS.length).toBeGreaterThanOrEqual(20); // B6's 14, B8's 6
        const codes = Object.keys(i18n.translations);
        expect(codes).toHaveLength(11);
        const offenders = [];
        for (const code of codes) {
            for (const key of KEYS) {
                const v = i18n.translations[code][key];
                if (typeof v !== "string" || !v.trim()) offenders.push(`${code}.${key} missing`);
                else if (/\p{Extended_Pictographic}/u.test(v)) offenders.push(`${code}.${key} has an emoji`);
            }
        }
        expect(offenders).toEqual([]);
    });

    it("a rendered card has no emoji, in any phase", () => {
        const nodes = [0, 12, 24].map((x) => build("compute", x));
        const [a, b, c] = nodes.map((n) => openLeakPage(n));
        advance(LEAK.warningSec + 5); // a, b and c all failing
        c.phase = "crashed";
        syncOnCallUI();
        cardOf(b).restart.click();
        STATE.money = 0;
        syncOnCallUI(0);
        expect(a.phase).toBe("failing");
        expect(/\p{Extended_Pictographic}/u.test(stack().textContent)).toBe(false);
        expect(stack().querySelectorAll("svg").length).toBeGreaterThan(0);
    });

    it("uk writes the apostrophe as U+02BC", () => {
        const uk = KEYS.map((k) => i18n.translations.uk[k]).join("\n");
        expect(uk).not.toMatch(/['’]/);
        expect(uk).toContain("ʼ");
    });
});
