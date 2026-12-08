// The on-call stack (v3.2 "On Call", phase B unit 6): what the player sees of
// the pager (src/sim/pager.js). Off for players like the pager itself: it
// draws only while STATE.pager.enabled in a survival run, which today means
// the ?oncall=1 preview switch.
//
// CARDS. Each open page the player has heard of (WHEN A CARD ARRIVES, below)
// is a DOM card in #oncall-stack, the first thing in the right HUD column
// (sticky, so it stays in view when the column scrolls): at most MAX_CARDS
// of them, newest first, and a "+N more" line for the rest.
// A card says what is wrong in the page's own phase and carries its two
// fixes. A MEMORY LEAK card (the warning, the falling capacity, the crash,
// the restart):
//   Restart   free. Its label is the truth about this board: "rolling" when
//             restartRolls() says the restart rolls (an ASG fleet of 2+ ready
//             instances) and restartSurges() says it boots its surge instance
//             first, "rolling, no headroom" when the fleet is at the ASG's
//             cap and rolls without one, "{s}s offline" otherwise.
//   Replace   at replaceCost(), the price on the button; disabled, with the
//             reason under it, while the money is not there.
// A NODE DOWN card (phase B unit 8; phase C unit 3 gave it the warning):
// failing health checks ("PAGE · Compute is failing health checks", "Health
// checks failing: 1 of 3. Pulled from rotation in 20s."), then down once
// pulled ("PAGE · Compute is down"), then the repair under way ("is being
// repaired in place" when Repair now was pressed in the warning and the node
// never left rotation).
//   Repair now     at repairNowCost(), the price on the button; disabled,
//                  with the reason under it, while the money is not there,
//                  and while a repair it would not speed up is running
//                  (canRepairNow: a slow repair with time left it speeds up).
//   Repair slowly  free, its 60 s on the button; in the warning (where it
//                  pulls the node at once) and while the node is down.
// Its title names the node, so its chip does not repeat the name beside it.
// A page repaired in place keeps its warning title on its result line; one
// that was pulled keeps "is down". The card does not say whether the free
// repair is free of failures too: that is the board's answer, read off the
// board.
// THE BLAST RADIUS (phase C unit 8, decision 3 of the phase C plan): the card
// carries the count an alarm shows, never the answer. Under the body, in every
// open phase, "Healthy Compute: 1 of 2" (healthyCount): of the nodes of the
// paged node's type that share an upstream with it (a node, or the Internet,
// wired to both), itself included, how many are in rotation with no page of
// their own, counted the way the headless harness counts a spare sibling
// (tests/helpers/survival-run.mjs hasRedundantSibling: routable, unpaged, the
// same upstream). The paged node counts while it is still in rotation (its
// warning, a repair in place), as a load balancer keeps a target healthy until
// its last failed probe: a lone node reads 1 of 1 in its warning and 0 of 1
// once pulled. Nothing says which button to press. And once, after a pull
// the card saw happen with no healthy sibling left (count 0), the line
// "Next time: a second Compute makes this free." shows for NEXT_TIME_SEC (6
// real seconds, like the result line), also on a folded phone chip, and on
// the result line if the page closes inside them; a card that first meets
// its page already pulled (a loaded save) never shows it. Every card head's
// tooltip (title attribute) is its full title, which the one-line head may
// cut; the rest of the card's tooltip says a tap shows the node. In every
// locale whose warning title the head can cut, the failure word comes right
// after the node's name ("PAGE · Firewall scheitert an Health Checks", not
// "besteht die Health Checks nicht", which a cut left reading "passes the
// health…"; review F01, measured headless at 1440x900 and 375x812).
// Every button calls the pager's own function. When a page closes as fixed
// the card stays RESULT_SEC longer with "Fixed in {s}s" and then leaves; a
// page dropped with its node (demolished) takes its card at once. The game
// never pauses for any of this.
//
// WHEN A CARD ARRIVES (phase B unit 9): Monitoring decides, through the
// pager's pageNotice(). With a Monitoring node on the board every page's
// card arrives when the page opens, a leak's at its warning (B6). Without
// one a leak is silent through its first warning: no card, no ring, no
// "+N more". Its card arrives with the failures, titled "Customers found it
// first", with a line over the body that says how late that was ("Detected
// {s}s late. Monitoring pages you at the warning."); it keeps that title
// while the board has no Monitoring, its result line included. Node down is
// on the card at once either way. The rule is read every frame, so placing
// or removing Monitoring mid-page rewrites the stack on the next one, paused
// too: placed, a silent leak's card arrives and a late card turns into B6's.
//
// THE RUNBOOK (phase B unit 11). Once the first leak page has reached the
// player (the pager's runbookOffered()), the foot of the stack carries one
// small control, "Runbook: Auto-restart · $200", whether or not a page is
// open, so it can be bought between pages too. It is disabled with its
// reason under it without a Load Balancer on the board ("Health checks are
// the load balancer's job.") and without the money; available, the line
// under it says what it does. Bought, it folds to a one-line "· on" note.
// A leak the runbook restarted leaves with "Fixed by the runbook in {s}s".
// It never pans the camera: it is the board's, not one node's.
// Phase C unit 5: the runbook answers a leak at its alert, and only where
// there is a spare (the line under the control says so: "Restarts a leaking
// fleet at the alert, one instance at a time, when there is room for a
// spare."). Where there is none (a lone node, a fleet at the ASG's cap, a
// crashed node) it holds, and that page's card carries one more line over
// its buttons, "Runbook held: no spare capacity. Your call.", until the
// player's own restart starts or the page closes.
//
// CHIPS. On a phone-sized screen (under 768 px wide, or 500 px tall or less,
// the phone HUD's own rule in style.css) the stack moves to the bottom right,
// above the toolbar, and each card collapses to a one-line chip. A tap
// expands it to the full card; another tap folds it again.
//
// PAN. Tapping a card or a chip eases the camera to the paged node through
// panCameraToward (src/input/handlers.js), which only pans: zoom and rotation
// stay where the player left them. A drag-pan by the player cancels it.
//
// RING. A paged node wears a pulsing red ring while its page is open and
// heard of (a silent leak has none, or the ring would give it away): a
// decorative mesh, a child of the node's mesh so it follows a drag, with
// mesh.raycast = () => {} (three r128's Raycaster ignores .visible, and the
// ring lies on the neighbouring tile: see tests/sim/picking.test.mjs). It is
// disposed when the page closes, when the node is demolished (topology.js
// deleteObject calls disposePageRing), and on resetGame (clearOnCallUI).
//
// ONE RECONCILER, the node-labels pattern: syncOnCallUI() runs once per
// rendered frame (game.js animate, real time so it works while paused) and
// brings the DOM and the rings in line with STATE.pager. Elements are built
// once per page and only their text and state are written after that, so a
// button is never replaced between a press and its click. A locale switch
// re-renders at once through the localeChanged event. No element here
// carries data-i18n: applyTranslations() would rewrite it with a stale key.
//
// A LOADED SAVE (phase B unit 12): the pager puts an On Call save's open
// pages back (sim/pager.js restorePager), and the next frame draws their
// cards and rings like any others. The restored pages are new objects under
// their saved ids, so a card the replaced run had under the same id is
// dropped first, and a ring follows its node object (a restored node is a
// new one under its old id).

import { CONFIG } from "../config.js";
import { STATE } from "../state.js";
import { i18n } from "../i18n.js";
// Runtime-only cycles, the established pattern (see ui/node-labels.js): these
// are only dereferenced when a card is drawn or tapped, long after every
// module has evaluated.
import { NODE_LABEL_KEYS } from "./node-labels.js";
import { isPanning, panCameraToward } from "../input/handlers.js";
import { isRoutable } from "../sim/circuit-breaker.js";
import {
    buyRunbook,
    canRepairNow,
    downProbes,
    pageNotice,
    repairNow,
    repairNowCost,
    repairSlowly,
    replaceCost,
    replaceNode,
    restartNode,
    restartRolls,
    restartSurges,
    runbookBlocker,
    runbookCost,
    runbookHeld,
    runbookOffered,
} from "../sim/pager.js";

const MAX_CARDS = 3;
// How long a fixed page's card shows its result line, and the fade at its
// end, in real seconds.
const RESULT_SEC = 2.5;
const LEAVE_SEC = 0.35;
// How long the "Next time" line stays after a pull with no healthy sibling
// (THE BLAST RADIUS in the header), in real seconds.
const NEXT_TIME_SEC = 6;
// The camera ease: the share of the way left covered per second (exponential),
// a snap when this close, and a cap so it can never run on.
const PAN_RATE = 12;
const PAN_SNAP = 0.05;
const PAN_MAX_SEC = 1.5;
// The ring: between the load ring (2.5-2.7) and the Link ring (3.0-3.35),
// red, pulsing in size and opacity on real time.
const RING_INNER = 2.8;
const RING_OUTER = 3.1;
const RING_COLOR = 0xef4444;
const RING_LIFT = 0.14; // over the load ring (0.1) and the Link ring (0.12)
const PULSE_HZ = 1.1;
const PULSE_GROW = 0.14;
// The phone HUD's breakpoints (style.css: max-width 767px, max-height 500px).
const COMPACT_MAX_WIDTH = 767;
const COMPACT_MAX_HEIGHT = 500;

const SVG_NS = "http://www.w3.org/2000/svg";
// Vector icons (24x24 outline paths). No emoji anywhere on a card.
const ICONS = {
    // A memory chip: the leak.
    leak: "M9 3v2m6-2v2M9 19v2m6-2v2M5 9H3m2 6H3m18-6h-2m2 6h-2M7 19h10a2 2 0 002-2V7a2 2 0 00-2-2H7a2 2 0 00-2 2v10a2 2 0 002 2zM9 9h6v6H9V9z",
    // A server rack: the node that is down.
    down: "M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01",
    done: "M5 13l4 4L19 7",
    restart: "M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15",
    replace: "M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4",
    // A bolt (now, paid) and a clock (slowly, free).
    repairNow: "M13 10V3L4 14h7v7l9-11h-7z",
    repairSlow: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
    chevron: "M19 9l-7 7-7-7",
    // An open book: the runbook.
    runbook:
        "M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253",
};

// Each page kind's card: its head icon and its two buttons, in order. A
// button's `key` names its element on the card record (rec[key], its label
// rec[key + "Label"]) and its entry in pageCardModel(); `act` is the pager's
// fix it calls.
const KIND_UI = {
    leak: {
        icon: "leak",
        buttons: [
            { key: "restart", cls: "oc-restart", icon: "restart", act: restartNode },
            { key: "replace", cls: "oc-replace", icon: "replace", act: replaceNode },
        ],
    },
    down: {
        icon: "down",
        buttons: [
            { key: "repairNow", cls: "oc-repair-now", icon: "repairNow", act: repairNow },
            { key: "repairSlow", cls: "oc-repair-slow", icon: "repairSlow", act: repairSlowly },
        ],
    },
};

function kindUi(page) {
    return KIND_UI[page.kind] || KIND_UI.leak;
}

// page id -> card record; service id -> ring record.
const cards = new Map();
const rings = new Map();
let moreEl = null;
let runbookRec = null; // the runbook control, once it is on offer
let pan = null; // { serviceId, t }
let pulseT = 0;

function serviceById(id) {
    return STATE.services.find((s) => s.id === id) || null;
}

function isLive() {
    return !!STATE.pager?.enabled && STATE.gameMode === "survival";
}

/** Phone-sized: the cards collapse to chips. The phone HUD's own rule. */
function isCompactViewport() {
    return (
        (window.innerWidth || 1024) <= COMPACT_MAX_WIDTH ||
        (window.innerHeight || 768) <= COMPACT_MAX_HEIGHT
    );
}

// The node's short name, as its label plate reads it ("Compute", "Cluster").
function shortName(service) {
    const key = NODE_LABEL_KEYS[service?.type];
    return key ? i18n.t(key) : String(service?.type || "");
}

function icon(name, cls) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", cls);
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("d", ICONS[name]);
    svg.appendChild(path);
    return svg;
}

function el(tag, cls) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
}

function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
}

function setAttr(node, name, value) {
    if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

function setClasses(node, list) {
    const cls = list.filter(Boolean).join(" ");
    if (node.className !== cls) node.className = cls;
}

// ------------------------------------------------------------------ copy

/**
 * What a page's card says, in the current locale: { kind, phase, title,
 * type, headType, late, body, held } (and on a Node down card `pulled`,
 * whether its node has left rotation, `count` and `healthy`, the blast
 * radius and its line, and `nextTime`: see downCardModel) and one entry per
 * button of its kind,
 * each { label, disabled, reason } (KIND_UI): restart and replace on a leak
 * card, repairNow and repairSlow on a Node down card. `type` is the node's
 * short name; `headType` is what the chip shows beside the title ("" when
 * the title already names the node); `late` is the line over the body of a
 * page the customers found first (pageNotice), "" otherwise, and such a
 * card's title says so; `held` is the line over the buttons of a leak the
 * Auto-restart runbook held (phase C unit 5: no spare, the player's call)
 * while it waits for the player, "" otherwise. Exported for tests; the card
 * writes exactly these strings.
 */
function pageCardModel(page, service) {
    if (page.kind === "down") return downCardModel(page, service);
    const type = shortName(service);
    const leak = CONFIG.pager.leak;
    let body;
    switch (page.phase) {
        case "warning":
            body = i18n.t("oncall_leak_warning", { type, s: Math.max(1, Math.ceil(page.left)) });
            break;
        case "failing":
            body = i18n.t("oncall_leak_failing", { type, pct: Math.round(page.factor * 100) });
            break;
        case "crashed":
            body = i18n.t("oncall_leak_crashed", { type, s: Math.max(1, Math.ceil(page.left)) });
            break;
        case "restarting":
            // A roll that lost what carried it (the ASG switched off, or the
            // fleet shrank to one with no surge instance) is offline: say so.
            if (page.offline) {
                body = i18n.t("oncall_leak_restarting", { type, s: Math.max(1, Math.ceil(page.left)) });
            } else if (page.rolling && page.surge && page.surgeLeft > 0) {
                body = i18n.t("oncall_leak_surging", {
                    type,
                    s: Math.max(1, Math.ceil(page.surgeLeft)),
                });
            } else {
                body = i18n.t("oncall_leak_rolling", {
                    type,
                    i: Math.min(page.rolled + 1, service.instances || 1),
                    n: service.instances || 1,
                });
            }
            break;
        default:
            body = "";
    }
    const restarting = page.phase === "restarting";
    const rolls = restarting ? page.rolling && !page.offline : restartRolls(service);
    const surges = restarting ? page.surge : restartSurges(service);
    let restartLabel;
    if (!rolls) restartLabel = i18n.t("oncall_restart_offline", { s: leak.restartSec });
    else if (surges) restartLabel = i18n.t("oncall_restart_rolling");
    else restartLabel = i18n.t("oncall_restart_no_headroom");
    const cost = replaceCost(service);
    const broke = STATE.money < cost;
    const notice = pageNotice(page);
    const late = !!notice?.late;
    // Held by the runbook, and still waiting for the player: once the
    // player's own restart runs, the line has said what it had to.
    const held = runbookHeld(page) && !restarting;
    return {
        kind: "leak",
        phase: page.phase,
        title: late ? i18n.t("oncall_late_title") : i18n.t("oncall_leak_title"),
        type,
        headType: type,
        late: late ? i18n.t("oncall_late_body", { s: notice.lateSec }) : "",
        body,
        held: held ? i18n.t("oncall_runbook_held") : "",
        restart: {
            label: restartLabel,
            disabled: restarting,
            reason: "",
        },
        replace: {
            label: i18n.t("oncall_replace", { cost }),
            disabled: broke,
            reason: broke ? i18n.t("oncall_replace_no_money", { cost }) : "",
        },
    };
}

/**
 * The blast radius as the alarm shows it (THE BLAST RADIUS in the header):
 * { healthy, of } for `service`'s type behind its upstream. `of` is every
 * node of that type that shares an upstream (a node, or the Internet, wired
 * to both) with `service`, itself included; `healthy` is those of them that
 * are routable with no page of their own (the harness's spare sibling), plus
 * `service` itself while it is routable, its page or not (in its warning and
 * a repair in place it is still in rotation; pulled, it is not). Reads the
 * board each call and decides nothing. Exported for tests.
 */
function healthyCount(service) {
    const upstreams = [STATE.internetNode, ...STATE.services.filter((s) => s !== service)].filter((u) =>
        u?.connections?.includes(service.id)
    );
    const siblings = STATE.services.filter(
        (s) => s !== service && s.type === service.type && upstreams.some((u) => u.connections.includes(s.id))
    );
    const healthySiblings = siblings.filter((s) => !s.page && isRoutable(s)).length;
    return { healthy: healthySiblings + (isRoutable(service) ? 1 : 0), of: siblings.length + 1 };
}

// A Node down card (see pageCardModel). `pulled` is whether the node has left
// rotation: false in the warning and through a repair in place. `count` is
// healthyCount() and `healthy` its line; `nextTime` is the line the card
// shows for NEXT_TIME_SEC after a pull it saw leave no healthy node (the card
// decides when: see writeOpenCard).
function downCardModel(page, service) {
    const type = shortName(service);
    const down = CONFIG.pager.down;
    const pulled = !!page.offline;
    const count = healthyCount(service);
    const s = Math.max(1, Math.ceil(page.left));
    let body;
    if (page.phase === "warning") {
        const probes = downProbes(page);
        body = i18n.t("oncall_down_warning_body", { n: probes.failed, total: probes.of, s });
    } else if (page.phase === "repairing") {
        body = pulled
            ? i18n.t("oncall_down_repairing", { type, s })
            : i18n.t("oncall_down_in_place", { type, s });
    } else {
        body = i18n.t("oncall_down_body");
    }
    const cost = repairNowCost(service);
    const useful = canRepairNow(service);
    const broke = useful && STATE.money < cost;
    return {
        kind: "down",
        phase: page.phase,
        pulled,
        title: downTitle(type, pulled),
        type,
        headType: "",
        late: "", // heard at once, Monitoring or not: failing checks are loud
        body,
        held: "", // the runbook leaves Node down to the player
        count,
        healthy: i18n.t("oncall_down_healthy", { type, n: count.healthy, m: count.of }),
        nextTime: i18n.t("oncall_down_next_time", { type }),
        repairNow: {
            label: i18n.t("oncall_repair_now", { cost }),
            disabled: !useful || broke,
            reason: broke ? i18n.t("oncall_repair_no_money", { cost }) : "",
        },
        repairSlow: {
            label: i18n.t("oncall_repair_slow", { s: down.repairSlowSec }),
            disabled: page.phase !== "warning" && page.phase !== "down",
            reason: "",
        },
    };
}

// A Node down card's title: failing its health checks while the node is in
// rotation, down once it has been pulled.
function downTitle(type, pulled) {
    return pulled ? i18n.t("oncall_down_title", { type }) : i18n.t("oncall_down_warning_title", { type });
}

/**
 * What the runbook control says, in the current locale, or null while it is
 * not on offer (no On Call run, or no leak has reached the player yet):
 * { owned, label, disabled, note, blocked }. Not bought: `label` is the
 * button's ("Runbook: Auto-restart · $200"), `disabled` with the reason in
 * `note` (`blocked` true) without a Load Balancer or the money, else `note`
 * says what it does. Bought: `label` is the one-line "· on" note, and
 * `note` what it does (the line's tooltip). Exported for tests; the control
 * writes exactly these strings.
 */
function runbookModel() {
    if (!isLive() || !runbookOffered()) return null;
    const cost = runbookCost();
    const hint = i18n.t("oncall_runbook_hint");
    const why = runbookBlocker();
    if (why === "owned") {
        return { owned: true, label: i18n.t("oncall_runbook_on"), disabled: true, note: hint, blocked: false };
    }
    let note = hint;
    if (why === "no-lb") note = i18n.t("oncall_runbook_no_lb");
    else if (why === "no-money") note = i18n.t("oncall_runbook_no_money", { cost });
    return {
        owned: false,
        label: i18n.t("oncall_runbook_buy", { cost }),
        disabled: why !== null,
        note,
        blocked: why !== null,
    };
}

// The title a page's card keeps once it is fixed, from the card's last open
// frame: a leak the customers found first keeps its late title (`late`), and
// a Node down page its warning title when it was repaired in place, never
// pulled (`pulled`).
function pageTitle(page, service, late, pulled) {
    if (page.kind === "down") return downTitle(shortName(service), pulled);
    return late ? i18n.t("oncall_late_title") : i18n.t("oncall_leak_title");
}

// ------------------------------------------------------------------ cards

function createCard(page) {
    const ui = kindUi(page);
    const root = el("div", "oc-card");
    root.dataset.pageId = String(page.id);

    const head = el("button", "oc-head");
    head.type = "button";
    const dot = el("span", "oc-dot");
    const title = el("span", "oc-title");
    const type = el("span", "oc-head-type");
    head.append(
        dot,
        icon(ui.icon, "oc-icon oc-icon-page"),
        icon("done", "oc-icon oc-icon-done"),
        title,
        type,
        icon("chevron", "oc-chevron")
    );

    const detail = el("div", "oc-detail");
    const late = el("p", "oc-late");
    late.hidden = true;
    const body = el("p", "oc-body");
    const held = el("p", "oc-held");
    held.hidden = true;
    // A Node down card's blast radius and its "Next time" line (C8); a leak
    // card has neither, so its DOM is as it was.
    const isDown = page.kind === "down";
    const count = isDown ? el("p", "oc-count") : null;
    const next = isDown ? el("p", "oc-next") : null;
    if (next) next.hidden = true;
    const actions = el("div", "oc-actions");
    const reason = el("p", "oc-reason");
    reason.hidden = true;

    const rec = {
        page,
        root,
        head,
        title,
        type,
        late,
        body,
        held,
        count,
        next,
        reason,
        buttons: [],
        open: false,
        wasLate: false, // the last open frame's late title, for the result line
        wasPulled: false, // a Node down page's node had left rotation, likewise
        sawInRotation: false, // this card drew its node still in rotation
        sawPull: false, // and then saw the pull (once per page)
        nextLeft: 0, // real seconds the "Next time" line has left
        done: false,
        doneLeft: 0,
    };

    // The kind's two buttons: rec.restart / rec.restartLabel and so on.
    for (const spec of ui.buttons) {
        const btn = el("button", `oc-btn ${spec.cls}`);
        btn.type = "button";
        const label = el("span");
        btn.append(icon(spec.icon, "oc-btn-icon"), label);
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const service = serviceById(rec.page.serviceId);
            if (service) spec.act(service);
            syncOnCallUI(0);
        });
        actions.append(btn);
        rec[spec.key] = btn;
        rec[`${spec.key}Label`] = label;
        rec.buttons.push({ key: spec.key, el: btn, label });
    }
    detail.append(...[late, body, count, held, next, actions, reason].filter(Boolean));
    root.append(head, detail);

    root.addEventListener("click", (e) => {
        if (e.target.closest?.(".oc-btn")) return;
        if (rec.done) return;
        if (e.target.closest?.(".oc-head") && root.classList.contains("oc-chip")) {
            rec.open = !rec.open;
        }
        panToPage(rec.page);
        syncOnCallUI(0);
    });

    cards.set(page.id, rec);
    return rec;
}

function removeCard(rec) {
    rec.root.remove();
    cards.delete(rec.page.id);
}

// The "Next time" line's trigger (THE BLAST RADIUS in the header): the first
// frame this card draws its node pulled after it drew it in rotation, with
// no healthy node of its type left behind its upstream. Once per page: a
// node is pulled at most once in a page's life, and a card that first meets
// its page already pulled (a loaded save, the test hook) never starts it.
function notePull(rec, m) {
    if (!m.pulled) {
        rec.sawInRotation = true;
        return;
    }
    if (rec.sawPull || !rec.sawInRotation) return;
    rec.sawPull = true;
    if (m.count.healthy === 0) rec.nextLeft = NEXT_TIME_SEC;
}

function writeOpenCard(rec, service, compact) {
    const m = pageCardModel(rec.page, service);
    if (rec.count) notePull(rec, m);
    const nextOn = rec.nextLeft > 0;
    setClasses(rec.root, [
        "oc-card",
        `oc-kind-${m.kind}`,
        `oc-phase-${m.phase}`,
        m.late && "oc-card-late",
        compact && "oc-chip",
        compact && rec.open && "oc-open",
        nextOn && "oc-next-on",
    ]);
    setText(rec.title, m.title);
    setText(rec.type, m.headType);
    setText(rec.late, m.late);
    rec.late.hidden = !m.late;
    rec.wasLate = !!m.late;
    rec.wasPulled = !!m.pulled;
    // The head's tooltip is its full title, which the one-line head may cut;
    // the rest of the card's says what a tap on it does.
    setAttr(rec.head, "title", m.title);
    setAttr(rec.root, "title", i18n.t("oncall_show_node", { type: m.type }));
    setAttr(rec.head, "aria-expanded", String(!compact || rec.open));
    setText(rec.body, m.body);
    setText(rec.held, m.held);
    rec.held.hidden = !m.held;
    if (rec.count) {
        setText(rec.count, m.healthy);
        rec.count.hidden = false;
        setText(rec.next, nextOn ? m.nextTime : "");
        rec.next.hidden = !nextOn;
    }
    // A disabled button's tooltip is its reason when it has one; the reason
    // line under the buttons shows the first one.
    let reason = "";
    for (const b of rec.buttons) {
        const bm = m[b.key];
        setText(b.label, bm.label);
        b.el.disabled = bm.disabled;
        setAttr(b.el, "title", bm.reason || bm.label);
        if (!reason && bm.reason) reason = bm.reason;
    }
    setText(rec.reason, reason);
    rec.reason.hidden = !reason;
}

function writeDoneCard(rec, compact) {
    const page = rec.page;
    const service = serviceById(page.serviceId);
    const fixSec = Math.max(1, Math.round((page.closedAt ?? STATE.elapsedGameTime) - page.openedAt));
    const nextOn = rec.nextLeft > 0;
    setClasses(rec.root, [
        "oc-card",
        `oc-kind-${page.kind}`,
        "oc-done",
        compact && "oc-chip",
        rec.doneLeft <= LEAVE_SEC && "oc-leaving",
        nextOn && "oc-next-on",
    ]);
    const title = pageTitle(page, service, rec.wasLate, rec.wasPulled);
    setText(rec.title, title);
    setAttr(rec.head, "title", title);
    // A result line does not pan (the root's click handler), so no tap hint.
    if (rec.root.hasAttribute("title")) rec.root.removeAttribute("title");
    setText(rec.type, page.kind === "down" ? "" : shortName(service));
    rec.late.hidden = true;
    rec.held.hidden = true;
    if (rec.count) {
        // The count is the live alarm's; a "Next time" line started before
        // the page closed runs out its seconds here (syncOnCallUI keeps the
        // card that long).
        rec.count.hidden = true;
        setText(rec.next, nextOn ? i18n.t("oncall_down_next_time", { type: shortName(service) }) : "");
        rec.next.hidden = !nextOn;
    }
    const fixedKey = page.closed === "runbook" ? "oncall_fixed_runbook" : "oncall_fixed";
    setText(rec.body, i18n.t(fixedKey, { s: fixSec }));
    for (const b of rec.buttons) b.el.disabled = true;
    rec.reason.hidden = true;
}

// ----------------------------------------------------------------- runbook

function createRunbook() {
    const root = el("div", "oc-runbook");
    const btn = el("button", "oc-btn oc-runbook-buy");
    btn.type = "button";
    const label = el("span");
    btn.append(icon("runbook", "oc-btn-icon"), label);
    btn.addEventListener("click", (e) => {
        e.stopPropagation();
        buyRunbook();
        syncOnCallUI(0);
    });
    const note = el("p", "oc-runbook-note");
    const on = el("p", "oc-runbook-on");
    const onLabel = el("span");
    on.append(icon("runbook", "oc-icon"), onLabel);
    root.append(btn, note, on);
    runbookRec = { root, btn, label, note, on, onLabel };
    return runbookRec;
}

function removeRunbook() {
    runbookRec?.root.remove();
    runbookRec = null;
}

// The control's text and state from runbookModel(). Bought, the button and
// its note fold away (a class, so the CSS hides them: .oc-btn sets its own
// display, which a [hidden] attribute would lose to) and the "· on" line
// shows instead, its tooltip saying what the runbook does.
function writeRunbook(rec, m) {
    setClasses(rec.root, ["oc-runbook", m.owned && "oc-owned"]);
    if (m.owned) {
        setText(rec.onLabel, m.label);
        setAttr(rec.on, "title", m.note);
        rec.btn.disabled = true;
        return;
    }
    setText(rec.label, m.label);
    rec.btn.disabled = m.disabled;
    setAttr(rec.btn, "title", m.note);
    setText(rec.note, m.note);
    setClasses(rec.note, ["oc-runbook-note", m.blocked && "oc-blocked"]);
}

// ------------------------------------------------------------------- rings

function createRing(service) {
    const geometry = new THREE.RingGeometry(RING_INNER, RING_OUTER, 48);
    const material = new THREE.MeshBasicMaterial({
        color: RING_COLOR,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = -service.mesh.position.y + RING_LIFT;
    // Never a click target. See the header and tests/sim/picking.test.mjs.
    mesh.raycast = () => {};
    mesh.userData = { pageRing: true };
    service.mesh.add(mesh);
    const rec = { serviceId: service.id, service, mesh, geometry, material };
    rings.set(service.id, rec);
    return rec;
}

function disposeRing(rec) {
    rec.mesh.parent?.remove(rec.mesh);
    rec.geometry.dispose();
    rec.material.dispose();
    rings.delete(rec.serviceId);
}

function syncRings(openPages, dt) {
    const wanted = new Map();
    for (const page of openPages) {
        const service = serviceById(page.serviceId);
        if (service?.mesh) wanted.set(service.id, service);
    }
    for (const rec of [...rings.values()]) {
        // A restored save rebuilds a node under its old id: a new object.
        if (wanted.get(rec.serviceId) !== rec.service) disposeRing(rec);
    }
    pulseT += Math.max(0, dt);
    const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * PULSE_HZ * pulseT);
    const scale = 1 + PULSE_GROW * wave;
    for (const service of wanted.values()) {
        const rec = rings.get(service.id) || createRing(service);
        rec.mesh.scale.x = scale;
        rec.mesh.scale.y = scale;
        rec.mesh.scale.z = scale;
        rec.material.opacity = 0.45 + 0.5 * wave;
    }
}

// --------------------------------------------------------------------- pan

function panToPage(page) {
    pan = { serviceId: page.serviceId, t: 0 };
}

function stepPan(dt) {
    if (!pan) return;
    const service = serviceById(pan.serviceId);
    if (!service || isPanning) {
        pan = null;
        return;
    }
    const step = Math.max(0, dt);
    if (step === 0) return;
    const { x, z } = service.position;
    const left = panCameraToward(x, z, 1 - Math.exp(-PAN_RATE * step));
    pan.t += step;
    if (left < PAN_SNAP || pan.t >= PAN_MAX_SEC) {
        panCameraToward(x, z, 1);
        pan = null;
    }
}

// ------------------------------------------------------------------ public

/**
 * Once per rendered frame. dt is REAL seconds (the stack works while the game
 * is paused); it drives the result line's countdown, the ring's pulse and the
 * camera ease. The default of 1 s finishes an ease and a pulse step at once,
 * which is what a test wants; 0 re-renders without moving anything.
 */
function syncOnCallUI(dt = 1) {
    if (!isLive()) {
        if (cards.size || rings.size || moreEl || runbookRec || pan) clearOnCallUI();
        return;
    }
    const stack = document.getElementById("oncall-stack");
    const compact = isCompactViewport();
    const step = Math.max(0, dt);

    // The open pages the player has heard of (pageNotice: Monitoring
    // decides). A silent one has no card, no ring and no place in "+N more".
    const open = STATE.pager.pages.filter((p) => serviceById(p.serviceId) && pageNotice(p));
    const openIds = new Set(open.map((p) => p.id));

    // A loaded save brings its pages back as new objects under their old ids
    // (phase B unit 12): a card built for another page with one of those ids
    // (the run the load replaced, open or showing its result) goes at once,
    // so the restored page gets a card of its own, never a stale one.
    const pageById = new Map(STATE.pager.pages.map((p) => [p.id, p]));
    for (const rec of [...cards.values()]) {
        const current = pageById.get(rec.page.id);
        if (current && current !== rec.page) removeCard(rec);
    }

    // Pages that left STATE.pager.pages: fixed ones show their result line
    // for a moment; a dropped one (its node demolished) goes at once, and so
    // does the card of a page still open that went silent (Monitoring
    // removed during a leak's first warning).
    for (const rec of [...cards.values()]) {
        if (openIds.has(rec.page.id)) continue;
        if (!rec.done) {
            // Fixed: "restart", "replace" or "repair"; "dropped" with its
            // node; no `closed` at all while it is still open.
            const fixed = !!rec.page.closed && rec.page.closed !== "dropped";
            if (!fixed) {
                removeCard(rec);
                continue;
            }
            rec.done = true;
            // A "Next time" line still running keeps the card until it ends
            // (its clock ticks this frame too, below).
            rec.doneLeft = Math.max(RESULT_SEC, rec.nextLeft - step);
        } else {
            rec.doneLeft -= step;
            if (rec.doneLeft <= 0) removeCard(rec);
        }
    }

    // Open pages first, newest first, at most MAX_CARDS; a result line only
    // takes a slot an open page does not need.
    const newestFirst = (a, b) => b.id - a.id;
    const shownOpen = [...open].sort(newestFirst).slice(0, MAX_CARDS);
    const done = [...cards.values()]
        .filter((r) => r.done)
        .sort((a, b) => b.page.id - a.page.id);
    const shownDone = done.slice(0, MAX_CARDS - shownOpen.length);
    for (const rec of done.slice(shownDone.length)) removeCard(rec);
    for (const rec of [...cards.values()]) {
        if (!rec.done && !shownOpen.includes(rec.page)) removeCard(rec);
    }

    const shown = [
        ...shownOpen.map((page) => cards.get(page.id) || createCard(page)),
        ...shownDone,
    ].sort((a, b) => b.page.id - a.page.id);
    for (const rec of shown) {
        // The "Next time" line's clock runs before the write that may start it.
        if (rec.nextLeft > 0) rec.nextLeft = Math.max(0, rec.nextLeft - step);
        if (rec.done) writeDoneCard(rec, compact);
        else writeOpenCard(rec, serviceById(rec.page.serviceId), compact);
    }

    const more = open.length - shownOpen.length;
    if (more > 0) {
        if (!moreEl) moreEl = el("div", "oc-more");
        setText(moreEl, i18n.t("oncall_more", { n: more }));
    } else if (moreEl) {
        moreEl.remove();
        moreEl = null;
    }

    // The runbook control, at the foot of the stack once it is on offer.
    const rb = runbookModel();
    if (rb) writeRunbook(runbookRec || createRunbook(), rb);
    else if (runbookRec) removeRunbook();

    if (stack) {
        // Put the elements in order, moving only what is out of place.
        const wantOrder = shown.map((r) => r.root);
        if (moreEl) wantOrder.push(moreEl);
        if (runbookRec) wantOrder.push(runbookRec.root);
        wantOrder.forEach((node, i) => {
            if (stack.children[i] !== node) stack.insertBefore(node, stack.children[i] || null);
        });
        while (stack.children.length > wantOrder.length) stack.lastElementChild.remove();
        stack.classList.toggle("oc-compact", compact);
        setAttr(stack, "aria-label", i18n.t("oncall_stack_label"));
        stack.hidden = wantOrder.length === 0;
    }

    syncRings(open, step);
    stepPan(step);
}

/** Drop every card and ring: resetGame, and the pager turning off. */
function clearOnCallUI() {
    for (const rec of [...cards.values()]) removeCard(rec);
    for (const rec of [...rings.values()]) disposeRing(rec);
    moreEl?.remove();
    moreEl = null;
    removeRunbook();
    pan = null;
    const stack = document.getElementById("oncall-stack");
    if (stack) {
        stack.replaceChildren();
        stack.hidden = true;
    }
}

/** Dispose a node's ring at once: topology.js deleteObject (demolish). */
function disposePageRing(serviceId) {
    const rec = rings.get(serviceId);
    if (rec) disposeRing(rec);
}

// Test/introspection accessors.
function getOnCallCards() {
    return [...cards.values()];
}

function getPageRings() {
    return [...rings.values()];
}

/** The runbook control's record ({ root, btn, label, note, on, onLabel }), or null. */
function getRunbookControl() {
    return runbookRec;
}

// i18n.setLocale dispatches this synchronously; i18n.js stays a leaf module.
window.addEventListener("localeChanged", () => syncOnCallUI(0));

export {
    MAX_CARDS as ONCALL_MAX_CARDS,
    NEXT_TIME_SEC as ONCALL_NEXT_TIME_SEC,
    RESULT_SEC as ONCALL_RESULT_SEC,
    clearOnCallUI,
    disposePageRing,
    getOnCallCards,
    getPageRings,
    getRunbookControl,
    healthyCount,
    isCompactViewport,
    pageCardModel,
    runbookModel,
    syncOnCallUI,
};
