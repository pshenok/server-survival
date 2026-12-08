// The on-call stack (v3.2 "On Call", phase B unit 6): what the player sees of
// the pager (src/sim/pager.js). Off for players like the pager itself: it
// draws only while STATE.pager.enabled in a survival run, which today means
// the ?oncall=1 preview switch.
//
// CARDS. Each open page is a DOM card in #oncall-stack, the first thing in
// the right HUD column (sticky, so it stays in view when the column scrolls):
// at most MAX_CARDS of them, newest first, and a "+N more" line for the rest.
// A card says what is wrong in the page's own phase (the warning, the falling
// capacity, the crash, the restart) and carries the two fixes:
//   Restart   free. Its label is the truth about this board: "rolling" when
//             restartRolls() says the restart rolls (an ASG fleet of 2+ ready
//             instances) and restartSurges() says it boots its surge instance
//             first, "rolling, no headroom" when the fleet is at the ASG's
//             cap and rolls without one, "{s}s offline" otherwise.
//   Replace   at replaceCost(), the price on the button; disabled, with the
//             reason under it, while the money is not there.
// Both call the pager's own functions. When a page closes as fixed the card
// stays RESULT_SEC longer with "Fixed in {s}s" and then leaves; a page dropped
// with its node (demolished) takes its card at once. The game never pauses
// for any of this.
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
// RING. A paged node wears a pulsing red ring while its page is open: a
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

import { CONFIG } from "../config.js";
import { STATE } from "../state.js";
import { i18n } from "../i18n.js";
// Runtime-only cycles, the established pattern (see ui/node-labels.js): these
// are only dereferenced when a card is drawn or tapped, long after every
// module has evaluated.
import { NODE_LABEL_KEYS } from "./node-labels.js";
import { isPanning, panCameraToward } from "../input/handlers.js";
import {
    replaceCost,
    replaceNode,
    restartNode,
    restartRolls,
    restartSurges,
} from "../sim/pager.js";

const MAX_CARDS = 3;
// How long a fixed page's card shows its result line, and the fade at its
// end, in real seconds.
const RESULT_SEC = 2.5;
const LEAVE_SEC = 0.35;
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
    done: "M5 13l4 4L19 7",
    restart: "M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15",
    replace: "M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4",
    chevron: "M19 9l-7 7-7-7",
};

// page id -> card record; service id -> ring record.
const cards = new Map();
const rings = new Map();
let moreEl = null;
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
 * What a page's card says, in the current locale: { phase, title, type, body,
 * restart: { label, disabled }, replace: { label, disabled, reason } }.
 * Exported for tests; the card writes exactly these strings.
 */
function pageCardModel(page, service) {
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
    return {
        phase: page.phase,
        title: i18n.t("oncall_leak_title"),
        type,
        body,
        restart: {
            label: restartLabel,
            disabled: restarting,
        },
        replace: {
            label: i18n.t("oncall_replace", { cost }),
            disabled: broke,
            reason: broke ? i18n.t("oncall_replace_no_money", { cost }) : "",
        },
    };
}

// ------------------------------------------------------------------ cards

function createCard(page) {
    const root = el("div", "oc-card");
    root.dataset.pageId = String(page.id);

    const head = el("button", "oc-head");
    head.type = "button";
    const dot = el("span", "oc-dot");
    const title = el("span", "oc-title");
    const type = el("span", "oc-head-type");
    head.append(
        dot,
        icon("leak", "oc-icon oc-icon-page"),
        icon("done", "oc-icon oc-icon-done"),
        title,
        type,
        icon("chevron", "oc-chevron")
    );

    const detail = el("div", "oc-detail");
    const body = el("p", "oc-body");
    const actions = el("div", "oc-actions");
    const restart = el("button", "oc-btn oc-restart");
    restart.type = "button";
    const restartLabel = el("span");
    restart.append(icon("restart", "oc-btn-icon"), restartLabel);
    const replace = el("button", "oc-btn oc-replace");
    replace.type = "button";
    const replaceLabel = el("span");
    replace.append(icon("replace", "oc-btn-icon"), replaceLabel);
    actions.append(restart, replace);
    const reason = el("p", "oc-reason");
    reason.hidden = true;
    detail.append(body, actions, reason);
    root.append(head, detail);

    const rec = {
        page,
        root,
        head,
        title,
        type,
        body,
        restart,
        restartLabel,
        replace,
        replaceLabel,
        reason,
        open: false,
        done: false,
        doneLeft: 0,
    };

    root.addEventListener("click", (e) => {
        if (e.target.closest?.(".oc-btn")) return;
        if (rec.done) return;
        if (e.target.closest?.(".oc-head") && root.classList.contains("oc-chip")) {
            rec.open = !rec.open;
        }
        panToPage(rec.page);
        syncOnCallUI(0);
    });
    restart.addEventListener("click", (e) => {
        e.stopPropagation();
        const service = serviceById(rec.page.serviceId);
        if (service) restartNode(service);
        syncOnCallUI(0);
    });
    replace.addEventListener("click", (e) => {
        e.stopPropagation();
        const service = serviceById(rec.page.serviceId);
        if (service) replaceNode(service);
        syncOnCallUI(0);
    });

    cards.set(page.id, rec);
    return rec;
}

function removeCard(rec) {
    rec.root.remove();
    cards.delete(rec.page.id);
}

function writeOpenCard(rec, service, compact) {
    const m = pageCardModel(rec.page, service);
    setClasses(rec.root, [
        "oc-card",
        `oc-phase-${m.phase}`,
        compact && "oc-chip",
        compact && rec.open && "oc-open",
    ]);
    setText(rec.title, m.title);
    setText(rec.type, m.type);
    setAttr(rec.head, "title", i18n.t("oncall_show_node", { type: m.type }));
    setAttr(rec.head, "aria-expanded", String(!compact || rec.open));
    setText(rec.body, m.body);
    setText(rec.restartLabel, m.restart.label);
    rec.restart.disabled = m.restart.disabled;
    setAttr(rec.restart, "title", m.restart.label);
    setText(rec.replaceLabel, m.replace.label);
    rec.replace.disabled = m.replace.disabled;
    setAttr(rec.replace, "title", m.replace.reason || m.replace.label);
    setText(rec.reason, m.replace.reason);
    rec.reason.hidden = !m.replace.reason;
}

function writeDoneCard(rec, compact) {
    const page = rec.page;
    const service = serviceById(page.serviceId);
    const fixSec = Math.max(1, Math.round((page.closedAt ?? STATE.elapsedGameTime) - page.openedAt));
    setClasses(rec.root, [
        "oc-card",
        "oc-done",
        compact && "oc-chip",
        rec.doneLeft <= LEAVE_SEC && "oc-leaving",
    ]);
    setText(rec.title, i18n.t("oncall_leak_title"));
    setText(rec.type, shortName(service));
    setText(rec.body, i18n.t("oncall_fixed", { s: fixSec }));
    rec.restart.disabled = true;
    rec.replace.disabled = true;
    rec.reason.hidden = true;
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
        if (cards.size || rings.size || moreEl || pan) clearOnCallUI();
        return;
    }
    const stack = document.getElementById("oncall-stack");
    const compact = isCompactViewport();
    const step = Math.max(0, dt);

    const open = STATE.pager.pages.filter((p) => serviceById(p.serviceId));
    const openIds = new Set(open.map((p) => p.id));

    // Pages that left STATE.pager.pages: fixed ones show their result line
    // for a moment; a dropped one (its node demolished) goes at once.
    for (const rec of [...cards.values()]) {
        if (openIds.has(rec.page.id)) continue;
        if (!rec.done) {
            const fixed = rec.page.closed === "restart" || rec.page.closed === "replace";
            if (!fixed) {
                removeCard(rec);
                continue;
            }
            rec.done = true;
            rec.doneLeft = RESULT_SEC;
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

    if (stack) {
        // Put the elements in order, moving only what is out of place.
        const wantOrder = shown.map((r) => r.root);
        if (moreEl) wantOrder.push(moreEl);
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

// i18n.setLocale dispatches this synchronously; i18n.js stays a leaf module.
window.addEventListener("localeChanged", () => syncOnCallUI(0));

export {
    MAX_CARDS as ONCALL_MAX_CARDS,
    RESULT_SEC as ONCALL_RESULT_SEC,
    clearOnCallUI,
    disposePageRing,
    getOnCallCards,
    getPageRings,
    isCompactViewport,
    pageCardModel,
    syncOnCallUI,
};
