// The tutorial a level runs has to be affordable on that level's budget (#339).
//
// The tutorial was written for Survival, which starts with $500. When #263
// made campaign level 1 run it too, nobody checked it against level 1's $300.
// With Storage on level 1's palette the walkthrough asked for WAF 40 + ALB 50
// + Compute 60 + S3 25 + DB 150 = $325, so the last purchase it asked for,
// the Database, failed the money check: the player had $125, the step wanted
// $150, and the tutorial sat on an instruction they could not follow. The
// skip rule (#263) only hides steps whose service is FORBIDDEN, never steps
// that are allowed but unaffordable, so nothing caught it.
//
// These tests walk the tutorial the way a first-timer does: every step it
// shows, every purchase it asks for through the real money check, in its own
// order. A step list read from the source would agree with itself; only
// doing each step catches the one that cannot be paid for.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { getTutorialSteps } from "../../src/tutorial.js";
import { createConnection } from "../../src/sim/topology.js";
import { startCampaignLevel } from "../../src/ui/campaign-ui.js";
import { CAMPAIGN_LEVELS } from "../../src/campaign/levels.js";
import { frame, mulberry32, placeAt, REAL_RANDOM, svc } from "../helpers/campaign-play.mjs";
import { STATE, resetWorld } from "../helpers/sim-world.mjs";

const LEVEL_1 = CAMPAIGN_LEVELS.find((l) => l.id === 1);

beforeEach(() => {
    resetWorld();
    try { localStorage.clear(); } catch { /* storage unavailable */ }
    STATE.animationId = 1; // keep resetGame from starting the real rAF loop
    // Fake timers: campaign-ui starts the tutorial 500ms after the level,
    // and every completed step advances 300ms later.
    vi.useFakeTimers({ shouldAdvanceTime: false });
});

afterEach(() => {
    vi.useRealTimers();
    Math.random = REAL_RANDOM;
});

/**
 * Start level 1 and do whatever each tutorial step asks, until it finishes.
 * Returns the ids of the steps the player was shown. placeAt throws, naming
 * the money left, the moment a purchase fails.
 */
function walkLevel1Tutorial() {
    startCampaignLevel(1);
    vi.advanceTimersByTime(500);
    expect(window.tutorial.isActive, "level 1 should start the tutorial").toBe(true);

    const steps = getTutorialSteps();
    const shown = [];
    let x = -20;
    // 50 is well above the step count; it only stops a stalled walk looping.
    for (let guard = 0; window.tutorial.isActive && guard < 50; guard++) {
        const step = steps[window.tutorial.currentStep];
        shown.push(step.id);
        const place = step.action.match(/^place_(\w+)$/);
        const connect = step.action.match(/^connect_(\w+)_(\w+)$/);
        if (place) {
            placeAt(place[1], x, 0);
            x += 10;
        } else if (connect) {
            const from = connect[1] === "internet" ? "internet" : svc(connect[1]).id;
            createConnection(from, svc(connect[2]).id);
        } else if (step.action === "start_game") {
            window.tutorial.onAction("start_game"); // what the Play button sends
        } else {
            window.tutorial.nextStep(); // "next" and "finish" are button clicks
        }
        vi.advanceTimersByTime(300);
    }
    expect(window.tutorial.isActive, `the tutorial stalled on "${shown.at(-1)}"`).toBe(false);
    return shown;
}

describe("level 1's tutorial fits level 1's budget (#339)", () => {
    it("every purchase it asks for can be made, in order", () => {
        const shown = walkLevel1Tutorial();

        // The step that used to fail was the last purchase. It is shown, and
        // it went through: placeAt would have thrown otherwise.
        expect(shown).toContain("place-db");
        expect(shown).toContain("connect-compute-db");
        expect(svc("db")).toBeTruthy();

        // Storage is gone from the walkthrough because it is gone from the
        // level, not because the tutorial changed.
        expect(LEVEL_1.allowedServices).not.toContain("s3");
        expect(shown).not.toContain("place-storage");
        expect(shown).not.toContain("connect-compute-storage");
    });

    it("the tutorial's board costs the whole budget and not a dollar more", () => {
        // $300 of $300 is tight on purpose: it is the briefing's chain and
        // nothing else. The board is built while the level is paused, so no
        // upkeep is charged during the walk and the money lands on exactly 0.
        walkLevel1Tutorial();
        expect(STATE.services.map((s) => s.type).sort())
            .toEqual(["alb", "compute", "db", "waf"]);
        expect(STATE.money).toBe(0);
    });

    // Starting at $0 is safe for two reasons the code already guarantees:
    // Level 1 has no moneyBelow fail condition, and the -$1000 bankruptcy
    // line in game.js only applies in Survival. That leaves the question the
    // maintainer asked: does the run go anywhere before revenue starts? It
    // does. Played from the tutorial's own board, it wins on every seed.
    for (const seed of [1, 2, 3]) {
        it(`starting at $0, the tutorial's board wins level 1 (seed ${seed})`, () => {
            expect(LEVEL_1.failConditions.moneyBelow).toBeUndefined();
            Math.random = mulberry32(seed);
            walkLevel1Tutorial();
            expect(STATE.money).toBe(0);

            for (let t = 0; t < LEVEL_1.failConditions.timeoutSec && !STATE.campaign.ended; t += 0.1) {
                frame(0.1);
            }

            expect(STATE.campaign.ended).toBe(true);
            expect(STATE.campaign.outcome).toBe("win");
            // The money goes up once requests flow. A board that only sank
            // further below $0 would win this level and teach the wrong lesson.
            expect(STATE.money).toBeGreaterThan(0);
        });
    }
});
