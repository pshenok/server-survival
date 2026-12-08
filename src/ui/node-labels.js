// Node labels (part of #344). A small name plate hangs under every node on the
// board, "Cache T2", "Firewall", "Internet", so a glance, a screenshot or a
// shared PNG says what each shape is without hovering it. Types that have
// tiers carry their tier, which also tells the player the node can be
// upgraded.
//
// TECHNIQUE: the failure-badge one (ui/failure-badges.js). Each label owns a
// canvas texture and a sprite material in its own scene group (game.js:
// labelGroup), and both are disposed on demolish (topology.js deleteObject),
// on clearAllServices, on resetGame and when the labels are switched off.
// The sprite's raycast is a no-op: three r128's Raycaster ignores .visible,
// and a plate that hangs over the neighbouring tile must never turn a click
// on that tile into a click on this node (the #313 lesson, see
// tests/sim/picking.test.mjs).
//
// ONE RECONCILER instead of a hook on every creation path. Services are built
// by createService, the campaign pre-build, the retry rebuild, the save
// restore and the shared-arch rebuild, and three of those push straight into
// STATE.services. syncNodeLabels() runs once per rendered frame (game.js
// animate, unscaled time so it works while paused) and walks the board: a node
// without a label gets one, a label whose node is gone is disposed, and a
// label whose text changed is repainted, which is how an upgrade (or a save
// restored at tier 3) moves the "T2". A locale switch repaints every label at
// once through the localeChanged event, without waiting for a frame.
//
// SCREEN-SIZED, NOT WORLD-SIZED. The camera is orthographic, so a sprite's
// on-screen size is its world scale times the camera's pixels per world unit.
// The scale is recomputed every frame from that figure, which keeps the text
// near 12 CSS px at any zoom instead of growing huge when zoomed in and
// unreadable when zoomed out.
//
// NO OVERLAP, by two rules:
//   1. Zoom fade. Below about 14 px per tile the board is too dense for any
//      plate to fit beside its neighbour, so all of them fade out (0 at 9 px
//      per tile, 1 at 14). At 375 px wide a tile is about 17 px at zoom 1.
//   2. Declutter. Plates are placed in priority order (selected nodes, then
//      the Internet, then build order), and one whose screen rectangle would
//      overlap a plate already placed, or another node's body, fades out
//      until there is room again. A plate over a neighbour's mesh would hide
//      it and read as its name.
// The fade eases over about a tenth of a second, so a plate that loses its
// room while a node is dragged past it dims instead of popping.

import { CONFIG } from "../config.js";
import { STATE } from "../state.js";
import { i18n } from "../i18n.js";
// Runtime-only cycle (ui/node-labels.js -> game.js -> ui/node-labels.js), the
// established pattern (see ui/failure-badges.js): labelGroup and camera are
// top-level consts in game.js, only dereferenced when a label is drawn.
import { camera, labelGroup } from "../../game.js";

// CONFIG.services type -> the i18n key of its short name. s3 has always been
// "Storage" on the toolbar, hence storage_short. waf, alb and sqs had no
// *_short key (the toolbar uses fw / lb / queue), so they got their own.
const SHORT_KEYS = Object.freeze({
    waf: "waf_short",
    alb: "alb_short",
    compute: "compute_short",
    db: "db_short",
    s3: "storage_short",
    cdn: "cdn_short",
    cache: "cache_short",
    sqs: "sqs_short",
    apigw: "apigw_short",
    nosql: "nosql_short",
    search: "search_short",
    replica: "replica_short",
    serverless: "serverless_short",
    monitor: "monitor_short",
    dlq: "dlq_short",
    pubsub: "pubsub_short",
    auth: "auth_short",
    scheduler: "scheduler_short",
    notify: "notify_short",
    container: "container_short",
    stream: "stream_short",
    dns: "dns_short",
    warehouse: "warehouse_short",
    gpu: "gpu_short",
    infgw: "infgw_short",
    power: "power_short",
});

// Canvas pixels per CSS pixel: the plate is drawn at twice its on-screen size
// so it stays crisp on a 2x screen.
const CANVAS_SCALE = 2;
const FONT_PX = 24; // canvas px, so 12 CSS px on screen at full size
const FONT = `600 ${FONT_PX}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
const PAD_X = 10;
const PAD_Y = 6;
const RADIUS = 8;
const BG_COLOR = "rgba(9, 12, 20, 0.72)";
const TEXT_COLOR = "#e5e7eb"; // gray-200, the toolbar's label colour

// How far under a node's centre its plate starts, in world units: clear of
// the widest footprint (the SQL DB, radius 2) once the view's tilt is counted.
const DROP_UNITS = 1.8;
// The Internet slab is flat and wide, so its plate sits on top of it instead.
const INTERNET_TOP_Y = 0.5;
// Breathing room between two plates, in CSS px, when decluttering.
const GAP_PX = 3;
// A node's body for the declutter, in world units: the disc it stands on and
// how high it rises. Most meshes fit inside it (the SQL DB's radius-2 hexagon
// pokes out a little), which is the part a plate must not hide.
const BODY_RADIUS = 1.6;
const BODY_TOP_Y = 2.5;
// A plate may graze a neighbour's body (on a desktop a plate under one node
// often touches the top of the next), but one that covers more than this
// share of it hides the neighbour, as a phone at default zoom showed.
const BODY_COVER_MAX = 0.3;
// Zoom fade, in CSS px per tile (CONFIG.tileSize world units).
const FADE_FROM_TILE_PX = 9;
const FADE_TO_TILE_PX = 14;
// Text shrinks a little on a dense board before it starts fading: full size
// (12 px) from 30 px per tile, down to 10 px.
const FULL_SIZE_TILE_PX = 30;
const MIN_SIZE = 10 / 12;
// Opacity ease, per second of real time.
const EASE_PER_SEC = 10;

const STORAGE_KEY = "serverSurvivalNodeLabels";

// node id ("internet" or a service id) -> label record.
const labels = new Map();

// Default ON on desktop and phone; persisted like the failure badges.
let enabled = loadNodeLabelPref();

let projectVec = null;

function loadNodeLabelPref() {
    try {
        return localStorage.getItem(STORAGE_KEY) !== "off";
    } catch {
        return true; // private mode / storage disabled: keep the default
    }
}

function isInternet(node) {
    return node === STATE.internetNode || node?.id === "internet";
}

// What a node's plate reads, in the current locale.
function nodeLabelText(node) {
    if (!node) return "";
    if (isInternet(node)) return i18n.t("internet");
    const key = SHORT_KEYS[node.type];
    const name = key ? i18n.t(key) : String(node.type);
    if (!Array.isArray(CONFIG.services[node.type]?.tiers)) return name;
    return i18n.t("node_label_tier", { name, tier: node.tier || 1 });
}

// 0 when a tile is too small on screen for any plate to fit, 1 when it is
// comfortably big enough, linear in between.
function zoomFade(tilePx) {
    const t = (tilePx - FADE_FROM_TILE_PX) / (FADE_TO_TILE_PX - FADE_FROM_TILE_PX);
    return Math.max(0, Math.min(1, t));
}

function sizeScale(tilePx) {
    return Math.max(MIN_SIZE, Math.min(1, tilePx / FULL_SIZE_TILE_PX));
}

function rectsOverlap(a, b, gap = GAP_PX) {
    return (
        a.x < b.x + b.w + gap &&
        b.x < a.x + a.w + gap &&
        a.y < b.y + b.h + gap &&
        b.y < a.y + a.h + gap
    );
}

// Share of rectangle b's area that rectangle a covers, 0..1.
function coverShare(a, b) {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (w <= 0 || h <= 0 || b.w <= 0 || b.h <= 0) return 0;
    return (w * h) / (b.w * b.h);
}

// Greedy declutter over screen rectangles ({x, y, w, h}, CSS px) given in
// priority order: each one is kept unless it overlaps a rectangle already
// kept. Returns one boolean per input.
function declutter(rects, gap = GAP_PX) {
    const kept = [];
    return rects.map((r) => {
        if (kept.some((k) => rectsOverlap(r, k, gap))) return false;
        kept.push(r);
        return true;
    });
}

// ---------------------------------------------------------------- rendering

function roundedRect(ctx, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.lineTo(w - r, 0);
    ctx.arcTo(w, 0, w, r, r);
    ctx.lineTo(w, h - r);
    ctx.arcTo(w, h, w - r, h, r);
    ctx.lineTo(r, h);
    ctx.arcTo(0, h, 0, h - r, r);
    ctx.lineTo(0, r);
    ctx.arcTo(0, 0, r, 0, r);
    ctx.closePath();
}

// Draw the record's text into its own canvas and remember its CSS size.
// happy-dom canvases have no 2D context, so the draw is skipped there and the
// width approximated; the label still exists, sizes and disposes the same way,
// which is what the headless tests exercise.
function paint(rec) {
    const canvas = rec.canvas;
    const ctx = typeof canvas.getContext === "function" ? canvas.getContext("2d") : null;

    let textW;
    if (ctx) {
        ctx.font = FONT;
        textW = ctx.measureText(rec.text).width;
    } else {
        textW = rec.text.length * FONT_PX * 0.6;
    }

    canvas.width = Math.ceil(textW + PAD_X * 2);
    canvas.height = FONT_PX + PAD_Y * 2;

    if (ctx) {
        // Resizing the canvas resets the context state, so set it all again.
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        roundedRect(ctx, canvas.width, canvas.height, RADIUS);
        ctx.fillStyle = BG_COLOR;
        ctx.fill();
        ctx.font = FONT;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = TEXT_COLOR;
        ctx.fillText(rec.text, canvas.width / 2, canvas.height / 2 + 1);
    }

    rec.texture.needsUpdate = true;
    rec.cssW = canvas.width / CANVAS_SCALE;
    rec.cssH = canvas.height / CANVAS_SCALE;
    rec.paints = (rec.paints || 0) + 1;
}

function createLabel(node) {
    const canvas = document.createElement("canvas");
    const texture = new THREE.CanvasTexture(canvas);
    // A text texture is never minified far: skip mipmaps, which also spares
    // WebGL1 the resize of a non-power-of-two canvas.
    if (THREE.LinearFilter !== undefined) {
        texture.minFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
    }
    const material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        opacity: 0,
    });
    const sprite = new THREE.Sprite(material);
    // Never a click target. See the header and tests/sim/picking.test.mjs.
    sprite.raycast = () => {};
    sprite.visible = false;
    labelGroup.add(sprite);

    const rec = {
        id: node.id,
        node,
        text: nodeLabelText(node),
        canvas,
        texture,
        material,
        sprite,
        alpha: 0,
        target: 0,
        cssW: 0,
        cssH: 0,
        rect: null,
        paints: 0,
    };
    paint(rec);
    labels.set(node.id, rec);
    return rec;
}

function disposeLabel(rec) {
    labelGroup.remove(rec.sprite);
    // A Sprite carries no geometry of its own (THREE shares one), so the
    // texture and the material are the whole disposal surface.
    rec.texture.dispose();
    rec.material.dispose();
}

// The orthographic camera's pixels per world unit, and a projector from world
// to CSS px. The renderer is sized to the window (game.js), so the window's
// inner size is the canvas size.
function measureView() {
    const width = window.innerWidth || 1;
    const height = window.innerHeight || 1;
    const frustumW = (camera.right - camera.left) / (camera.zoom || 1);
    const pxPerUnit = width / frustumW;
    // project() reads matrixWorldInverse, which the renderer only refreshes
    // inside render(); refresh it here so the plates do not trail a pan by a
    // frame.
    if (typeof camera.updateMatrixWorld === "function") camera.updateMatrixWorld();
    if (!projectVec) projectVec = new THREE.Vector3();
    const v = projectVec;
    return {
        width,
        height,
        pxPerUnit,
        project(x, y, z) {
            v.set(x, y, z).project(camera);
            return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height };
        },
    };
}

// Screen box of a node's body (BODY_RADIUS, BODY_TOP_Y): the bounding box of
// its base disc's four extreme points and its top.
function bodyRect(view, node) {
    const { x, z } = node.position;
    const pts = [
        view.project(x - BODY_RADIUS, 0, z),
        view.project(x + BODY_RADIUS, 0, z),
        view.project(x, 0, z - BODY_RADIUS),
        view.project(x, 0, z + BODY_RADIUS),
        view.project(x, BODY_TOP_Y, z),
    ];
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { x: left, y: top, w: Math.max(...xs) - left, h: Math.max(...ys) - top };
}

// Selected nodes first (the one the player is looking at keeps its name),
// then the Internet, then build order. Stable, so plates do not trade places
// from one frame to the next.
function isSelected(node) {
    return STATE.selection?.has(node.id) || STATE.selectedNodeId === node.id;
}

function priorityOrder(nodes) {
    return [...nodes.filter(isSelected), ...nodes.filter((n) => !isSelected(n))];
}

// ------------------------------------------------------------------- public

// Once per rendered frame. dt is REAL seconds (the camera moves while the
// game is paused, and so must the plates); it only drives the opacity ease,
// so the default of 1 s snaps every plate to its target, which is what a test
// wants. opts.view replaces measureView() for a test that needs a projection
// the THREE stub cannot do.
function syncNodeLabels(dt = 1, opts = {}) {
    if (!enabled) return;

    const nodes = [STATE.internetNode, ...STATE.services].filter((n) => n && n.id);
    const live = new Set(nodes.map((n) => n.id));
    for (const [id, rec] of labels) {
        if (!live.has(id)) {
            disposeLabel(rec);
            labels.delete(id);
        }
    }

    const view = opts.view || measureView();
    const tilePx = CONFIG.tileSize * view.pxPerUnit;
    const fade = zoomFade(tilePx);
    const size = sizeScale(tilePx);
    const ease = Math.min(1, Math.max(0, dt) * EASE_PER_SEC);
    const kept = [];
    // Every other node's body is taken space too: a plate hanging over the
    // next node's mesh would read as that node's name. The Internet slab is
    // left out; its own plate already claims the middle of it.
    const bodies =
        fade > 0
            ? nodes.filter((n) => !isInternet(n)).map((n) => ({ id: n.id, rect: bodyRect(view, n) }))
            : [];

    for (const node of priorityOrder(nodes)) {
        const rec = labels.get(node.id) || createLabel(node);
        // A restored save rebuilds services under their old ids: follow the
        // new object.
        rec.node = node;
        const text = nodeLabelText(node);
        if (text !== rec.text) {
            rec.text = text;
            paint(rec);
        }

        const w = rec.cssW * size;
        const h = rec.cssH * size;
        const internet = isInternet(node);
        const anchorY = internet ? INTERNET_TOP_Y : 0;
        // Distance from the anchor's screen point down to the plate's centre.
        const drop = internet ? 0 : DROP_UNITS * view.pxPerUnit + h / 2;
        const p = view.project(node.position.x, anchorY, node.position.z);
        const rect = { x: p.x - w / 2, y: p.y + drop - h / 2, w, h };

        let target = fade;
        if (fade > 0) {
            // A selected node keeps its name even over a neighbour: the player
            // is looking at it, and it gives way again once deselected.
            const onBody =
                !isSelected(node) &&
                bodies.some((b) => b.id !== node.id && coverShare(rect, b.rect) > BODY_COVER_MAX);
            if (onBody || kept.some((k) => rectsOverlap(rect, k))) target = 0;
            else kept.push(rect);
        }
        rec.rect = rect;
        rec.target = target;
        rec.alpha += (target - rec.alpha) * ease;
        if (Math.abs(target - rec.alpha) < 0.01) rec.alpha = target;

        rec.material.opacity = rec.alpha;
        rec.sprite.visible = rec.alpha > 0;
        rec.sprite.position.set(node.position.x, anchorY, node.position.z);
        rec.sprite.scale.x = w / view.pxPerUnit;
        rec.sprite.scale.y = h / view.pxPerUnit;
        rec.sprite.scale.z = 1;
        // The anchor sits drop px above the plate's centre: in sprite.center
        // terms (0 = bottom edge, 1 = top edge) that is 0.5 + drop / h.
        if (rec.sprite.center) rec.sprite.center.set(0.5, 0.5 + drop / h);
    }
}

// Repaint every plate in the current locale. Wired to localeChanged below.
function relabelNodeLabels() {
    for (const rec of labels.values()) {
        rec.text = nodeLabelText(rec.node);
        paint(rec);
    }
}

function disposeNodeLabel(id) {
    const rec = labels.get(id);
    if (!rec) return;
    disposeLabel(rec);
    labels.delete(id);
}

// Drop every plate and its GPU resources: resetGame, clearAllServices, and
// switching the labels off. The Internet's plate comes back on the next frame.
function clearNodeLabels() {
    for (const rec of labels.values()) disposeLabel(rec);
    labels.clear();
}

function areNodeLabelsEnabled() {
    return enabled;
}

function setNodeLabelsEnabled(value) {
    enabled = !!value;
    try {
        localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
    } catch {
        // storage disabled: the preference just is not remembered
    }
    if (!enabled) clearNodeLabels();
    syncNodeLabelButton();
}

function toggleNodeLabels() {
    setNodeLabelsEnabled(!enabled);
}

// Reflect the preference on the toolbar button: aria-pressed for assistive
// tech, and the same dimmed icon + red tint the sound and badge toggles use.
function syncNodeLabelButton() {
    const btn = document.getElementById("tool-labels");
    if (!btn) return;
    btn.setAttribute("aria-pressed", String(enabled));
    btn.classList.toggle("bg-red-900", !enabled);
    document.getElementById("labels-icon")?.classList.toggle("opacity-40", !enabled);
}

// Test/introspection accessor: the live label records.
function getNodeLabels() {
    return [...labels.values()];
}

// i18n.setLocale dispatches this synchronously; i18n.js stays a leaf module.
window.addEventListener("localeChanged", relabelNodeLabels);

export {
    SHORT_KEYS as NODE_LABEL_KEYS,
    areNodeLabelsEnabled,
    clearNodeLabels,
    declutter,
    disposeNodeLabel,
    getNodeLabels,
    loadNodeLabelPref,
    nodeLabelText,
    relabelNodeLabels,
    setNodeLabelsEnabled,
    syncNodeLabelButton,
    syncNodeLabels,
    toggleNodeLabels,
    zoomFade,
};
