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
// And from B9's (Monitoring decides when you hear about it):
//   8. MONITORING. Without a Monitoring node a leak is silent through its
//      warning (no card, no ring, no "+N more"), and its card arrives with
//      the failures as "Customers found it first" / "Detected {s}s late.
//      Monitoring pages you at the warning.", s being the warning's length,
//      and stays through the crash and the next warning; with Monitoring it
//      is B6's card at the warning; Node down is on the card at once either
//      way; placing or removing Monitoring mid-page (or knocking it out)
//      rewrites the card on the next frame, paused too; the page itself runs
//      exactly the same with or without it; the late copy in all 11 locales.
//   B6's and B8's tests above and below run on a board WITH Monitoring
//   (survivalRun's default), which is where B9 leaves B6's behaviour.
// And from B11's (the Auto-restart runbook):
//   9. RUNBOOK. Its control at the foot of the stack, on offer once the
//      first leak reaches the player (a silent one does not give itself
//      away) and from then on, between pages too; disabled with "Health
//      checks are the load balancer's job." without a Load Balancer and with
//      its price without the money; a tap buys it and folds it to its "on"
//      line, without moving the camera; a leak it fixed leaves with "Fixed
//      by the runbook in {s}s"; on a phone it stays a full control under the
//      chips; a locale switch, resetGame, Classic (none), and its own line in
//      the expense panel. Its rules in the sim are in pager.test.mjs (B11).
//   Once a leak has reached the player the runbook control stays in the
//   stack, so B6's and B9's "nothing left" checks read "only the runbook
//   control left" (onlyRunbookLeft).
// And from phase C unit 3's (the Node down warning):
//   11. NODE DOWN WARNING. A Node down card opens failing its health checks
//      ("PAGE · Compute is failing health checks", "Health checks failing:
//      1 of 3. Pulled from rotation in 20s."), counts the probes and the
//      seconds, and reads "is down" once the node is pulled; Repair now in
//      it repairs in place ("is being repaired in place. Done in 5s."), the
//      node never leaves rotation and the card closes with the warning's
//      title; Repair slowly in it pulls at once; two warning cards on a
//      phone are both chips a tap opens and both answer inside the warning;
//      the three strings in all 11 locales. The B8 tests above open the
//      page already pulled (openDownPage's `pulled` hook) where they are
//      about the down card.
// And from phase C unit 5's (the runbook at the alert, only with a spare):
//   12. RUNBOOK HELD. The control's line says what it does now ("Restarts a
//      leaking fleet at the alert, one instance at a time, when there is
//      room for a spare."); a leak it holds (a lone node, a fleet at the
//      ASG's cap, a crashed node) carries "Runbook held: no spare capacity.
//      Your call." over its buttons until the player's restart starts or a
//      fix closes it, on a phone chip too, and a fleet with room has no such
//      line (the runbook restarted it at the alert); the line's CSS; the two
//      strings in all 11 locales. The rule itself is in pager.test.mjs (C5).
// And from phase C unit 2's (the "+1" surge reading):
//   10. SURGE. A restart's surge instance reads "+1" beside the fleet, never
//      inside it: the AUTO label under the node and the tooltip's AUTO line
//      "2/5 +1" (and "5/5 +1" at the cap, where it used to read 6/5), the
//      metrics badge "×2+1", from the press to the close; a fleet with no
//      page (Classic, sandbox) reads the plain count it always did. The
//      scale-in hold during a restart is in pager.test.mjs (C2).
// And from phase C unit 8's (the blast radius on the Node down card,
// decision 3):
//   13. BLAST RADIUS. Under the body of a Node down card, in every open
//      phase, "Healthy {type}: {n} of {m}" (healthyCount): the nodes of its
//      type wired to the same upstream, itself included, and of them those
//      routable with no page of their own, the way the harness counts a spare
//      sibling (hasRedundantSibling agrees on every board here), the paged
//      node counting while it is in rotation: a lone node 1 of 1 in its
//      warning and 0 of 1 pulled, a pair behind one LB 2 of 2 then 1 of 2, a
//      pair behind two upstreams 1 of 1 each, a sibling with its own page
//      not counted. No advice. After a pull the card saw leave no healthy
//      node, "Next time: a second {type} makes this free." for 6 s (also on
//      a folded chip and on a result line inside the 6 s), once, never in
//      the warning, never with a healthy sibling, never on a card that met
//      its page already pulled. The head's tooltip is the full title. Every
//      locale's warning title says the node is failing right after its name
//      where the one-line head can cut it (review F01: de read "Firewall
//      besteht die Healt…"). A leak card and Classic show none of it.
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
import { createConnection, createService, deleteObject } from "../../src/sim/topology.js";
import { hasRedundantSibling } from "../helpers/survival-run.mjs";
import { instanceCount, refreshSatellites, toggleAutoscaling } from "../../src/sim/autoscaling.js";
import { isRoutable } from "../../src/sim/circuit-breaker.js";
import { orbitCamera, resetCamera, toggleView } from "../../src/input/handlers.js";
import {
    isOnCallPreview,
    openDownPage,
    openLeakPage,
    readOnCallSwitch,
    repairNowCost,
    replaceCost,
    restartNode,
    runbookCost,
    setOnCallPreview,
    updatePager,
} from "../../src/sim/pager.js";
import { updateFinancesDisplay } from "../../src/core/economy.js";
import { renderMetricsPanel } from "../../src/ui/metrics-panel.js";
import { raycastHits, resetRaycastHits } from "../helpers/three-stub.mjs";
import { startCampaignLevel } from "../../src/ui/campaign-ui.js";
import {
    ONCALL_MAX_CARDS,
    ONCALL_NEXT_TIME_SEC,
    ONCALL_RESULT_SEC,
    getOnCallCards,
    getPageRings,
    getRunbookControl,
    healthyCount,
    isCompactViewport,
    runbookModel,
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
// Once a leak page has reached the player, the Auto-restart runbook's control
// (B11) stays at the foot of the stack for the rest of the run: with every
// card gone, it is all the stack still shows.
const onlyRunbookLeft = () =>
    !stack().hidden &&
    stack().children.length === 1 &&
    stack().children[0] === getRunbookControl()?.root;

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

// Where survivalRun() puts its Monitoring node: off to the side, clear of
// every node a test builds.
const MONITOR_AT = { x: -48, z: -48 };

// A survival run the way the game starts one, with the scheduler parked so a
// test opens exactly the pages it names. A nonzero animationId keeps
// resetGame from starting the real requestAnimationFrame loop. The board has
// a Monitoring node unless `monitoring: false`: with Monitoring a leak's card
// arrives at its warning, which is B6's behaviour and what the B6 and B8
// tests pin; without it (B9) the card waits for the failures.
function survivalRun({ preview = true, monitoring = true } = {}) {
    setOnCallPreview(preview);
    STATE.animationId = STATE.animationId || 1;
    resetGame("survival");
    STATE.timeScale = 1;
    STATE.money = 1e6;
    STATE.pager.nextPageAt = Infinity;
    if (monitoring) build("monitor", MONITOR_AT.x, MONITOR_AT.z);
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
        expect(onlyRunbookLeft()).toBe(true); // B11: the offer stays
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
        expect(onlyRunbookLeft()).toBe(true); // B11: the offer stays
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
        // Pulled (C3: the warning is its own tests below).
        const page = openDownPage(db, { pulled: true });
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
        const page = openDownPage(compute, { pulled: true });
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
        const page = openDownPage(compute, { pulled: true });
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
        const page = openDownPage(compute, { pulled: true });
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
        const page = openDownPage(compute, { pulled: true });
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

// ================================================ node down warning (C3)

describe("the Node down warning card: failing health checks, then the pull (C3)", () => {
    const WARN = (type) => `PAGE · ${type} is failing health checks`;
    const probes = (n, s) => `Health checks failing: ${n} of 3. Pulled from rotation in ${s}s.`;

    it("opens failing its health checks: the probes count up, the seconds count down, then the pull", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.root.classList.contains("oc-kind-down")).toBe(true);
        expect(card.root.classList.contains("oc-phase-warning")).toBe(true);
        expect(card.title.textContent).toBe(WARN("Compute"));
        expect(card.body.textContent).toBe(probes(1, DOWN.warningSec));
        // The buttons as today: Repair now at its price, Repair slowly free.
        expect(card.repairNowLabel.textContent).toBe(`Repair now · $${repairNowCost(compute)}`);
        expect(card.repairSlowLabel.textContent).toBe(`Repair slowly · free · ${DOWN.repairSlowSec}s`);
        expect(card.repairNow.disabled).toBe(false);
        expect(card.repairSlow.disabled).toBe(false);
        expect(getPageRings()).toHaveLength(1);
        expect(isRoutable(compute)).toBe(true);

        advance(10.5);
        syncOnCallUI(0);
        expect(card.body.textContent).toBe(probes(2, DOWN.warningSec - 10));
        advance(DOWN.warningSec - 10.5 - 1);
        syncOnCallUI(0);
        expect(page.phase).toBe("warning");
        expect(card.body.textContent).toBe(probes(2, 1));
        advance(1 + DT);
        syncOnCallUI(0);
        expect(page.phase).toBe("down");
        expect(isRoutable(compute)).toBe(false);
        expect(card.root.classList.contains("oc-phase-down")).toBe(true);
        expect(card.title.textContent).toBe("PAGE · Compute is down");
        expect(card.body.textContent).toBe("It stays down until you repair it.");
    });

    it("Repair now in the warning repairs in place: the node never leaves rotation, and the card closes 5 s later", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        advance(8);
        syncOnCallUI();
        const card = cardOf(page);
        const money = STATE.money;
        card.repairNow.click();
        expect(STATE.money).toBe(money - repairNowCost(compute));
        expect(page.phase).toBe("repairing");
        expect(card.root.classList.contains("oc-phase-repairing")).toBe(true);
        expect(card.title.textContent).toBe(WARN("Compute"));
        expect(card.body.textContent).toBe(`Compute is being repaired in place. Done in ${DOWN.repairNowSec}s.`);
        expect(card.repairNow.disabled).toBe(true);
        expect(card.repairSlow.disabled).toBe(true);
        let offline = false;
        for (let i = 0; i < Math.round((DOWN.repairNowSec + 0.5) / DT); i++) {
            advance(DT);
            if (!isRoutable(compute)) offline = true;
        }
        expect(offline).toBe(false);
        expect(compute.page).toBeNull();
        expect(page.closed).toBe("repair");
        syncOnCallUI(0);
        expect(card.root.classList.contains("oc-done")).toBe(true);
        // It never went down, so its result line keeps the warning's title.
        expect(card.title.textContent).toBe(WARN("Compute"));
        expect(card.body.textContent).toBe(`Fixed in ${8 + DOWN.repairNowSec}s.`);
        syncOnCallUI(ONCALL_RESULT_SEC + 0.1);
        expect(cardEls()).toEqual([]);
    });

    it("Repair slowly in the warning pulls the node at once: the card reads down, back in 60 s", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        advance(3);
        syncOnCallUI();
        const card = cardOf(page);
        const money = STATE.money;
        card.repairSlow.click();
        expect(STATE.money).toBe(money);
        expect(isRoutable(compute)).toBe(false);
        expect(card.title.textContent).toBe("PAGE · Compute is down");
        expect(card.body.textContent).toBe(`Compute is being repaired. Back up in ${DOWN.repairSlowSec}s.`);
        expect(card.repairSlow.disabled).toBe(true);
        expect(card.repairNow.disabled).toBe(false); // paying still speeds it up
        advance(DOWN.repairSlowSec + 0.5);
        syncOnCallUI(0);
        expect(card.root.classList.contains("oc-done")).toBe(true);
        expect(card.title.textContent).toBe("PAGE · Compute is down");
    });

    it("two warning cards at once on a phone: both chips, both open and both answered inside the warning", () => {
        viewport(375, 812);
        const outages = STATE.resilience.outages;
        const a = openDownPage(build("alb", -12));
        const b = openDownPage(build("waf", 12));
        syncOnCallUI();
        expect(cardEls().map((c) => Number(c.dataset.pageId))).toEqual([b.id, a.id]);
        for (const page of [a, b]) {
            const card = cardOf(page);
            expect(card.root.classList.contains("oc-chip")).toBe(true);
            card.head.click(); // open the chip
            expect(card.root.classList.contains("oc-open")).toBe(true);
            card.repairNow.click();
            expect(page.phase).toBe("repairing");
            expect(page.offline).toBe(false);
        }
        advance(DOWN.repairNowSec + 0.5);
        expect([a.closed, b.closed]).toEqual(["repair", "repair"]);
        expect(STATE.resilience.outages).toBe(outages); // never pulled, no outage
    });

    it("re-renders the warning on a locale switch, and its strings are in every locale with no emoji", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        quietly(() => i18n.setLocale("de"));
        const de = i18n.translations.de;
        expect(card.title.textContent).toBe(de.oncall_down_warning_title.replace("{type}", "Compute"));
        expect(card.body.textContent).toBe(
            de.oncall_down_warning_body.replace("{n}", "1").replace("{total}", "3").replace("{s}", "20")
        );
        card.repairNow.click();
        expect(card.body.textContent).toBe(
            de.oncall_down_in_place.replace("{type}", "Compute").replace("{s}", String(DOWN.repairNowSec))
        );
        for (const code of Object.keys(i18n.translations)) {
            for (const key of ["oncall_down_warning_title", "oncall_down_warning_body", "oncall_down_in_place"]) {
                const v = i18n.translations[code][key];
                expect(typeof v === "string" && v.trim().length > 0, `${code}.${key}`).toBe(true);
                expect(/\p{Extended_Pictographic}/u.test(v), `${code}.${key}`).toBe(false);
            }
        }
    });
});

// ================================================ the blast radius (C8)

describe("the blast radius on the Node down card (C8)", () => {
    const HEALTHY = (type, n, m) => `Healthy ${type}: ${n} of ${m}`;
    const NEXT = (type) => `Next time: a second ${type} makes this free.`;
    const link = (from, to) => {
        const r = createConnection(from === "internet" ? "internet" : from.id, to.id);
        expect(r?.ok ?? true, `${from.type ?? from} -> ${to.type}`).not.toBe(false);
    };
    // A pull, frame by frame, the way the warning runs out on its own.
    const pull = (page) => {
        advance(page.left + DT);
        expect(page.phase).toBe("down");
    };
    // What the card shows of the blast radius, and whether the harness would
    // call the paged node's sibling a spare: the count must agree with it.
    function reading(page, service) {
        const card = cardOf(page);
        return {
            count: card.count.hidden ? null : card.count.textContent,
            next: card.next.hidden ? null : card.next.textContent,
            spare: hasRedundantSibling(service),
        };
    }

    it("a lone node: 1 of 1 in its warning, 0 of 1 once pulled, and no spare", () => {
        const alb = build("alb", -12);
        const compute = build("compute", 0);
        link(alb, compute);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        expect(healthyCount(compute)).toEqual({ healthy: 1, of: 1 });
        expect(reading(page, compute)).toEqual({ count: HEALTHY("Compute", 1, 1), next: null, spare: false });
        // Under the body, over the buttons.
        expect(card.count.previousElementSibling).toBe(card.body);
        expect(card.count.closest(".oc-detail")).not.toBeNull();
        pull(page);
        syncOnCallUI(0);
        expect(healthyCount(compute)).toEqual({ healthy: 0, of: 1 });
        expect(card.count.textContent).toBe(HEALTHY("Compute", 0, 1));
        // A repair after the pull: still out of rotation, still 0 of 1.
        card.repairNow.click();
        expect(page.phase).toBe("repairing");
        expect(card.count.textContent).toBe(HEALTHY("Compute", 0, 1));
    });

    it("a pair behind one LB: 2 of 2, then 1 of 2 with one pulled; the other is a spare, as the harness counts it", () => {
        const alb = build("alb", -12);
        const c1 = build("compute", 0, -6);
        const c2 = build("compute", 0, 6);
        link(alb, c1);
        link(alb, c2);
        const page = openDownPage(c1);
        syncOnCallUI();
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 2, 2), next: null, spare: true });
        cardOf(page).repairSlow.click(); // in the warning: pulled at once
        expect(page.offline).toBe(true);
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 1, 2), next: null, spare: true });
    });

    it("a pair behind two different upstreams: each counts only what its own upstream reaches", () => {
        const alb1 = build("alb", -12, -6);
        const alb2 = build("alb", -12, 6);
        const c1 = build("compute", 0, -6);
        const c2 = build("compute", 0, 6);
        link(alb1, c1);
        link(alb2, c2);
        const page = openDownPage(c1);
        syncOnCallUI();
        expect(healthyCount(c1)).toEqual({ healthy: 1, of: 1 });
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 1, 1), next: null, spare: false });
        pull(page);
        syncOnCallUI(0);
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 0, 1), next: NEXT("Compute"), spare: false });
        // The Internet is an upstream like any node: two Firewalls it feeds
        // are a pair.
        const waf1 = build("waf", -24, -6);
        const waf2 = build("waf", -24, 6);
        link("internet", waf1);
        link("internet", waf2);
        expect(healthyCount(waf1)).toEqual({ healthy: 2, of: 2 });
        expect(hasRedundantSibling(waf1)).toBe(true);
    });

    it("a sibling with its own page does not count, a leak or a Node down, in rotation or not", () => {
        const alb = build("alb", -12);
        const c1 = build("compute", 0, -6);
        const c2 = build("compute", 0, 6);
        link(alb, c1);
        link(alb, c2);
        const leak = openLeakPage(c2); // still serving, but heading for its crash
        const page = openDownPage(c1);
        syncOnCallUI();
        expect(isRoutable(c2)).toBe(true);
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 1, 2), next: null, spare: false });
        // The leak fixed, the sibling counts again.
        cardOf(leak).replace.click();
        syncOnCallUI(0);
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 2, 2), next: null, spare: true });
        // A sibling pulled by its own Node down is out too.
        const other = openDownPage(c2, { pulled: true });
        syncOnCallUI(0);
        expect(cardOf(other).count.textContent).toBe(HEALTHY("Compute", 0, 2));
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 1, 2), next: null, spare: false });
        // c1 pulled now leaves no healthy Compute: the line.
        cardOf(page).repairSlow.click();
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 0, 2), next: NEXT("Compute"), spare: false });
    });

    it("a repair in place keeps the node in the count: it never left rotation, and no line", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        card.repairNow.click();
        expect(page.offline).toBe(false);
        expect(card.count.textContent).toBe(HEALTHY("Compute", 1, 1));
        for (let i = 0; i < Math.round((DOWN.repairNowSec + 0.5) / DT); i++) {
            advance(DT);
            syncOnCallUI(0);
            expect(card.next.hidden).toBe(true);
        }
        expect(card.done).toBe(true);
        // The result line: the count was the live alarm's.
        expect(card.count.hidden).toBe(true);
    });

    it("the Next time line: only after a pull it saw leave none healthy, for 6 s, then gone for good", () => {
        expect(ONCALL_NEXT_TIME_SEC).toBe(6);
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        // Never in the warning: no forecast.
        for (let t = 0; t < DOWN.warningSec - 1; t += 1) {
            advance(1);
            syncOnCallUI(0);
            expect(card.next.hidden).toBe(true);
            expect(card.root.classList.contains("oc-next-on")).toBe(false);
        }
        advance(1 + DT); // the pull
        syncOnCallUI(0);
        expect(page.phase).toBe("down");
        expect(card.next.hidden).toBe(false);
        expect(card.next.textContent).toBe(NEXT("Compute"));
        expect(card.root.classList.contains("oc-next-on")).toBe(true);
        // Over the buttons, under the count.
        expect(card.next.nextElementSibling.classList.contains("oc-actions")).toBe(true);
        syncOnCallUI(ONCALL_NEXT_TIME_SEC - 0.1);
        expect(card.next.hidden).toBe(false);
        syncOnCallUI(0.2);
        expect(card.next.hidden).toBe(true);
        expect(card.next.textContent).toBe("");
        expect(card.root.classList.contains("oc-next-on")).toBe(false);
        // Once per page: a repair, frames, a locale switch, never again.
        card.repairSlow.click();
        advance(5);
        syncOnCallUI(1);
        quietly(() => i18n.setLocale("de"));
        syncOnCallUI(0);
        expect(card.next.hidden).toBe(true);
    });

    it("Repair slowly in the warning on a lone node: the outage chosen, and the line at once", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        card.repairSlow.click();
        expect(page.offline).toBe(true);
        expect(card.count.textContent).toBe(HEALTHY("Compute", 0, 1));
        expect(card.next.textContent).toBe(NEXT("Compute"));
        expect(card.next.hidden).toBe(false);
    });

    it("no line for a pull with a healthy sibling, nor on a card that met its page already pulled", () => {
        const alb = build("alb", -12);
        const c1 = build("compute", 0, -6);
        const c2 = build("compute", 0, 6);
        link(alb, c1);
        link(alb, c2);
        const page = openDownPage(c1);
        syncOnCallUI();
        pull(page);
        syncOnCallUI(0);
        expect(reading(page, c1)).toEqual({ count: HEALTHY("Compute", 1, 2), next: null, spare: true });
        // A lone DB whose card first sees it pulled (the test hook; a loaded
        // save is the same): the pull happened before the card, no line.
        const db = build("db", 12);
        const lone = openDownPage(db, { pulled: true });
        syncOnCallUI(0);
        expect(cardOf(lone).count.textContent).toBe(HEALTHY("SQL DB", 0, 1));
        expect(cardOf(lone).next.hidden).toBe(true);
    });

    it("a page that closes inside the 6 s keeps its result card, line and all, until the line ends", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        pull(page);
        syncOnCallUI(0);
        card.repairNow.click();
        advance(DOWN.repairNowSec + 0.5);
        expect(page.closed).toBe("repair");
        syncOnCallUI(1);
        expect(card.done).toBe(true);
        expect(card.body.textContent).toMatch(/^Fixed in \d+s\.$/);
        expect(card.count.hidden).toBe(true);
        expect(card.next.textContent).toBe(NEXT("Compute"));
        // Past the result line's own 2.5 s, the card stays for the line.
        syncOnCallUI(ONCALL_RESULT_SEC + 1);
        expect(cardEls()).toContain(card.root);
        expect(card.next.hidden).toBe(false);
        syncOnCallUI(ONCALL_NEXT_TIME_SEC - 1 - ONCALL_RESULT_SEC - 1 + 0.1);
        expect(cardEls()).not.toContain(card.root);
    });

    it("on a phone the count is in the chip's detail, and a folded chip still shows the line", () => {
        viewport(375, 812);
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.root.classList.contains("oc-chip")).toBe(true);
        expect(card.root.classList.contains("oc-open")).toBe(false);
        expect(card.count.closest(".oc-detail")).not.toBeNull();
        expect(card.count.textContent).toBe(HEALTHY("Compute", 1, 1));
        pull(page);
        syncOnCallUI(0);
        expect(card.root.classList.contains("oc-open")).toBe(false);
        expect(card.root.classList.contains("oc-next-on")).toBe(true);
        expect(card.next.hidden).toBe(false);
        syncOnCallUI(ONCALL_NEXT_TIME_SEC + 0.1);
        expect(card.root.classList.contains("oc-next-on")).toBe(false);
    });

    it("the CSS: both lines have their own style and leave [hidden] to hide them; a folded chip shows only the line", () => {
        for (const sel of ["\\.oc-count", "\\.oc-next"]) {
            const rule = css.match(new RegExp(`\\n${sel}\\s*\\{([^}]*)\\}`));
            expect(rule, sel).not.toBeNull();
            expect(rule[1]).toMatch(/color:/);
            expect(rule[1]).not.toMatch(/display:/);
        }
        expect(css).toMatch(
            /\.oc-chip\.oc-next-on:not\(\.oc-open\):not\(\.oc-done\) \.oc-detail\s*\{\s*display:\s*block;/
        );
        expect(css).toMatch(
            /\.oc-chip\.oc-next-on:not\(\.oc-open\):not\(\.oc-done\) \.oc-detail > :not\(\.oc-next\)\s*\{\s*display:\s*none;/
        );
        // The plain folded chip still hides its whole detail.
        expect(css).toMatch(/\.oc-chip:not\(\.oc-open\):not\(\.oc-done\) \.oc-detail\s*\{\s*display:\s*none;/);
    });

    it("the head's tooltip is the full title, in every phase and on the result line", () => {
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.head.getAttribute("title")).toBe("PAGE · Compute is failing health checks");
        expect(card.head.getAttribute("title")).toBe(card.title.textContent);
        // The rest of the card says what a tap on it does.
        expect(card.root.getAttribute("title")).toBe("Show Compute on the board");
        pull(page);
        syncOnCallUI(0);
        expect(card.head.getAttribute("title")).toBe("PAGE · Compute is down");
        card.repairNow.click();
        advance(DOWN.repairNowSec + 0.5);
        syncOnCallUI(0);
        expect(card.done).toBe(true);
        expect(card.head.getAttribute("title")).toBe(card.title.textContent);
        expect(card.root.hasAttribute("title")).toBe(false); // a result line does not pan
        // A leak card's too, and in another locale.
        const leak = openLeakPage(build("compute", 12));
        quietly(() => i18n.setLocale("de"));
        expect(cardOf(leak).head.getAttribute("title")).toBe(i18n.translations.de.oncall_leak_title);
    });

    it("a leak card has neither line", () => {
        const page = openLeakPage(build("compute", 0));
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.count).toBeNull();
        expect(card.next).toBeNull();
        expect(card.root.querySelector(".oc-count, .oc-next")).toBeNull();
        expect(card.held.previousElementSibling).toBe(card.body);
    });

    it("Classic shows nothing: no card, no count, no line", () => {
        survivalRun({ preview: false });
        expect(STATE.pager.enabled).toBe(false);
        const alb = build("alb", -12);
        const compute = build("compute", 0);
        link(alb, compute);
        // The hook opens a page even with the pager off; the stack still
        // draws nothing outside On Call.
        openDownPage(compute);
        syncOnCallUI();
        expect(stack().hidden).toBe(true);
        expect(getOnCallCards()).toEqual([]);
        expect(document.querySelector(".oc-count, .oc-next")).toBeNull();
    });

    it("the warning title says the node is failing right after its name, where the one-line head can cut it (F01)", () => {
        // What the head shows was measured in headless Chromium for every
        // type that can go down, at 1440x900 and 375x812 (U20): in these
        // locales the head cuts the title, so the failure word comes right
        // after the node's name. de read "PAGE · Firewall besteht die
        // Healt…" ("passes the health…") before; pt-BR "está f…", and ru, uk
        // and it lost the end of "не проходит" or "non supera".
        const RIGHT_AFTER = {
            en: "is failing",
            de: "scheitert",
            fr: "échoue",
            it: "fallisce",
            "pt-BR": "falha",
            ru: ": сбой",
            uk: ": збій",
        };
        for (const [code, word] of Object.entries(RIGHT_AFTER)) {
            const title = i18n.translations[code].oncall_down_warning_title;
            const after = title.slice(title.indexOf("{type}") + "{type}".length).replace(/^ /, "");
            expect(after.startsWith(word), `${code}: "${title}"`).toBe(true);
        }
        // zh, ko, hi and nep end on the failure word, and their titles fit
        // whole at both sizes (measured), so nothing of it is ever cut.
        const WHOLE = { zh: "失败", ko: "실패", hi: "फेल", ne: "असफल" };
        for (const [code, word] of Object.entries(WHOLE)) {
            expect(i18n.translations[code].oncall_down_warning_title, code).toContain(word);
        }
        expect(Object.keys({ ...RIGHT_AFTER, ...WHOLE }).sort()).toEqual(Object.keys(i18n.translations).sort());
    });

    it("its two strings are in every locale, with their placeholders and no emoji; a locale switch re-renders them", () => {
        for (const code of Object.keys(i18n.translations)) {
            const t = i18n.translations[code];
            for (const [key, holders] of [
                ["oncall_down_healthy", ["{m}", "{n}", "{type}"]],
                ["oncall_down_next_time", ["{type}"]],
            ]) {
                const v = t[key];
                expect(typeof v === "string" && v.trim().length > 0, `${code}.${key}`).toBe(true);
                expect(/\p{Extended_Pictographic}/u.test(v), `${code}.${key}`).toBe(false);
                expect((v.match(/\{\w+\}/g) || []).sort(), `${code}.${key}`).toEqual(holders);
            }
        }
        const compute = build("compute", 0);
        const page = openDownPage(compute);
        syncOnCallUI();
        pull(page);
        syncOnCallUI(0);
        quietly(() => i18n.setLocale("uk"));
        const uk = i18n.translations.uk;
        const card = cardOf(page);
        expect(card.count.textContent).toBe(
            uk.oncall_down_healthy.replace("{type}", "Compute").replace("{n}", "0").replace("{m}", "1")
        );
        expect(card.next.textContent).toBe(uk.oncall_down_next_time.replace("{type}", "Compute"));
    });
});

// ======================================================== monitoring (B9)

describe("Monitoring decides when you hear about it (B9)", () => {
    const B6_TITLE = "PAGE · Memory leak";
    const LATE_TITLE = "Customers found it first";
    const lateLine = (s) => `Detected ${s}s late. Monitoring pages you at the warning.`;
    const monitorNode = () => STATE.services.find((s) => s.type === "monitor");

    beforeEach(() => survivalRun({ monitoring: false }));

    it("without Monitoring a leak is silent through its warning: no card, no ring", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        expect(monitorNode()).toBeUndefined();
        syncOnCallUI();
        expect(stack().hidden).toBe(true);
        expect(cardEls()).toEqual([]);
        expect(getPageRings()).toEqual([]);
        advance(LEAK.warningSec - 0.5);
        syncOnCallUI(0);
        expect(page.phase).toBe("warning");
        expect(cardEls()).toEqual([]);
        expect(getPageRings()).toEqual([]);
    });

    it("its card arrives with the failures: Customers found it first, and how late", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        advance(LEAK.warningSec + 0.5);
        expect(page.phase).toBe("failing");
        syncOnCallUI();
        const card = cardOf(page);
        expect(card, "the card arrives with the failing phase").toBeDefined();
        expect(card.title.textContent).toBe(LATE_TITLE);
        expect(card.late.hidden).toBe(false);
        // Monitoring would have paged at the open: the warning's 45 s ago.
        expect(card.late.textContent).toBe(lateLine(LEAK.warningSec));
        expect(card.root.classList.contains("oc-card-late")).toBe(true);
        // The rest is the page's own card: what is wrong, and both fixes.
        expect(card.body.textContent).toBe(
            `Compute is at ${Math.round(page.factor * 100)}% capacity and falling.`
        );
        expect(card.restartLabel.textContent).toBe(`Restart · ${LEAK.restartSec}s offline`);
        expect(card.replaceLabel.textContent).toBe(`Replace · $${replaceCost(compute)}`);
        expect(card.replace.disabled).toBe(false);
        const [ring] = getPageRings();
        expect(ring.mesh.parent).toBe(compute.mesh);
        // The order on the card: the title, the late line, then the body.
        const detail = [...card.root.querySelector(".oc-detail").children];
        expect(detail.indexOf(card.late)).toBeLessThan(detail.indexOf(card.body));
    });

    it("the seconds are the warning's own length", () => {
        const prev = LEAK.warningSec;
        LEAK.warningSec = 30;
        try {
            const page = openLeakPage(build("compute", 0));
            advance(29.5);
            syncOnCallUI();
            expect(cardEls()).toEqual([]);
            advance(1);
            syncOnCallUI(0);
            expect(cardOf(page).late.textContent).toBe(lateLine(30));
        } finally {
            LEAK.warningSec = prev;
        }
    });

    it("once found, the card stays: through the crash and the next warning, and a fix closes it", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        advance(LEAK.warningSec + LEAK.rampSec + 1);
        expect(page.phase).toBe("crashed");
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.title.textContent).toBe(LATE_TITLE);
        expect(card.body.textContent).toBe(
            `Compute ran out of memory and is down. Back in ${Math.ceil(page.left)}s, still leaking.`
        );
        advance(LEAK.oomSec);
        expect(page.phase).toBe("warning");
        syncOnCallUI(0);
        expect(cardOf(page)).toBe(card);
        expect(card.title.textContent).toBe(LATE_TITLE);
        expect(card.late.textContent).toBe(lateLine(LEAK.warningSec));
        expect(card.body.textContent).toMatch(/still at full capacity/);
        expect(getPageRings()).toHaveLength(1);

        // The result line keeps the title the card had, timed from the open.
        const openFor = Math.round(STATE.elapsedGameTime - page.openedAt);
        card.replace.click();
        expect(page.closed).toBe("replace");
        expect(card.root.classList.contains("oc-done")).toBe(true);
        expect(card.title.textContent).toBe(LATE_TITLE);
        expect(card.body.textContent).toBe(`Fixed in ${openFor}s.`);
        expect(card.late.hidden).toBe(true);
    });

    it("with Monitoring the card arrives at the warning, as B6's", () => {
        survivalRun({ monitoring: true });
        expect(monitorNode()).toBeDefined();
        const page = openLeakPage(build("compute", 0));
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.title.textContent).toBe(B6_TITLE);
        expect(card.body.textContent).toBe(
            "Compute is leaking memory but still at full capacity. It starts failing in 45s."
        );
        expect(card.late.hidden).toBe(true);
        expect(card.late.textContent).toBe("");
        expect(card.root.classList.contains("oc-card-late")).toBe(false);
        expect(getPageRings()).toHaveLength(1);
        advance(LEAK.warningSec + 1);
        syncOnCallUI(0);
        expect(page.phase).toBe("failing");
        expect(card.title.textContent).toBe(B6_TITLE);
        expect(card.late.hidden).toBe(true);
    });

    it("Node down is on the card at once either way: a dead node is loud", () => {
        const db = build("db", 0);
        const page = openDownPage(db);
        syncOnCallUI();
        const card = cardOf(page);
        // C3: it opens failing its health checks, heard at once all the same.
        expect(card, "no Monitoring, and the card is there").toBeDefined();
        expect(card.title.textContent).toBe("PAGE · SQL DB is failing health checks");
        expect(card.body.textContent).toBe(
            `Health checks failing: 1 of 3. Pulled from rotation in ${DOWN.warningSec}s.`
        );
        expect(card.late.hidden).toBe(true);
        expect(card.root.classList.contains("oc-card-late")).toBe(false);
        expect(getPageRings()).toHaveLength(1);
        // And after the pull, still no late line.
        advance(DOWN.warningSec + DT);
        syncOnCallUI(0);
        expect(page.phase).toBe("down");
        expect(card.title.textContent).toBe("PAGE · SQL DB is down");
        expect(card.body.textContent).toBe("It stays down until you repair it.");
        expect(card.late.hidden).toBe(true);
    });

    it("a silent page takes no slot and is not in the +N more count", () => {
        const silent = [0, 8, 16, 24].map((x) => openLeakPage(build("compute", x)));
        const down = openDownPage(build("alb", 40));
        syncOnCallUI();
        expect(silent.every((p) => p.phase === "warning")).toBe(true);
        expect(cardEls().map((c) => Number(c.dataset.pageId))).toEqual([down.id]);
        expect(stack().querySelector(".oc-more")).toBeNull();
        expect(getPageRings()).toHaveLength(1);
    });

    it("placing Monitoring mid-warning brings the card on the next frame, paused too", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        advance(10);
        syncOnCallUI();
        expect(cardEls()).toEqual([]);
        STATE.timeScale = 0; // paused: the pager does not run, the stack does
        build("monitor", MONITOR_AT.x, MONITOR_AT.z);
        syncOnCallUI(0);
        const card = cardOf(page);
        expect(card, "the card is there on the next frame").toBeDefined();
        expect(card.title.textContent).toBe(B6_TITLE);
        expect(card.body.textContent).toBe(
            "Compute is leaking memory but still at full capacity. It starts failing in 35s."
        );
        expect(card.late.hidden).toBe(true);
        expect(getPageRings()).toHaveLength(1);
    });

    it("removing Monitoring mid-warning takes the card and the ring on the next frame, until the failures", () => {
        survivalRun({ monitoring: true });
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        syncOnCallUI();
        expect(cardOf(page)).toBeDefined();
        const [ring] = getPageRings();
        deleteObject(monitorNode().id);
        syncOnCallUI(0);
        expect(cardOf(page)).toBeUndefined();
        expect(onlyRunbookLeft()).toBe(true); // B11: heard once, the offer stays
        expect(getPageRings()).toEqual([]);
        expect(ring.material.disposed).toBe(true);
        // Then the customers find it.
        advance(LEAK.warningSec);
        syncOnCallUI(0);
        expect(page.phase).toBe("failing");
        expect(cardOf(page).title.textContent).toBe(LATE_TITLE);
    });

    it("mid-failing, placing Monitoring turns the late card into B6's, and removing it turns it back", () => {
        const compute = build("compute", 0);
        const page = openLeakPage(compute);
        advance(LEAK.warningSec + 5);
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.title.textContent).toBe(LATE_TITLE);
        const monitor = build("monitor", MONITOR_AT.x, MONITOR_AT.z);
        syncOnCallUI(0);
        expect(cardOf(page)).toBe(card); // the same card, rewritten
        expect(card.title.textContent).toBe(B6_TITLE);
        expect(card.late.hidden).toBe(true);
        expect(card.root.classList.contains("oc-card-late")).toBe(false);
        deleteObject(monitor.id);
        syncOnCallUI(0);
        expect(cardOf(page)).toBe(card);
        expect(card.title.textContent).toBe(LATE_TITLE);
        expect(card.late.textContent).toBe(lateLine(LEAK.warningSec));
    });

    it("a Monitoring node knocked out hears nothing: hasMonitoring()'s own rule", () => {
        survivalRun({ monitoring: true });
        const page = openLeakPage(build("compute", 0));
        monitorNode().isDisabled = true;
        syncOnCallUI();
        expect(cardEls()).toEqual([]);
        monitorNode().isDisabled = false;
        syncOnCallUI(0);
        expect(cardOf(page).title.textContent).toBe(B6_TITLE);
    });

    it("the page itself runs exactly the same with or without Monitoring", () => {
        function timeline(monitoring) {
            survivalRun({ monitoring });
            const compute = build("compute", 0);
            const page = openLeakPage(compute);
            const seen = [];
            const end = LEAK.warningSec + LEAK.rampSec + LEAK.oomSec + 10;
            for (let t = 0; t < end; t++) {
                advance(1);
                syncOnCallUI(0);
                seen.push([
                    page.phase,
                    page.left.toFixed(3),
                    page.factor.toFixed(4),
                    page.offline,
                    compute.getEffectiveCapacity().toFixed(4),
                ]);
            }
            return { seen, stats: { ...STATE.pager.stats } };
        }
        const without = timeline(false);
        const withMonitoring = timeline(true);
        expect(without.seen.map((s) => s[0])).toContain("crashed");
        expect(without).toEqual(withMonitoring);
    });

    it("the CSS: the late line has its own style and leaves [hidden] to hide it", () => {
        const body = css.match(/\n\.oc-late\s*\{([^}]*)\}/)?.[1];
        expect(body, ".oc-late is styled").toBeDefined();
        expect(body).not.toMatch(/display\s*:/);
    });

    it("on a phone the chip carries the late title beside the node's name", () => {
        viewport(375, 812);
        const page = openLeakPage(build("compute", 0));
        advance(LEAK.warningSec + 1);
        syncOnCallUI();
        const card = cardOf(page);
        expect(card.root.classList.contains("oc-chip")).toBe(true);
        expect(card.title.textContent).toBe(LATE_TITLE);
        expect(card.type.textContent).toBe("Compute");
    });

    it("re-renders the late copy on a locale switch, in every locale, with no emoji", () => {
        const page = openLeakPage(build("compute", 0));
        advance(LEAK.warningSec + 1);
        syncOnCallUI();
        const card = cardOf(page);
        const codes = Object.keys(i18n.translations);
        expect(codes).toHaveLength(11);
        for (const code of codes) {
            quietly(() => i18n.setLocale(code));
            const t = i18n.translations[code];
            expect(card.title.textContent, code).toBe(t.oncall_late_title);
            expect(card.late.textContent, code).toBe(
                t.oncall_late_body.replace("{s}", String(LEAK.warningSec))
            );
            expect(/\p{Extended_Pictographic}/u.test(stack().textContent), code).toBe(false);
        }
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
        // On a desktop too the stack is capped below the right column's height
        // and scrolls inside itself: three cards and the runbook are about
        // 680px, more than a 720px laptop's column holds.
        const desktop = css.match(/\n\.oncall-stack\s*\{([^}]*)\}/)?.[1] || "";
        expect(desktop).toMatch(/max-height:\s*calc\(100vh - 1rem - var\(--hud-top\) - var\(--hud-bottom\)/);
        expect(desktop).toMatch(/overflow-y:\s*auto;/);
        expect(css).toMatch(/\.oncall-stack > \*\s*\{\s*flex-shrink:\s*0;/);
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

// =============================================================== runbook

// The Auto-restart runbook's seven strings (B11), and C5's held line.
const RUNBOOK_KEYS = [
    "oncall_runbook_buy",
    "oncall_runbook_hint",
    "oncall_runbook_held", // C5
    "oncall_runbook_no_lb",
    "oncall_runbook_no_money",
    "oncall_runbook_on",
    "oncall_runbook_name",
    "oncall_fixed_runbook",
];

describe("the runbook control (B11)", () => {
    const control = () => getRunbookControl();
    // C5: the runbook acts at the alert, only where there is a spare.
    const HINT = "Restarts a leaking fleet at the alert, one instance at a time, when there is room for a spare.";
    const NO_LB = "Needs a Load Balancer. Health checks are the load balancer's job.";

    it("is not on offer before the first leak reaches the player; then it sits at the foot of the stack, and stays", () => {
        build("alb", -12);
        const compute = build("compute", 0);
        syncOnCallUI();
        expect(runbookModel()).toBeNull();
        expect(control()).toBeNull();
        expect(stack().hidden).toBe(true);
        // A Node down page is not a leak: no offer.
        const down = openDownPage(build("db", 12));
        syncOnCallUI();
        expect(control()).toBeNull();

        const page = openLeakPage(compute);
        syncOnCallUI();
        const rec = control();
        expect(rec).not.toBeNull();
        expect(stack().lastElementChild).toBe(rec.root);
        expect(cardEls()).toHaveLength(2);
        expect(rec.label.textContent).toBe("Runbook: Auto-restart · $200");
        expect(rec.btn.disabled).toBe(false);
        expect(rec.note.textContent).toBe(HINT);
        expect(rec.note.classList.contains("oc-blocked")).toBe(false);
        expect(rec.btn.querySelector("svg")).not.toBeNull();

        // Both pages close; the offer stays, so it can be bought between pages.
        cardOf(page).replace.click();
        cardOf(down).repairNow.click();
        advance(DOWN.repairNowSec + 0.5);
        syncOnCallUI(ONCALL_RESULT_SEC + 0.1); // the repair's result line starts
        syncOnCallUI(ONCALL_RESULT_SEC + 0.1); // and ends
        expect(cardEls()).toEqual([]);
        expect(onlyRunbookLeft()).toBe(true);
    });

    it("without Monitoring a silent leak does not give itself away through the offer; its failures do", () => {
        survivalRun({ monitoring: false });
        build("alb", -12);
        openLeakPage(build("compute", 0));
        syncOnCallUI();
        expect(control()).toBeNull();
        expect(stack().hidden).toBe(true);
        advance(LEAK.warningSec + 1);
        syncOnCallUI(0);
        expect(control()).not.toBeNull();
    });

    it("is disabled with the reason without a Load Balancer, and with the price without the money", () => {
        openLeakPage(build("compute", 0));
        syncOnCallUI();
        const rec = control();
        expect(rec.btn.disabled).toBe(true);
        expect(rec.note.textContent).toBe(NO_LB);
        expect(rec.note.classList.contains("oc-blocked")).toBe(true);
        expect(rec.btn.getAttribute("title")).toBe(NO_LB);
        expect(STATE.pager.runbook).toBe(false);

        build("alb", -12);
        syncOnCallUI(0);
        expect(rec.btn.disabled).toBe(false);
        expect(rec.note.textContent).toBe(HINT);

        STATE.money = runbookCost() - 1;
        syncOnCallUI(0);
        expect(rec.btn.disabled).toBe(true);
        expect(rec.label.textContent).toBe("Runbook: Auto-restart · $200");
        expect(rec.note.textContent).toBe("Not enough money: the runbook costs $200.");
        expect(rec.note.classList.contains("oc-blocked")).toBe(true);
    });

    it("a tap buys it: the price comes off, it folds to its one-line note, and the camera stays", () => {
        build("alb", -12);
        openLeakPage(build("compute", 24, -16));
        syncOnCallUI();
        resetCamera();
        const target = { x: cameraTarget.x, z: cameraTarget.z };
        const money = STATE.money;
        const rec = control();
        rec.btn.click();
        syncOnCallUI(1); // a whole second: a pan, had one started, would be done
        expect(STATE.pager.runbook).toBe(true);
        expect(STATE.money).toBe(money - runbookCost());
        expect(rec.root.classList.contains("oc-owned")).toBe(true);
        expect(rec.onLabel.textContent).toBe("Runbook: Auto-restart · on");
        expect(rec.on.getAttribute("title")).toBe(HINT);
        expect(rec.btn.disabled).toBe(true);
        expect(control()).toBe(rec); // the same element, written, not rebuilt
        expect(cameraTarget.x).toBe(target.x);
        expect(cameraTarget.z).toBe(target.z);
        // A second tap buys nothing.
        rec.btn.click();
        expect(STATE.money).toBe(money - runbookCost());
    });

    it("the CSS: a control a tap reaches, 44px, and the owned state hidden by class, not [hidden]", () => {
        expect(css).toMatch(/\.oc-runbook\s*\{[^}]*pointer-events:\s*auto/);
        expect(css).toMatch(/\.oc-runbook \.oc-runbook-buy\s*\{[^}]*width:\s*100%/);
        expect(css).toMatch(/\.oc-btn\s*\{[^}]*min-height:\s*44px/);
        expect(css).toMatch(
            /\.oc-runbook\.oc-owned \.oc-runbook-buy,\s*\.oc-runbook\.oc-owned \.oc-runbook-note,\s*\.oc-runbook:not\(\.oc-owned\) \.oc-runbook-on\s*\{[^}]*display:\s*none/
        );
        expect(css).toMatch(/\.oc-runbook-note\.oc-blocked\s*\{[^}]*color/);
    });

    it("a leak the runbook fixed leaves with its own result line", () => {
        build("alb", -12);
        const compute = build("compute", 0);
        // C5: a fleet with room for its surge instance, which the runbook
        // restarts at the alert (with Monitoring, the leak's warning).
        fleetOf(compute, 2);
        const page = openLeakPage(compute);
        syncOnCallUI();
        control().btn.click();
        advance(DT);
        expect(page.phase).toBe("restarting");
        expect(page.byRunbook).toBe(true);
        syncOnCallUI(0);
        expect(cardOf(page).held.hidden).toBe(true); // it acted: nothing held
        advance(CONFIG.autoscaling.warmupSec + 2 * LEAK.restartSec + 0.5);
        expect(page.closed).toBe("runbook");
        syncOnCallUI(0);
        const card = cardOf(page);
        expect(card.root.classList.contains("oc-done")).toBe(true);
        const s = Math.round(page.closedAt - page.openedAt);
        expect(card.body.textContent).toBe(`Fixed by the runbook in ${s}s.`);
        expect(card.title.textContent).toBe("PAGE · Memory leak");
    });

    it("on a phone it stays a full control at the foot of the chips", () => {
        viewport(375, 812);
        build("alb", -12);
        openLeakPage(build("compute", 0));
        syncOnCallUI();
        expect(stack().classList.contains("oc-compact")).toBe(true);
        expect(cardEls()[0].classList.contains("oc-chip")).toBe(true);
        expect(stack().lastElementChild).toBe(control().root);
        expect(control().root.classList.contains("oc-chip")).toBe(false);
    });

    it("re-renders on a locale switch, bought or not, with no emoji", () => {
        build("alb", -12);
        openLeakPage(build("compute", 0));
        syncOnCallUI();
        const rec = control();
        quietly(() => i18n.setLocale("de"));
        expect(rec.label.textContent).toBe(i18n.translations.de.oncall_runbook_buy.replace("{cost}", "200"));
        expect(rec.note.textContent).toBe(i18n.translations.de.oncall_runbook_hint);
        rec.btn.click();
        quietly(() => i18n.setLocale("uk"));
        expect(rec.onLabel.textContent).toBe(i18n.translations.uk.oncall_runbook_on);
        expect(/\p{Extended_Pictographic}/u.test(stack().textContent)).toBe(false);
    });

    it("resetGame takes it away with the cards", () => {
        build("alb", -12);
        openLeakPage(build("compute", 0));
        syncOnCallUI();
        expect(control()).not.toBeNull();
        resetGame("survival");
        expect(control()).toBeNull();
        expect(stack().children).toHaveLength(0);
        syncOnCallUI(0);
        expect(control()).toBeNull();
    });

    it("Classic: no control, whatever the board or the flags say", () => {
        survivalRun({ preview: false });
        build("alb", -12);
        build("compute", 0);
        expect(STATE.pager.enabled).toBe(false);
        STATE.pager.runbookOffered = true; // even forced, the pager decides
        syncOnCallUI();
        expect(runbookModel()).toBeNull();
        expect(control()).toBeNull();
        expect(stack().hidden).toBe(true);
    });

    it("the expense panel names it on its own line, and the total counts it", () => {
        build("alb", -12);
        openLeakPage(build("compute", 0));
        syncOnCallUI();
        updateFinancesDisplay();
        const total = () => Number(document.getElementById("expense-total").textContent.replace("$", ""));
        const before = total();
        expect(document.getElementById("expense-details").textContent).not.toContain("Runbook");
        control().btn.click();
        updateFinancesDisplay();
        const details = document.getElementById("expense-details").textContent;
        expect(details).toContain("Runbook: Auto-restart");
        expect(details).toContain(`-$${runbookCost()}`);
        expect(total()).toBe(before + runbookCost());
    });
});

// ============================================ C5: a page the runbook held

describe("a leak the runbook held says so on its card (C5)", () => {
    const HELD = "Runbook held: no spare capacity. Your call.";
    const control = () => getRunbookControl();

    // A crashed lone node, a lone node and a fleet at the ASG's cap, each
    // with a leak page heard (survivalRun's Monitoring), then the runbook
    // bought: on its next frame it meets all three alerts with no spare.
    function threeHeld() {
        build("alb", -12);
        const crashed = build("compute", 0, -12);
        const pCrashed = openLeakPage(crashed);
        advance(LEAK.warningSec + LEAK.rampSec + 1);
        expect(pCrashed.phase).toBe("crashed");
        const lone = build("compute", 0, 0);
        const capped = build("compute", 0, 12);
        fleetOf(capped, CONFIG.autoscaling.maxInstances);
        const pLone = openLeakPage(lone);
        const pCapped = openLeakPage(capped);
        syncOnCallUI();
        control().btn.click();
        expect(STATE.pager.runbook).toBe(true);
        advance(DT);
        return { lone, capped, crashed, pLone, pCapped, pCrashed };
    }

    it("a lone node, a fleet at the cap and a crashed node: the line over the buttons, and the runbook never acts on them", () => {
        const { pLone, pCapped, pCrashed } = threeHeld();
        syncOnCallUI(0);
        for (const page of [pLone, pCapped, pCrashed]) {
            const card = cardOf(page);
            expect(page.runbookHeld, `page ${page.id}`).toBe(true);
            expect(page.phase).not.toBe("restarting");
            expect(card.held.hidden).toBe(false);
            expect(card.held.textContent).toBe(HELD);
            // Under what is wrong, over what the player can do about it.
            expect(card.held.previousElementSibling).toBe(card.body);
            expect(card.held.nextElementSibling.classList.contains("oc-actions")).toBe(true);
            expect(card.restart.disabled).toBe(false);
        }
        // It stays the player's: the lone node's leak runs on to its crash
        // and the next warning, the runbook still away.
        advance(LEAK.warningSec + LEAK.rampSec + LEAK.oomSec + 1);
        expect(pLone.crashes).toBe(1);
        for (const page of [pLone, pCapped, pCrashed]) {
            expect(page.byRunbook).toBe(false);
            expect(page.runbookHeld).toBe(true);
        }
        syncOnCallUI(0);
        expect(cardOf(pLone).held.textContent).toBe(HELD);
    });

    it("the line goes once the player's restart starts, and the fix is the player's", () => {
        const { lone, pLone, pCapped } = threeHeld();
        syncOnCallUI(0);
        const capped = cardOf(pCapped);
        capped.restart.click();
        expect(pCapped.phase).toBe("restarting");
        expect(pCapped.surge).toBe(false); // at the cap: no headroom
        expect(capped.held.hidden).toBe(true);
        expect(capped.held.textContent).toBe("");
        cardOf(pLone).replace.click();
        expect(lone.page).toBeNull();
        expect(pLone.closed).toBe("replace");
        syncOnCallUI(0);
        expect(cardOf(pLone).body.textContent).toMatch(/^Fixed in \d+s\.$/);
        expect(cardOf(pLone).held.hidden).toBe(true);
        advance(CONFIG.autoscaling.maxInstances * LEAK.restartSec + 0.5);
        expect(pCapped.closed).toBe("restart");
        expect(STATE.pager.stats.runbookFixes).toBe(0);
    });

    it("on a phone the line is in the chip's detail, and a tap opens it", () => {
        viewport(375, 812);
        const { pLone } = threeHeld();
        syncOnCallUI(0);
        const card = cardOf(pLone);
        expect(card.root.classList.contains("oc-chip")).toBe(true);
        expect(card.held.closest(".oc-detail")).not.toBeNull();
        card.head.click();
        expect(card.root.classList.contains("oc-open")).toBe(true);
        expect(card.held.hidden).toBe(false);
        expect(card.held.textContent).toBe(HELD);
    });

    it("the CSS: the held line has its own style and leaves [hidden] to hide it", () => {
        const rule = css.match(/\.oc-held\s*\{([^}]*)\}/);
        expect(rule).not.toBeNull();
        expect(rule[1]).toMatch(/color:/);
        expect(rule[1]).not.toMatch(/display:/);
    });

    it("re-renders on a locale switch; the line is in every locale, with no emoji", () => {
        const { pCapped } = threeHeld();
        syncOnCallUI(0);
        quietly(() => i18n.setLocale("ru"));
        expect(cardOf(pCapped).held.textContent).toBe(i18n.translations.ru.oncall_runbook_held);
        for (const code of Object.keys(i18n.translations)) {
            for (const key of ["oncall_runbook_held", "oncall_runbook_hint"]) {
                const v = i18n.translations[code][key];
                expect(typeof v === "string" && v.trim().length > 0, `${code}.${key}`).toBe(true);
                expect(/\p{Extended_Pictographic}/u.test(v), `${code}.${key}`).toBe(false);
                expect(v, `${code}.${key}: no placeholder left from the 50% hint`).not.toMatch(/\{pct\}/);
            }
        }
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
        expect(KEYS.length).toBeGreaterThanOrEqual(30); // B6's 14, B8's 6, B9's 2, B11's 7, C5's 1
        for (const key of ["oncall_late_title", "oncall_late_body", ...RUNBOOK_KEYS]) expect(KEYS).toContain(key);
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

// ============================================ C2: the surge reads "+1"

describe("the surge instance reads +1 beside the fleet (C2)", () => {
    const container = () => document.getElementById("canvas-container");
    const tooltip = () => document.getElementById("tooltip");

    // What the player reads of a Compute's fleet: the AUTO label under it
    // and the tooltip's AUTO line on a hover, and the metrics panel's badge
    // (survivalRun's Monitoring unlocks the panel).
    function readings(compute) {
        raycastHits.services = [{ object: compute.mesh }];
        try {
            container().dispatchEvent(
                new MouseEvent("mousemove", { bubbles: true, clientX: 400, clientY: 300 })
            );
        } finally {
            resetRaycastHits();
        }
        renderMetricsPanel();
        const row = document.querySelector(`[data-metrics-row="${compute.id}"]`);
        const badge = [...row.querySelectorAll("span")].find((el) => el.textContent.startsWith("×"));
        return {
            label: document.getElementById("asg-label").textContent,
            tooltip: tooltip().querySelector(".text-teal-300")?.textContent,
            badge: badge?.textContent,
            warming: document.getElementById("asg-warming").textContent,
        };
    }

    it("a surge roll on a fleet of 2 reads AUTO 2/5 +1 and ×2+1, and the plain count again after it", () => {
        const compute = build("compute", 0);
        fleetOf(compute, 2);
        // No page: the readings every fleet outside an On Call run has.
        expect(readings(compute)).toEqual({ label: "AUTO 2/5", tooltip: "2/5", badge: "×2", warming: "" });

        const page = openLeakPage(compute);
        expect(restartNode(compute)).toBe(true);
        expect(page.surge).toBe(true);
        // Booting: the "+1" from the press, and it is the one warming.
        expect(readings(compute)).toEqual({
            label: "AUTO 2/5 +1",
            tooltip: "2/5 +1",
            badge: "×2+1",
            warming: i18n.t("asg_warming", { n: 1 }),
        });
        advance(CONFIG.autoscaling.warmupSec + 1); // ready, rolling
        expect(page.surgeLeft).toBe(0);
        expect(readings(compute)).toEqual({ label: "AUTO 2/5 +1", tooltip: "2/5 +1", badge: "×2+1", warming: "" });
        advance(2 * LEAK.restartSec);
        expect(compute.page).toBeNull();
        expect(readings(compute)).toEqual({ label: "AUTO 2/5", tooltip: "2/5", badge: "×2", warming: "" });
    });

    it("at the cap with its surge up it reads AUTO 5/5 +1 and ×5+1, never 6/5", () => {
        const max = CONFIG.autoscaling.maxInstances;
        const compute = build("compute", 0);
        fleetOf(compute, max - 1);
        openLeakPage(compute);
        expect(restartNode(compute)).toBe(true);
        advance(CONFIG.autoscaling.warmupSec + 1);
        // The scaler's own last instance lands under its cap beside the
        // surge (B7: the fleet holds max + 1 for these seconds).
        compute.instances = max;
        refreshSatellites(compute);
        expect(instanceCount(compute)).toBe(max + 1);
        expect(readings(compute)).toEqual({
            label: `AUTO ${max}/${max} +1`,
            tooltip: `${max}/${max} +1`,
            badge: `×${max}+1`,
            warming: "",
        });
    });

    it("Classic: a fleet with no page reads the plain count, in survival without the switch and in sandbox", () => {
        survivalRun({ preview: false });
        expect(STATE.pager.enabled).toBe(false);
        let compute = build("compute", 0);
        fleetOf(compute, 3);
        compute.warming.push({ remaining: 2 });
        expect(readings(compute)).toEqual({
            label: "AUTO 4/5",
            tooltip: "4/5",
            badge: "×4",
            warming: i18n.t("asg_warming", { n: 1 }),
        });
        resetGame("sandbox");
        build("monitor", MONITOR_AT.x, MONITOR_AT.z);
        compute = build("compute", 0);
        fleetOf(compute, 2);
        expect(readings(compute)).toEqual({ label: "AUTO 2/5", tooltip: "2/5", badge: "×2", warming: "" });
    });
});
