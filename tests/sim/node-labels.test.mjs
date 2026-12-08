// Node labels (part of #344): the name plate under every node.
//
// What is under test, in order:
//   1. TEXT. One plate per service plus the Internet, built from the *_short
//      keys, with the tier on the types that have tiers; repainted on an
//      upgrade and, at once, on a locale switch.
//   2. RESOURCES. Demolish, clearAllServices, resetGame and switching the
//      labels off dispose every canvas texture and sprite material; a node
//      dropped by any other path loses its plate on the next frame; frames do
//      not grow the group.
//   3. NO OVERLAP. The zoom fade, and the declutter that keeps two plates
//      from covering each other on a 375 px wide phone.
//   4. CONTROLS. The L key (not while typing, not with Ctrl/Cmd), the toolbar
//      button beside Help, and the persisted preference.
// Picking (a plate is never a click target) is in picking.test.mjs, beside
// the harness that models three r128's raycaster.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { STATE } from "../../src/state.js";
import { CONFIG } from "../../src/config.js";
import { i18n } from "../../src/i18n.js";
import { EN_TRANSLATIONS } from "../../src/locales/en.js";
import { applyCameraFrustum, camera, labelGroup, resetGame } from "../../game.js";
import { clearAllServices, createService, deleteObject } from "../../src/sim/topology.js";
import {
    NODE_LABEL_KEYS,
    areNodeLabelsEnabled,
    declutter,
    getNodeLabels,
    loadNodeLabelPref,
    nodeLabelText,
    setNodeLabelsEnabled,
    syncNodeLabels,
    zoomFade,
} from "../../src/ui/node-labels.js";

const T = globalThis.THREE;
const STORAGE_KEY = "serverSurvivalNodeLabels";

function build(type, x, z = 0) {
    const before = STATE.services.length;
    createService(type, new T.Vector3(x, 0, z));
    expect(STATE.services.length, `${type} was placed`).toBe(before + 1);
    return STATE.services[STATE.services.length - 1];
}

const labelOf = (node) => getNodeLabels().find((r) => r.id === node.id);
const textOf = (node) => labelOf(node)?.text;

function quietly(fn) {
    // i18n.setLocale logs the whole translation table.
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
        return fn();
    } finally {
        spy.mockRestore();
    }
}

beforeEach(() => {
    setNodeLabelsEnabled(true);
    resetGame("sandbox");
    STATE.money = 1e6;
});

afterEach(() => {
    if (i18n.currentLocale !== "en") quietly(() => i18n.setLocale("en"));
    camera.zoom = 1;
    setNodeLabelsEnabled(true);
});

describe("text: what each plate reads", () => {
    it("every service type in CONFIG has a short name in en", () => {
        const missing = Object.keys(CONFIG.services).filter((type) => {
            const key = NODE_LABEL_KEYS[type];
            return !key || typeof EN_TRANSLATIONS[key] !== "string" || !EN_TRANSLATIONS[key].trim();
        });
        expect(missing).toEqual([]);
        // s3 is "Storage" on the toolbar, so its plate uses that key.
        expect(NODE_LABEL_KEYS.s3).toBe("storage_short");
    });

    it("one plate per service plus the Internet, with the tier only where tiers exist", () => {
        const board = {
            waf: build("waf", 0),
            alb: build("alb", 12),
            compute: build("compute", 24),
            cache: build("cache", 36),
            db: build("db", 48),
            s3: build("s3", 60),
            sqs: build("sqs", 72),
            search: build("search", 84),
            monitor: build("monitor", 96),
        };
        syncNodeLabels();

        expect(getNodeLabels()).toHaveLength(STATE.services.length + 1);
        expect(labelGroup.children).toHaveLength(STATE.services.length + 1);
        expect(textOf(STATE.internetNode)).toBe("Internet");
        expect(Object.fromEntries(Object.entries(board).map(([k, s]) => [k, textOf(s)]))).toEqual({
            waf: "Firewall",
            alb: "LB",
            compute: "Compute T1",
            cache: "Cache T1",
            db: "SQL DB T1",
            s3: "Storage",
            sqs: "Queue",
            search: "Search T1",
            monitor: "Monitor",
        });
        for (const rec of getNodeLabels()) {
            expect(labelGroup.children).toContain(rec.sprite);
            expect(rec.sprite.visible, `${rec.text} is drawn`).toBe(true);
            expect(rec.material.opacity).toBe(1);
        }
    });

    it("a type shows a tier exactly when CONFIG gives it tiers", () => {
        for (const type of Object.keys(CONFIG.services)) {
            const text = nodeLabelText({ id: "x", type, tier: 1 });
            const tiered = Array.isArray(CONFIG.services[type].tiers);
            expect(/ T1$/.test(text), `${type}: "${text}"`).toBe(tiered);
        }
    });

    it("an upgrade moves the tier on the plate", () => {
        const cache = build("cache", 0);
        syncNodeLabels();
        const rec = labelOf(cache);
        const paintsBefore = rec.paints;

        cache.upgrade();
        expect(cache.tier).toBe(2);
        syncNodeLabels();

        expect(labelOf(cache)).toBe(rec); // repainted in place, not rebuilt
        expect(rec.text).toBe("Cache T2");
        expect(rec.paints).toBe(paintsBefore + 1);
        expect(rec.texture.needsUpdate).toBe(true);

        cache.upgrade();
        syncNodeLabels();
        expect(rec.text).toBe("Cache T3");
    });

    it("a frame with nothing changed does not repaint", () => {
        const db = build("db", 0);
        syncNodeLabels();
        const paints = labelOf(db).paints;
        for (let i = 0; i < 10; i++) syncNodeLabels(0.016);
        expect(labelOf(db).paints).toBe(paints);
    });

    it("a locale switch relabels every plate at once, without waiting for a frame", () => {
        const cache = build("cache", 0);
        const waf = build("waf", 12);
        syncNodeLabels();

        quietly(() => i18n.setLocale("uk"));

        expect(textOf(cache)).toBe("Кеш T1");
        expect(textOf(waf)).toBe("Фаєрвол");
        expect(textOf(STATE.internetNode)).toBe("Інтернет");

        quietly(() => i18n.setLocale("en"));
        expect(textOf(cache)).toBe("Cache T1");
    });
});

describe("resources: no plate outlives its node", () => {
    it("demolish disposes the plate's texture and material", () => {
        const compute = build("compute", 0);
        const db = build("db", 12);
        syncNodeLabels();
        const rec = labelOf(compute);

        deleteObject(compute.id);

        expect(labelOf(compute)).toBeUndefined();
        expect(rec.texture.disposed).toBe(true);
        expect(rec.material.disposed).toBe(true);
        expect(labelGroup.children).not.toContain(rec.sprite);
        // The neighbour keeps its plate.
        expect(labelOf(db).material.disposed).toBe(false);
    });

    it("clearAllServices disposes every plate", () => {
        build("waf", 0);
        build("alb", 12);
        build("compute", 24);
        syncNodeLabels();
        const recs = getNodeLabels();
        expect(recs).toHaveLength(4);

        clearAllServices();

        expect(getNodeLabels()).toEqual([]);
        expect(labelGroup.children).toEqual([]);
        for (const r of recs) {
            expect(r.texture.disposed && r.material.disposed, r.text).toBe(true);
        }
        // The Internet's plate comes back on the next frame, alone.
        syncNodeLabels();
        expect(getNodeLabels().map((r) => r.id)).toEqual(["internet"]);
    });

    it("resetGame disposes every plate", () => {
        build("cache", 0);
        build("db", 12);
        syncNodeLabels();
        const recs = getNodeLabels();

        resetGame("survival");

        expect(getNodeLabels()).toEqual([]);
        expect(labelGroup.children).toEqual([]);
        for (const r of recs) {
            expect(r.texture.disposed && r.material.disposed, r.text).toBe(true);
        }
    });

    it("a node dropped by another path (a save load) loses its plate on the next frame", () => {
        const a = build("compute", 0);
        const b = build("db", 12);
        syncNodeLabels();
        const recA = labelOf(a);

        STATE.services = STATE.services.filter((s) => s !== a);
        syncNodeLabels();

        expect(labelOf(a)).toBeUndefined();
        expect(recA.texture.disposed && recA.material.disposed).toBe(true);
        expect(labelGroup.children).not.toContain(recA.sprite);
        expect(labelOf(b)).toBeDefined();
    });

    it("frames do not grow the group", () => {
        build("compute", 0);
        build("db", 12);
        for (let i = 0; i < 50; i++) syncNodeLabels(0.016);
        expect(getNodeLabels()).toHaveLength(3);
        expect(labelGroup.children).toHaveLength(3);
    });

    it("switching the labels off disposes every plate and draws none until switched back on", () => {
        build("compute", 0);
        syncNodeLabels();
        const recs = getNodeLabels();

        setNodeLabelsEnabled(false);
        syncNodeLabels();

        expect(getNodeLabels()).toEqual([]);
        expect(labelGroup.children).toEqual([]);
        for (const r of recs) expect(r.texture.disposed && r.material.disposed).toBe(true);

        setNodeLabelsEnabled(true);
        syncNodeLabels();
        expect(getNodeLabels()).toHaveLength(2);
    });
});

describe("no overlap", () => {
    it("the zoom fade runs from nothing on a dense board to full size", () => {
        expect(zoomFade(5)).toBe(0);
        expect(zoomFade(9)).toBe(0);
        expect(zoomFade(11.5)).toBeGreaterThan(0);
        expect(zoomFade(11.5)).toBeLessThan(1);
        expect(zoomFade(14)).toBe(1);
        expect(zoomFade(36)).toBe(1);
    });

    it("zoomed far out every plate fades away, and comes back when zoomed in", () => {
        build("compute", 0);
        build("db", 12);
        camera.zoom = 0.1;
        syncNodeLabels();
        for (const r of getNodeLabels()) {
            expect(r.material.opacity, r.text).toBe(0);
            expect(r.sprite.visible, r.text).toBe(false);
        }

        camera.zoom = 1;
        syncNodeLabels();
        for (const r of getNodeLabels()) expect(r.sprite.visible, r.text).toBe(true);
    });

    it("the fade eases over real time instead of popping", () => {
        build("compute", 0);
        syncNodeLabels(0.016);
        const rec = getNodeLabels().find((r) => r.id !== "internet");
        expect(rec.material.opacity).toBeGreaterThan(0);
        expect(rec.material.opacity).toBeLessThan(1);
        for (let i = 0; i < 60; i++) syncNodeLabels(0.016);
        expect(rec.material.opacity).toBe(1);
    });

    it("declutter keeps the first of two overlapping plates and drops the second", () => {
        const rects = [
            { x: 0, y: 0, w: 50, h: 10 },
            { x: 40, y: 0, w: 50, h: 10 }, // overlaps the first
            { x: 100, y: 0, w: 50, h: 10 }, // clear of it
            { x: 152, y: 0, w: 50, h: 10 }, // 2 px from the third: too tight
            { x: 0, y: 20, w: 50, h: 10 }, // the row below
        ];
        expect(declutter(rects)).toEqual([true, false, true, false, true]);
    });

    // A phone held upright (#12 measured the same viewport). The THREE stub
    // cannot project, so the view is a north-up top-down camera computed from
    // the game's own frustum; real geometry is the headless check in the run.
    function phoneView() {
        Object.defineProperty(globalThis.window, "innerWidth", { value: 375, configurable: true });
        Object.defineProperty(globalThis.window, "innerHeight", { value: 812, configurable: true });
        applyCameraFrustum();
        const pxPerUnit = 375 / ((camera.right - camera.left) / camera.zoom);
        return {
            width: 375,
            height: 812,
            pxPerUnit,
            project: (x, _y, z) => ({ x: 187.5 + x * pxPerUnit, y: 406 + z * pxPerUnit }),
        };
    }

    function overlaps(a, b) {
        return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    }

    it("at 375x812 no two visible plates overlap on a packed board", () => {
        const real = { w: window.innerWidth, h: window.innerHeight };
        try {
            const view = phoneView();
            // Ten nodes on adjacent tiles, two rows: far tighter than a plate.
            const types = ["waf", "alb", "compute", "cache", "db", "s3", "sqs", "search", "replica", "cdn"];
            types.forEach((t, i) => build(t, (i % 5) * CONFIG.tileSize, Math.floor(i / 5) * CONFIG.tileSize));
            syncNodeLabels(1, { view });

            const services = getNodeLabels().filter((r) => r.id !== "internet");
            const shown = services.filter((r) => r.target > 0);
            // Not vacuous: some plates show, and the board was tight enough
            // that the declutter had to hide others.
            expect(shown.length).toBeGreaterThanOrEqual(2);
            expect(shown.length).toBeLessThan(services.length);
            for (let i = 0; i < shown.length; i++) {
                for (let j = i + 1; j < shown.length; j++) {
                    expect(overlaps(shown[i].rect, shown[j].rect), `${shown[i].text} / ${shown[j].text}`).toBe(false);
                }
            }
            // Hidden means hidden: a culled plate is not drawn.
            for (const r of services.filter((x) => x.target === 0)) expect(r.sprite.visible).toBe(false);
        } finally {
            Object.defineProperty(globalThis.window, "innerWidth", { value: real.w, configurable: true });
            Object.defineProperty(globalThis.window, "innerHeight", { value: real.h, configurable: true });
            applyCameraFrustum();
        }
    });

    it("a selected node keeps its plate on a packed board", () => {
        const real = { w: window.innerWidth, h: window.innerHeight };
        try {
            const view = phoneView();
            const row = ["waf", "alb", "compute", "cache", "db"].map((t, i) => build(t, i * CONFIG.tileSize));
            const second = row[1];
            syncNodeLabels(1, { view });
            expect(labelOf(second).target, "unselected, it loses to the plate before it").toBe(0);

            STATE.selectedNodeId = second.id;
            syncNodeLabels(1, { view });
            expect(labelOf(second).target).toBe(1);
            expect(labelOf(row[0]).target, "and now its neighbour gives way").toBe(0);
        } finally {
            Object.defineProperty(globalThis.window, "innerWidth", { value: real.w, configurable: true });
            Object.defineProperty(globalThis.window, "innerHeight", { value: real.h, configurable: true });
            applyCameraFrustum();
        }
    });

    // The 375x812 headless check caught this: "Compute T3" hung over the Cache
    // on the tile below and read as the Cache's name.
    it("a plate that would hang over the next node's body gives way to that node", () => {
        const real = { w: window.innerWidth, h: window.innerHeight };
        try {
            const view = phoneView();
            const compute = build("compute", 0, 0);
            const cache = build("cache", 0, CONFIG.tileSize);
            syncNodeLabels(1, { view });
            expect(labelOf(compute).target, "the plate would cover the Cache").toBe(0);
            expect(labelOf(compute).sprite.visible).toBe(false);
            expect(labelOf(cache).target, "the Cache keeps its own name").toBe(1);

            // Selected, the Compute shows its name anyway, and gives way again
            // once deselected.
            STATE.selectedNodeId = compute.id;
            syncNodeLabels(1, { view });
            expect(labelOf(compute).target).toBe(1);
            STATE.selectedNodeId = null;
            syncNodeLabels(1, { view });
            expect(labelOf(compute).target).toBe(0);
        } finally {
            Object.defineProperty(globalThis.window, "innerWidth", { value: real.w, configurable: true });
            Object.defineProperty(globalThis.window, "innerHeight", { value: real.h, configurable: true });
            applyCameraFrustum();
        }
    });

    it("on a roomy board every plate shows", () => {
        ["waf", "alb", "compute", "cache", "db"].forEach((t, i) => build(t, i * 12));
        syncNodeLabels();
        expect(getNodeLabels().every((r) => r.target === 1)).toBe(true);
    });
});

describe("controls", () => {
    const field = () => document.getElementById("rps-input");
    const press = (key, target, init = {}) =>
        target.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true, ...init }));

    it("L toggles the labels, both cases", () => {
        expect(areNodeLabelsEnabled()).toBe(true);
        press("l", document);
        expect(areNodeLabelsEnabled()).toBe(false);
        press("L", document);
        expect(areNodeLabelsEnabled()).toBe(true);
    });

    it("L typed into a field is the field's, and Ctrl/Cmd/Alt+L is the browser's", () => {
        press("l", field());
        expect(areNodeLabelsEnabled()).toBe(true);
        press("l", document, { ctrlKey: true });
        press("l", document, { metaKey: true });
        press("l", document, { altKey: true });
        expect(areNodeLabelsEnabled()).toBe(true);
        // Control: the same key on the board does toggle.
        press("l", document);
        expect(areNodeLabelsEnabled()).toBe(false);
    });

    it("the toolbar button sits beside Help, vector icon, kept in step with the state", () => {
        const help = document.getElementById("tool-help");
        const btn = document.getElementById("tool-labels");
        expect(help.nextElementSibling).toBe(btn);
        expect(btn.getAttribute("data-i18n-title")).toBe("node_labels");
        expect(EN_TRANSLATIONS.node_labels).toContain("(L)");
        expect(btn.getAttribute("onclick")).toBe("toggleNodeLabels()");
        expect(btn.querySelector("svg")).not.toBeNull();
        expect(/\p{Extended_Pictographic}/u.test(btn.textContent)).toBe(false);
        expect(btn.getAttribute("aria-pressed")).toBe("true");

        window.toggleNodeLabels();
        expect(areNodeLabelsEnabled()).toBe(false);
        expect(btn.getAttribute("aria-pressed")).toBe("false");
        expect(btn.classList.contains("bg-red-900")).toBe(true);
        expect(document.getElementById("labels-icon").classList.contains("opacity-40")).toBe(true);

        window.toggleNodeLabels();
        expect(btn.getAttribute("aria-pressed")).toBe("true");
        expect(btn.classList.contains("bg-red-900")).toBe(false);
    });

    it("the choice persists, and a fresh session defaults to ON", () => {
        setNodeLabelsEnabled(false);
        expect(localStorage.getItem(STORAGE_KEY)).toBe("off");
        expect(loadNodeLabelPref()).toBe(false);

        setNodeLabelsEnabled(true);
        expect(localStorage.getItem(STORAGE_KEY)).toBe("on");
        expect(loadNodeLabelPref()).toBe(true);

        localStorage.removeItem(STORAGE_KEY);
        expect(loadNodeLabelPref()).toBe(true);
    });

    it("storage that throws keeps the default and does not break the toggle", () => {
        const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new Error("denied");
        });
        const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("denied");
        });
        try {
            expect(loadNodeLabelPref()).toBe(true);
            expect(() => setNodeLabelsEnabled(false)).not.toThrow();
            expect(areNodeLabelsEnabled()).toBe(false);
        } finally {
            get.mockRestore();
            set.mockRestore();
        }
    });
});
