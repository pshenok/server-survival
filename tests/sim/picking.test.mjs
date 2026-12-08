// What a click picks.
//
// The three-stub raycaster returns whatever a test primes it with, so no other
// test can show a click landing on the WRONG object. Here the game's own
// raycaster gets a top-down picker that follows three r128's rules:
//   - intersectObjects(objects, true) walks every descendant and calls
//     object.raycast() after a layers test only. r128 never looks at .visible.
//   - an own .raycast override replaces Mesh.raycast, as in the library.
//   - a RingGeometry is hit on its annulus, a BoxGeometry on its footprint.
// Everything after the pick is the real game path: the mousedown listener,
// getIntersect(), handlePrimaryDown(), createService / upgrade / deleteObject.
//
// Why it exists: #313 added a hidden Link-target ring (radius 3.0 to 3.35) to
// every service. Raycasting ignores .visible, and that annulus lies wholly on
// the neighbouring tile, so a click there picked the service. Checked against
// the real library in the browser before the fix: with the Compute tool armed,
// a click 3.2 units from a Compute raycast to "linkTargetRing visible=false"
// and upgraded the Compute to tier 2 for $100 instead of placing a new one.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { STATE } from "../../src/state.js";
import { resetGame, raycaster, labelGroup } from "../../game.js";
import { createService } from "../../src/sim/topology.js";
import { showLinkTargets } from "../../src/ui/link-feedback.js";
import { getNodeLabels, setNodeLabelsEnabled, syncNodeLabels } from "../../src/ui/node-labels.js";
import { openLeakPage } from "../../src/sim/pager.js";
import { getPageRings, syncOnCallUI } from "../../src/ui/oncall-ui.js";
import { CONFIG } from "../../src/config.js";
import { applyToolbarGating, setToolbarCategory } from "../../src/ui/toolbar.js";

const T = globalThis.THREE;
const saved = {};
const CAMERA_Y = 100;
let pointer = null; // world XZ point under the cursor
let lastHit = null;

function worldPos(obj) {
    let x = 0, y = 0, z = 0;
    for (let o = obj; o; o = o.parent) {
        x += o.position.x;
        y += o.position.y;
        z += o.position.z;
    }
    return { x, y, z };
}

// r128 Mesh.raycast, reduced to a vertical ray at `pointer`.
function meshRaycast(obj, hits) {
    const p = obj.geometry && obj.geometry.parameters;
    if (!p) return;
    const w = worldPos(obj);
    const dx = pointer.x - w.x;
    const dz = pointer.z - w.z;
    if (p.kind === "ring") {
        const r = Math.hypot(dx, dz);
        if (r >= p.innerRadius && r <= p.outerRadius) hits.push({ distance: CAMERA_Y - w.y, object: obj });
    } else if (p.kind === "box") {
        if (Math.abs(dx) <= p.width / 2 && Math.abs(dz) <= p.depth / 2)
            hits.push({ distance: CAMERA_Y - (w.y + p.height / 2), object: obj });
    }
}

// r128 Sprite.raycast, reduced to a vertical ray. A sprite faces the camera,
// so seen from straight above (north-up) its quad lies flat: scale.x along x,
// scale.y along z with screen-down toward +z, shifted off its position by
// .center exactly as the library's alignedPosition does.
function spriteRect(obj) {
    const w = worldPos(obj);
    return {
        x: w.x + (0.5 - obj.center.x) * obj.scale.x,
        z: w.z + (obj.center.y - 0.5) * obj.scale.y,
        hw: obj.scale.x / 2,
        hd: obj.scale.y / 2,
        y: w.y,
    };
}

function spriteRaycast(obj, hits) {
    const r = spriteRect(obj);
    if (Math.abs(pointer.x - r.x) <= r.hw && Math.abs(pointer.z - r.z) <= r.hd)
        hits.push({ distance: CAMERA_Y - r.y, object: obj });
}

// r128 intersectObject(): raycast, then children when recursive. No
// visibility check, exactly like the library.
function intersectObject(obj, hits, recursive) {
    if (Object.prototype.hasOwnProperty.call(obj, "raycast")) obj.raycast(raycaster, hits);
    else if (obj instanceof T.Sprite) spriteRaycast(obj, hits);
    else meshRaycast(obj, hits);
    if (recursive) for (const c of obj.children) intersectObject(c, hits, true);
}

function describeHit(obj) {
    for (const s of STATE.services) {
        if (obj === s.mesh) return `${s.type} body`;
        if (obj === s.linkTargetRing) return `${s.type} linkTargetRing (visible=${obj.visible})`;
        if (obj === s.loadRing) return `${s.type} loadRing`;
        if (s.mesh.children.includes(obj)) return `${s.type} child`;
    }
    return "other";
}

beforeAll(() => {
    saved.Ring = T.RingGeometry;
    saved.Box = T.BoxGeometry;
    saved.intersectObjects = raycaster.intersectObjects;
    saved.intersectObject = raycaster.intersectObject;
    saved.intersectPlane = raycaster.ray.intersectPlane;
    T.RingGeometry = class extends saved.Ring {
        constructor(innerRadius = 0.5, outerRadius = 1) {
            super();
            this.parameters = { kind: "ring", innerRadius, outerRadius };
        }
    };
    T.BoxGeometry = class extends saved.Box {
        constructor(width = 1, height = 1, depth = 1) {
            super();
            this.parameters = { kind: "box", width, height, depth };
        }
    };
    raycaster.intersectObjects = (objects, recursive = false) => {
        const hits = [];
        for (const o of objects) intersectObject(o, hits, recursive);
        hits.sort((a, b) => a.distance - b.distance);
        // Described now, before the click's side effects (a delete) run.
        lastHit = hits[0] ? describeHit(hits[0].object) : null;
        return hits;
    };
    raycaster.intersectObject = (obj, recursive = false) => {
        const hits = [];
        intersectObject(obj, hits, recursive);
        return hits.sort((a, b) => a.distance - b.distance);
    };
    raycaster.ray.intersectPlane = (_plane, target) => target.set(pointer.x, 0, pointer.z);
});

afterAll(() => {
    T.RingGeometry = saved.Ring;
    T.BoxGeometry = saved.Box;
    raycaster.intersectObjects = saved.intersectObjects;
    raycaster.intersectObject = saved.intersectObject;
    raycaster.ray.intersectPlane = saved.intersectPlane;
});

const container = () => document.getElementById("canvas-container");

function clickWorld(x, z) {
    pointer = { x, z };
    lastHit = null;
    container().dispatchEvent(
        new globalThis.MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 10, clientY: 10 })
    );
    return lastHit || "nothing (ground)";
}

beforeEach(() => {
    resetGame("survival");
    applyToolbarGating(null, null);
    STATE.isRunning = true;
    STATE.money = 10000;
});

// The empty tile at (4,0,0) sits beside a Compute at the origin. The click
// lands 0.8 from that tile's centre, toward the Compute: well inside the empty
// tile (half-width 2), 3.2 from the Compute, where only the Link ring reaches.
const CLICK_X = 3.2;

describe("a click on the empty tile beside a service reaches that tile", () => {
    it("the Compute tool places a new Compute there, not an upgrade of the neighbour", () => {
        createService("compute", new T.Vector3(0, 0, 0));
        const original = STATE.services[0];
        setToolbarCategory("compute");
        window.setTool("lambda");
        showLinkTargets();
        const moneyBefore = STATE.money;

        const hit = clickWorld(CLICK_X, 0);

        expect({
            pickedBy: hit,
            services: STATE.services.map((s) => `${s.type}@${s.position.x},${s.position.z}`),
            originalTier: original.tier,
            spent: moneyBefore - STATE.money,
        }).toEqual({
            pickedBy: "nothing (ground)",
            services: ["compute@0,0", "compute@4,0"],
            originalTier: 1,
            spent: CONFIG.services.compute.cost,
        });
    });

    it("the Delete tool demolishes nothing", () => {
        createService("compute", new T.Vector3(0, 0, 0));
        window.setTool("delete");
        showLinkTargets();

        const hit = clickWorld(CLICK_X, 0);

        expect({ pickedBy: hit, services: STATE.services.length }).toEqual({
            pickedBy: "nothing (ground)",
            services: 1,
        });
    });

    it("the Link tool picks no source", () => {
        createService("compute", new T.Vector3(0, 0, 0));
        window.setTool("connect");
        showLinkTargets();

        const hit = clickWorld(CLICK_X, 0);

        expect({ pickedBy: hit, selected: STATE.selectedNodeId }).toEqual({
            pickedBy: "nothing (ground)",
            selected: null,
        });
    });

    it("even while the ring is showing, it is a cue and never a click target", () => {
        const compute = (createService("compute", new T.Vector3(0, 0, 0)), STATE.services[0]);
        createService("db", new T.Vector3(12, 0, 0));
        window.setTool("connect");
        STATE.selectedNodeId = compute.id;
        showLinkTargets();
        expect(STATE.services[1].linkTargetRing.visible, "the DB is offered").toBe(true);

        const hit = clickWorld(12 - CLICK_X, 0);

        expect(hit).toBe("nothing (ground)");
        expect(STATE.connections).toHaveLength(0);
    });
});

// Node labels (#344) hang a plate under every node, over the tile in front of
// it: the same shape of trap as the #313 ring. A plate is a caption only.
describe("a node label is a caption, never a click target", () => {
    function computePlate() {
        setNodeLabelsEnabled(true);
        createService("compute", new T.Vector3(0, 0, 0));
        syncNodeLabels();
        const rec = getNodeLabels().find((r) => r.id === STATE.services[0].id);
        expect(rec, "the Compute has a plate").toBeDefined();
        const r = spriteRect(rec.sprite);
        // A point on the plate, off-centre toward +x so it lies on the empty
        // tile beside the Compute's front and clear of both of its rings.
        const spot = { x: r.x + r.hw * 0.6, z: r.z };
        expect(Math.abs(spot.x - r.x) <= r.hw && Math.abs(spot.z - r.z) <= r.hd, "the spot is on the plate").toBe(true);
        expect(Math.hypot(spot.x, spot.z), "the spot is clear of the Link ring").toBeGreaterThan(3.35);
        return { rec, spot };
    }

    it("a click on the plate reaches the tile under it", () => {
        const { spot } = computePlate();
        setToolbarCategory("compute");
        window.setTool("lambda");

        const hit = clickWorld(spot.x, spot.z);

        expect(hit).toBe("nothing (ground)");
        expect(STATE.services.map((s) => s.type)).toEqual(["compute", "compute"]);
        expect(STATE.services[0].tier).toBe(1);
    });

    it("even raycast directly, a plate reports no hit", () => {
        const { rec, spot } = computePlate();
        pointer = spot;
        expect(raycaster.intersectObjects(labelGroup.children, true)).toEqual([]);

        // Control: the same quad without the no-op IS hit by the model above,
        // so the empty result is the label's own raycast, not a blind picker.
        const bare = new T.Sprite(rec.material);
        bare.position.set(rec.sprite.position.x, rec.sprite.position.y, rec.sprite.position.z);
        bare.scale = { ...rec.sprite.scale };
        bare.center.set(rec.sprite.center.x, rec.sprite.center.y);
        expect(raycaster.intersectObjects([bare], true)).toHaveLength(1);
    });
});

// The On Call ring (v3.2, ui/oncall-ui.js): a paged node wears a red ring
// (radius 2.8 to 3.1) that, like the #313 Link ring, lies on the tiles around
// it. It is a cue only: a click there must reach the tile, not demolish,
// upgrade or select the paged node.
describe("the on-call ring is a cue, never a click target", () => {
    // Past the load ring (2.7), short of the Link ring (3.0): only the
    // on-call ring reaches here, on the empty tile beside the Compute.
    const RING_X = 2.95;

    function pagedCompute() {
        STATE.pager.enabled = true; // the ?oncall=1 preview, for this run
        createService("compute", new T.Vector3(0, 0, 0));
        const compute = STATE.services[0];
        // Monitoring, far off: a leak is heard (and ringed) at its warning
        // only with it on the board (B9).
        createService("monitor", new T.Vector3(-48, 0, -48));
        expect(openLeakPage(compute), "the Compute is paged").not.toBeNull();
        syncOnCallUI();
        const [ring] = getPageRings();
        expect(ring?.mesh.parent, "the ring hangs on the Compute").toBe(compute.mesh);
        const p = ring.mesh.geometry.parameters;
        expect(RING_X >= p.innerRadius && RING_X <= p.outerRadius, "the spot is on the ring").toBe(true);
        return { compute, ring };
    }

    it("a click on the ring with the Delete tool demolishes nothing", () => {
        pagedCompute();
        window.setTool("delete");

        const hit = clickWorld(RING_X, 0);

        expect({ pickedBy: hit, services: STATE.services.map((s) => s.type) }).toEqual({
            pickedBy: "nothing (ground)",
            services: ["compute", "monitor"],
        });
    });

    it("the Compute tool places a new Compute there, not an upgrade of the paged one", () => {
        const { compute } = pagedCompute();
        setToolbarCategory("compute");
        window.setTool("lambda");

        const hit = clickWorld(RING_X, 0);

        expect(hit).toBe("nothing (ground)");
        expect(STATE.services.map((s) => s.type)).toEqual(["compute", "monitor", "compute"]);
        expect(compute.tier).toBe(1);
    });

    it("even raycast directly, the ring reports no hit; the same ring without its no-op does", () => {
        const { compute, ring } = pagedCompute();
        pointer = { x: RING_X, z: 0 };
        expect(raycaster.intersectObjects([ring.mesh], true)).toEqual([]);

        // Control: the picker model is not blind to a ring at that spot.
        const bare = new T.Mesh(ring.mesh.geometry, ring.mesh.material);
        bare.position.y = ring.mesh.position.y;
        compute.mesh.add(bare);
        try {
            expect(raycaster.intersectObjects([bare], true)).toHaveLength(1);
        } finally {
            compute.mesh.remove(bare);
        }
    });
});

describe("control: the picker does pick services", () => {
    it("a click on a service's own body still picks it", () => {
        createService("compute", new T.Vector3(0, 0, 0));
        window.setTool("delete");
        // The top hit may be the body or a part stacked on it; either is the Compute.
        expect(clickWorld(0, 0)).toMatch(/^compute (body|child)$/);
        expect(STATE.services.length).toBe(0);
    });
});
