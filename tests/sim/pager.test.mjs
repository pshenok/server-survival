// The On Call pager, phase A unit 5 (v3.2 "On Call"): src/sim/pager.js with
// the memory-leak page only and no UI, plus the IdleBot vs PagerBot
// go/no-go the plan puts before any UI is built. Phase B unit 7 (B7) gave a
// fleet's rolling Restart its surge instance; its tests and the re-run of
// the go/no-go are marked B7 below.
//
// What is pinned here, from the backlog's B5 test list:
//   - pages never fire outside survival: sandbox, and campaign levels 14 and
//     25, which run survival's shifts and events, never page; the same loop
//     in survival does (both directions, like the knee's switch test)
//   - the schedule: first page at 3:00, then one every 60-80 s, drawn from
//     Math.random, only Compute and Container, never two on one node
//   - the warning phase has no effect; capacity falls in the failing phase;
//     the OOM crash after the ramp (offline, OOM failures, an outage on the
//     resilience counter), then the leak starts again; a page never resolves
//     itself and repair or auto-repair does not clear it
//   - Restart on an ASG fleet of 2+ fails nothing and on a lone node does
//   - Replace keeps id, links, tier and ASG, costs the build price, clears
//     the leak, and has no downtime (also mid-crash)
//   - resetGame and loadGameState clear the pager (a Classic load: an On
//     Call save's open pages come back, B12, tests/sim/pager-save.test.mjs)
//   - the leak battery: the cardinal invariant on leaking, crashed and
//     restarting nodes
//   - the GO/NO-GO measurement, IdleBot vs PagerBot on the survival harness
//
// And from B7's (rolling restart with surge):
//   - on a fleet of 2 at the ASG's survival target, a Restart boots one
//     surge instance, rolls, retires it, and fails nothing; ready capacity
//     never drops below its pre-restart value, frame by frame (also when
//     pressed mid-failing)
//   - at the ASG's cap (ready + warming) no surge: phase A's roll, one out
//     at a time, and the fleet never grows
//   - the surge instance is not the scaler's: it never blocks a scale-out
//     and scale-in never retires it; an ASG switched off mid-surge takes it
//     away; Replace mid-roll retires it
//   - the lone-node path unchanged (6 s offline, no surge)
//   - the surge battery: the cardinal invariant with surge instances warming
//     and ready, through Replace, an ASG switched off and a demolish
//   - the go/no-go re-run (the B7 table below the phase A one)
//
// And from B8's (the Node down page, the second kind; Classic untouched):
//   - it unlocks at 5:00 (the leak stays at 3:00); the schedule mixes the
//     two kinds, never two pages on one node; the four excluded types never
//     go down; before 5:00 the mixed schedule is the leak-only one
//   - the node is offline from the page until it is repaired, and nothing
//     else brings it back
//   - Repair now (the health Repair's price, 5 s) and Repair slowly (free,
//     60 s), their timing and money, and their refusals
//   - each page is one outage, and the failover_proven replay: the trophy is
//     reachable under On Call with random events off
//   - routing decides the lesson: a redundant Compute or ALB pair loses
//     nothing on the free repair, the lone node fails traffic
//   - the cardinal invariant extended to down nodes (a battery, and the
//     tick-nodes' own backlogs); never failOrPark, so a DLQ catches nothing
//   - Classic: no page, and SERVICE_OUTAGE as it was
//
// And from B9's (Monitoring decides when you hear about it), the sim half;
// the cards are in tests/sim/oncall-ui.test.mjs:
//   - pageNotice(): without Monitoring a leak is silent through its first
//     warning, then heard late (by the warning's length) in every phase;
//     with Monitoring on time; Node down at once either way; a Monitoring
//     node knocked out or demolished hears nothing
//   - the page runs exactly the same with or without Monitoring (phases,
//     capacity, failures, frame by frame)
// PagerBot reads STATE.pager itself, so it hears every page when it opens,
// as a player with Monitoring would. The on-call board has no Monitoring
// node: a player there sees a leak 45 s later than PagerBot answers it. The
// tables below are unchanged by B9 (it changes no sim code).
// The go/no-go below is the LEAK's measurement, so it runs leak-only
// (leakOnly(): mix.down 0, the same draws as before Node down existed) and
// its tables stand. Node down's own numbers are the B8 table after them.
//
// And from B10's (three events retired in On Call, the unlock schedule, the
// idle test flips), at the bottom of the file:
//   - in On Call the random events are only TRAFFIC_BURST: a roll that lands
//     on COST_SPIKE, CAPACITY_DROP or SERVICE_OUTAGE passes quietly with
//     Classic's draws (so the burst keeps its Classic rate), and a caller
//     naming one is refused; Classic fires all four as before, and campaign
//     levels 14 and 25 keep all four with the preview switch on
//   - the unlock schedule in CONFIG.pager: the leak from 3:00, Node down
//     from 5:00, two pages at once from 10:00 (a slot opens two, on two
//     nodes; three draws), never two on one node
//   - the idle test flips on the on-call board, On Call as the preview ships
//     it (both kinds, TRAFFIC_BURST on): IdleBot loses before 15:00 on every
//     seed; PagerBot's 20:00 target is NOT met and is recorded with its
//     causes (the B10 table below)
//   - quarter_hour and high_score_200k re-proven with PagerBot under On Call
//     in tests/sim/achievements-proofs.test.mjs
//
// And from B11's (the Auto-restart runbook), at the bottom of the file:
//   - CONFIG.pager.runbook: $200, a Load Balancer to buy it, and it shifts
//     the mix 1:1 to 1:2 toward Node down (it acted at 50% until C5)
//   - it cannot be bought without a Load Balancer or without the money, and
//     only once; its price is its own expense line; Classic (the pager off),
//     sandbox and campaign never offer or sell it
//   - the offer: once the first leak reaches the player (Monitoring decides
//     when), never for a Node down page, and it latches for the run
//   - after buying, a leak restarted itself at 50% with no player action
//     (a lone node 6 s offline, a fleet rolling with its surge instance, a
//     crashed node at once) and closed as the runbook's: C5 replaced that
//     (below); a restart the player started stays the player's, and Node
//     down is left alone
//   - the mix shift: the same draw lands on Node down once it is bought, and
//     over 35 minutes Node down's share of the pages goes from 0.52 to 0.66
//   - saved with the run: a loaded On Call run keeps it, Classic loads none
//   - PagerBot's decisions per 10 minutes in the 10 minutes after the
//     purchase, 5 seeds (the B11 table below; target 10-12, not met); C5
//     moved the window to 10:00-20:00 (the C5 table below)
//
// B12 (pages survive save and load) has its own file,
// tests/sim/pager-save.test.mjs.
//
// And from C1's (phase C unit 1: the harness only, no product code; the bots
// and boards live in tests/helpers/survival-run.mjs), at the bottom of the
// file:
//   - makePagerBot({ reactSec }): PagerBot's reaction delay, 5 s by default,
//     which replays PagerBot's runs digit for digit; a longer delay answers
//     that much later
//   - two ways a bot hears a page: 'state' (when it opens: PagerBot and the
//     runbook bots, so every table above) and 'notice' (once pageNotice()
//     says it reached the player: a silent leak at its failures without
//     Monitoring, at its warning with it, Node down at once)
//   - hasRedundantSibling no longer counts a sibling with an open page
//   - ScriptBot's build script: the fixed list, in order, each at the first
//     frame the money covers its price plus $100, wired as
//     redundantOnCallBoard is wired
//   - the phase C baseline, ScriptBot and ScriptIdle (the C1 table below),
//     pinned digit for digit so each later unit of phase C rewrites it
//
// And from C2's (phase C unit 2: no scale-in during a restart; the "+1"
// surge reading is in tests/sim/oncall-ui.test.mjs), at the bottom of the
// file:
//   - a quiet fleet does not scale in while a restart runs (with its surge
//     instance, at the cap without one, a lone node's offline restart), and
//     scales in a whole hold (10 s) after the restart ends; scale-out still
//     runs mid-restart
//   - only a restart holds it: no page (Classic), a leak's warning and
//     failing, Node down down and repairing, and sandbox retire on the plain
//     rule, on the same frame
//   - the go/no-go, the B7 sweep and every pinned table re-run (the C2 table
//     below); the C1 pin rewritten
//
// And from C3's (phase C unit 3: Node down gets a health-check warning; its
// card is in tests/sim/oncall-ui.test.mjs, its save and load in
// tests/sim/pager-save.test.mjs):
//   - a Node down page opens in a new phase, "warning" (down.warningSec, 20 s:
//     three failed probes 10 s apart, downProbes()), in which the node serves
//     as if there were no page (in rotation, full capacity, nothing swept,
//     the same failures frame for frame); it is pulled when the warning runs
//     out, and only then is it offline and the outage counted
//   - Repair now in the warning, at the same price, repairs in place: the
//     pull is cancelled and a single point of failure never leaves rotation
//     (0 failures, no outage); Repair slowly in the warning pulls at once
//     (the outage, what was on the node ends) and its 60 s start then
//   - every type that could go down still does, each with the warning (no
//     exemption); the hook openDownPage(node, { pulled: true }) opens a page
//     already pulled, for the down battery and the invariant tests
//   - the warning battery: the cardinal invariant through warnings, pulls,
//     repairs in place, slow repairs and a node demolished mid-warning
//   - the failover_proven replay, earned at the pull PagerBot's free repair
//     makes
//   - B8 re-run with PagerBot answering at 5, 15 and 25 s, and every table
//     after it (the C3 table below); the B10, B11 and C1 pins rewritten
//
// And from C4's (phase C unit 4: a pulled CDN, STATIC only; the routing is
// src/core/actions.js routeRequestToEntry), at the bottom of the file:
//   - STATIC skips a CDN only while its page has it pulled (down, or under a
//     repair after the pull): never in its warning or a repair in place, and
//     it is back at the CDN once the repair closes; with a second CDN in
//     rotation it stays at the edge, on that one
//   - with the CDN pulled STATIC is served by the WAF path (WAF, ALB,
//     Compute, S3): no failure, nothing lands on the CDN
//   - a pulled lone WAF still fails its traffic (an attack removed, not a
//     breach) and READ, WRITE and MALICIOUS never reach the CDN; with the
//     CDN pulled too, STATIC fails at the WAF and nothing goes to the CDN
//   - Classic routing unchanged: STATIC at the CDN, the WAF way only while a
//     SERVICE_OUTAGE has it, a lone CDN with an open breaker still takes it
//   - B8 and B10 re-run (the C4 table below)
//
// And from C5's (phase C unit 5: the runbook acts at the alert, only where
// there is a spare; its card line is in tests/sim/oncall-ui.test.mjs, a held
// page's save and load in tests/sim/pager-save.test.mjs):
//   - CONFIG.pager.runbook has no trigger level (triggerFactor is deleted)
//   - it meets a leak when the page reaches the player (pageNotice): at the
//     warning with Monitoring (a page that opens in a slot is restarted on
//     the frame it opens), at the first failing frame without; bought after
//     the alert, on the next frame
//   - it restarts only where the restart surges (restartSurges: an ASG fleet
//     of 2+ with room for the surge instance under the cap), with the
//     button's rolling restart; on a lone node, a fleet at the cap and a
//     crashed node it holds (page.runbookHeld): no restart, the page is the
//     player's, on to its crash if nobody answers, and the hold latches for
//     the page even if the fleet later has room
//   - RunbookPagerBot answers what the runbook holds (tests/helpers/
//     survival-run.mjs) and leaves it what it takes
//   - B11 re-run over 10:00-20:00 with RunbookTrustingBot beside IdleBot, on
//     the on-call board and ScriptBot's; the C1 ScriptIdle pin rewritten (the
//     C5 table below)
//
// And from C6's (phase C unit 6: TRAFFIC_BURST at 2x in On Call, decision 1;
// src/core/events.js), at the bottom of the file:
//   - On Call's burst is CONFIG.pager.burstMultiplier (2x) for the same 30 s;
//     Classic Survival, sandbox and campaign levels 14 and 25 keep 3x; the
//     same seed in both modes rolls its burst on the same frame, and it
//     spawns 3x the base rate in Classic and 2x in On Call
//   - On Call's own warning ("TRAFFIC BURST: 2x requests for 30s"), with no
//     emoji in the text, on the toast or on the event bar; Classic's as before
//   - measured first, before anything else changed: the bursts-only row,
//     B10, C1 and B11 at 2x (the C6 table below)
//   - then, because ScriptBot still ended inside a burst on 2 seeds, the
//     heads-up (CONFIG.pager.burstHeadsUpSec): a rolled On Call burst lands
//     30 s later, and a player with a live Monitoring node is told at the
//     roll ("Monitoring: TRAFFIC BURST in 30s (2x requests for 30s)");
//     knocked out or absent, nothing; re-measured (the C6 heads-up table
//     below), and B10's, B11's and C1's pins rewritten to it
//
// And from C7's (phase C unit 7: the 20:00 gate, decision 2; no product
// code), at the bottom of the file:
//   - THE GATE: ScriptBot, from $500 on the on-call board under the shipped
//     rules (both page kinds, the unlock schedule, the 2x burst and its
//     heads-up, the runbook), reaches 20:00 on at least 4 of the 5 seeds, and
//     ScriptIdle, the same script with nobody answering, ends before 15:00 on
//     all 5. It reads C1's runs (c1Arms: one set of runs for the file), and
//     pins the rules it was measured under and the bursts each run met
//   - B11's density on ScriptBot's board, 10:00-20:00, recorded and pinned
//   - beyond the gate's five seeds (SS_SWEEP=1, and an it.todo carrying the
//     numbers): the other three SEEDS and 16 more, and ScriptBot answering
//     at 15 s (the C7 table below)
//
// C8 (phase C unit 8: the blast radius on the Node down card, decision 3)
// changes no sim code and re-runs no table: the card's count ("Healthy
// Compute: 1 of 2"), its "Next time" line and the reworded warning titles
// are pinned in tests/sim/oncall-ui.test.mjs. The count reads the board the
// way hasRedundantSibling (tests/helpers/survival-run.mjs) does, and those
// tests check that the two agree.
//
// ---------------------------------------------------------------------------
// GO/NO-GO, measured 2026-12-08 on the survival-run harness (real resetGame,
// animate()'s frame order, dt 0.1, Math.random pinned per seed), the first 5
// SEEDS of reference-board.mjs, the on-call board below (reference board,
// Compute T3 on an ASG, DB, Cache and Search T3, auto-repair on, $500 in the
// bank), pager on with the shipped CONFIG.pager numbers, untuned.
// "per 10" = PagerBot decisions per 10 minutes after minute 10.
//
// Random events OFF (the gate runs this, to 15:00; SS_SWEEP=1 to 25:00):
//              IdleBot                 PagerBot (cap 25:00)       PagerBot (cap 15:00)
//   seed    end    minRep  pages    end     minRep per 10      end     minRep per 10
//   0x5eed  4:08.4  -0.8  1, 1 OOM   22:03.2  -4.0   9.1      survived  96.2  10.0
//   0x1234  4:08.3  -0.5  1, 1 OOM   survived 91.1   8.7      survived  91.1   8.0
//   0xabcd  4:09.1  -1.8  1, 1 OOM    7:38.5  -1.6   n/a       7:38.5   -1.6   n/a
//   0x0f0f  5:11.5  -0.9  1, 1 OOM   16:25.1  -1.1   7.8      survived  88.7   8.0
//   0x7777  4:09.8  -1.5  1, 1 OOM   23:08.2  -4.7   9.1      survived  84.4  10.0
//   median  4:09.1                   22:03.2         8.9      15:00            9.0
// Control, pager OFF, same board, nobody playing: survives 25:00 on all 5
// seeds, min reputation 90.2-96.2. That is #74 exactly: a competent board
// left alone never loses.
//
// Random events ON, as the game ships them (SS_SWEEP=1, cap 25:00):
//   pager off, idle    10:49.7  9:33.3  7:03.8  7:33.6  7:06.1   median 7:33.6
//   pager on, IdleBot   4:08.1  3:40.2  3:39.7  4:09.6  4:06.8   median 4:06.8
//   pager on, PagerBot  8:33.3  3:40.2  3:39.7  7:05.4 18:41.0   median 7:05.4
//   PagerBot per 10 after 10:00: 9.2 on the one run that got there.
// Here a SERVICE_OUTAGE on the one ALB or Compute ends most runs before
// minute ten whoever plays, and the pager's draws at each slot reshuffle
// which event lands when (0x1234 and 0xabcd die at 3:40 to an outage in the
// warning phase, before either bot has anything to do).
//
// VERDICT: GO. With random events off (unit 9 retires three of the four;
// TRAFFIC_BURST stays, so this is the kinder case) the gap is wide: median
// 4:09 idle against 22:03 answering. Four IdleBot runs end within 8 s of
// their first OOM crash (it lands at 4:05, 3:00 + 45 s + 20 s); the fifth
// survives it and dies in the next failing phase. Decisions per 10 minutes
// after 10:00 move from 0 to 7.8-10.0, at or under the low end of the plan's
// 10-12 target for after the runbook (unit 10). With the events as shipped
// the gap narrows (median 4:07 against 7:05, PagerBot ahead on 3 seeds and
// level on the 2 that an outage ends at 3:40) because the events, not the
// pager, end most runs.
//
// What ends the PagerBot runs (traced on 0xabcd, 0x0f0f and 0x5eed): a
// rolling restart with one instance out, then a traffic shift (Write Flood,
// Full-Text Flood) on top. The survivors' queues fill (QUEUE_FULL), the
// Compute breaker trips and CIRCUIT_OPEN takes reputation from 100 to under
// 10 in two seconds at 37-83 rps. Two causes, both left as found:
//   - a rolling restart has no surge: with the ASG holding util near its
//     0.75 target, a fleet of 2 runs its survivor at about 150% for 6 s
//     (3 instances 112%, 5 instances 94%). "Zero failures" holds only with
//     headroom, which is what the Restart test below runs with.
//   - the restarting instance still counts in totalLoad's denominator, so
//     the ASG never sees the capacity it lost and does not scale out.
// A surge instance (boot the replacement first) or counting the restarting
// instance as not ready would answer both; that is a design call for the
// UI and runbook units, not a constant to tune here.
//
// ---------------------------------------------------------------------------
// B7 RE-RUN, measured 2026-12-08 after the surge (same harness, board, seeds
// and CONFIG.pager numbers as above, nothing tuned; IdleBot is unchanged,
// since it never restarts). A fleet's Restart now boots one surge instance
// (3 s warmup on Compute), rolls the fleet one instance at a time while it
// stands in, and retires it; at the ASG's cap it rolls as in phase A.
//
// Random events OFF (the gate runs the 15:00 cap; SS_SWEEP=1 the 25:00 one):
//              PagerBot (cap 25:00)            PagerBot (cap 15:00)
//   seed    end      minRep per 10  phase A   end      minRep per 10
//   0x5eed  survived  91.9   8.7    22:03.2   survived  97.3   8.0
//   0x1234  15:22.1   -2.9   9.3    survived  survived  96.0  10.0
//   0xabcd  18:40.2   -4.5   8.1     7:38.5   survived  96.7   8.0
//   0x0f0f  24:29.5   -5.2   8.3    16:25.1   survived  96.5   8.0
//   0x7777  survived  96.2   8.7    23:08.2   survived  96.2  10.0
//   median  24:29.5          8.7    22:03.2   15:00            8.0
// IdleBot: 4:08.4 4:08.3 4:09.1 5:11.5 4:09.8, median 4:09.1, as before.
// At the 15:00 cap every PagerBot run now survives (phase A: 4 of 5, 0xabcd
// over at 7:38.5); at 25:00 two survive (phase A: one) and the median end
// moves from 22:03.2 to 24:29.5. Decisions per 10 minutes after 10:00:
// 8.1-9.3 (phase A 7.8-9.1), still under the plan's 10-12.
//
// Random events ON, as the game ships them (SS_SWEEP=1, cap 25:00):
//   pager on, PagerBot 15:32.6  3:40.2  3:39.7 12:02.9  8:33.3  median 8:33.3
//   (phase A median 7:05.4; IdleBot and the pager-off control are unchanged:
//   4:06.8 and 7:33.6.) PagerBot per 10 after 10:00: 9.0 and 9.8 on the two
//   runs that got there. 0x1234 and 0xabcd still end at 3:40 to an outage.
//
// What ends the PagerBot runs now (traced at the 25:00 cap, events off):
//   - 0x1234 15:22 and 0x0f0f 24:29: a page on a fleet AT THE ASG'S CAP
//     (5 ready), so no headroom and phase A's roll. On 0x1234 the scaler,
//     which still counts the restarting instance as serving, retires one
//     mid-roll (5 -> 4 at 15:14; C2 holds scale-in off during a restart)
//     and three instances carry 67 rps: queues
//     fill, the breaker opens, reputation 100 -> 2 in seven seconds. On
//     0x0f0f the fleet is already saturated at 88 rps (smoothedLoad 0.54 at
//     the cap) when the restart takes one of five out.
//   - 0xabcd 18:40: a surge roll on 4 ready + the surge (4 instances' worth,
//     as before the restart) when a traffic shift lifts smoothedLoad from
//     0.28 to 0.52 in five seconds at 75 rps. The scaler boots a fifth at
//     18:37; the breaker opens at 18:39, before it is warm.
// So with headroom the restart no longer ends a run by itself; at the cap
// it is still phase A's restart, and the ceiling of a five-instance fleet
// is the next limit (unit 9's PagerBot-to-20:00 target: 3 of 5 today).
//
// One reading taken here, measured both ways: the surge instance does not
// take a place under the scaler's maxInstances cap (it needs headroom to
// boot, and then the scaler still scales its own instances to the cap,
// so the fleet can hold max + 1 for a few seconds). Counted in the cap
// instead, the same run ended 0x7777 at 17:38.3 and 0xabcd at 18:40.1, both
// a fleet of 4 + surge unable to boot its fifth into a traffic shift
// (25:00 median 18:40.1, 0x0f0f surviving instead).
//
// ---------------------------------------------------------------------------
// B8, BOTH PAGE KINDS, measured 2026-12-08 (same harness, board, seeds and
// numbers; CONFIG.pager.mix 1:1, Node down from 5:00, nothing tuned).
// PagerBot now also answers Node down: Repair slowly when the node has a
// redundant sibling (hasRedundantSibling in the harness), else Repair now.
// The on-call board has no sibling for anything, so every Node down it
// meets is a single point of failure. SS_SWEEP=1 prints this table.
//
// Random events OFF, PagerBot (the 15:00 and 25:00 caps end the same):
//   seed    end     minRep  pages  what ended it
//   0x5eed  6:49.1   0.0     4     Node down on the ALB at 6:42.9
//   0x1234  8:46.4  -2.0     6     Node down on the Compute at 8:44.5
//   0xabcd  8:29.3  -2.5     6     Node down on the ALB at 8:24.7
//   0x0f0f  7:30.0  -0.4     5     Node down on the Compute at 7:27.4
//   0x7777  9:58.1  -0.5     7     Node down on the WAF at 9:55.5
//   median  8:29.3   (leak-only, the B7 table: every run past 15:00)
// IdleBot is unchanged (median 4:09.1): its runs end before 5:00 but one,
// and that one (0x0f0f, 5:11.5) ends before a slot draws a Node down.
// Random events ON as shipped (SERVICE_OUTAGE still fires; unit 9 retires
// it): PagerBot 7:33.4 3:40.2 3:39.7 8:33.2 6:34.3, median 6:34.3.
//
// What it says: Node down on the board's one ALB, Compute or WAF ends the
// run within 7 s whatever the player does. At 25-40 rps, the 5 s of Repair
// now (plus PagerBot's 5 s to answer) fail 130-340 requests, and each costs
// a point of reputation. Down on the Cache, the CDN, the S3 or the Database
// was survived on every seed. That is the page's lesson, a single point of
// failure has to pay, at full strength. On a board with a second ALB and a
// second Compute the same bot rides out an ALB going down on the free
// repair (the failover_proven replay below: reputation never under 97.8).
// Unit 9's "PagerBot survives to 20:00" therefore needs either a board with
// that redundancy or a decision about what a front door going down costs;
// no constant was tuned here.
//
// ---------------------------------------------------------------------------
// B10, ON CALL AS THE PREVIEW SHIPS IT, measured 2026-12-08 (same harness,
// board and seeds; both page kinds 1:1, the unlock schedule with two pages
// at once from 10:00, random events ON so only TRAFFIC_BURST fires; cap
// 20:00; nothing tuned). The gate runs this table; SS_SWEEP=1 adds the
// cause split after it.
//
//   seed    IdleBot   PagerBot  what ended the PagerBot run
//   0x5eed  4:03.5    5:28.3    Node down on the ALB at 5:20.1
//   0x1234  4:06.7    7:33.0    TRAFFIC_BURST from 7:30.0
//   0xabcd  4:08.6    8:53.9    Node down on the WAF at 8:50.6
//   0x0f0f  4:03.8    4:04.9    TRAFFIC_BURST from 4:00.0
//   0x7777  4:06.5    7:55.8    Node down on the ALB at 7:52.2
//   median  4:06.5    7:33.0    reached 20:00: IdleBot 0/5, PagerBot 0/5
//
// The idle half of the flip HOLDS: left alone the on-call board loses before
// 15:00 on every seed, at 4:03-4:09 (the first leak's OOM crash, or a burst
// at 4:00 on its failing Compute). With the pager and the random events off
// the same board survives 25:00 (the go/no-go control above).
// The PagerBot half does NOT: no run reaches 20:00 (target 5 of 5). Two
// causes, each enough by itself on most seeds (SS_SWEEP=1):
//
//   arm (PagerBot unless noted)          0x5eed   0x1234  0xabcd  0x0f0f  0x7777   median  20:00
//   bursts only, no pages, IdleBot       14:41.1  12:02.9  9:34.2 13:02.3 survived 13:02.3  1/5
//   leak only, bursts on                 survived  7:33.0 10:03.4  4:04.9 19:03.1  10:03.4  1/5
//   both kinds, random events off         6:49.1   8:46.4  8:29.3  7:30.0  9:58.1   8:29.3  0/5
//   both kinds, bursts, + ALB + Compute   5:40.7   5:38.4 12:33.0  6:43.4  5:38.1   5:40.7  0/5
//
//   - NODE DOWN ON A SINGLE POINT OF FAILURE. With the bursts off every run
//     ends within 7 s of Node down on the board's one ALB, WAF or Compute,
//     and with them on the three runs no burst ends do the same, within 9 s
//     (the B8 finding, unchanged: Repair now's 5 s plus the 5 s to answer
//     fail more than a full reputation bar at 25-45 rps).
//   - TRAFFIC_BURST ON A BOARD NOBODY GROWS. The burst triples traffic for
//     30 s. This board with no page at all and nobody playing dies inside
//     one on 4 of 5 seeds by 20:00 (each within 12 s of its start), and the
//     leak-only PagerBot on 4 of 5. PagerBot answers pages and never
//     builds, so nothing it does answers a burst.
//   The second ALB and Compute do not rescue it (median 5:40.7): its WAF and
//   Database are still single. Node down on the WAF ends 0xabcd and 0x0f0f;
//   0x1234 ends inside a burst with the Database down, 0x5eed inside a
//   burst, 0x7777 inside a burst with one ALB of the pair down.
//   Every PagerBot run in the gate's table ends with a Node down page open
//   on a node with no redundant sibling, or inside a burst (pinned by the
//   B10 test).
// So "PagerBot survives to 20:00" needs a bot that also grows the board
// (headroom for a 3x burst, a second front door) or a design decision on
// what a burst and a dead front door cost in On Call. No constant was tuned.
//
// ---------------------------------------------------------------------------
// B11, DECISIONS AFTER THE RUNBOOK, measured 2026-12-08 (same harness, board
// and seeds; On Call as the preview ships it, B10's conditions; cap 15:00;
// CONFIG.pager.runbook as shipped, nothing tuned). RunbookPagerBot
// (tests/helpers/survival-run.mjs) is PagerBot until it buys the runbook,
// which it does at 3:01 on every seed (the first leak opens at 3:00, $500 in
// the bank, the board's ALB); then it leaves a leak on a fleet of 2+ to the
// runbook, still Replaces one on a lone node (where the runbook's restart is
// 6 s offline), and answers Node down as PagerBot. "per 10" = its decisions
// in the ten minutes after the purchase (the purchase not counted), per 10
// minutes of that window the run was alive. The plan's target: 10-12.
//
//                As shipped (bursts on)              The schedule's ask (healthy board)
//   seed    end     alive  decisions  per 10       runbook   PagerBot, no runbook
//   0x5eed  5:30.8  150 s      2        8.0           9            11
//   0x1234  6:42.6  222 s      1        2.7           7            11
//   0xabcd  5:20.4  139 s      2        8.6           9            12
//   0x0f0f  4:04.9   64 s      1        9.4           6            11
//   0x7777  4:08.7   68 s      0        0.0           7            12
//   median  5:20.4                      8.0           7            11
//
// AS SHIPPED no run lives through its ten minutes: they end 1-4 minutes
// after the purchase, so each "per 10" rests on 0-2 decisions (6 in 642 s in
// all). The gate pins that, and the median under 10. What ends them:
//   - Node down on a single point of failure (the CDN, WAF or DB: B8's and
//     B10's cause), now two slots in three;
//   - a TRAFFIC_BURST (0x0f0f at 4:00, as for PagerBot; 0x5eed);
//   - THE RUNBOOK'S OWN RESTART (0x7777, and 0xabcd with a DB down): it acts
//     at 50%, after 13 s of falling capacity, and its roll holds the leaked
//     instances at that 50% until each one's turn, so a fleet PagerBot
//     restarts at the warning, at no cost, is restarted degraded. 0x7777
//     dies 10 s into it, at 4:08.7; PagerBot on that seed lives to 7:55.8.
//     (C2: on 0x7777 what ended it was the scaler retiring an instance
//     mid-roll; held off, that run lives to 6:35.8. See the C2 table.)
// PagerBot with no runbook on the same seeds ends at 5:28.3, 7:33.0, 8:53.9,
// 4:04.9 and 7:55.8 (median 7:33.0, B10): buying the runbook shortens 3 of
// the 5 runs here and lengthens none by more than 3 s.
//
// THE SCHEDULE'S ASK (scheduleAsk below): the same bot with the on-call
// board's nodes held healthy (no traffic, the Compute held at a fleet of 2,
// money no object), so every window is whole. With the runbook: 6-9
// decisions (median 7), all Repair now (every Node down on this board is a
// single point of failure); the runbook took every leak (2-5 restarts a run,
// all rolling). PagerBot with no runbook in the same windows: 11-12 (median
// 11, inside the target). So the runbook takes about four decisions out of
// every ten minutes, and the shift toward Node down puts back only part of
// them: 1-4 leaks and 6-9 Node down a window, against 4-6 and 4-7 without.
// The 10-12 target is NOT met after the purchase. Meeting it needs more
// pages a window (from 10:00 a slot opens two, but this window is mostly
// before it) or another mix: a decision for the plan, not a constant tuned
// here.
//
// SS_SWEEP=1 adds, over the same windows (median per 10, the ends):
//   PagerBot, no runbook, as shipped           8.8   5:28.3 7:33.0 8:53.9 4:04.9 7:55.8
//   RunbookTrustingBot (every leak to it)      0.0   4:02.5 4:02.6 5:26.9 5:28.9 4:08.7
//   RunbookPagerBot, random events off         8.5   5:33.9 6:22.6 6:15.0 5:10.4 5:21.9
//   RunbookPagerBot, + ALB + Compute           9.4   5:40.7 5:38.1 5:16.0 11:03.9 10:27.3
//   PagerBot, no runbook, + ALB + Compute     11.3   5:40.7 5:38.4 12:33.0 6:43.4 5:38.1
// RunbookTrustingBot shows the lone-node trap: the runbook's restart of a
// lone Compute at 3:58.5 (6 s offline) ends 0x5eed and 0x1234 at 4:02.
// With random events off every RunbookPagerBot run ends to Node down on the
// ALB or WAF (with PagerBot, both kinds and no events: 6:49-9:58, B8).
//
// ---------------------------------------------------------------------------
// C1, THE PHASE C BASELINE, measured 2026-12-08 on TODAY's rules (B10's
// conditions: both page kinds 1:1, the unlock schedule, random events on so
// only TRAFFIC_BURST fires at 3x, cap 20:00; the on-call board, auto-repair
// on, $500 in the bank; nothing tuned). ScriptBot is the competent player of
// phase C (../2026-12-08-on-call-phase-c/DIRECTION.md, "The competent
// player"; tests/helpers/survival-run.mjs): it buys a fixed list in order,
// each step at the first frame the money covers its price plus $100
// (Monitoring $75, a second ALB behind the WAF $50, a second Compute $60 on
// its own ASG wired as redundantOnCallBoard, the runbook $200 once offered,
// that Compute to T2 $100 and T3 $160), hears pages through pageNotice (with
// its Monitoring: at once) and answers 5 s later. A leak: Restart where the
// restart surges, else Replace. Node down: Repair slowly with a spare
// sibling (routable, same upstream, no page of its own), else Repair now.
// ScriptIdle builds the same and never answers. The gate runs this table
// and pins it.
//
//   seed    ScriptBot  what ended it                            ScriptIdle
//   0x5eed  9:58.6     Node down on the WAF at 9:55.8             9:02.5
//   0x1234  8:35.2     TRAFFIC_BURST from 8:30.0                  5:34.9
//     C2:   8:03.8     Node down on a Compute at 7:52.7 (free repair, its
//                      sibling up), then TRAFFIC_BURST from 8:00.0
//   0xabcd  9:03.1     Node down on the WAF at 8:58.7             5:06.3
//   0x0f0f  6:27.7     Node down on the WAF at 6:23.7            11:37.2
//   0x7777  6:15.5     TRAFFIC_BURST from 6:00.0, one Compute     7:06.2
//                      out since 5:15.6 on the free repair
//   median  8:35.2     reached 20:00: 0/5                         7:06.2
//     C2:   8:03.8     reached 20:00: 0/5                         7:06.2
//
// Beside it (SS_SWEEP=1; same conditions, PagerBot, which never builds):
//   floor, the on-call board (the B10 row)    5:28.3 7:33.0  8:53.9 4:04.9 7:55.8  median 7:33.0, 0/5
//   ceiling, redundantOnCallBoard from 0:00   5:40.7 5:38.4 12:33.0 6:43.4 5:38.1  median 5:40.7, 0/5
// The "ceiling" is no ceiling: the free board with PagerBot ends earlier than
// ScriptBot on three seeds and than the floor on two, and its median is under
// both (a burst at 5:30 ends three runs, the WAF going down two). The draws diverge from the first purchase
// (each build draws a service id), so bots are compared by medians only.
//
// THE MONEY, the open risk DIRECTION.md left to this unit: $500 and the
// income pay for the whole script, early. Monitoring, the ALB and the
// Compute ($185) land together at 0:00.1 and leave $315. The runbook waits
// for its offer, the first leak at 3:00 (heard at once with Monitoring); the
// bank then holds $529-1,135, so the runbook and the T2 land at 3:00.1 on
// every seed and the T3 at 3:00.1 on three, at 3:02.0 on 0x5eed and 3:04.3
// on 0x7777. The script is done by 3:04.3 everywhere; the bank's lowest point
// is $101-266, right after a build, and it ends at $2,142-7,445. DIRECTION's
// "redundancy by about 6:00, if the money holds" was pessimistic: it lands at
// 0:00.1. ScriptIdle builds at the same times (it would answer nothing
// before 3:05 anyway). From $200 instead (the build-script test) the steps
// wait for the money: the ALB at 1:14.2, the Compute at 1:59.7, the runbook
// at 3:00.1, T2 at 3:13.5, T3 at 3:33.2. A 20:00 gate that fails on this
// board does not fail on money.
//
// What ends ScriptBot is what the script leaves single, and the burst:
//   - NODE DOWN ON THE ONE WAF (3 of 5): the run is over 2.8-4.4 s after the
//     page opens, before ScriptBot's answer at 5 s (B8's finding at the
//     traffic of minutes 6-10).
//   - TRAFFIC_BURST (2 of 5), 5.2 s and 15.5 s into a 3x burst; on 0x7777
//     one Compute was on its free 60 s repair (its sibling was up when it
//     went down, so the rule chose Repair slowly) when the burst came.
// SS_SWEEP=1, one cause at a time (ScriptBot, the same seeds):
//   random events off (Node down alone)  8:58.0  6:31.6  7:38.8  6:41.4  8:59.0    median 7:38.8, 0/5
//   no Node down (mix down 0), bursts    7:33.7 10:08.4 12:36.0 12:03.5 survived   median 12:03.5, 1/5
//   ScriptIdle, random events off        6:43.7  9:18.3  6:51.5  9:54.2 10:47.5    median 9:18.3, 0/5
// With the bursts off every run still ends to Node down (the WAF on three
// seeds, a Compute, both ALBs down at once on 0xabcd); with Node down off the
// 3x burst ends four of five runs on the grown board, 3.5-8.4 s into one.
// Both causes are what phase C's C3 (the Node down warning) and C6 (the 2x
// burst, decision 1) are about; nothing here is tuned.
//
// Against DIRECTION's predictions (they are for after phase C; today's
// numbers are the control): ScriptIdle 5/5 before 15:00 as predicted
// (5:06-11:37), ended by bursts on three seeds and by Node down on the Database
// or a pile-up of downs on the other two. PagerBot, the floor, is unchanged.
//
// The paged-sibling rule (hasRedundantSibling, above) moved nothing that is
// measured: the whole SS_SWEEP=1 output of this file, the redundant-board
// rows of B10 and B11 and the failover_proven replay included, is the same
// digit for digit before and after it.
// ---------------------------------------------------------------------------
// C2, NO SCALE-IN DURING A RESTART, measured 2026-12-08 (same harness, board,
// seeds and CONFIG numbers as every table above; nothing tuned). The scaler
// (src/sim/autoscaling.js) now holds scale-in off while a node's page is
// restarting: a quiet reading feeds no scale-in streak then, so the first
// retire after a restart waits a whole 10 s hold. Scale-out runs as before.
// Until now it read the instance out for its restart as serving and could
// retire one mid-roll. The "+1" surge reading changes no sim state.
//
// HOW TO READ THE CHANGES. A run is the same frame for frame until the first
// restart in which the old scaler scaled in (or retired an instance in the
// seconds after one); from there every draw differs, since the failure
// rolls and the pager's slots share Math.random. That point, on the runs
// that moved: B7 0x5eed 6:59.4, 0x7777 6:58.7, 0x1234 9:13.4, 0xabcd 13:43.4;
// leak only with bursts 0x5eed 6:58.2; ScriptBot 0x1234 3:12.7 (traced
// headless, .investigations/2026-12-08-on-call-phase-c/U14/trace-*.txt). A
// run that kept every digit never met one.
//
// GO/NO-GO, the 15:00 cap (the gate; leak only, random events off):
//   IdleBot unchanged: 4:08.4 4:08.3 4:09.1 5:11.5 4:09.8, median 4:09.1.
//   PagerBot: 5/5 reach 15:00, as before. Per 10 after 10:00: 8.0 10.0 8.0
//   8.0 10.0, median 8.0, unchanged. Min reputation unchanged but on 0x5eed,
//   97.3 -> 95.0 (it diverges at 6:59.4). DIRECTION predicted exactly this
//   ("IdleBot identical; PagerBot 5/5"); no per-10 figure moved.
//
// B7, the 25:00 sweep (SS_SWEEP=1; leak only, random events off, PagerBot):
//   seed    before C2  after C2   what ends it after C2
//   0x5eed  survived   23:22.6    Restart at the cap at 23:21.1, Full-Text Flood since 23:03, 86 rps
//   0x1234  15:22.1    22:06.0    Restart at the cap at 22:03.1, Full-Text Flood since 21:57, 83 rps
//   0xabcd  18:40.2    24:17.4    Restart at the cap at 23:58.1, Full-Text Flood from 24:12, 88 rps
//   0x0f0f  24:29.5    24:29.5    unchanged digit for digit (the old cause: saturated at the cap)
//   0x7777  survived   21:00.5    Restart at the cap at 20:48.1, Full-Text Flood from 20:47, 80 rps
//   median  24:29.5    23:22.6    per 10 after 10:00: median 8.7 -> 9.0 (8.3-9.1)
// "Restart at the cap" is B7's remaining cause: five ready instances, no
// headroom to boot a surge instance, so one of five is out at a time while a
// traffic shift lifts the load, the queue fills and the breaker opens. After
// C2 it is the only thing that ends a B7 run; no run ends on a scale-in
// mid-roll any more (0x1234's 15:22 was one, 5 -> 4 at 15:14).
//
// AGAINST DIRECTION.md's prediction ("at least 24:29.5; 0x1234 past 15:22";
// 0xabcd and 0x0f0f keep their causes): 0x1234 is past 15:22 (22:06.0) and
// 0x0f0f keeps its cause, but the median is LOWER, 23:22.6, and 0xabcd's
// cause changed. The prediction assumed the other seeds keep their draws.
// They do not: 0x5eed and 0x7777 diverge at about 7:00, and on the new draws
// both meet a restart at the cap inside a Full-Text Flood before 25:00, the
// cause that already ended 0x0f0f. That is a finding about the cap (a
// five-instance fleet at 80-88 rps has no room to restart one instance into
// a traffic shift), not about the hold; nothing was tuned.
//
// The other tables (SS_SWEEP=1 shows them all; the gate pins B10, B11 and C1):
//   - B8 (both kinds, events off), the B10 gate table (IdleBot and PagerBot),
//     B10's bursts-only, both-kinds-events-off and + ALB + Compute rows, the
//     schedule's ask (B11), the C1 floor and ceiling, ScriptIdle in the
//     gate, the pager-off controls and IdleBot everywhere: unchanged, digit
//     for digit.
//   - Leak only with the bursts (B10's sweep row; the go/no-go's events-on
//     row at 25:00): 0x5eed survived 20:00 (20:32.5 at 25:00) -> 10:44.7, a
//     3x TRAFFIC_BURST from 10:30.0 (164 rps) on a fleet of three plus its
//     surge mid-roll. Median 10:03.4 unchanged; 20:00 reached 1/5 -> 0/5.
//   - B11, RunbookPagerBot as shipped (gate) and RunbookTrustingBot:
//     0x7777 4:08.7 -> 6:35.8. The runbook's restart at 3:58.5 rolls with its
//     surge to 4:13.6 and the run goes on, to Node down on the ALB at 6:32.0
//     (a Repair now in its window). Before C2 the scaler retired one of the
//     two instances 0.5 s into that restart (3:59.0, a quiet streak built
//     during the leak), and one leaked instance carried a Full-Text Flood
//     while the surge booted: that was B11's "the runbook's own restart ends
//     it" on this seed. Decisions 6 in 642 s alive -> 7 in 790 s; median per 10
//     8.0, unchanged; still no run lives through its window.
//   - C1, ScriptBot (gate, pinned): 0x1234 8:35.2 -> 8:03.8, Node down on its
//     original Compute at 7:52.7 with the sibling up (the free repair), then
//     a 3x burst from 8:00.0 on the one Compute left: 0x7777's cause in the
//     C1 table. Median 8:35.2 -> 8:03.8, 0/5 at 20:00. The builds land at the
//     same times; 0x5eed and 0x7777 end at the same second with $4 and $6
//     less (a held fleet keeps its instances, and their upkeep, through a
//     restart).
//   - C1's SS_SWEEP rows: ScriptBot with no Node down (bursts on) 0x1234
//     10:08.4 -> survived 20:00, median 12:03.5 -> 12:36.0, 20:00 reached
//     1/5 -> 2/5; ScriptBot with the bursts off and ScriptIdle with the
//     bursts off: the same ends, end money $6-17 lower on four runs.
// ---------------------------------------------------------------------------
// C3, NODE DOWN GETS A HEALTH-CHECK WARNING, measured 2026-12-08 (same
// harness, board, seeds and CONFIG numbers as every table above; nothing
// tuned). A Node down page now opens with 20 s of failing health checks
// (CONFIG.pager.down.warningSec: three failed probes, 10 s apart) while the
// node serves normally, and the node leaves rotation only when they run out.
// Repair now inside the warning repairs it in place (no failure, no outage);
// Repair slowly inside it pulls the node at once; the outage is counted at
// the pull. PagerBot and ScriptBot answer Node down by the same rule as
// before (Repair slowly with a spare sibling, else Repair now), so now
// inside the warning; makePagerBot({ reactSec }) sets how far inside.
//
// HOW TO READ THE CHANGES. A run is the same frame for frame until its first
// Node down page; from there the node serves on (or leaves rotation later),
// the traffic and the failures differ, and so do the draws. A table that
// never meets one keeps every digit: the go/no-go (gate, leak only), the B7
// 25:00 sweep, the pager-off controls, B10's bursts-only and leak-only rows,
// ScriptBot with no Node down, and IdleBot everywhere. So do the schedule's
// ask (B11; a Node down answered in its warning is still one decision) and
// the mix shift (0.52 -> 0.66).
//
// B8, both kinds, random events off, cap 25:00 (SS_SWEEP=1), PagerBot
// answering at 5 s (as before), 15 s and 25 s:
//   seed    before C3  5 s        15 s       25 s      what ends the 25 s run
//   0x5eed  6:49.1     24:17.8    21:12.2     7:07.0   Node down on the ALB at 6:42.9
//   0x1234  8:46.4     survived   23:18.4    11:17.0   Node down on the ALB at 10:54.0
//   0xabcd  8:29.3     survived   survived    6:31.2   Node down on the Compute at 6:08.3
//   0x0f0f  7:30.0     survived   survived   11:28.5   Node down on the Compute and the DB at 11:04.6
//   0x7777  9:58.1     survived   23:18.7    12:43.7   Node down on the CDN at 12:16.7 (pulled, under repair)
//   median  8:29.3     25:00      23:18.7    11:17.0
//   past 15:00  0/5    5/5        5/5         0/5
//   past 20:00  0/5    5/5        5/5         0/5
//   at 25:00    0/5    4/5        2/5         0/5
// PagerBot per 10 after 10:00: 16.0-18.2 at 5 s (median 16.7), 16.0-17.9 at
// 15 s. Min reputation of the 5 s survivors: 95.2, 88.1, 95.6, 66.5. IdleBot
// is unchanged (median 4:09.1). With the events on as the preview ships them
// (only the burst) the row is B10's PagerBot row below.
// At 5 s and 15 s no run ends to Node down. The four that end before 25:00
// (5 s 0x5eed; 15 s 0x5eed, 0x1234, 0x7777) all end the same way (traced
// headless, .investigations/2026-12-08-on-call-phase-c/U15/end-*.txt): a
// leak's rolling Restart on a fleet of five at the ASG's cap, so no surge
// instance and one of five out, inside a Full-Text Flood at 81-88 rps. That
// is B7's remaining cause ("Restart at the cap", the C2 table). At 25 s
// every run ends to Node down again: pulled at 20 s, answered at 25, back at
// 30 is B8's 10 s of total failure (down at 0, answered at 5, back at 10).
//
// AGAINST DIRECTION.md's predictions. At 5 s ("5/5 past 15:00; 3-4/5 at
// 20:00; none ends to Node down; what is left is B7's causes"): met and
// passed, 5/5 past 20:00 and 4/5 at 25:00, none to Node down, the one end
// before 25:00 B7's cause. At 15 s ("same as 5 s"): the same 5/5 past 15:00
// and 20:00 and no end to Node down, but 2/5 at 25:00 against 4/5 (the later
// answers move the draws, and three runs meet the restart at the cap before
// 25:00). At 25 s ("back near 8:29; runs end to Node down on the ALB, WAF or
// Compute"): every run ends to Node down (the ALB twice, the Compute twice,
// once with the DB, and the CDN once), but the median is 11:17.0, not near
// 8:29.3. The leak is answered 20 s later too, which moves the draws: the
// fatal page lands later on three seeds (10:54-12:16 against 7:27-9:55),
// earlier on one (0xabcd 6:08.3) and at the same frame on 0x5eed. The
// warning does the work either way: answered at 15 s no run ends to Node
// down, at 25 s every run does.
//
// B10 (the gate, cap 20:00, bursts on):
//   seed    IdleBot   PagerBot before  after     what ends the PagerBot run now
//   0x5eed  4:03.5    5:28.3          10:45.1    TRAFFIC_BURST from 10:30.0
//   0x1234  4:06.7    7:33.0           7:33.0    TRAFFIC_BURST from 7:30.0 (no Node down before it)
//   0xabcd  4:08.6    8:53.9          10:03.4    TRAFFIC_BURST from 10:00.0
//   0x0f0f  4:03.8    4:04.9           4:04.9    TRAFFIC_BURST from 4:00.0 (before 5:00)
//   0x7777  4:06.5    7:55.8          12:02.6    TRAFFIC_BURST from 12:00.0
//   median  4:06.5    7:33.0          10:03.4    reached 20:00: IdleBot 0/5, PagerBot 0/5
// IdleBot keeps every digit. No PagerBot run ends to Node down any more;
// every one ends inside a 3x burst. DIRECTION predicted "none ends to Node
// down; at 3x about the leak-only, bursts-on row (median 10:03, 1/5)": met,
// median 10:03.4 against that row's 10:03.4 (10:44.7 7:33.0 10:03.4 4:04.9
// 19:03.1; C2 took its 1/5 to 0/5), three seeds ending at its digits.
// The gate's cause check now counts a Node down only once its node is
// pulled: one in its warning, or repaired in place, is still serving.
// SS_SWEEP=1 (cap 20:00):
//   both kinds, random events off       before 6:49.1 8:46.4 8:29.3 7:30.0 9:58.1, 0/5
//                                       after  all five reach 20:00, minRep 88.1-96.8
//   both kinds, bursts, + ALB + Compute before 5:40.7 5:38.4 12:33.0 6:43.4 5:38.1, median 5:40.7, 0/5
//                                       after  5:40.7 11:35.9 8:35.9 15:17.2 5:38.9, median 8:35.9, 0/5
// On the redundant board three runs end in a burst (0x7777 with one ALB of
// the pair on its free repair) and two to Node down on a Compute that
// PagerBot's Repair slowly pulled at once (its rule for a node with a spare
// sibling): 0xabcd 50 s after the pull, 0x0f0f 18 s after a Compute and an
// ALB were pulled together.
//
// B11 (the gate, RunbookPagerBot as shipped, cap 15:00):
//   seed    before C3  after    alive in the window  decisions  per 10
//   0x5eed  5:30.8     8:33.4   332 s                3          5.4
//   0x1234  6:42.6     7:33.0   272 s                2          4.4
//   0xabcd  5:20.4    13:22.8   600 s (full)         9          9.0
//   0x0f0f  4:04.9     4:04.9    64 s                1          9.4
//   0x7777  6:35.8     9:33.7   393 s                3          4.6
//   median                                                      5.4 (before 8.0)
// No run is shorter; 0xabcd now lives through its whole window, which the
// gate pins (full windows 0/5 -> 1/5), and the per-10 median stays under 10.
// Four end in a burst. 0xabcd ends 4.3 s into the runbook's rolling restart
// of its Compute (it acts at 50%, after 13 s of failing, in a Read Heavy
// shift at 62 rps: B11's "the runbook's own restart"), with Node down on the
// WAF and the ALB in their warning, still serving (traced, end-b11-*.txt).
// SS_SWEEP=1 (median per 10, the ends; before C3 in the B11 table):
//   PagerBot, no runbook, as shipped          9.4   10:45.1 7:33.0 10:03.4 4:04.9 12:02.6
//   RunbookTrustingBot (every leak to it)     2.3   4:02.5 4:02.6 15:00 7:24.8 9:33.7
//   RunbookPagerBot, random events off        9.0   13:25.7 6:23.4 15:00 14:29.9 7:26.3
//   RunbookPagerBot, + ALB + Compute          9.0   5:40.7 12:33.7 15:00 11:07.0 7:05.6
//   PagerBot, no runbook, + ALB + Compute    11.4   5:40.7 11:35.9 8:35.9 15:00 5:38.9
// RunbookTrustingBot's lone-node trap (4:02 on 0x5eed and 0x1234) is
// unchanged. With the events off RunbookPagerBot no longer ends to Node down
// on the ALB or WAF: four runs end during the runbook's own rolling restart
// (one with an ALB in its warning), and 0xabcd reaches 15:00.
//
// C1 (the gate, pinned; cap 20:00, the 3x burst on):
//   seed    ScriptBot before  after     what ends it now                        ScriptIdle before  after
//   0x5eed  9:58.6            19:36.5   TRAFFIC_BURST from 19:30.0                9:02.5           11:30.8
//   0x1234  8:03.8             7:05.2   TRAFFIC_BURST from 7:00.0, one ALB of     5:34.9            5:55.1
//                                       the pair pulled by its free repair
//   0xabcd  9:03.1            14:13.0   Node down on its first Compute, pulled    5:06.3            5:06.3
//                                       by its free repair at 14:09.1
//   0x0f0f  6:27.7            13:03.1   TRAFFIC_BURST from 13:00.0, one ALB of   11:37.2            7:35.5
//                                       the pair pulled by its free repair
//   0x7777  6:15.5            survived 20:00 (min reputation 77.3)                7:06.2            7:16.0
//   median  8:03.8            14:13.0   reached 20:00: 0/5 -> 1/5                 7:06.2            7:16.0
// The builds land at the same times (the money test is unchanged); end
// money $3,559-26,999. No ScriptBot run ends to Node down on the WAF any
// more (the C1 table's cause on three seeds): heard at once and answered at
// 5 s, inside its warning, the WAF is repaired in place.
// 0xabcd, traced (end-c1-script-0xabcd.txt): Node down on its first Compute
// (a fleet of 2) and on the Cache at 14:03.7, both in their warning. At
// 14:09.1 ScriptBot repairs the Cache in place and, the second Compute being
// spare, chooses Repair slowly on the first, which pulls it: reputation
// falls from 100 to 66 within a second and the run is over 3.9 s after the
// pull, at 64 rps in a Search Storm, with no burst. The rule's free repair
// was an outage it chose, and the spare did not carry it.
// ScriptIdle: still 5/5 before 15:00 (5:06-11:30). It ends to Node down
// left to its pull (the DB on 0x7777; the Cache, an ALB, the Search and the
// ALB again on 0x5eed) or inside a burst (0x1234, 0xabcd, 0x0f0f, two of them
// with a node pulled). DIRECTION: "5/5 before 15:00, at the first unanswered
// pull of the WAF, DB, Search or S3 after 5:00, or an OOM where the runbook
// holds": the 5/5 holds; with the 3x burst still on (C6), the burst ends
// three of the five.
// The 20:00 gate's prediction (C7, "at least 4/5 with 2x bursts; not
// predicted at 3x") is not this unit's: at 3x ScriptBot reaches 20:00 on 1/5.
// SS_SWEEP=1, one cause at a time (ScriptBot, the same seeds):
//   random events off (Node down alone)  before median 7:38.8, 0/5; after all five reach 20:00 (minRep 63.0-88.9)
//   no Node down (mix down 0), bursts    unchanged, 7:33.7 survived 12:36.0 12:03.5 survived, median 12:36.0, 2/5
//   ScriptIdle, random events off        before 6:43.7 9:18.3 6:51.5 9:54.2 10:47.5, median 9:18.3
//                                        after  7:02.9 10:42.0 7:08.0 11:27.1 9:26.3, median 9:26.3, 0/5
// Node down alone no longer ends a ScriptBot run; the 3x burst is what is
// left (C6 is the 2x burst). The C1 floor and ceiling are B10's PagerBot and
// + ALB + Compute rows above (median 10:03.4 and 8:35.9, 0/5 each).
//
// The failover_proven replay (gate) is earned at the pull: PagerBot's free
// repair pulls one ALB of the pair at 5:16, inside its warning, and the
// trophy unlocks on the next poll at reputation 97.3 (before C3 at the page,
// 98.8). DIRECTION: "earned; the outage is counted at the pull": met. The
// replay now stops at 6:17 (see the test for why).
// ---------------------------------------------------------------------------
// C4, A PULLED CDN, STATIC ONLY, measured 2026-12-08 (same harness, board,
// seeds and CONFIG numbers as every table above; nothing tuned). The STATIC
// step of routeRequestToEntry (src/core/actions.js) now skips a CDN whose
// Node down page has pulled it, and STATIC enters by the DNS/WAF path, as
// with Classic's SERVICE_OUTAGE: on the on-call board the WAF, the ALB, the
// Compute and the Compute's own S3 link. Before, the entry picker's
// no-alternative rule sent STATIC to the pulled CDN, where it failed. No
// other traffic routes differently: READ, WRITE and MALICIOUS never went to
// a CDN, and a pulled lone WAF still fails what reaches it.
//
// HOW TO READ THE CHANGES. A run is the same frame for frame until a CDN is
// pulled with no other CDN in rotation; from there STATIC is served instead
// of failing, and the draws differ. Since C3 that takes a CDN left past its
// 20 s warning: PagerBot at 5 s and 15 s and ScriptBot repair it in place,
// so their runs keep every digit. Only the 25 s answer and a bot that never
// answers meet it.
//
// B8 (SS_SWEEP=1; both kinds, random events off, cap 25:00): PagerBot at
// 5 s, at 15 s, IdleBot and the events-on row are unchanged, digit for
// digit. PagerBot at 25 s:
//   seed    after C3  after C4  what ends it after C4
//   0x5eed   7:07.0    7:07.0   Node down on the ALB at 6:42.9 (unchanged)
//   0x1234  11:17.0   11:17.0   Node down on the ALB at 10:54.0 (unchanged)
//   0xabcd   6:31.2    7:49.7   Node down on the ALB at 7:26.4
//   0x0f0f  11:28.5   11:28.5   Node down on the Compute and the DB at 11:04.6 (unchanged)
//   0x7777  12:43.7   12:39.3   Node down on the WAF at 12:16.5
//   median  11:17.0   11:17.0   past 15:00 0/5, as before
// Traced (.investigations/2026-12-08-on-call-phase-c/U16/trace-*.txt): on
// both seeds that moved, a CDN page is left to its pull and answered 5 s
// later with Repair now (0xabcd pulled at 5:21.9, 0x7777 at 7:56.5). Before
// C4 STATIC failed for those 10 s (42 and 102 STATIC failures; reputation
// 100 -> 71.5 on 0xabcd, 89.3 -> 10.1 on 0x7777). After it only what was on
// the CDN or flying to it at the pull fails (1 and 11), and reputation is
// back at 100 and 99.2 before the repair ends. From there the draws differ:
// 0xabcd lives 78.5 s longer, to Node down on the ALB; 0x7777 ends 4.4 s
// earlier, to Node down on the WAF at 12:16.5 (before, the slot at 12:16.7
// took the CDN, and its pull ended the run).
// AGAINST DIRECTION.md's 25 s prediction ("runs end to Node down on the ALB,
// WAF or Compute"): now all five do (the ALB three times, the Compute once
// with the DB, the WAF once); the CDN, one of the five ends after C3, is no
// longer a cause. The median stays 11:17.0, not near 8:29.3 (the C3 table
// says why).
//
// B10 (the gate, cap 20:00, bursts on): IdleBot and PagerBot unchanged,
// digit for digit (medians 4:06.5 and 10:03.4, 0/5 at 20:00), and so are its
// SS_SWEEP=1 rows (bursts only, leak only, both kinds with the events off,
// + ALB + Compute): no run in them leaves a lone CDN to its pull.
// The pins in the gate (B10, B11, C1's ScriptBot and ScriptIdle, the
// failover_proven replay) keep every digit; none is rewritten.
// SS_SWEEP=1, the one other row that moved: C1's ScriptIdle with the random
// events off, 0x7777 9:26.3 -> 9:26.6 (end money $4,703 -> $4,721; median
// 9:26.3 -> 9:26.6, 0/5). Its CDN, paged at 8:59.8, is pulled at 9:19.8 and
// never answered. STATIC now takes the WAF path, but the S3 behind the
// Compute has been pulled since 6:58.2, so STATIC fails at the Compute
// instead of at the CDN, and the run ends 0.3 s later.
//
// The B10 On Call trophy proof (tests/sim/achievements-proofs.test.mjs) buys a
// second CDN because a down CDN used to end it. Re-measured on seeds 101-108
// without it: alive at 1000 s on all 8, the same digits before and after C4
// (no run left a lone CDN to its pull: C3's warning answered it). The step
// is kept, as the veteran's redundancy; see the proof's notes.
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// C5, THE RUNBOOK AT THE ALERT, ONLY WHERE THERE IS A SPARE, measured
// 2026-12-08 (same harness, board, seeds and CONFIG numbers as every table
// above; nothing tuned; CONFIG.pager.runbook.triggerFactor is deleted). The
// runbook no longer waits for a leak to fall to 50%: it meets the page when
// it reaches the player (pageNotice: at the warning with Monitoring, at the
// first failing frame without) and restarts only where the restart surges
// (an ASG fleet of 2+ with room for the surge instance). On a lone node, a
// fleet at the cap or a crashed node it holds, and the page is the player's.
// RunbookPagerBot leaves the runbook what it will take and answers the rest,
// held pages included (before, it left every fleet of 2+ to the runbook and
// Replaced a lone node). As the backlog asks, B11's window moved to
// 10:00-20:00 and its runs to 20:00; the "before C5" columns below are the
// same window measured on the code before this unit
// (.investigations/2026-12-08-on-call-phase-c/U17/b11-before.txt).
//
// HOW TO READ THE CHANGES. Only a run that buys the runbook can move.
// IdleBot, PagerBot and every table they make (the go/no-go, B7, B8, B10,
// C1's floor and ceiling, the B11 mix, the failover_proven replay) keep
// every digit (SS_SWEEP=1, diffed against the sweep before C5).
//
// THE SCHEDULE'S ASK, 10:00-20:00 (the gate, pinned; healthy boards, every
// window whole; decisions in the window):
//                on-call board (no Monitoring)       ScriptBot's board (+ ALB + Compute, Monitoring)
//   seed    runbook, before C5  after  PagerBot     runbook, before C5  after  PagerBot
//   0x5eed       14              13       17             12             12       16
//   0x1234       13              12       17              9              9       17
//   0xabcd       15              12       18             13             12       18
//   0x0f0f       10               9       16              7              6       16
//   0x7777       12              13       18             10              9       16
//   median       13              12       17             10              9       16
// DIRECTION predicted 10-12 with the runbook and 15-17 without: met on the
// on-call board (12 and 17). On ScriptBot's board the runbook's arm is under
// it (9; 16 without), a finding. 16-18 pages a window; on the on-call board
// Node down has 9-13 of them. The runbook takes every leak on these boards
// (each Compute a fleet of 2 under the cap: no hold), at 3:45.1 on the
// on-call board (the first leak's first failing frame) and at 3:01.1 on
// ScriptBot's (bought at 3:01, after the alert: the next frame).
//
// AS SHIPPED (the gate, pinned; cap 20:00, the 3x burst on):
//   seed    RunbookPagerBot      PagerBot   RunbookTrustingBot    IdleBot
//           before C5  after     (B10)      before C5  after      (B10)
//   0x5eed   8:33.4    18:33.8   10:45.1     4:02.5     4:03.5    4:03.5
//   0x1234   7:33.0     7:33.0    7:33.0     4:02.6    12:44.9    4:06.7
//   0xabcd  13:22.8    10:03.4   10:03.4    16:03.1     4:08.6    4:08.6
//   0x0f0f   4:04.9     4:04.9    4:04.9     7:24.8     4:03.8    4:03.8
//   0x7777   9:33.7     7:04.9   12:02.6     9:33.7     7:04.9    4:06.5
//   median   8:33.4     7:33.0   10:03.4     7:24.8     4:08.6    4:06.5
// DIRECTION: "RunbookTrustingBot no earlier than IdleBot on any seed": MET
// (before C5 it was not: 0x5eed and 0x1234 ended at 4:02.5 and 4:02.6, the
// runbook's offline restart of a lone Compute at 3:58.5). Now on 0x5eed,
// 0xabcd and 0x0f0f the first leak's Compute is a lone node at its alert
// (3:45.1): the runbook holds, nobody answers, and the run ends with IdleBot's
// to the tenth. On 0x1234 and 0x7777 it is a fleet, the runbook's surge
// restart keeps it serving, and the run lives longer.
// DIRECTION: "the runbook arm's median at least the no-runbook median": NOT
// MET, a finding: RunbookPagerBot 7:33.0 against PagerBot's 10:03.4 (before
// C5 8:33.4, not met either). Per seed it is longer on 0x5eed (18:33.8 vs
// 10:45.1), shorter on 0x7777 (7:04.9 vs 12:02.6), and the same to the tenth
// on the other three. Every run of both arms ends in a burst (0x5eed's
// RunbookPagerBot run with the DB in its Node down warning): the 3x
// TRAFFIC_BURST, C6's subject. The burst falls at a different time once the
// purchase shifts the mix and the draws diverge (0x7777: from 7:00.0 with the
// runbook, 12:00.0 without), so a seed's end moves with the draws, not with
// what the runbook did. No run ends during the runbook's own restart any
// more (before C5 it ended 0xabcd, the C3 table), and no RunbookPagerBot run
// has a hold or a crash (it answers a lone node 5 s after the page opens,
// inside the 45 s the leak is silent). In the window only 0x5eed and 0xabcd
// are alive (513.8 s and 3.4 s; 12 decisions, per 10 14.0 and 0.0), too
// little to read a density from.
//
// C1, ScriptBot's board (the gate, pinned; cap 20:00, the 3x burst on):
//   seed    ScriptBot     per 10 after 10:00   ScriptIdle            crashes   the runbook at 3:00.2
//           (unchanged)   before C5  after     before C5  after      after
//   0x5eed  19:36.5        16.7      10.4      11:30.8     6:22.0     2        restarts the Compute
//   0x1234   7:05.2         n/a       n/a       5:55.1     7:17.8     1        restarts the Compute
//   0xabcd  14:13.0        19.0      14.2       5:06.3     5:18.1     3        holds: a fleet at the cap (x5)
//   0x0f0f  13:03.1        13.1       6.6       7:35.5     5:24.3     3        holds: a fleet of one
//   0x7777  20:00.0        18.0      15.0       7:16.0     8:05.3     0        restarts the Compute
//   median  14:13.0        17.3      12.3       7:16.0     6:22.0
// ScriptBot's ends keep every digit: the runbook it buys at 3:00.1 meets the
// 3:00 leak on the next frame (Monitoring: the alert is the warning) and a
// surge restart serves as ScriptBot's own did 5 s later; what it holds
// (a fleet at the cap, a fleet of one) ScriptBot answers. Its decisions fall
// (23, 4, 14, 11, 24 -> 16, 2, 12, 9, 19), its end money moves by $-1 to
// +$3, and the build script's $200 start keeps its build times ($102 ->
// $100 left after compute2-t2 at 3:13.5).
// ScriptIdle moved on every seed and is still 5/5 before 15:00 (DIRECTION:
// "5/5 before 15:00, at the first unanswered pull ... or an OOM where the
// runbook holds": met). What it holds nobody answers, so held leaks crash
// (9 crashes in all; before C5, 0): 0x5eed ends with two held Computes
// failing and crashed, 0xabcd and 0x0f0f with two held Computes crashed and
// the CDN in its Node down warning, 0x1234 with the DB pulled at 6:41.1, and
// 0x7777 with a Compute (with a sibling), the S3 and the CDN pulled.
// The gate's pin moves (C1_IDLE_ENDS); the runbookFixes > 0 check became:
// the runbook met the 3:00 leak at 3:00.2 on every seed, acted on three and
// held on two.
//
// SS_SWEEP=1 (cap 20:00; median end, reached 20:00, median per 10 in the
// window):
//   RunbookPagerBot, random events off    before 13:25.7, 1/5   after 20:00 20:00 17:42.2 14:11.7 20:00, 20:00, 3/5, 15.0
//   PagerBot, no runbook, events off      20:00, 5/5, 17.0 (unchanged)
//   RunbookPagerBot, + ALB + Compute      before 11:07.0, 0/5   after 5:40.7 14:23.7 14:03.8 20:00 7:05.6, 14:03.8, 1/5, 11.0
//   PagerBot, no runbook, + ALB + Compute 8:35.9, 0/5 (C1's ceiling, unchanged)
//   ScriptBot without the runbook step    8:04.1 8:04.5 20:00 7:58.6 7:33.6, 8:04.1, 1/5 (unchanged)
//   ScriptIdle without the runbook step   5:17.1 5:15.1 5:20.5 4:05.7 5:16.7, 5:16.7, 0/5 (unchanged)
//   C1 ScriptBot, random events off       still 5/5 at 20:00; per 10 after 10:00 17.0 -> 11.0 (median)
//   C1 ScriptBot, no Node down, bursts    ends unchanged (2/5); decisions 4-23 -> 1-4: the runbook takes the leaks
//   C1 ScriptIdle, random events off      before median 9:26.6, after 8:19.7 7:36.9 5:18.6 5:17.4 9:40.6, median 7:36.9, 0/5
// With the events off the runbook arm reaches 20:00 on three seeds (before
// C5, one); the other two end during RunbookPagerBot's own restart of a fleet
// at the cap (x5, a roll with no surge; U17/b11-after.txt), a page it now
// answers itself where it used to leave it to the runbook. On the
// redundant board and on ScriptBot's the runbook arm's median is above the
// no-runbook one (14:03.8 vs 8:35.9; 14:13.0 vs 8:04.1), so DIRECTION's
// survival prediction fails only on the on-call board as shipped. ScriptBot
// without the runbook step is not a clean control: the money not spent on
// the runbook buys its tier upgrades earlier.
// ---------------------------------------------------------------------------
// C6, TRAFFIC_BURST AT 2x IN ON CALL, measured 2026-12-08 (same harness,
// board, seeds and CONFIG numbers as every table above; nothing tuned). In an
// On Call run a TRAFFIC_BURST multiplies the request rate by
// CONFIG.pager.burstMultiplier, 2, for the same 30 s (decision 1 of
// ../2026-12-08-on-call-phase-c/DIRECTION.md); Classic Survival and campaign
// levels 14 and 25 keep 3x. The rolls are Classic's, so a seed's bursts fire
// at the same moments; only what they spawn differs. Measured first, before
// anything else changed (the sweeps and traces are in
// .investigations/2026-12-08-on-call-phase-c/U18/).
//
// HOW TO READ THE CHANGES. A run is the same frame for frame until its first
// burst. A table with no burst in it keeps every digit (diffed): the
// go/no-go in the gate and B7 (random events off), every B8 row but the
// events-on one, every "random events off" row of B10, B11 and C1, the
// schedule's ask (no traffic) and the pager-off controls (Classic, still 3x:
// 10:49.7 9:33.3 7:03.8 7:33.6 7:06.1 with the events on, as before).
//
// cap 20:00; "20:00" = reached it         0x5eed   0x1234   0xabcd   0x0f0f   0x7777   median  20:00
//   bursts only, no pages, IdleBot   3x  14:41.1  12:02.9   9:34.2  13:02.3  20:00.0  13:02.3  1/5
//                                    2x  20:00.0  17:30.3   9:36.9  18:35.1  20:00.0  18:35.1  2/5
//   B10 IdleBot (gate, pinned)       3x   4:03.5   4:06.7   4:08.6   4:03.8   4:06.5   4:06.5  0/5
//                                    2x   4:04.8   4:09.4   4:08.6   4:05.1   5:25.5   4:08.6  0/5
//   B10 PagerBot (gate, pinned)      3x  10:45.1   7:33.0  10:03.4   4:04.9  12:02.6  10:03.4  0/5
//                                    2x  10:45.7  19:53.1  12:09.1   4:06.8  13:04.3  12:09.1  0/5
//   B10 leak only, PagerBot          3x  10:44.7   7:33.0  10:03.4   4:04.9  19:03.1  10:03.4  0/5
//                                    2x  10:45.9  11:51.0  20:00.0   4:06.8  15:33.0  11:51.0  1/5
//   B10 + ALB + Compute, PagerBot    3x   5:40.7  11:35.9   8:35.9  15:17.2   5:38.9   8:35.9  0/5
//     (C1's ceiling)                 2x  19:50.3  14:06.2   8:35.9  14:06.8  20:00.0  14:06.8  1/5
//   C1 ScriptBot (gate, pinned)      3x  19:36.5   7:05.2  14:13.0  13:03.1  20:00.0  14:13.0  1/5
//                                    2x  20:00.0  20:00.0  20:00.0  17:33.0  19:46.2  20:00.0  3/5
//   C1 ScriptIdle (gate, pinned)     3x   6:22.0   7:17.8   5:18.1   5:24.3   8:05.3   6:22.0  0/5
//                                    2x   6:22.0   5:21.6   6:35.0   5:15.6   5:57.1   5:57.1  0/5
//   C1 ScriptBot, no Node down       3x   7:33.7  20:00.0  12:36.0  12:03.5  20:00.0  12:36.0  2/5
//                                    2x   7:35.5  16:34.9  15:17.0   8:34.5  20:00.0  15:17.0  1/5
//   B11 RunbookPagerBot (gate)       3x  18:33.8   7:33.0  10:03.4   4:04.9   7:04.9   7:33.0  0/5
//                                    2x  18:40.1  20:00.0  20:00.0   4:06.8  20:00.0  20:00.0  3/5
//   B11 RunbookTrustingBot (gate)    3x   4:03.5  12:44.9   4:08.6   4:03.8   7:04.9   4:08.6  0/5
//                                    2x   4:04.8  20:00.0   4:08.6   4:05.1  18:26.0   4:08.6  1/5
//   B11 RunbookPagerBot, + ALB + Compute 3x 5:40.7 14:23.7 14:03.8 20:00.0  7:05.6  14:03.8  1/5
//                                    2x  18:40.5  11:06.4  14:06.7  18:20.6  20:00.0  18:20.6  1/5
//   ScriptBot without the runbook    3x   8:04.1   8:04.5  20:00.0   7:58.6   7:33.6   8:04.1  1/5
//                                    2x   8:07.3  20:00.0   5:19.3  18:36.0  20:00.0  18:36.0  2/5
//   ScriptIdle without the runbook   3x   5:17.1   5:15.1   5:20.5   4:05.7   5:16.7   5:16.7  0/5
//                                    2x   5:17.1   5:18.1   6:24.2   5:24.1   5:16.3   5:18.1  0/5
// At 25:00 (the go/no-go's SS_SWEEP rows, leak only, the events on):
//   IdleBot   3x 4:03.5 4:06.7 4:08.6 4:03.8 4:06.5, median 4:06.5; 2x 4:04.8 4:09.4 4:08.6 4:05.1 6:31.8, median 4:08.6
//   PagerBot  3x 10:44.7 7:33.0 10:03.4 4:04.9 19:03.1, median 10:03.4; 2x 10:45.9 11:51.0 20:41.7 4:06.8 15:33.0, median 11:51.0
// and B8 with the events on is B10's PagerBot row above (2x median 12:09.1).
//
// What ends the runs at 2x:
//   - THE BURST STILL ENDS EVERY PagerBot RUN (gate-pinned): the 2x burst
//     ends each B10 PagerBot run, 0x1234 at 19:53.1 with the S3 in its Node
//     down warning. 0x0f0f ends 6.8 s into its 4:00 burst for every bot that
//     never builds (IdleBot, PagerBot, RunbookPagerBot), as at 3x. The board
//     nobody grows, with no page at all, survives 2 of 5 (1 of 5 at 3x).
//   - SCRIPTBOT reaches 20:00 on 3 of 5 (1 of 5 at 3x). The two that end,
//     end INSIDE A BURST, with a Full-Text Flood traffic shift on top
//     (traced, U18/trace-scriptbot-2x.txt):
//       0x0f0f 17:33.0, 3.0 s into a burst from 17:30.0, a Full-Text Flood
//         since 17:27.0. Its two Compute fleets of two (smoothedLoad 0.16 at
//         17:29) take 145 rps: both queues full by 17:32.1, when the scaler
//         starts one more instance in each; both breakers open at
//         17:32.3-17:32.4, reputation 100 -> -12.5 by 17:33.0. One ALB of
//         the pair was on its free repair since 16:47 (pulled; the live one
//         at load 0.21 at the end): not the bottleneck.
//       0x7777 19:46.2, 16.2 s into a burst from 19:30.0. Fleets of four and
//         three carry the 2x burst (load at most 0.23) for 12 s; a Full-Text
//         Flood from 19:42.0 fills the queues (20 by 19:45.0 and 19:45.5),
//         the breakers open at 19:45.0 and 19:46.0, reputation -6.0 at
//         19:46.2. The WAF and the CDN were being repaired in place since
//         19:42 (still serving).
//     Neither ends to a node pulled with no spare: the 2x burst and a
//     traffic shift together outrun the scaler on Compute fleets that had
//     scaled in to the quiet load.
//   - ScriptIdle: 5/5 before 15:00 (5:15.6-6:35.0), as predicted.
//
// DECISION 1'S CONDITION: ScriptBot ends inside a burst on 2 of 5 seeds at
// 2x, so the 30 s heads-up before each On Call burst for a player with a
// Monitoring node is built (the C6 heads-up table below); the burst is not
// retired and no constant is tuned.
//
// AGAINST DIRECTION.md's predictions. "B10, PagerBot ... at 2x later,
// unmeasured": later, median 10:03.4 -> 12:09.1, still 0/5 at 20:00, every run
// in a burst. "ScriptBot at least 4/5 with 2x bursts" (C7's gate): 3/5 here.
// "Seed to watch: 0x0f0f, a burst at 4:00 before the second Compute is T3":
// ScriptBot's T3 lands at 3:00.1 on that seed and it rides the 4:00 burst out
// (ending at 17:33.0); the bots that never build still die in it. B11's
// "runbook arm median at least the no-runbook median": NOT met at 3x (7:33.0
// against 10:03.4), MET at 2x (20:00.0 against 12:09.1; longer on four
// seeds, the same on 0x0f0f's 4:00 burst). "RunbookTrustingBot no earlier
// than IdleBot on any seed": still met. IdleBot 5/5 before 15:00: still met.
// B11's density as shipped, 10:00-20:00 (decisions per 10 minutes alive in
// the window): RunbookPagerBot 3x median 7.0 (2 runs reach 10:00, no full
// window) -> 2x 16.0 (4 reach it, three full windows of 14, 16 and 16);
// ScriptBot 12.3 (4 reach it) -> 13.0 (all 5, three full windows of 10, 13
// and 13, the others 13.2 and 10.2). The schedule's ask (no traffic) is
// unchanged: 12 and 9 with the runbook, 17 and 16 without.
// ---------------------------------------------------------------------------
// C6, THE BURST HEADS-UP, measured 2026-12-08 (same harness, board, seeds and
// CONFIG numbers; nothing tuned). In On Call a roll that lands on
// TRAFFIC_BURST announces it and the burst starts CONFIG.pager.burstHeadsUpSec
// (30) later, for everyone; a player with a live Monitoring node gets the
// toast at the roll. The announced burst holds the roll as an active one
// does, so each burst sits out one more 30 s check (two hours of checks on
// one seed: 12 bursts -> 10, the B10 real-roll test).
//
// NOBODY HERE READS THE HEADS-UP. ScriptBot hears pages through pageNotice
// and has no rule for a toast (it builds and answers to a fixed script, no
// heuristics); IdleBot, PagerBot and the runbook bots play the on-call board,
// which has no Monitoring node. Everything that moved below moved because
// the bursts land 30 s after their rolls: from the first burst on, the
// requests spawned and every draw after them differ, so each seed deals a
// different set of bursts against a different set of pages. A run with a
// live Monitoring node and the same run with it knocked out roll, start and
// end their burst on the same frames and spawn the same requests in it (the
// C6 heads-up test). What the heads-up is worth to a player who acts on it
// is not measured here.
//
// Every row with the bursts off is unchanged digit for digit, as are the
// Classic controls (the pager off: 7:33.6 median with the events on).
//
// cap 20:00; "20:00" = reached it         0x5eed   0x1234   0xabcd   0x0f0f   0x7777   median  20:00
//   bursts only, no pages, IdleBot   2x  20:00.0  17:30.3   9:36.9  18:35.1  20:00.0  18:35.1  2/5
//                           + heads-up  20:00.0  20:00.0  20:00.0  15:33.6  12:06.8  20:00.0  3/5
//   B10 IdleBot (gate, pinned)       2x   4:04.8   4:09.4   4:08.6   4:05.1   5:25.5   4:08.6  0/5
//                           + heads-up   4:08.0   4:08.3   4:08.6   4:07.8   4:09.9   4:08.3  0/5
//   B10 PagerBot (gate, pinned)      2x  10:45.7  19:53.1  12:09.1   4:06.8  13:04.3  12:09.1  0/5
//                           + heads-up  20:00.0  19:04.1  20:00.0  14:06.1  14:06.3  19:04.1  2/5
//   B10 leak only, PagerBot          2x  10:45.9  11:51.0  20:00.0   4:06.8  15:33.0  11:51.0  1/5
//                           + heads-up  11:03.9  20:00.0  14:18.9  18:35.5  20:00.0  18:35.5  2/5
//   B10 + ALB + Compute, PagerBot    2x  19:50.3  14:06.2   8:35.9  14:06.8  20:00.0  14:06.8  1/5
//                           + heads-up  16:34.0   6:18.3   8:35.9  12:07.7   6:19.5   8:35.9  0/5
//   C1 ScriptBot (gate, pinned)      2x  20:00.0  20:00.0  20:00.0  17:33.0  19:46.2  20:00.0  3/5
//                           + heads-up  20:00.0  20:00.0  20:00.0  20:00.0  20:00.0  20:00.0  5/5
//   C1 ScriptIdle (gate, pinned)     2x   6:22.0   5:21.6   6:35.0   5:15.6   5:57.1   5:57.1  0/5
//                           + heads-up   6:22.0   7:43.6   5:21.8   7:25.6   5:45.4   6:22.0  0/5
//   C1 ScriptBot, no Node down       2x   7:35.5  16:34.9  15:17.0   8:34.5  20:00.0  15:17.0  1/5
//                           + heads-up  20:00.0  20:00.0  20:00.0  15:18.3  20:00.0  20:00.0  4/5
//   B11 RunbookPagerBot (gate)       2x  18:40.1  20:00.0  20:00.0   4:06.8  20:00.0  20:00.0  3/5
//                           + heads-up  20:00.0  20:00.0  13:50.7  20:00.0  14:06.3  20:00.0  3/5
//   B11 RunbookTrustingBot (gate)    2x   4:04.8  20:00.0   4:08.6   4:05.1  18:26.0   4:08.6  1/5
//                           + heads-up   4:08.0  12:53.9   4:08.6   4:07.8  14:06.3   4:08.6  0/5
//   B11 RunbookPagerBot, + ALB + Compute 2x 18:40.5 11:06.4 14:06.7 18:20.6 20:00.0 18:20.6  1/5
//                           + heads-up   7:09.2  20:00.0  17:33.3  16:10.7   6:19.6  16:10.7  1/5
//   ScriptBot without the runbook    2x   8:07.3  20:00.0   5:19.3  18:36.0  20:00.0  18:36.0  2/5
//                           + heads-up   8:34.6  20:00.0  17:08.1  20:00.0  18:38.7  18:38.7  2/5
//   ScriptIdle without the runbook   2x   5:17.1   5:18.1   6:24.2   5:24.1   5:16.3   5:18.1  0/5
//                           + heads-up   5:17.1   5:21.3   5:18.1   5:18.1   5:14.7   5:18.1  0/5
// At 25:00 (the go/no-go's SS_SWEEP rows, leak only, the events on):
//   IdleBot   2x 4:04.8 4:09.4 4:08.6 4:05.1 6:31.8, median 4:08.6; + heads-up 4:08.0 4:08.3 4:08.6 4:07.8 4:09.9, median 4:08.3
//   PagerBot  2x 10:45.9 11:51.0 20:41.7 4:06.8 15:33.0, median 11:51.0 (per10 9.2);
//             + heads-up 11:03.9 25:00.0 14:18.9 18:35.5 21:02.9, median 18:35.5 (per10 9.3)
// and B8 with the events on, both kinds: 23:12.4 19:04.1 20:08.7 14:06.1
// 14:06.3, median 19:04.1, none to 25:00.
//
// What ends the runs with the heads-up:
//   - PagerBot's three that end, end inside a burst (0x1234 at 19:04.1, from
//     19:00.1; 0x0f0f and 0x7777 at 14:06.1 and 14:06.3, from 14:00.0), as
//     every one did at 2x without it; two reach 20:00.
//   - ScriptBot ends on no seed (it ended inside a burst on two at 2x).
//   - ScriptIdle: 5/5 before 15:00 (5:21.8-7:43.6); IdleBot 5/5 (4:07.8-4:09.9).
// Against DIRECTION.md's predictions, with the heads-up: "ScriptBot at least
// 4/5" (C7's gate): 5/5, for the reason above, not because it answered a
// heads-up. B11's "runbook arm median at least the no-runbook median": met
// (20:00.0 against 19:04.1; the same on 0x5eed and 0x7777, longer on 0x1234
// and 0x0f0f, shorter on 0xabcd). "RunbookTrustingBot no earlier than IdleBot
// on any seed": met (0x1234 12:53.9, the runbook holding a fleet at the cap
// from 12:29.4). B11's density as shipped, 10:00-20:00: RunbookPagerBot
// median 16.0 (all 5 reach 10:00; three full windows of 16, 17 and 16), the
// B10 PagerBot runs 17.6 (5 reach it, two full windows), ScriptBot 11.0
// (five full windows of 10, 8, 11, 11 and 13; 13.0 at 2x without it).
// ---------------------------------------------------------------------------
// C7, THE 20:00 GATE, measured 2026-12-08 (same harness, board, seeds and
// CONFIG numbers as every table above; no product code changed, nothing
// tuned). The gate, decision 2 of ../2026-12-08-on-call-phase-c/DIRECTION.md:
// ScriptBot, from $500 on the on-call board under the shipped rules (both
// page kinds 1:1, the unlock schedule, the 2x burst landing 30 s after its
// roll, the runbook), reaches 20:00 on at least 4 of 5 seeds, and ScriptIdle,
// the same script with nobody answering, ends before 15:00 on all 5. The
// runs are C1's (the C6 heads-up table above has them):
//
//   seed    ScriptBot  minRep  bursts met (start)       decisions 10:00-20:00            ScriptIdle
//   0x5eed  20:00.0    58.8    none                     10 (5 now, 4 slowly, 1 Replace)    6:22.0
//   0x1234  20:00.0    71.4    1:30.1 10:00.0            8 (5 now, 3 slowly)               7:43.6
//   0xabcd  20:00.0    73.6    3:00.1 13:30.0           11 (7 now, 3 slowly, 1 Replace)    5:21.8
//   0x0f0f  20:00.0    77.1    1:00.0 7:30.0 11:00.0    11 (8 now, 3 slowly)               7:25.6
//                              14:30.0 18:00.1
//   0x7777  20:00.0    83.7    4:00.1 5:30.0 7:00.0     13 (10 now, 3 slowly)              5:45.4
//                              9:00.0 13:00.0
//   median  20:00.0                                     11                                 6:22.0
//
// THE GATE IS MET as written: ScriptBot 5/5 (it needs 4), ScriptIdle 5/5
// before 15:00. DIRECTION predicted both ("at least 4/5 with 2x bursts";
// ScriptIdle "5/5 before 15:00, if its rows agree": its rows agree at every
// unit of phase C). The gate's own test passes on it; it is not a todo.
// No leak reached its crash, ScriptBot answered Node down 51 times in the
// windows (35 Repair now, 16 Repair slowly), and the money never ran short
// (lowest $101-264, right after a build; the builds land as in the C1 table).
// 0x5eed met no burst at all: its one roll, at 19:30.0, lands at the cap
// (the heads-up holds a roll a check longer, C6), so its pass says nothing
// about the burst. The five met 6 bursts after 10:00 and rode out all 6.
//
// B11'S DENSITY ON SCRIPTBOT'S BOARD (the gate's runs; decisions per 10
// minutes, 10:00-20:00, every window whole): 10, 8, 11, 11 and 13, median
// 11, inside DIRECTION's 10-12 with the runbook. Of the 53 decisions 51
// answer Node down (35 Repair now, 16 Repair slowly) and 2 Replace a leak the
// runbook held (a fleet at the cap, x5, on 0x5eed; a fleet of one on 0xabcd).
// The runbook took the other 32 leaks of the windows (6, 10, 6, 7, 3). Pages
// that opened in the windows: 34 leaks, 52 Node down. So after 10:00 the
// player's pages are Node down, two in three of them a Repair now on a node
// this board still has one of (the WAF, CDN, Cache, Database, S3, Search):
// the "chore by run 3" open risk of DIRECTION.md is about this card. (C5's
// schedule's ask on this board, RunbookPagerBot with no traffic, is 9.)
//
// BEYOND THE GATE'S FIVE SEEDS, A FINDING (SS_SWEEP=1, the same runs on
// other seeds; .investigations/2026-12-08-on-call-phase-c/U19/sweep-c7.txt,
// traces in trace-ends.txt there). The 5/5 is the five seeds', not a rate:
//   ScriptBot, the other 3 SEEDS     0xbeef 6:20.3  0xc0de 6:19.2  0x2468 11:07.1     0/3
//   ScriptBot, 16 more seeds (drawn once from mulberry32(0xc7c7), not picked):
//     0x93ea 20:00.0  0x76c6 20:00.0  0xf567 13:11.3  0xee61 20:00.0
//     0x0b18 14:07.6  0xeb19 20:00.0  0x4632 20:00.0  0xea2a 16:32.8
//     0x836d  8:33.8  0x50a9 14:07.3  0xf148 20:00.0  0x0688 15:20.6
//     0x4423 12:06.3  0x2873 20:00.0  0x4f76 12:06.3  0xd4a1 16:22.9          7/16, median 16:27.9
//   ScriptIdle, the same 19          all end before 15:00 (5:09.3-10:40.1)
// Over the 24 seeds ScriptBot reaches 20:00 on 12; outside the gate's five on
// 7 of 19. What ends the other 12 (no leak reached its crash in any):
//   - 9 INSIDE A 2x BURST, 3.8-20.6 s into it: 0xbeef and 0xc0de at 6:00.0,
//     0x836d at 8:30.0, 0x2468 at 11:00.0, 0x4423 and 0x4f76 at 12:00.0,
//     0x0b18 and 0x50a9 at 14:00.0, 0x0688 at 15:00.0. Traced on 0xbeef: both
//     Computes scaled in to one instance each at the quiet load (28 rps, load
//     0.22), the burst doubles it, an API Heavy shift lands 12 s in, both
//     queues fill, and both breakers open 18.5-19 s into the burst, as the
//     scaler's second instances arrive. Three of the nine had one of a pair
//     (a Compute on 0x836d, an ALB on 0x0b18 and 0x0688) on the free repair
//     ScriptBot chose for it. C6's finding: the burst and a traffic shift
//     together outrun the scaler on fleets that scaled in to the quiet load.
//     Over the 24 seeds ScriptBot rode out 17 of the 23 bursts it met after
//     10:00; 6 ended the run.
//   - 3 WITH NO BURST, to the rule's own free repair (C3's 0xabcd finding):
//     Node down on a Compute and the Database at once (0xf567 13:00.1, 0xea2a
//     16:23.7, 0xd4a1 16:13.2); 5 s later ScriptBot repairs the Database in
//     place and, the other Compute counting as spare, Repairs the Compute
//     slowly, which pulls it; the spare (a fleet of 2-3) takes a traffic
//     shift alone (Write Flood, Full-Text Flood, Search Storm; 62-70 rps), its
//     breaker opens and the run is over 3.8-5.3 s after the pull.
// And ScriptBot answering at 15 s (inside the 20 s warning) on the 8 SEEDS:
// 12:05.3 18:39.1 20:00.0 8:09.6 16:35.7 6:20.3 6:19.2 15:18.3, 1/8 (1/5 on the
// gate's). Every end is a burst (6) or a Compute pulled by its free repair
// (0x2468); none is a node left to its pull, so the warning holds at 15 s.
// The later answers move every draw from the first page on, so this is not
// read as the 15 s answer failing; it is one more draw of the same rate.
// So the gate KP set before On Call becomes the Survival default is met on
// the seeds every table uses, while a competent player on a fresh seed
// reaches 20:00 about half the time (12 of 24), ended mostly by the 2x burst
// on top of a traffic shift. The it.todo below carries the numbers. Nothing
// was tuned and the gate was not changed: that is a decision for KP.
//
// THE TWO-CARD PHONE CHECK (headless, 375x812, ?oncall=1; U19/u19-check.mjs,
// its report and PNGs): Node down on the WAF and the Database opened on the
// same frame, on the on-call front with Monitoring and the runbook bought (its
// "on" line in the stack). Answered by finger taps on the real Repair now
// buttons, after checking each was inside the viewport and the element on top
// where the finger lands (no scroll): one card at a time at 4.5 s and 11.4 s
// (the second card reading "2 of 3. Pulled from rotation in 9s."), and both
// cards opened first, then answered at 1.4 s and 1.7 s (the stack 405 px
// tall over the toolbar, nothing scrolled). Both nodes never left rotation (a
// 50 ms sampler), no outage was counted, the cards closed "Fixed in 10s" and
// "16s" (and 7s and 6s), and there were no console errors; a tab without the
// switch shows no stack.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from "vitest";
import { STATE, CONFIG, resetWorld, place, connect } from "../helpers/sim-world.mjs";
import {
  SEEDS,
  buildReferenceBoard,
  frame as sweepFrame,
  medianOf,
  mulberry32,
  REFERENCE_MIX,
  totalFailures,
} from "../helpers/reference-board.mjs";
import {
  BUILD_SCRIPT,
  IdleBot,
  PagerBot,
  PAGER_BOT_REACT_SEC,
  RunbookPagerBot,
  RunbookTrustingBot,
  SCRIPT_BUFFER,
  ScriptBot,
  ScriptIdle,
  makePagerBot,
  makeScriptBot,
  onCallBoard,
  redundantOnCallBoard,
  SURVIVAL_DT,
  formatGameTime,
  hasRedundantSibling,
  runSurvival,
} from "../helpers/survival-run.mjs";
import { achievements } from "../../src/achievements/achievements.js";
import { REAL_RANDOM, frame as campaignFrame } from "../helpers/campaign-play.mjs";
import { resetGame } from "../../game.js";
import { removeRequest, routeRequestToEntry, spawnRequest } from "../../src/core/actions.js";
import { Request } from "../../src/entities/Request.js";
import {
  endRandomEvent,
  retiredByOnCall,
  trafficBurstMultiplier,
  triggerRandomEvent,
  updateRandomEvents,
} from "../../src/core/events.js";
import { i18n } from "../../src/i18n.js";
import { processAutoRepair } from "../../src/core/economy.js";
import { FAIL_REASONS } from "../../src/core/failure-reasons.js";
import { saveGameState, loadGameState } from "../../src/persistence/save-load.js";
import {
  instanceCount,
  refreshSatellites,
  toggleAutoscaling,
  updateAutoscaling,
  upkeepInstanceFactor,
  warmingCount,
} from "../../src/sim/autoscaling.js";
import { isRoutable } from "../../src/sim/circuit-breaker.js";
import {
  buyRunbook,
  canGoDown,
  canRepairNow,
  downProbes,
  openDownPage,
  openLeakPage,
  pageNotice,
  pagerCapacityUnits,
  repairNow,
  repairNowCost,
  repairSlowly,
  replaceCost,
  replaceNode,
  resetPager,
  restartNode,
  restartRolls,
  restartSurges,
  runbookBlocker,
  runbookCost,
  runbookOffered,
  setOnCallPreview,
  updatePager,
} from "../../src/sim/pager.js";
import { deleteObject } from "../../src/sim/topology.js";
import { startCampaignLevel } from "../../src/ui/campaign-ui.js";

const SWEEP = process.env.SS_SWEEP === "1";
const LEAK = CONFIG.pager.leak;
const DOWN = CONFIG.pager.down;
const DT = 0.1;
const SHORT_TIMEOUT_MS = 20_000;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Math.random = REAL_RANDOM;
});
afterAll(() => resetWorld());

// A survival world with the reference board at a fixed RPS, the pager on and
// its scheduler parked (nextPageAt = Infinity), so a test opens exactly the
// pages it names and Math.random is never drawn by the pager.
function survivalWorld({ seed = 0x5eed, rps = 5, board = buildReferenceBoard } = {}) {
  resetWorld({ money: 1e9, gameMode: "survival" });
  vi.spyOn(Math, "random").mockImplementation(mulberry32(seed));
  const nodes = board();
  STATE.trafficDistribution = { ...REFERENCE_MIX };
  STATE.currentRPS = rps;
  STATE.pager.enabled = true;
  STATE.pager.nextPageAt = Infinity;
  return nodes;
}

// One frame: the reference-board frame (animate()'s order) plus the pager,
// where animate() ticks it. Fake timers, when on, advance with the frame so
// failRequest's 500 ms fade-out removes failed requests as the game does.
function tick(dt = DT) {
  sweepFrame(dt);
  updatePager(dt);
  if (vi.isFakeTimers()) vi.advanceTimersByTime(dt * 1000);
}

function runFor(seconds, each = null) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    tick();
    if (each) each();
  }
}

// The reference board with its Compute at tier 3 (capacity 18), so a leak's
// fall is visible in whole slots.
function referenceBoardT3() {
  const nodes = buildReferenceBoard();
  nodes.compute.upgrade();
  nodes.compute.upgrade();
  return nodes;
}

// An ASG fleet of exactly `n` ready instances, set directly, with the scaler
// held still (a cooldown that never runs out), so a test is about the page
// and its fix, not about the scaler retiring instances at a light load.
function forceFleet(compute, n) {
  if (!compute.asgEnabled) toggleAutoscaling(compute);
  compute.instances = n;
  compute.asgCooldown = Infinity;
  refreshSatellites(compute);
}

// The leak's schedule alone: Node down (B8) out of the mix for `fn`. The
// tests and the measurements that predate it (the leak's schedule, the
// go/no-go and its tables) are about the leak, and with mix.down at 0 the
// pager draws exactly what it drew before Node down existed (one kind in
// play: the plain node draw), so they stay the same runs.
function leakOnly(fn) {
  const mix = CONFIG.pager.mix;
  const prev = mix.down;
  mix.down = 0;
  try {
    return fn();
  } finally {
    mix.down = prev;
  }
}

// ===================================================================== gate

describe("pages fire in survival only", () => {
  // The scheduler alone, on a board of three leakable nodes, for 400 s of
  // game time: enough for the 3:00 unlock and three more slots.
  function scheduleFor(seconds) {
    const opened = [];
    for (let t = 0; t < seconds; t += DT) {
      STATE.elapsedGameTime += DT;
      const before = STATE.pager.stats.opened;
      updatePager(DT);
      if (STATE.pager.stats.opened > before) opened.push(STATE.elapsedGameTime);
    }
    return opened;
  }

  function boardOfComputes() {
    place("compute");
    place("compute");
    place("container");
  }

  it("sandbox never pages, even with the pager switched on; survival does", () => {
    resetWorld({ gameMode: "sandbox" });
    boardOfComputes();
    STATE.pager.enabled = true;
    expect(scheduleFor(400)).toEqual([]);
    expect(STATE.pager.stats.opened).toBe(0);

    // The other direction: the same board and loop in survival pages at 3:00.
    resetWorld({ gameMode: "survival" });
    boardOfComputes();
    STATE.pager.enabled = true;
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x5eed));
    const opened = scheduleFor(400);
    expect(opened.length).toBeGreaterThan(0);
    expect(opened[0]).toBeGreaterThanOrEqual(CONFIG.pager.unlockSec - 1e-6);
    expect(opened[0]).toBeLessThanOrEqual(CONFIG.pager.unlockSec + DT);
  });

  it("is off in the shipped game until its UI lands, and a run's reset reads the switch", () => {
    // A leak no player is told about, with no button to fix it, would only
    // look like a board dying for nothing (CONFIG.pager.enabled).
    expect(CONFIG.pager.enabled).toBe(false);
    resetWorld({ gameMode: "survival" });
    expect(STATE.pager.enabled).toBe(false);
    place("compute");
    expect(scheduleFor(400)).toEqual([]);
  });

  for (const levelId of [14, 25]) {
    it(`campaign level ${levelId} (survival shifts and events on) never pages`, () => {
      // The real level start, with a Compute and a Container on its board and
      // the pager forced on: the mode is what keeps the pager out, not the
      // switch. Played past 3:00 and two more slots, the level's own events
      // and shifts running.
      resetWorld();
      globalThis.localStorage.setItem(
        "serverSurvivalCampaignProgress",
        JSON.stringify({ version: 1, completed: {}, highestUnlocked: 25 })
      );
      STATE.animationId = 1; // keep resetGame from starting the rAF loop
      Math.random = mulberry32(0x5eed);
      vi.useFakeTimers({ shouldAdvanceTime: false });
      // Nothing is built, so the level's MALICIOUS traffic breaches and
      // updateScore warns once per breach; not what this test is about.
      vi.spyOn(console, "warn").mockImplementation(() => {});
      startCampaignLevel(levelId);
      expect(STATE.gameMode).toBe("campaign");
      expect(STATE.campaign.level.enableSurvivalShifts).toBe(true);
      STATE.money = 1e9;
      place("compute");
      place("container");
      STATE.pager.enabled = true;
      for (let t = 0; t < 400; t += DT) {
        campaignFrame(DT);
        updatePager(DT);
      }
      expect(STATE.elapsedGameTime).toBeGreaterThan(CONFIG.pager.unlockSec + 120);
      expect(STATE.pager.stats.opened).toBe(0);
      expect(STATE.services.some((s) => s.page)).toBe(false);
    }, SHORT_TIMEOUT_MS);
  }
});

describe("the schedule", () => {
  function scheduleRun(seed) {
    return leakOnly(() => scheduleRunMixed(seed));
  }

  function scheduleRunMixed(seed) {
    resetWorld({ gameMode: "survival" });
    const nodes = [place("compute"), place("compute"), place("container"), place("db")];
    STATE.pager.enabled = true;
    vi.spyOn(Math, "random").mockImplementation(mulberry32(seed));
    const opens = [];
    let maxOpenPerNode = 0;
    for (let t = 0; t < 700; t += DT) {
      STATE.elapsedGameTime += DT;
      const before = STATE.pager.pages.length;
      updatePager(DT);
      for (const p of STATE.pager.pages.slice(before)) {
        opens.push({ at: STATE.elapsedGameTime, id: p.serviceId });
      }
      const perNode = {};
      for (const p of STATE.pager.pages) perNode[p.serviceId] = (perNode[p.serviceId] || 0) + 1;
      maxOpenPerNode = Math.max(maxOpenPerNode, ...Object.values(perNode), 0);
    }
    vi.restoreAllMocks();
    return { nodes, opens, maxOpenPerNode, nextPageAt: STATE.pager.nextPageAt };
  }

  it("opens the first page at 3:00, then one every 60-80 s, on Compute and Container only", () => {
    const { nodes, opens } = scheduleRun(0x5eed);
    // On the first frame at or past 3:00 (0.1 s steps accumulate a rounding
    // error, so that frame may read 180.1).
    expect(opens[0].at).toBeGreaterThanOrEqual(CONFIG.pager.unlockSec - 1e-6);
    expect(opens[0].at).toBeLessThanOrEqual(CONFIG.pager.unlockSec + DT);
    for (let i = 1; i < opens.length; i++) {
      const gap = opens[i].at - opens[i - 1].at;
      expect(gap).toBeGreaterThanOrEqual(CONFIG.pager.minIntervalSec - DT);
      expect(gap).toBeLessThanOrEqual(CONFIG.pager.maxIntervalSec + DT);
    }
    const db = nodes[3];
    expect(opens.map((o) => o.id)).not.toContain(db.id);
    // Three leakable nodes, nobody fixing anything: three pages, then the
    // slots keep coming and find no node free.
    expect(opens).toHaveLength(3);
    expect(new Set(opens.map((o) => o.id)).size).toBe(3);
  });

  it("never holds two pages on one node, keeps scheduling, and is pinned by the seed", () => {
    const a = scheduleRun(0x1234);
    expect(a.maxOpenPerNode).toBe(1);
    expect(a.nextPageAt).toBeGreaterThan(700); // empty slots still advance it
    const again = scheduleRun(0x1234);
    expect(again.opens.map((o) => o.at)).toEqual(a.opens.map((o) => o.at));
    const other = scheduleRun(0xbeef);
    expect(other.opens.map((o) => o.at)).not.toEqual(a.opens.map((o) => o.at));
  });

  it("a page whose node is demolished is dropped, not counted as fixed", () => {
    const { compute } = survivalWorld();
    openLeakPage(compute);
    deleteObject(compute.id);
    tick();
    expect(STATE.pager.pages).toEqual([]);
    expect(STATE.pager.stats.fixed).toBe(0);
  });
});

// ================================================================ the leak

describe("the memory leak", () => {
  it("the warning phase has no effect: 45 s of a page are the same run as no page", () => {
    // Same seed, same board, same RPS; the only difference is a page opened
    // at t=0. openLeakPage draws nothing from Math.random, so the two runs
    // share every draw and must agree to the last request.
    const snapshot = (compute) => ({
      processed: STATE.requestsProcessed,
      failures: { ...STATE.failures },
      reasons: { ...STATE.failuresByReason },
      reputation: STATE.reputation,
      money: STATE.money,
      smoothed: compute.smoothedLoad,
      capacity: compute.getEffectiveCapacity(),
    });
    let c = survivalWorld({ rps: 6 }).compute;
    runFor(LEAK.warningSec - 0.5);
    const without = snapshot(c);

    c = survivalWorld({ rps: 6 }).compute;
    const page = openLeakPage(c);
    const caps = [];
    runFor(LEAK.warningSec - 0.5, () => caps.push(c.getEffectiveCapacity()));
    expect(page.phase).toBe("warning");
    expect(snapshot(c)).toEqual(without);
    expect(new Set(caps)).toEqual(new Set([CONFIG.services.compute.capacity]));
    expect(pagerCapacityUnits(c)).toBeNull();
  });

  it("then the node's capacity falls for 20 s, and the knee turns that into failures", () => {
    // 5 rps on a tier-1 Compute: the knee drops nothing at full capacity
    // (failure-knee.test.mjs), so every failure here is the leak's.
    const { compute } = survivalWorld({ rps: 5 });
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec);
    expect(totalFailures()).toBe(0);

    const caps = [];
    const factors = [];
    runFor(LEAK.rampSec - 0.5, () => {
      caps.push(compute.getEffectiveCapacity());
      factors.push(page.factor);
    });
    expect(page.phase).toBe("failing");
    for (let i = 1; i < factors.length; i++) expect(factors[i]).toBeLessThan(factors[i - 1]);
    for (let i = 1; i < caps.length; i++) expect(caps[i]).toBeLessThanOrEqual(caps[i - 1]);
    expect(caps[0]).toBeGreaterThan(caps[caps.length - 1]);
    expect(caps[caps.length - 1]).toBe(
      Math.max(1, Math.floor(CONFIG.services.compute.capacity * LEAK.floor))
    );
    expect(factors[factors.length - 1]).toBeCloseTo(LEAK.floor, 1);
    expect(totalFailures()).toBeGreaterThan(0);
    // No crash yet, and the pager has failed nothing itself.
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeUndefined();
  });

  it("an ignored leak ends in an 8 s OOM crash, then leaks again; it never resolves itself", () => {
    vi.useFakeTimers();
    const { compute, alb } = survivalWorld({ rps: 5 });
    const page = openLeakPage(compute);
    const outagesBefore = STATE.resilience.outages;
    runFor(LEAK.warningSec + LEAK.rampSec + 0.05);

    expect(page.phase).toBe("crashed");
    expect(page.offline).toBe(true);
    expect(compute.getEffectiveCapacity()).toBe(0);
    expect(isRoutable(compute)).toBe(false);
    expect(STATE.resilience.outages).toBe(outagesBefore + 1);
    // What was on the node failed as OOM, through failRequest (counted in
    // the run's failures; a DLQ never sees it).
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeGreaterThan(0);
    // ...and nothing waits on it: every frame of the crash sweeps it.
    runFor(LEAK.oomSec / 2, () => {
      expect(compute.queue).toHaveLength(0);
      expect(compute.processing).toHaveLength(0);
    });
    // The ALB has nowhere else to send READs: they fail upstream.
    expect(STATE.failuresByReason[FAIL_REASONS.NO_ROUTE]).toBeGreaterThan(0);

    runFor(LEAK.oomSec / 2);
    expect(page.phase).toBe("warning");
    expect(page.offline).toBe(false);
    expect(isRoutable(compute)).toBe(true);
    expect(compute.getEffectiveCapacity()).toBe(CONFIG.services.compute.capacity);

    // Repair and auto-repair restore HEALTH; neither touches the page.
    compute.health = 20;
    STATE.autoRepairEnabled = true;
    processAutoRepair(DT);
    compute.health = 50;
    compute.repair();
    expect(compute.page).toBe(page);

    // Left alone it crashes again, and again: the page stays open.
    runFor(2 * (LEAK.warningSec + LEAK.rampSec + LEAK.oomSec));
    expect(page.crashes).toBeGreaterThanOrEqual(3);
    expect(STATE.pager.pages).toEqual([page]);
    expect(STATE.pager.stats.fixed).toBe(0);
    expect(alb.page ?? null).toBeNull(); // only leakable types ever carry one
  }, SHORT_TIMEOUT_MS);
});

// ================================================================= the fixes

describe("Restart", () => {
  // B7, the phase A finding: a fleet's rolling restart boots ONE surge
  // instance first (maxSurge 1), rolls while it stands in for the instance
  // that is out, and retires it. On the on-call board at 46 rps a fleet of 2
  // sits at the ASG's survival target (smoothedLoad about 0.375, 75% of rated
  // capacity). The old roll, one out with no surge, failed 200 requests there
  // in its 12 s (QUEUE_FULL, then CIRCUIT_OPEN); this one must fail none.
  it("on a fleet of 2 at the ASG's survival target: a surge instance first, nothing fails, capacity never dips", () => {
    vi.useFakeTimers(); // failRequest fades out on a 500 ms timer
    const { compute } = survivalWorld({ rps: 46, board: onCallBoard });
    forceFleet(compute, 2);
    runFor(30);
    let mean = 0;
    runFor(10, () => (mean += compute.smoothedLoad / 100));
    expect(mean).toBeGreaterThan(CONFIG.autoscaling.survivalTargetUtil - 0.04);
    expect(mean).toBeLessThan(CONFIG.autoscaling.survivalTargetUtil + 0.04);

    const page = openLeakPage(compute);
    runFor(PAGER_BOT_REACT_SEC); // PagerBot's moment, in the warning phase
    const capBefore = compute.getEffectiveCapacity();
    expect(capBefore).toBe(18 * 2);
    const failuresBefore = totalFailures();
    const upkeepBefore = upkeepInstanceFactor(compute);

    expect(restartSurges(compute)).toBe(true);
    expect(restartNode(compute)).toBe(true);
    expect(page.rolling).toBe(true);
    expect(page.surge).toBe(true);
    expect(page.surgeLeft).toBe(CONFIG.autoscaling.warmupSec);
    // The surge instance exists from the press: billed, drawn, warming.
    expect(instanceCount(compute)).toBe(3);
    expect(warmingCount(compute)).toBe(1);
    expect(compute.instances).toBe(2); // not the scaler's, not in totalLoad
    expect(upkeepInstanceFactor(compute)).toBeCloseTo(
      upkeepBefore + CONFIG.autoscaling.instanceUpkeepFactor,
      10
    );
    expect(compute.satellites).toHaveLength(2);
    expect(compute.satellites[1].userData.warming).toBe(true);

    // Frame by frame, until the page closes.
    const caps = [];
    const routable = [];
    let surgeReadyAt = null;
    let closedAt = null;
    for (let i = 0; i < 400 && compute.page; i++) {
      tick();
      caps.push(compute.getEffectiveCapacity());
      routable.push(isRoutable(compute));
      if (surgeReadyAt === null && page.surgeLeft === 0) {
        surgeReadyAt = (i + 1) * DT;
        expect(warmingCount(compute)).toBe(0);
        expect(compute.satellites.every((sat) => !sat.userData.warming)).toBe(true);
      }
      if (!compute.page) closedAt = (i + 1) * DT;
    }
    expect(page.closed).toBe("restart");
    expect(Math.min(...caps)).toBeGreaterThanOrEqual(capBefore);
    expect(routable.every(Boolean)).toBe(true);
    expect(totalFailures()).toBe(failuresBefore);
    // Boot, then one instance at a time: warmup + 2 x restartSec, on the
    // frame it is due (0.1 s steps carry a rounding error: one frame slack).
    const within = (t, due) => t >= due - 1e-6 && t <= due + DT + 1e-6;
    expect(within(surgeReadyAt, CONFIG.autoscaling.warmupSec)).toBe(true);
    expect(within(closedAt, CONFIG.autoscaling.warmupSec + 2 * LEAK.restartSec)).toBe(true);
    // The surge instance retired with the roll.
    expect(instanceCount(compute)).toBe(2);
    expect(compute.satellites).toHaveLength(1);
    expect(upkeepInstanceFactor(compute)).toBeCloseTo(upkeepBefore, 10);
    // The leak is gone: a full leak cycle later, no OOM, no page.
    runFor(LEAK.warningSec + LEAK.rampSec + LEAK.oomSec);
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeUndefined();
    expect(compute.page).toBeNull();
  }, SHORT_TIMEOUT_MS);

  it("mid-failing, the leak holds where it was while the surge boots, and capacity never drops below it", () => {
    const { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    forceFleet(compute, 3);
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec + LEAK.rampSec / 2);
    expect(page.phase).toBe("failing");
    const unitsBefore = pagerCapacityUnits(compute);
    const capBefore = compute.getEffectiveCapacity();
    expect(unitsBefore).toBeLessThan(3);
    expect(restartNode(compute)).toBe(true);
    expect(page.frozenFactor).toBeCloseTo(unitsBefore / 3, 10);
    const units = [];
    const caps = [];
    runFor(CONFIG.autoscaling.warmupSec + 3 * LEAK.restartSec + 1, () => {
      if (!compute.page) return;
      units.push(pagerCapacityUnits(compute));
      caps.push(compute.getEffectiveCapacity());
    });
    expect(compute.page).toBeNull();
    expect(Math.min(...units)).toBeGreaterThanOrEqual(unitsBefore - 1e-9);
    expect(Math.min(...caps)).toBeGreaterThanOrEqual(capBefore);
    // It climbs back as fresh instances come in: the last step is 3 fresh.
    expect(units[units.length - 1]).toBeCloseTo(3, 10);
    expect(compute.getEffectiveCapacity()).toBe(18 * 3);
  }, SHORT_TIMEOUT_MS);

  it("at the ASG's cap there is no headroom: it rolls without a surge, one instance out at a time", () => {
    // The fallback is the phase A roll, unchanged: five tier-3 instances at
    // 10 rps, four carry it with room to spare, so nothing fails.
    const { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    const max = CONFIG.autoscaling.maxInstances;
    forceFleet(compute, max);
    runFor(10);
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec + LEAK.rampSec / 2); // well into the failing phase
    expect(page.phase).toBe("failing");
    const failuresBefore = totalFailures();

    expect(restartSurges(compute)).toBe(false);
    expect(restartNode(compute)).toBe(true);
    expect(page.rolling).toBe(true);
    expect(page.surge).toBe(false);
    expect(restartNode(compute)).toBe(false); // already restarting
    const routable = [];
    const units = [];
    const caps = [];
    const counts = [];
    runFor(LEAK.restartSec * max + 1, () => {
      routable.push(isRoutable(compute));
      counts.push(instanceCount(compute));
      if (compute.page) {
        units.push(pagerCapacityUnits(compute));
        caps.push(compute.getEffectiveCapacity());
      }
    });
    expect(routable.every(Boolean)).toBe(true); // zero downtime
    // One instance out at a time: never more than n - 1 instances' worth,
    // in the hook and in the capacity the node actually admits work with.
    expect(Math.max(...units)).toBeLessThanOrEqual(max - 1 + 1e-9);
    expect(Math.min(...units)).toBeGreaterThan(0);
    expect(Math.max(...caps)).toBeLessThanOrEqual(18 * (max - 1));
    expect(Math.min(...caps)).toBeGreaterThan(0);
    // Never over the cap: no instance was added.
    expect(Math.max(...counts)).toBe(max);
    expect(compute.page).toBeNull();
    expect(totalFailures()).toBe(failuresBefore);
    expect(STATE.pager.stats.fixed).toBe(1);
    // The leak is gone: no failing phase, no crash, a minute later.
    runFor(60);
    expect(compute.getEffectiveCapacity()).toBe(18 * max);
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeUndefined();
  }, SHORT_TIMEOUT_MS);

  it("the cap counts the scaler's own boots: four ready and one warming is no headroom", () => {
    const { compute } = survivalWorld();
    forceFleet(compute, CONFIG.autoscaling.maxInstances - 1);
    openLeakPage(compute);
    expect(restartSurges(compute)).toBe(true);
    compute.warming.push({ remaining: 2 });
    expect(restartSurges(compute)).toBe(false);
  });

  it("the surge instance is not the scaler's: it never blocks a scale-out, and scale-in never retires it", () => {
    // The scaler alone (no traffic), driven by hand in survival's rules.
    // Traced on the go/no-go board: counting the surge in the cap left a
    // fleet of 4 + surge unable to boot its fifth when a traffic shift
    // landed mid-restart, and the run ended (0x7777, 0xabcd).
    const { compute } = survivalWorld();
    const max = CONFIG.autoscaling.maxInstances;
    forceFleet(compute, max - 1);
    compute.asgCooldown = 0;
    openLeakPage(compute);
    expect(restartNode(compute)).toBe(true);
    expect(instanceCount(compute)).toBe(max);
    // Far over the target: the scaler boots its own last instance under the
    // cap, and for these seconds the fleet holds one more than maxInstances.
    compute.smoothedLoad = 1;
    for (let i = 0; i < 20; i++) updateAutoscaling(compute, DT);
    expect(compute.warming).toHaveLength(1);
    expect(compute.instances + compute.warming.length).toBe(max);
    expect(instanceCount(compute)).toBe(max + 1);
    // ...each drawn in its own place: the ring spreads out by one slot.
    expect(compute.satellites).toHaveLength(max);
    const spots = new Set(
      compute.satellites.map((sat) => `${sat.position.x.toFixed(3)},${sat.position.z.toFixed(3)}`)
    );
    expect(spots.size).toBe(max);
    // Its own cap still holds: nothing more boots.
    for (let i = 0; i < 100; i++) updateAutoscaling(compute, DT);
    expect(compute.instances + compute.warming.length).toBe(max);

    // A fleet of 2 with its surge up, and nothing to do. Since C2 the
    // scaler retires nothing at all while the restart runs (scale-in
    // protection, the C2 tests below), so neither its own instances nor
    // the surge: 60 s of a quiet reading leave the fleet as it was.
    survivalWorld();
    const c2 = STATE.services.find((s) => s.type === "compute");
    forceFleet(c2, 2);
    c2.asgCooldown = 0;
    const page = openLeakPage(c2);
    expect(restartNode(c2)).toBe(true);
    for (let i = 0; i < 600; i++) {
      c2.smoothedLoad = 0;
      updateAutoscaling(c2, DT);
    }
    expect(c2.instances).toBe(2);
    expect(instanceCount(c2)).toBe(3);
    // A fleet down to one instance and its surge anyway (the scaler no
    // longer gets it there mid-roll; a hand-edited save can): the roll goes
    // on, the surge carrying it.
    c2.instances = CONFIG.autoscaling.minInstances;
    c2.asgCooldown = Infinity; // held still, as forceFleet holds a fleet
    refreshSatellites(c2);
    expect(instanceCount(c2)).toBe(CONFIG.autoscaling.minInstances + 1);
    runFor(CONFIG.autoscaling.warmupSec + 0.5);
    expect(page.surgeLeft).toBe(0);
    expect(page.offline).toBe(false);
    expect(pagerCapacityUnits(c2)).toBe(1);
    expect(isRoutable(c2)).toBe(true);
    runFor(LEAK.restartSec);
    expect(c2.page).toBeNull();
    expect(instanceCount(c2)).toBe(1);
  });

  it("the ASG switched off mid-surge: the surge instance goes, and the restart is a lone node's", () => {
    const { compute } = survivalWorld({ rps: 5 });
    forceFleet(compute, 2);
    const page = openLeakPage(compute);
    expect(restartNode(compute)).toBe(true);
    expect(page.surge).toBe(true);
    runFor(1);
    expect(toggleAutoscaling(compute)).toBe(false);
    tick();
    expect(page.surge).toBe(false);
    expect(page.offline).toBe(true);
    expect(instanceCount(compute)).toBe(1);
    expect(compute.satellites).toHaveLength(0);
    expect(isRoutable(compute)).toBe(false);
    runFor(LEAK.restartSec);
    expect(compute.page).toBeNull();
    expect(page.closed).toBe("restart");
    expect(isRoutable(compute)).toBe(true);
  });

  it("Replace mid-roll retires the surge instance with the page", () => {
    const { compute } = survivalWorld({ rps: 5 });
    forceFleet(compute, 3);
    const page = openLeakPage(compute);
    restartNode(compute);
    runFor(CONFIG.autoscaling.warmupSec + 1);
    expect(page.surgeLeft).toBe(0);
    expect(instanceCount(compute)).toBe(4);
    expect(replaceNode(compute)).toBe(true);
    expect(page.closed).toBe("replace");
    expect(instanceCount(compute)).toBe(3);
    expect(compute.satellites).toHaveLength(2);
    expect(compute.getEffectiveCapacity()).toBe(CONFIG.services.compute.capacity * 3);
  });

  it("on a lone node takes it offline for 6 s: the traffic with no other path fails", () => {
    const { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    runFor(10);
    const page = openLeakPage(compute);
    const failuresBefore = totalFailures();
    expect(restartSurges(compute)).toBe(false);
    expect(restartNode(compute)).toBe(true);
    expect(page.rolling).toBe(false);
    expect(page.surge).toBe(false); // a lone node has no fleet to surge
    expect(instanceCount(compute)).toBe(1);
    expect(isRoutable(compute)).toBe(false);
    expect(compute.getEffectiveCapacity()).toBe(0);
    runFor(LEAK.restartSec - 0.5);
    expect(totalFailures()).toBeGreaterThan(failuresBefore);
    // ...upstream, as No route. The restart itself kills nothing: what was
    // already in the node's queue waits for it.
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeUndefined();
    runFor(1);
    expect(compute.page).toBeNull();
    expect(isRoutable(compute)).toBe(true);
    expect(compute.getEffectiveCapacity()).toBe(18);
  }, SHORT_TIMEOUT_MS);

  it("mid-crash restarts the node and clears the leak", () => {
    // A fleet, so the crash is what decides: a crashed node is already
    // down, so its restart is the offline one, with no surge instance.
    const { compute } = survivalWorld({ rps: 5 });
    forceFleet(compute, 2);
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec + LEAK.rampSec + 1);
    expect(page.phase).toBe("crashed");
    expect(restartNode(compute)).toBe(true);
    expect(page.rolling).toBe(false);
    expect(page.surge).toBe(false);
    expect(isRoutable(compute)).toBe(false);
    runFor(LEAK.restartSec + 0.5);
    expect(compute.page).toBeNull();
    expect(isRoutable(compute)).toBe(true);
  });

  it("does nothing to a node without a page", () => {
    const { compute } = survivalWorld();
    expect(restartNode(compute)).toBe(false);
    expect(replaceNode(compute)).toBe(false);
    expect(isRoutable(compute)).toBe(true);
  });
});

describe("Replace", () => {
  it("keeps id, links, tier and ASG settings, costs the build price, and clears the leak at once", () => {
    const { compute } = survivalWorld({ rps: 5 });
    compute.upgrade(); // tier 2
    forceFleet(compute, 2);
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec + LEAK.rampSec / 2);
    expect(page.phase).toBe("failing");
    expect(compute.getEffectiveCapacity()).toBeLessThan(10 * 2);

    const before = {
      id: compute.id,
      connections: [...compute.connections],
      tier: compute.tier,
      asg: compute.asgEnabled,
      instances: compute.instances,
      inbound: STATE.services.filter((s) => s.connections.includes(compute.id)).map((s) => s.id),
      services: STATE.services.length,
      money: STATE.money,
      spent: STATE.finances.expenses.byService.compute,
    };
    expect(replaceCost(compute)).toBe(CONFIG.services.compute.cost);
    expect(replaceNode(compute)).toBe(true);

    expect(compute.page).toBeNull();
    expect(STATE.pager.pages).toEqual([]);
    expect(STATE.services.length).toBe(before.services);
    expect(STATE.services).toContain(compute);
    expect(compute.id).toBe(before.id);
    expect(compute.connections).toEqual(before.connections);
    expect(
      STATE.services.filter((s) => s.connections.includes(compute.id)).map((s) => s.id)
    ).toEqual(before.inbound);
    expect(compute.tier).toBe(before.tier);
    expect(compute.asgEnabled).toBe(before.asg);
    expect(compute.instances).toBe(before.instances);
    expect(STATE.money).toBe(before.money - CONFIG.services.compute.cost);
    expect(STATE.finances.expenses.byService.compute).toBe(
      before.spent + CONFIG.services.compute.cost
    );
    // No downtime: routable throughout, full capacity on the same frame.
    expect(isRoutable(compute)).toBe(true);
    expect(compute.getEffectiveCapacity()).toBe(10 * 2);
    runFor(LEAK.warningSec + LEAK.rampSec + LEAK.oomSec);
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeUndefined();
  });

  it("mid-crash brings a fresh node straight back: full health, breaker closed", () => {
    // At 5 rps the leak's last seconds trip the old node's breaker; the new
    // node must not inherit it, or it would sit out of rotation anyway.
    const { compute } = survivalWorld({ rps: 5 });
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec + LEAK.rampSec + 1);
    expect(page.phase).toBe("crashed");
    compute.health = 35;
    expect(replaceNode(compute)).toBe(true);
    expect(compute.breakerState).toBe("closed");
    expect(compute.health).toBe(100);
    expect(isRoutable(compute)).toBe(true);
    expect(compute.getEffectiveCapacity()).toBe(CONFIG.services.compute.capacity);
  });

  it("is refused without the money, and the page stays", () => {
    const { compute } = survivalWorld();
    const page = openLeakPage(compute);
    STATE.money = CONFIG.services.compute.cost - 1;
    expect(replaceNode(compute)).toBe(false);
    expect(STATE.money).toBe(CONFIG.services.compute.cost - 1);
    expect(compute.page).toBe(page);
  });
});

// ======================================================== Node down (B8)

describe("Node down: the schedule", () => {
  it("unlocks at 5:00: until then a slot opens only a leak, from then any node on the request path can go down", () => {
    resetWorld({ gameMode: "survival" });
    const nodes = ["alb", "db", "s3", "monitor"].map((t) => place(t));
    STATE.pager.enabled = true;
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x5eed));
    expect(DOWN.unlockSec).toBe(300);
    expect(CONFIG.pager.unlockSec).toBe(180); // the leak stays at 3:00

    // A slot due just before 5:00 on a board with nothing that leaks: no page.
    STATE.elapsedGameTime = DOWN.unlockSec - DT;
    STATE.pager.nextPageAt = STATE.elapsedGameTime;
    updatePager(DT);
    expect(STATE.pager.pages).toEqual([]);
    expect(STATE.pager.nextPageAt).toBeGreaterThan(DOWN.unlockSec); // the slot passed

    // The same slot at 5:00: a Node down page, never on the Monitoring node.
    // It opens failing its health checks (C3): no outage until the pull.
    STATE.elapsedGameTime = DOWN.unlockSec;
    STATE.pager.nextPageAt = DOWN.unlockSec;
    const outages = STATE.resilience.outages;
    updatePager(DT);
    expect(STATE.pager.pages).toHaveLength(1);
    const [page] = STATE.pager.pages;
    expect(page.kind).toBe("down");
    expect(page.phase).toBe("warning");
    expect(nodes.slice(0, 3).map((n) => n.id)).toContain(page.serviceId);
    expect(STATE.resilience.outages).toBe(outages);

    // The real scheduler from a fresh clock: the slots at 3:00 and 4:00-4:20
    // find nothing, the first page is the first slot at or past 5:00.
    resetWorld({ gameMode: "survival" });
    ["alb", "db", "s3"].forEach((t) => place(t));
    STATE.pager.enabled = true;
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x1234));
    let first = null;
    for (let t = 0; t < 450 && first === null; t += DT) {
      STATE.elapsedGameTime += DT;
      updatePager(DT);
      if (STATE.pager.pages.length) first = { at: STATE.elapsedGameTime, page: STATE.pager.pages[0] };
    }
    expect(first.page.kind).toBe("down");
    expect(first.at).toBeGreaterThanOrEqual(DOWN.unlockSec - 1e-6);
    expect(first.at).toBeLessThanOrEqual(DOWN.unlockSec + CONFIG.pager.maxIntervalSec + DT);
  });

  it("mixes both kinds, never two pages on one node, and never takes down a node that carries no request", () => {
    // A board of every kind of target, the scheduler running for 25 minutes,
    // and a player who fixes each page 10 s after it opens (so every slot has
    // nodes to choose from). No traffic: the schedule alone.
    resetWorld({ money: 1e9, gameMode: "survival" });
    const types = ["compute", "container", "waf", "alb", "cache", "db", "s3", "search", "cdn", "sqs"];
    const excluded = ["monitor", "power", "dlq", "scheduler"];
    [...types, ...excluded].forEach((t) => place(t));
    STATE.pager.enabled = true;
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0xbeef));
    const opens = [];
    const seen = new Set();
    let maxPerNode = 0;
    for (let t = 0; t < 25 * 60; t += DT) {
      STATE.elapsedGameTime += DT;
      updatePager(DT);
      const perNode = {};
      for (const p of STATE.pager.pages) {
        perNode[p.serviceId] = (perNode[p.serviceId] || 0) + 1;
        const svc = STATE.services.find((x) => x.id === p.serviceId);
        if (!seen.has(p.id)) {
          seen.add(p.id);
          opens.push({ at: STATE.elapsedGameTime, kind: p.kind, type: svc.type });
        }
        if (STATE.elapsedGameTime - p.openedAt >= 10 && p.phase !== "repairing") {
          if (p.kind === "down") expect(repairNow(svc)).toBe(true);
          else expect(replaceNode(svc)).toBe(true);
        }
      }
      maxPerNode = Math.max(maxPerNode, ...Object.values(perNode), 0);
    }
    expect(maxPerNode).toBe(1);
    expect(opens.length).toBeGreaterThanOrEqual(15);
    const before = opens.filter((o) => o.at < DOWN.unlockSec);
    const after = opens.filter((o) => o.at >= DOWN.unlockSec);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((o) => o.kind === "leak")).toBe(true);
    const downs = after.filter((o) => o.kind === "down");
    const leaks = after.filter((o) => o.kind === "leak");
    // Both kinds, in about the 1:1 of CONFIG.pager.mix.
    expect(downs.length).toBeGreaterThanOrEqual(4);
    expect(leaks.length).toBeGreaterThanOrEqual(4);
    expect(leaks.every((o) => LEAK.types.includes(o.type))).toBe(true);
    expect(downs.some((o) => excluded.includes(o.type))).toBe(false);
    expect(new Set(downs.map((o) => o.type)).size).toBeGreaterThanOrEqual(3);
  });

  it("before 5:00 the mixed schedule is the leak-only one: same pages, same times, same draws", () => {
    // Pinned by the seed, the mixed schedule and the leak-only one (mix.down
    // 0) open the same pages at the same times until Node down unlocks; the
    // leak-only one never opens a Node down page at all.
    function opensOf(seed, leakOnlyRun) {
      const run = () => {
        resetWorld({ gameMode: "survival" });
        ["compute", "compute", "container", "db"].forEach((t) => place(t));
        STATE.pager.enabled = true;
        vi.spyOn(Math, "random").mockImplementation(mulberry32(seed));
        const opens = [];
        const seen = new Set();
        for (let t = 0; t < 700; t += DT) {
          STATE.elapsedGameTime += DT;
          updatePager(DT);
          for (const p of STATE.pager.pages) {
            if (seen.has(p.id)) continue;
            seen.add(p.id);
            const node = STATE.services.findIndex((x) => x.id === p.serviceId);
            opens.push({ at: STATE.elapsedGameTime, node, kind: p.kind });
          }
        }
        vi.restoreAllMocks();
        return opens;
      };
      return leakOnlyRun ? leakOnly(run) : run();
    }
    const leakOnlyOpens = opensOf(0x7777, true);
    const mixedOpens = opensOf(0x7777, false);
    const early = (opens) => opens.filter((o) => o.at < DOWN.unlockSec);
    expect(early(leakOnlyOpens).length).toBeGreaterThan(0);
    expect(early(mixedOpens)).toEqual(early(leakOnlyOpens));
    expect(leakOnlyOpens.every((o) => o.kind === "leak")).toBe(true);
    // The db, which only a Node down page can land on, is fair game in the
    // mixed run once a slot finds a node free after 5:00.
    expect(mixedOpens.map((o) => o.kind)).toContain("down");
  });

  it("goes down on any service but the four that carry no request of their own; one page per node", () => {
    const excluded = ["monitor", "power", "dlq", "scheduler"];
    expect([...DOWN.excludeTypes].sort()).toEqual([...excluded].sort());
    for (const type of Object.keys(CONFIG.services)) {
      expect(canGoDown({ type }), type).toBe(!excluded.includes(type));
    }
    resetWorld({ gameMode: "survival" });
    const monitor = place("monitor");
    const compute = place("compute");
    const db = place("db");
    expect(openDownPage(monitor)).toBeNull();
    expect(openLeakPage(compute)).not.toBeNull();
    expect(openDownPage(compute)).toBeNull(); // already paged
    expect(openDownPage(db)).not.toBeNull();
    expect(openDownPage(db)).toBeNull();
    expect(STATE.pager.pages).toHaveLength(2);
  });
});

describe("Node down: the warning, failing health checks before the pull (C3)", () => {
  it("serves normally for 20 s while three probes fail 10 s apart, then is pulled, the outage counted at the pull", () => {
    vi.useFakeTimers();
    const { compute } = survivalWorld({ rps: 5 });
    runFor(10);
    expect(DOWN.warningSec).toBe(20);
    const outages = STATE.resilience.outages;
    const served = STATE.requestsProcessed;
    const failures = totalFailures();
    const page = openDownPage(compute);
    expect(page).toMatchObject({ kind: "down", phase: "warning", offline: false, repair: null });
    expect(page.left).toBe(DOWN.warningSec);
    expect(downProbes(page)).toEqual({ failed: 1, of: 3 });
    // In rotation, at full capacity, nothing swept, no outage yet.
    const probesSeen = [];
    let pulledAt = null;
    for (let i = 0; i < Math.round((DOWN.warningSec + 1) / DT); i++) {
      if (page.phase === "warning") {
        expect(isRoutable(compute)).toBe(true);
        expect(pagerCapacityUnits(compute)).toBeNull();
        expect(compute.getEffectiveCapacity()).toBe(CONFIG.services.compute.capacity);
        expect(STATE.resilience.outages).toBe(outages);
        const n = downProbes(page).failed;
        if (probesSeen.at(-1)?.n !== n) probesSeen.push({ n, at: (i * DT).toFixed(1) });
      }
      tick();
      if (pulledAt === null && page.phase === "down") pulledAt = (i + 1) * DT;
    }
    // 1 of 3 at the open, 2 of 3 at 10 s; the third is the pull, at 20 s.
    expect(probesSeen).toEqual([
      { n: 1, at: "0.0" },
      { n: 2, at: "10.0" },
    ]);
    expect(pulledAt).toBeGreaterThanOrEqual(DOWN.warningSec - 1e-6);
    expect(pulledAt).toBeLessThanOrEqual(DOWN.warningSec + DT + 1e-6);
    expect(downProbes(page)).toEqual({ failed: 3, of: 3 });
    // It served through the warning.
    expect(STATE.requestsProcessed).toBeGreaterThan(served);
    // Pulled: today's down node, one outage, and the lone Compute's traffic
    // fails from then on.
    expect(page).toMatchObject({ phase: "down", offline: true });
    expect(isRoutable(compute)).toBe(false);
    expect(compute.getEffectiveCapacity()).toBe(0);
    expect(STATE.resilience.outages).toBe(outages + 1);
    const atPull = totalFailures();
    runFor(3);
    expect(totalFailures()).toBeGreaterThan(Math.max(atPull, failures));
  }, SHORT_TIMEOUT_MS);

  it("no failure on the lone Compute during the warning: the same 20 s with no page at all fail the same", () => {
    // The warning has NO effect on the node: the run is the same frame for
    // frame as one with no page, until the pull.
    vi.useFakeTimers();
    const trace = (paged) => {
      const { compute } = survivalWorld({ rps: 5 });
      runFor(10);
      if (paged) openDownPage(compute);
      const out = [];
      runFor(DOWN.warningSec - DT, () =>
        out.push([STATE.requestsProcessed, totalFailures(), compute.queue.length, compute.processing.length])
      );
      vi.restoreAllMocks();
      return out;
    };
    const quiet = trace(false);
    const paged = trace(true);
    expect(paged).toEqual(quiet);
  }, SHORT_TIMEOUT_MS);

  it("Repair now in the warning cancels the pull: a single point of failure never leaves rotation, 0 failures, no outage", () => {
    // The lone Compute of the reference board, at the price of today's
    // Repair now; the page closes 5 s after the press.
    vi.useFakeTimers();
    const { compute } = survivalWorld({ rps: 5 });
    runFor(10);
    const outages = STATE.resilience.outages;
    const failures = totalFailures();
    const page = openDownPage(compute);
    runFor(PAGER_BOT_REACT_SEC);
    const money = STATE.money;
    const repairs = STATE.finances.expenses.repairs;
    expect(canRepairNow(compute)).toBe(true);
    expect(repairNow(compute)).toBe(true);
    expect(STATE.money).toBe(money - repairNowCost(compute));
    expect(STATE.finances.expenses.repairs).toBe(repairs + repairNowCost(compute));
    expect(page).toMatchObject({ phase: "repairing", repair: "now", offline: false });
    // Nothing more to do: no second charge, no slow repair to pull it.
    expect(canRepairNow(compute)).toBe(false);
    expect(repairNow(compute)).toBe(false);
    expect(repairSlowly(compute)).toBe(false);
    let closedAt = null;
    let healthAtClose = null;
    for (let i = 0; i < Math.round((DOWN.warningSec + 10) / DT); i++) {
      expect(isRoutable(compute)).toBe(true);
      tick();
      if (closedAt === null && !compute.page) {
        closedAt = (i + 1) * DT;
        healthAtClose = compute.health;
      }
    }
    expect(closedAt).toBeGreaterThanOrEqual(DOWN.repairNowSec - 1e-6);
    expect(closedAt).toBeLessThanOrEqual(DOWN.repairNowSec + DT + 1e-6);
    expect(page.closed).toBe("repair");
    expect(totalFailures()).toBe(failures);
    expect(STATE.resilience.outages).toBe(outages);
    expect(STATE.pager.stats.fixed).toBe(1);
    expect(healthAtClose).toBe(100); // repaired: fresh, as after a pull
  }, SHORT_TIMEOUT_MS);

  it("Repair slowly in the warning pulls the node at once: offline, what was on it ends, the outage counted, back in 60 s", () => {
    vi.useFakeTimers();
    const { compute } = survivalWorld({ rps: 5 });
    runFor(10);
    const outages = STATE.resilience.outages;
    const page = openDownPage(compute);
    runFor(3);
    expect(STATE.resilience.outages).toBe(outages);
    const repairs = STATE.finances.expenses.repairs;
    expect(repairSlowly(compute)).toBe(true);
    expect(STATE.finances.expenses.repairs).toBe(repairs); // free
    expect(page).toMatchObject({ phase: "repairing", repair: "slow", offline: true });
    expect(page.left).toBe(DOWN.repairSlowSec); // one clock, from the press
    expect(isRoutable(compute)).toBe(false);
    expect(STATE.resilience.outages).toBe(outages + 1);
    expect(compute.queue).toHaveLength(0);
    expect(compute.processing).toHaveLength(0);
    expect(STATE.requests.some((r) => r.isMoving && r.target === compute)).toBe(false);
    let backAt = null;
    for (let i = 0; i < Math.round((DOWN.repairSlowSec + 1) / DT) && compute.page; i++) {
      tick();
      if (!compute.page) backAt = (i + 1) * DT;
    }
    expect(backAt).toBeGreaterThanOrEqual(DOWN.repairSlowSec - 1e-6);
    expect(backAt).toBeLessThanOrEqual(DOWN.repairSlowSec + DT + 1e-6);
    expect(STATE.resilience.outages).toBe(outages + 1);
  }, SHORT_TIMEOUT_MS);

  it("left alone it is pulled; Repair now is refused without the money and the pull comes all the same", () => {
    const { compute } = survivalWorld();
    const page = openDownPage(compute);
    STATE.money = repairNowCost(compute) - 1;
    expect(repairNow(compute)).toBe(false);
    expect(STATE.money).toBe(repairNowCost(compute) - 1);
    expect(page.phase).toBe("warning");
    runFor(DOWN.warningSec + DT);
    expect(page.phase).toBe("down");
    expect(isRoutable(compute)).toBe(false);
    // The leak's fixes are not this page's, in the warning either.
    const { db } = survivalWorld();
    const p2 = openDownPage(db);
    expect(restartNode(db)).toBe(false);
    expect(replaceNode(db)).toBe(false);
    expect(p2.phase).toBe("warning");
  });

  it("every type that could go down still can: the warning on each, no exemption for managed types", () => {
    resetWorld({ money: 1e9, gameMode: "survival" });
    STATE.pager.enabled = true;
    STATE.pager.nextPageAt = Infinity;
    const types = Object.keys(CONFIG.services).filter((t) => !DOWN.excludeTypes.includes(t));
    for (const type of types) {
      const node = place(type);
      const page = openDownPage(node);
      expect(page?.phase, type).toBe("warning");
    }
    runFor(DOWN.warningSec + DT);
    expect(STATE.pager.pages.every((p) => p.phase === "down")).toBe(true);
    expect(STATE.resilience.outages).toBe(types.length);
  });

  it("the test hook opens a page already pulled, as Node down opened before the warning", () => {
    const { db } = survivalWorld();
    const outages = STATE.resilience.outages;
    const page = openDownPage(db, { pulled: true });
    expect(page).toMatchObject({ kind: "down", phase: "down", left: 0, offline: true, repair: null });
    expect(STATE.resilience.outages).toBe(outages + 1);
    expect(isRoutable(db)).toBe(false);
  });
});

describe("Node down: the node", () => {
  it("once pulled it is offline, and nothing but a repair brings it back", () => {
    vi.useFakeTimers(); // failRequest fades out on a 500 ms timer
    const { compute } = survivalWorld({ rps: 5 });
    runFor(10);
    const outages = STATE.resilience.outages;
    const page = openDownPage(compute, { pulled: true });
    expect(page.kind).toBe("down");
    expect(page.phase).toBe("down");
    expect(page.offline).toBe(true);
    expect(compute.getEffectiveCapacity()).toBe(0);
    expect(pagerCapacityUnits(compute)).toBe(0);
    expect(isRoutable(compute)).toBe(false);
    // One outage, counted at the pull.
    expect(STATE.resilience.outages).toBe(outages + 1);
    // What was on it, or on its way to it, ended with it.
    expect(compute.queue).toHaveLength(0);
    expect(compute.processing).toHaveLength(0);
    expect(STATE.requests.some((r) => r.isMoving && r.target === compute)).toBe(false);

    // Left alone for 200 s it stays down, and nothing waits on it.
    const failuresBefore = totalFailures();
    runFor(200, () => {
      expect(compute.queue).toHaveLength(0);
      expect(compute.processing).toHaveLength(0);
    });
    expect(compute.page).toBe(page);
    expect(page.phase).toBe("down");
    expect(isRoutable(compute)).toBe(false);
    expect(STATE.resilience.outages).toBe(outages + 1);
    // The lone Compute: the ALB has nowhere else to send it.
    expect(totalFailures() - failuresBefore).toBeGreaterThan(300);
    expect(STATE.failuresByReason[FAIL_REASONS.NO_ROUTE]).toBeGreaterThan(300);
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeUndefined();

    // Repair and auto-repair restore HEALTH; neither touches the page, and
    // the leak's fixes are not this page's.
    compute.health = 50;
    compute.repair();
    STATE.autoRepairEnabled = true;
    compute.health = 20;
    processAutoRepair(DT);
    expect(restartNode(compute)).toBe(false);
    expect(replaceNode(compute)).toBe(false);
    expect(compute.page).toBe(page);
    expect(STATE.pager.stats.fixed).toBe(0);
  }, SHORT_TIMEOUT_MS);

  it("Repair now costs what the health Repair costs, and the node is back 5 s later, fresh", () => {
    const { compute } = survivalWorld({ rps: 5 });
    runFor(5);
    // The health Repair's price, as Service.repair() charges it.
    const pct = CONFIG.survival.degradation.repairCostPercent;
    const cost = repairNowCost(compute);
    expect(cost).toBe(Math.ceil(CONFIG.services.compute.cost * pct));
    compute.health = 50;
    let money = STATE.money;
    expect(compute.repair()).toBe(true);
    expect(money - STATE.money).toBe(cost);

    const page = openDownPage(compute, { pulled: true });
    runFor(3);
    compute.health = 35;
    compute.breakerState = "open"; // tripped before it went down
    money = STATE.money;
    const repairs = STATE.finances.expenses.repairs;
    expect(canRepairNow(compute)).toBe(true);
    expect(repairNow(compute)).toBe(true);
    expect(STATE.money).toBe(money - cost);
    expect(STATE.finances.expenses.repairs).toBe(repairs + cost);
    expect(page.phase).toBe("repairing");
    expect(page.repair).toBe("now");
    expect(isRoutable(compute)).toBe(false); // still down while it is repaired
    // Nothing more to buy: no second charge, and no slow repair on top.
    expect(canRepairNow(compute)).toBe(false);
    expect(repairNow(compute)).toBe(false);
    expect(repairSlowly(compute)).toBe(false);
    expect(STATE.money).toBe(money - cost);

    let backAt = null;
    for (let i = 0; i < 100 && compute.page; i++) {
      tick();
      if (!compute.page) backAt = (i + 1) * DT;
    }
    expect(backAt).toBeGreaterThanOrEqual(DOWN.repairNowSec - 1e-6);
    expect(backAt).toBeLessThanOrEqual(DOWN.repairNowSec + DT + 1e-6);
    expect(page.closed).toBe("repair");
    expect(isRoutable(compute)).toBe(true);
    expect(compute.getEffectiveCapacity()).toBe(CONFIG.services.compute.capacity);
    expect(compute.health).toBe(100);
    expect(compute.breakerState).toBe("closed");
    expect(STATE.pager.stats.fixed).toBe(1);
    expect(STATE.pager.stats.fixSecTotal).toBeCloseTo(3 + DOWN.repairNowSec, 0);
  });

  it("Repair now is refused without the money, and the node stays down", () => {
    const { compute } = survivalWorld();
    const page = openDownPage(compute, { pulled: true });
    STATE.money = repairNowCost(compute) - 1;
    expect(repairNow(compute)).toBe(false);
    expect(STATE.money).toBe(repairNowCost(compute) - 1);
    expect(page.phase).toBe("down");
    expect(compute.page).toBe(page);
  });

  it("Repair slowly is free and takes 60 s; paying then speeds it up, while more than 5 s are left", () => {
    const { compute } = survivalWorld({ rps: 5 });
    expect(DOWN.repairSlowSec).toBe(60);
    expect(DOWN.repairNowSec).toBe(5);
    const until = (cap) => {
      let t = 0;
      while (compute.page && t < cap) {
        tick();
        t += DT;
      }
      return t;
    };

    // Free, 60 s. (Money moves with traffic and upkeep; the repairs ledger
    // is what a repair is charged to.)
    const repairs = () => STATE.finances.expenses.repairs;
    let page = openDownPage(compute, { pulled: true });
    const spent = repairs();
    expect(repairSlowly(compute)).toBe(true);
    expect(repairs()).toBe(spent);
    expect(page.phase).toBe("repairing");
    expect(page.repair).toBe("slow");
    expect(repairSlowly(compute)).toBe(false); // already under way
    const slow = until(100);
    expect(slow).toBeGreaterThanOrEqual(DOWN.repairSlowSec - 1e-6);
    expect(slow).toBeLessThanOrEqual(DOWN.repairSlowSec + DT + 1e-6);
    expect(page.closed).toBe("repair");
    expect(repairs()).toBe(spent);

    // Slow, then paid at 30 s: back 5 s after the payment.
    page = openDownPage(compute, { pulled: true });
    repairSlowly(compute);
    runFor(30);
    expect(canRepairNow(compute)).toBe(true);
    expect(repairNow(compute)).toBe(true);
    expect(repairs()).toBe(spent + repairNowCost(compute));
    expect(page.left).toBe(DOWN.repairNowSec);
    const rest = until(100);
    expect(rest).toBeLessThanOrEqual(DOWN.repairNowSec + DT + 1e-6);
    expect(page.closed).toBe("repair");

    // With 5 s or less left, paying would buy nothing: refused, not charged.
    page = openDownPage(compute, { pulled: true });
    repairSlowly(compute);
    runFor(DOWN.repairSlowSec - 4);
    const m = STATE.money;
    expect(canRepairNow(compute)).toBe(false);
    expect(repairNow(compute)).toBe(false);
    expect(STATE.money).toBe(m);
    expect(repairs()).toBe(spent + repairNowCost(compute));
    until(10);
    expect(page.closed).toBe("repair");
  }, SHORT_TIMEOUT_MS);

  it("a leak page takes neither repair, and a demolished down node's page is dropped", () => {
    const { compute, db } = survivalWorld();
    openLeakPage(compute);
    expect(canRepairNow(compute)).toBe(false);
    expect(repairNow(compute)).toBe(false);
    expect(repairSlowly(compute)).toBe(false);

    const page = openDownPage(db, { pulled: true });
    deleteObject(db.id);
    tick();
    expect(page.closed).toBe("dropped");
    expect(STATE.pager.pages.map((p) => p.kind)).toEqual(["leak"]);
    expect(STATE.pager.stats.fixed).toBe(0);
  });
});

describe("Node down: routing decides what it costs (the lesson)", () => {
  // The reference board with its Compute at tier 2, which carries the load
  // alone, and the same board plus a second tier-2 Compute wired exactly like
  // the first: N+1. (Two tier-1 Computes are not redundant at 5 rps: either
  // alone overflows now and then.)
  function loneCompute() {
    const nodes = buildReferenceBoard();
    nodes.compute.upgrade();
    return nodes;
  }
  function computePair() {
    const nodes = loneCompute();
    const twin = place("compute");
    twin.upgrade();
    connect(nodes.alb, twin);
    for (const x of [nodes.cache, nodes.db, nodes.s3, nodes.search]) connect(twin, x);
    return { ...nodes, twin };
  }
  // The reference board plus a second ALB behind the WAF, in front of the
  // same Compute.
  function albPair() {
    const nodes = buildReferenceBoard();
    const alb2 = place("alb");
    connect(nodes.waf, alb2);
    connect(alb2, nodes.compute);
    return { ...nodes, alb2 };
  }

  // Failures from the frame after `role` goes down until 5 s after the
  // repair `how` brings it back. The moment of the failure is left out: what
  // was on the node then ended with it, on every board alike. The node goes
  // down pulled (the test hook): this is the lesson after the pull, the
  // warning's own tests are above.
  function lossDuringRepair(board, role, how) {
    vi.useFakeTimers();
    const nodes = survivalWorld({ rps: 5, board });
    runFor(20);
    const node = nodes[role];
    expect(openDownPage(node, { pulled: true })).not.toBeNull();
    tick();
    const before = totalFailures();
    expect(how(node)).toBe(true);
    runFor(DOWN.repairSlowSec + 5);
    expect(node.page).toBeNull();
    return { loss: totalFailures() - before, spare: hasRedundantSibling(node) };
  }

  it("a redundant Compute pair loses nothing on the free repair; the lone Compute fails traffic until it is back", () => {
    const pair = lossDuringRepair(computePair, "compute", repairSlowly);
    expect(pair.spare).toBe(true);
    expect(pair.loss).toBe(0);
    const lone = lossDuringRepair(loneCompute, "compute", repairSlowly);
    expect(lone.spare).toBe(false);
    expect(lone.loss).toBeGreaterThan(100);
    // Paying is how a single point of failure makes it shorter.
    const paid = lossDuringRepair(loneCompute, "compute", repairNow);
    expect(paid.loss).toBeGreaterThan(0);
    expect(paid.loss).toBeLessThan(lone.loss / 5);
  }, SHORT_TIMEOUT_MS);

  it("a redundant ALB pair loses nothing on the free repair; the lone ALB fails traffic until it is back", () => {
    const pair = lossDuringRepair(albPair, "alb", repairSlowly);
    expect(pair.spare).toBe(true);
    expect(pair.loss).toBe(0);
    const lone = lossDuringRepair(buildReferenceBoard, "alb", repairSlowly);
    expect(lone.spare).toBe(false);
    expect(lone.loss).toBeGreaterThan(100);
  }, SHORT_TIMEOUT_MS);

  it("a dead front door is closed: the only WAF fails what reaches it, and an attack on it is removed, not a breach", () => {
    vi.useFakeTimers();
    const { waf } = survivalWorld({ rps: 10 });
    runFor(10);
    openDownPage(waf, { pulled: true });
    const breaches = STATE.failures.MALICIOUS;
    const blocked = STATE.score.maliciousBlocked;
    const noRoute = STATE.failuresByReason[FAIL_REASONS.NO_ROUTE] || 0;
    runFor(10, () => expect(waf.queue).toHaveLength(0));
    expect(STATE.failures.MALICIOUS).toBe(breaches);
    expect(STATE.score.maliciousBlocked).toBe(blocked);
    expect(STATE.failuresByReason[FAIL_REASONS.BREACH]).toBeUndefined();
    expect(STATE.failuresByReason[FAIL_REASONS.NO_ROUTE] - noRoute).toBeGreaterThan(30);
  });
});

describe("Node down: what was on the node ends, never in a DLQ", () => {
  it("fails through failRequest directly: a DLQ wired to the node catches nothing", () => {
    vi.useFakeTimers();
    const { compute } = survivalWorld({ rps: 0 });
    const dlq = place("dlq");
    connect(compute, dlq);
    const reqs = [];
    for (let i = 0; i < 12; i++) {
      const r = new Request("READ");
      STATE.requests.push(r);
      compute.queue.push(r);
      reqs.push(r);
    }
    compute.processQueue();
    expect(compute.processing.length).toBeGreaterThan(0);
    expect(compute.queue.length).toBeGreaterThan(0);
    openDownPage(compute, { pulled: true });
    expect(reqs.every((r) => r.failed)).toBe(true);
    expect(dlq.parked ?? []).toHaveLength(0);
    expect(STATE.failuresByReason[FAIL_REASONS.NO_ROUTE]).toBe(12);
    vi.advanceTimersByTime(1000);
    expect(STATE.requests).toHaveLength(0);
  });

  it("the tick-nodes' backlogs end too: a Stream's partitions, a GPU's batch, an Inference Gateway's entries", () => {
    vi.useFakeTimers();
    resetWorld({ money: 1e9, gameMode: "survival" });
    STATE.pager.enabled = true;
    STATE.pager.nextPageAt = Infinity;
    const stream = place("stream");
    const gpu = place("gpu");
    const infgw = place("infgw");
    const make = (type) => {
      const r = new Request(type);
      STATE.requests.push(r);
      return r;
    };
    const held = [];
    for (let i = 0; i < 4; i++) {
      const r = make("WRITE");
      stream.queue.push(r);
      held.push(r);
    }
    stream.update(0); // ingest: the records move into its partitions
    expect(stream.partitions.flat()).toHaveLength(4);
    for (let i = 0; i < 3; i++) {
      const r = make("INFERENCE");
      gpu.batch.push(r);
      held.push(r);
    }
    for (let i = 0; i < 2; i++) {
      const r = make("INFERENCE");
      infgw.pending.push({ req: r, enqueuedAt: 0 });
      held.push(r);
    }
    for (const node of [stream, gpu, infgw]) expect(openDownPage(node, { pulled: true })).not.toBeNull();
    expect(held.every((r) => r.failed)).toBe(true);
    expect(stream.partitions.flat()).toHaveLength(0);
    expect(gpu.batch).toHaveLength(0);
    expect(infgw.pending).toHaveLength(0);
    vi.advanceTimersByTime(1000);
    expect(STATE.requests).toHaveLength(0);
  });
});

describe("the down battery: 20 rps for 120 s with Node down on eight nodes", () => {
  it("every request on a down node, or on its way to one, ends in finishRequest, failRequest or removeRequest", () => {
    // The cardinal invariant on the Node down page. The reference board plus
    // a second Compute (B) and a second ALB (L2), on a fixed script:
    //   B     down at 0 (redundant), Repair slowly at 2 (back at 62)
    //   L2    down at 10 (redundant), Repair now at 15 (back at 20)
    //   WAF   down at 30 (the only front door: traffic flies to it and ends
    //         there, an attack removed), Repair now at 33 (back at 38)
    //   cache down at 45, Repair slowly at once (back at 105)
    //   db    down at 70, Repair now at 75 (back at 80)
    //   search down at 85, demolished at 90 (its page dropped)
    //   s3    down at 95 while A leaks (page at 95), Replace A at 100,
    //         Repair slowly s3 at 100 (still down at the end of the script)
    //   cdn   down at 110, Repair now at 110 (back at 115)
    // Then traffic stops and the world must drain to nothing, every spawned
    // request counted exactly once: served, failed, blocked, removed on a
    // down node (an attack), or removed with the demolished node.
    vi.useFakeTimers();
    const board = () => {
      const nodes = buildReferenceBoard();
      const b = place("compute");
      connect(nodes.alb, b);
      for (const x of [nodes.cache, nodes.db, nodes.s3, nodes.search]) connect(b, x);
      const l2 = place("alb");
      connect(nodes.waf, l2);
      connect(l2, nodes.compute);
      connect(l2, b);
      return { ...nodes, a: nodes.compute, b, l2 };
    };
    const n = survivalWorld({ rps: 20, board });

    // Attacks a down node removes: counted here, as the pager meets them.
    let removedAttacks = 0;
    let removedDemolish = 0;
    // What the frame's sweep catches: the queue and the jobs.
    const attacksOn = (node) =>
      [...node.queue, ...node.processing.map((job) => job.req)].filter(
        (r) => r.type === "MALICIOUS"
      ).length;
    // The page's open also ends what is flying to the node.
    const attacksFlyingTo = (node) =>
      STATE.requests.filter((r) => r.isMoving && r.target === node && r.type === "MALICIOUS")
        .length;
    // Each goes down already pulled (C3's test hook): this battery is the
    // pulled node's; the warning battery below covers the pull itself.
    const down = (node) => {
      removedAttacks += attacksOn(node) + attacksFlyingTo(node);
      expect(openDownPage(node, { pulled: true })).not.toBeNull();
    };
    const script = {
      0: () => down(n.b),
      2: () => expect(repairSlowly(n.b)).toBe(true),
      10: () => down(n.l2),
      15: () => expect(repairNow(n.l2)).toBe(true),
      30: () => down(n.waf),
      33: () => expect(repairNow(n.waf)).toBe(true),
      45: () => {
        down(n.cache);
        expect(repairSlowly(n.cache)).toBe(true);
      },
      70: () => down(n.db),
      75: () => expect(repairNow(n.db)).toBe(true),
      85: () => down(n.search),
      90: () => {
        removedDemolish += new Set([
          ...n.search.queue,
          ...n.search.processing.map((job) => job.req),
          ...STATE.requests.filter((r) => r.target === n.search),
        ]).size;
        deleteObject(n.search.id);
      },
      95: () => {
        down(n.s3);
        expect(openLeakPage(n.a)).not.toBeNull();
      },
      100: () => {
        expect(replaceNode(n.a)).toBe(true);
        expect(repairSlowly(n.s3)).toBe(true);
      },
      110: () => {
        down(n.cdn);
        expect(repairNow(n.cdn)).toBe(true);
      },
    };

    let spawned = 0;
    const realSpawn = spawnRequest;
    const seen = { downWithTraffic: 0, attacks: 0 };
    for (let i = 0; i < 1200; i++) {
      const t = Math.round(i * DT * 10) / 10;
      if (script[t]) script[t]();
      // The frame, by hand, so the spawn can be counted; same order as tick().
      STATE.elapsedGameTime += DT;
      STATE.services.forEach((s) => s.update(DT));
      STATE.requests.slice().forEach((r) => r.update(DT));
      STATE.spawnTimer += DT;
      while (STATE.spawnTimer >= 1 / STATE.currentRPS) {
        STATE.spawnTimer -= 1 / STATE.currentRPS;
        realSpawn();
        spawned++;
      }
      STATE.reputation = Math.min(100, STATE.reputation);
      // What landed on a down node this frame ends in the pager's sweep.
      for (const p of STATE.pager.pages) {
        if (p.kind !== "down") continue;
        const node = STATE.services.find((s) => s.id === p.serviceId);
        if (!node) continue;
        const attacks = attacksOn(node);
        removedAttacks += attacks;
        seen.attacks += attacks;
        if (node.queue.length) seen.downWithTraffic++;
      }
      updatePager(DT);
      vi.advanceTimersByTime(DT * 1000);
    }
    // The WAF's 3 s down took traffic (no other front door), attacks among it.
    expect(seen.downWithTraffic).toBeGreaterThan(0);
    expect(removedAttacks).toBeGreaterThan(0);
    expect(STATE.failuresByReason[FAIL_REASONS.BREACH]).toBeUndefined();
    // B, L2, WAF, cache, db, cdn repaired; A replaced; search dropped; s3
    // still under its slow repair.
    expect(STATE.pager.stats.fixed).toBe(7);
    expect(STATE.pager.pages.map((p) => p.kind)).toEqual(["down"]);
    expect(STATE.resilience.outages).toBe(8); // the leak is not an outage

    // Let s3 come back, then stop the traffic and drain.
    STATE.currentRPS = 0;
    for (let i = 0; i < 700; i++) tick();
    vi.advanceTimersByTime(2000);
    expect(STATE.pager.pages).toEqual([]);

    expect(STATE.requests).toHaveLength(0);
    for (const s of STATE.services) {
      expect(s.queue, `${s.type} queue`).toHaveLength(0);
      expect(s.processing, `${s.type} processing`).toHaveLength(0);
      expect(s.incomingCount, `${s.type} incoming`).toBe(0);
    }
    const blocked =
      STATE.score.maliciousBlocked / CONFIG.survival.SCORE_POINTS.MALICIOUS_BLOCKED_SCORE;
    expect(spawned).toBeGreaterThan(2000);
    expect(STATE.requestsProcessed + totalFailures() + blocked + removedAttacks + removedDemolish).toBe(
      spawned
    );
  }, SHORT_TIMEOUT_MS);
});

describe("the warning battery (C3): 20 rps for 120 s with Node down pages in their warning on seven nodes", () => {
  it("through the warning, the pull, a repair in place and a demolish, every request ends in finishRequest, failRequest or removeRequest", () => {
    // The cardinal invariant across the pull itself. The down battery's
    // board (a second Compute B, a second ALB L2), every page opened the way
    // the scheduler opens it (its warning), on a fixed script:
    //   B      page at 0, Repair slowly at 3 (pulled then; back at 63)
    //   L2     page at 10, left alone: pulled at 30, Repair now at 32 (back at 37)
    //   WAF    page at 40, Repair now at 45: repaired in place (closes at 50)
    //   cache  page at 55, left alone: pulled at 75, Repair slowly at 76
    //   db     page at 80, demolished at 85, still in its warning
    //   cdn    page at 90, Repair now at 92: in place (closes at 97)
    //   s3     page at 98 while A leaks (page at 98), Replace A at 105,
    //          pulled at 118, Repair slowly at 119 (back after the script)
    // Then traffic stops and the world drains to nothing, every spawned
    // request counted once: served, failed, blocked, removed on a pulled
    // node (an attack), or removed with the demolished node.
    vi.useFakeTimers();
    const board = () => {
      const nodes = buildReferenceBoard();
      const b = place("compute");
      connect(nodes.alb, b);
      for (const x of [nodes.cache, nodes.db, nodes.s3, nodes.search]) connect(b, x);
      const l2 = place("alb");
      connect(nodes.waf, l2);
      connect(l2, nodes.compute);
      connect(l2, b);
      return { ...nodes, a: nodes.compute, b, l2 };
    };
    const n = survivalWorld({ rps: 20, board });

    let removedAttacks = 0;
    let removedDemolish = 0;
    const attacksOn = (node) =>
      [...node.queue, ...node.processing.map((job) => job.req)].filter((r) => r.type === "MALICIOUS").length;
    const attacksFlyingTo = (node) =>
      STATE.requests.filter((r) => r.isMoving && r.target === node && r.type === "MALICIOUS").length;
    // A pull ends what is on the node and what flies to it: attacks removed.
    const pulling = (node) => {
      removedAttacks += attacksOn(node) + attacksFlyingTo(node);
    };
    const page = (node) => expect(openDownPage(node)?.phase).toBe("warning");
    const script = {
      0: () => page(n.b),
      3: () => {
        pulling(n.b);
        expect(repairSlowly(n.b)).toBe(true);
      },
      10: () => page(n.l2),
      32: () => expect(repairNow(n.l2)).toBe(true),
      40: () => page(n.waf),
      45: () => {
        expect(repairNow(n.waf)).toBe(true);
        expect(n.waf.page.offline).toBe(false);
      },
      55: () => page(n.cache),
      76: () => expect(repairSlowly(n.cache)).toBe(true),
      80: () => page(n.db),
      85: () => {
        expect(n.db.page.phase).toBe("warning");
        removedDemolish += new Set([
          ...n.db.queue,
          ...n.db.processing.map((job) => job.req),
          ...STATE.requests.filter((r) => r.target === n.db),
        ]).size;
        deleteObject(n.db.id);
      },
      90: () => page(n.cdn),
      92: () => expect(repairNow(n.cdn)).toBe(true),
      98: () => {
        page(n.s3);
        expect(openLeakPage(n.a)).not.toBeNull();
      },
      105: () => expect(replaceNode(n.a)).toBe(true),
      119: () => {
        expect(n.s3.page.phase).toBe("down");
        expect(repairSlowly(n.s3)).toBe(true);
      },
    };

    let spawned = 0;
    const realSpawn = spawnRequest;
    const seen = { pulls: 0, inRotationFrames: 0 };
    // One frame by hand, as the down battery plays it, so the spawn and what
    // a pulled node removes can be counted.
    const frame = () => {
      STATE.elapsedGameTime += DT;
      STATE.services.forEach((s) => s.update(DT));
      STATE.requests.slice().forEach((r) => r.update(DT));
      STATE.spawnTimer += DT;
      while (STATE.currentRPS > 0 && STATE.spawnTimer >= 1 / STATE.currentRPS) {
        STATE.spawnTimer -= 1 / STATE.currentRPS;
        realSpawn();
        spawned++;
      }
      STATE.reputation = Math.min(100, STATE.reputation);
      for (const p of STATE.pager.pages) {
        if (p.kind !== "down") continue;
        const node = STATE.services.find((s) => s.id === p.serviceId);
        if (!node) continue;
        if (p.offline) {
          removedAttacks += attacksOn(node); // the frame's sweep
        } else if (p.phase === "warning" && p.left - DT <= 0) {
          pulling(node); // the warning runs out in this frame's updatePager
          seen.pulls++;
        } else {
          seen.inRotationFrames++;
        }
      }
      updatePager(DT);
      vi.advanceTimersByTime(DT * 1000);
    };
    for (let i = 0; i < 1200; i++) {
      const t = Math.round(i * DT * 10) / 10;
      if (script[t]) script[t]();
      frame();
    }
    // Three pulls by the clock (L2, cache, s3), the WAF and the CDN repaired
    // in place, and frames with a page open on a node still serving.
    expect(seen.pulls).toBe(3);
    expect(seen.inRotationFrames).toBeGreaterThan(500);
    expect(STATE.failuresByReason[FAIL_REASONS.BREACH]).toBeUndefined();
    // B, L2, WAF and cdn repaired; A replaced; db dropped; the cache and s3
    // under their slow repairs. Outages: B, L2, cache and s3 were pulled; the
    // WAF and the CDN never left rotation, the db was demolished in its
    // warning.
    expect(STATE.pager.pages.map((p) => [STATE.services.find((x) => x.id === p.serviceId).type, p.phase])).toEqual([
      ["cache", "repairing"],
      ["s3", "repairing"],
    ]);
    expect(STATE.pager.stats.fixed).toBe(5);
    expect(STATE.resilience.outages).toBe(4);

    // Let the cache and s3 come back, then stop the traffic and drain.
    STATE.currentRPS = 0;
    for (let i = 0; i < 700; i++) frame();
    expect(STATE.pager.stats.fixed).toBe(7);
    vi.advanceTimersByTime(2000);
    expect(STATE.pager.pages).toEqual([]);
    expect(STATE.requests).toHaveLength(0);
    for (const s of STATE.services) {
      expect(s.queue, `${s.type} queue`).toHaveLength(0);
      expect(s.processing, `${s.type} processing`).toHaveLength(0);
      expect(s.incomingCount, `${s.type} incoming`).toBe(0);
    }
    const blocked = STATE.score.maliciousBlocked / CONFIG.survival.SCORE_POINTS.MALICIOUS_BLOCKED_SCORE;
    expect(spawned).toBeGreaterThan(2000);
    expect(STATE.requestsProcessed + totalFailures() + blocked + removedAttacks + removedDemolish).toBe(spawned);
  }, SHORT_TIMEOUT_MS);
});

describe("Node down: failover_proven under On Call", () => {
  // redundantOnCallBoard (by onCallBoard, below): the redundancy the lesson
  // asks for.

  it("the real scheduler takes a redundant ALB down, PagerBot's free repair pulls it, and the trophy is earned at the pull at 90+", () => {
    // Random events off, so the pager is the only source of an outage, and
    // PagerBot answers every page (it lets no leak reach its crash). Traced:
    // on this seed the first Node down page lands on one ALB of the pair at
    // 5:10.3 and fails its health checks; PagerBot answers at 5:16 with
    // Repair slowly (its sibling is spare), which pulls it (C3: the outage
    // is counted at the pull, never at the page), and failover_proven
    // unlocks on the next poll with reputation at 97.3. The ALB is back at
    // 6:16.1. Before C3 the page pulled it at once (unlock at 98.8). The run
    // stops at 6:17: the next page, Node down on a Compute at 6:12.9, is
    // pulled by the same free repair at 6:18.1 and its sibling fleet takes
    // reputation to 84.5 by 6:30 while its ASG catches up; that is a second
    // outage and not this replay's.
    const KEY = "serverSurvivalAchievements";
    globalThis.localStorage.removeItem(KEY);
    achievements._reloadForTests();
    let unlockedAt = null;
    let repAtUnlock = null;
    let firstDown = null;
    let pulledAt = null;
    try {
      const r = withRandomEvents(false, () =>
        runSurvival({
          seed: 0xabcd,
          capSec: 6 * 60 + 17,
          board: redundantOnCallBoard,
          autoRepair: true,
          money: 2000,
          pager: true,
          bot: PagerBot,
          onFrame: (state, n) => {
            if (n === 1) achievements.onSessionStart();
            achievements.tick(SURVIVAL_DT);
            if (!firstDown) firstDown = state.pager.pages.find((p) => p.kind === "down") || null;
            if (firstDown && pulledAt === null && firstDown.offline) pulledAt = state.elapsedGameTime;
            if (unlockedAt === null && achievements.isUnlocked("failover_proven")) {
              unlockedAt = state.elapsedGameTime;
              repAtUnlock = state.reputation;
            }
          },
        })
      );
      expect(r.survived).toBe(true);
      expect(firstDown).not.toBeNull();
      const node = STATE.services.find((s) => s.id === firstDown.serviceId);
      expect(node.type).toBe("alb");
      expect(firstDown.closed).toBe("repair");
      expect(r.decisions.map((d) => d.kind)).toContain("repair-slow");
      expect(r.decisions.map((d) => d.kind)).not.toContain("repair-now");
      // Pulled by PagerBot's answer, inside the warning, not by the page.
      expect(pulledAt).toBeGreaterThanOrEqual(firstDown.openedAt + PAGER_BOT_REACT_SEC - 1e-6);
      expect(pulledAt).toBeLessThan(firstDown.openedAt + DOWN.warningSec);
      // The trophy, from that pull: no crash (PagerBot), no random event.
      expect(r.pages.crashes).toBe(0);
      expect(STATE.resilience.outages).toBe(1);
      expect(unlockedAt).toBeGreaterThanOrEqual(pulledAt);
      expect(unlockedAt).toBeLessThan(pulledAt + 1);
      expect(repAtUnlock).toBeGreaterThanOrEqual(90);
      // ...and it rode the failure out: the free repair cost nothing visible.
      expect(r.minReputation).toBeGreaterThan(90);
    } finally {
      globalThis.localStorage.removeItem(KEY);
      achievements._reloadForTests();
    }
  }, SHORT_TIMEOUT_MS);
});

describe("Classic is untouched by Node down", () => {
  it("no switch, no page of either kind; the random events are the four they were, SERVICE_OUTAGE as before", () => {
    expect(CONFIG.survival.randomEvents.types).toEqual([
      "COST_SPIKE",
      "CAPACITY_DROP",
      "TRAFFIC_BURST",
      "SERVICE_OUTAGE",
    ]);
    // A Classic survival run (the pager off, as resetGame leaves it without
    // the preview switch) past both unlocks: nothing opens.
    resetWorld({ gameMode: "survival" });
    expect(STATE.pager.enabled).toBe(false);
    ["compute", "alb", "db", "waf"].forEach((t) => place(t));
    for (let t = 0; t < 8 * 60; t += DT) {
      STATE.elapsedGameTime += DT;
      updatePager(DT);
    }
    expect(STATE.pager.stats.opened).toBe(0);
    expect(STATE.services.some((s) => s.page)).toBe(false);
    // SERVICE_OUTAGE still takes its node out the old way: isDisabled, an
    // outage on the counter, no page.
    const outages = STATE.resilience.outages;
    triggerRandomEvent("SERVICE_OUTAGE");
    const target = STATE.services.find((s) => s.isDisabled);
    expect(target).toBeDefined();
    expect(target.page ?? null).toBeNull();
    expect(STATE.resilience.outages).toBe(outages + 1);
  });
});

// ======================================================= B9: pageNotice

describe("B9: pageNotice, when the player hears of a page", () => {
  const ON_TIME = { late: false, lateSec: 0 };
  const LATE = { late: true, lateSec: LEAK.warningSec };

  it("without Monitoring a leak is silent through its first warning, then heard late in every phase", () => {
    const { compute } = survivalWorld();
    const page = openLeakPage(compute);
    const seen = [];
    for (let t = 0; t < LEAK.warningSec + LEAK.rampSec + LEAK.oomSec + 10; t += DT) {
      seen.push([page.phase, page.crashes, pageNotice(page)]);
      tick();
    }
    const firstWarning = seen.filter(([phase, crashes]) => phase === "warning" && crashes === 0);
    expect(firstWarning.length).toBeGreaterThan(400);
    expect(firstWarning.every(([, , n]) => n === null)).toBe(true);
    const after = seen.slice(firstWarning.length);
    expect(new Set(after.map(([phase]) => phase))).toEqual(new Set(["failing", "crashed", "warning"]));
    expect(after.every(([, , n]) => n?.late === true && n.lateSec === LEAK.warningSec)).toBe(true);
    // A restart under way is heard, late.
    restartNode(compute);
    expect(pageNotice(page)).toEqual(LATE);
  });

  it("with Monitoring every phase is heard on time; Node down is heard at once either way", () => {
    const { compute, db } = survivalWorld();
    const leak = openLeakPage(compute);
    const down = openDownPage(db);
    expect(pageNotice(leak)).toBeNull();
    expect(pageNotice(down)).toEqual(ON_TIME);
    const monitor = place("monitor");
    expect(pageNotice(leak)).toEqual(ON_TIME);
    runFor(LEAK.warningSec + 1);
    expect(leak.phase).toBe("failing");
    expect(pageNotice(leak)).toEqual(ON_TIME);
    // Knocked out or gone, it hears nothing: hasMonitoring()'s own rule.
    monitor.isDisabled = true;
    expect(pageNotice(leak)).toEqual(LATE);
    expect(pageNotice(down)).toEqual(ON_TIME);
    monitor.isDisabled = false;
    deleteObject(monitor.id);
    expect(pageNotice(leak)).toEqual(LATE);
    expect(pageNotice(null)).toBeNull();
  });

  it("the page runs the same with or without Monitoring: same phases, capacity and failures", () => {
    function run(withMonitor) {
      const { compute } = survivalWorld({ seed: 0xabcd, rps: 8, board: referenceBoardT3 });
      // Placed in both runs (a node's id is a Math.random draw), knocked
      // out in one: the two runs share every draw.
      const monitor = place("monitor");
      monitor.isDisabled = !withMonitor;
      const page = openLeakPage(compute);
      expect(pageNotice(page)).toEqual(withMonitor ? ON_TIME : null);
      const trace = [];
      runFor(LEAK.warningSec + LEAK.rampSec + LEAK.oomSec + 5, () =>
        trace.push(`${page.phase} ${compute.getEffectiveCapacity().toFixed(3)}`)
      );
      return { trace, failed: totalFailures(), crashes: STATE.pager.stats.crashes };
    }
    vi.useFakeTimers();
    const without = run(false);
    const withMonitor = run(true);
    expect(without.crashes).toBe(1);
    expect(without.failed).toBeGreaterThan(0);
    expect(withMonitor).toEqual(without);
  });
});

// ============================================================ run boundaries

describe("run boundaries clear the pager", () => {
  function withOpenPages() {
    survivalWorld();
    const c = STATE.services.find((s) => s.type === "compute");
    openLeakPage(c);
    STATE.pager.stats.crashes = 3;
    STATE.pager.nextPageAt = 999;
    STATE.pager.runbook = true; // B11: bought in the run being left
    STATE.pager.runbookOffered = true;
    return c;
  }

  it("resetGame starts the new run with none open and the first slot at 3:00", () => {
    withOpenPages();
    const prev = STATE.animationId;
    STATE.animationId = 1; // keep resetGame from starting the rAF loop
    resetGame("survival");
    STATE.animationId = prev;
    expect(STATE.pager.pages).toEqual([]);
    expect(STATE.pager.stats).toEqual({ opened: 0, fixed: 0, fixSecTotal: 0, crashes: 0, runbookFixes: 0 });
    expect(STATE.pager.nextPageAt).toBe(CONFIG.pager.unlockSec);
    expect(STATE.pager.enabled).toBe(CONFIG.pager.enabled);
    expect(STATE.pager.runbook).toBe(false); // B11: a new run has no runbook
    expect(STATE.pager.runbookOffered).toBe(false);
  });

  it("loadGameState clears it too, and the next slot counts from the loaded clock", () => {
    try { localStorage.clear(); } catch { /* storage unavailable */ }
    const prev = STATE.animationId;
    STATE.animationId = 1;
    resetGame("survival");
    place("compute");
    STATE.elapsedGameTime = 500;
    saveGameState();
    withOpenPages();
    loadGameState();
    STATE.animationId = prev;
    expect(STATE.elapsedGameTime).toBe(500);
    expect(STATE.pager.pages).toEqual([]);
    expect(STATE.pager.stats.crashes).toBe(0);
    expect(STATE.pager.nextPageAt).toBe(500 + CONFIG.pager.minIntervalSec);
    expect(STATE.services.every((s) => !s.page)).toBe(true);
    expect(STATE.pager.runbook).toBe(false); // the save's run had none
  });

  it("resetPager on a fresh clock parks the first slot at the unlock time", () => {
    resetWorld({ gameMode: "survival" });
    STATE.elapsedGameTime = 0;
    resetPager();
    expect(STATE.pager.nextPageAt).toBe(CONFIG.pager.unlockSec);
  });
});

// ========================================================= the leak battery

describe("the leak battery: 20 rps for 120 s with pages on every phase", () => {
  it("every request on a leaking, crashed or restarting node ends in finishRequest, failRequest or removeRequest", () => {
    // The cardinal invariant on the three states the pager adds. The
    // reference board plus two more Computes behind its ALB: A runs an ASG
    // fleet, B and C are lone. At 20 rps, on a fixed script:
    //   A  page at 0: warning, failing (45-65), OOM crash (65-73), leaking
    //      again; Restart at 80 rolls the fleet one instance at a time.
    //   B  page at 0, Restart at 50 mid-failing (lone: offline 6 s); a new
    //      page at 60, Replace at 110 mid-failing.
    //   C  page at 0, crashes at 65; Restart at 68, mid-crash.
    // Then traffic stops and the world must drain to nothing, with every
    // spawned request counted exactly once.
    vi.useFakeTimers(); // failRequest fades out on a 500 ms timer
    const board = () => {
      const nodes = buildReferenceBoard();
      const b = place("compute");
      const c = place("compute");
      for (const x of [b, c]) {
        connect(nodes.alb, x);
        connect(x, nodes.cache);
        connect(x, nodes.db);
        connect(x, nodes.s3);
        connect(x, nodes.search);
      }
      toggleAutoscaling(nodes.compute);
      return { ...nodes, a: nodes.compute, b, c };
    };
    const { a, b, c } = survivalWorld({ rps: 20, board });

    let spawned = 0;
    const realSpawn = spawnRequest;
    const script = {
      0: () => [a, b, c].forEach((x) => expect(openLeakPage(x)).not.toBeNull()),
      50: () => expect(restartNode(b)).toBe(true),
      60: () => expect(openLeakPage(b)).not.toBeNull(),
      68: () => expect(restartNode(c)).toBe(true),
      80: () => expect(restartNode(a)).toBe(true),
      110: () => expect(replaceNode(b)).toBe(true),
    };
    const seen = { crashedA: false, crashedC: false, rolledA: false, offlineB: false };
    for (let i = 0; i < 1200; i++) {
      const t = Math.round(i * DT * 10) / 10;
      if (script[t]) script[t]();
      // The frame, by hand, so the spawn can be counted (sweepFrame spawns
      // inside itself); same order as tick().
      STATE.elapsedGameTime += DT;
      STATE.services.forEach((s) => s.update(DT));
      STATE.requests.slice().forEach((r) => r.update(DT));
      STATE.spawnTimer += DT;
      while (STATE.spawnTimer >= 1 / STATE.currentRPS) {
        STATE.spawnTimer -= 1 / STATE.currentRPS;
        realSpawn();
        spawned++;
      }
      STATE.reputation = Math.min(100, STATE.reputation);
      updatePager(DT);
      vi.advanceTimersByTime(DT * 1000);
      if (a.page?.phase === "crashed") seen.crashedA = true;
      if (c.page?.phase === "crashed") seen.crashedC = true;
      if (a.page?.rolling) seen.rolledA = true;
      if (b.page?.phase === "restarting" && b.page.offline) seen.offlineB = true;
    }
    expect(seen).toEqual({ crashedA: true, crashedC: true, rolledA: true, offlineB: true });
    expect(STATE.failuresByReason[FAIL_REASONS.OOM]).toBeGreaterThan(0);
    expect(STATE.pager.stats.fixed).toBe(4);
    expect(STATE.resilience.outages).toBeGreaterThanOrEqual(2);

    STATE.currentRPS = 0;
    for (let i = 0; i < 300; i++) tick();
    vi.advanceTimersByTime(2000);

    expect(STATE.requests).toHaveLength(0);
    for (const s of STATE.services) {
      expect(s.queue, `${s.type} queue`).toHaveLength(0);
      expect(s.processing, `${s.type} processing`).toHaveLength(0);
      expect(s.incomingCount, `${s.type} incoming`).toBe(0);
    }
    const blocked =
      STATE.score.maliciousBlocked / CONFIG.survival.SCORE_POINTS.MALICIOUS_BLOCKED_SCORE;
    expect(spawned).toBeGreaterThan(2000);
    expect(STATE.requestsProcessed + totalFailures() + blocked).toBe(spawned);
  }, SHORT_TIMEOUT_MS);
});

describe("the surge battery: 30 rps for 120 s with surge restarts on four fleets", () => {
  it("every request on a node with a warming or ready surge instance ends in finishRequest, failRequest or removeRequest", () => {
    // The cardinal invariant on the surge (B7). The on-call board plus three
    // more tier-3 Computes behind its ALB, every one an ASG fleet; A's
    // scaler is live, the others are held. On a fixed script:
    //   A  fleet of 2, page at 0, Restart at 5 in the warning (surge 5-8,
    //      roll 8-20); a new page at 25, Restart at 80 mid-failing.
    //   B  fleet of 3, page at 0, Restart at 5, Replace at 14 mid-roll.
    //   C  fleet of 2, page at 0, Restart at 5, its ASG switched off at 6
    //      while the surge boots (the restart finishes as a lone node's).
    //   D  fleet of 2, page at 0, Restart at 5, demolished at 12 mid-roll.
    // Then traffic stops and the world must drain to nothing, with every
    // spawned request counted exactly once (D's demolish removes what it
    // held, counted here as removed).
    vi.useFakeTimers(); // failRequest fades out on a 500 ms timer
    const board = () => {
      const nodes = onCallBoard();
      const extra = [0, 1, 2].map(() => {
        const x = place("compute");
        x.upgrade();
        x.upgrade();
        connect(nodes.alb, x);
        connect(x, nodes.cache);
        connect(x, nodes.db);
        connect(x, nodes.s3);
        connect(x, nodes.search);
        return x;
      });
      return { ...nodes, a: nodes.compute, b: extra[0], c: extra[1], d: extra[2] };
    };
    const { a, b, c, d } = survivalWorld({ rps: 30, board });
    forceFleet(a, 2);
    a.asgCooldown = 0; // A's scaler runs through its restarts
    forceFleet(b, 3);
    forceFleet(c, 2);
    forceFleet(d, 2);

    let spawned = 0;
    let removed = 0;
    const realSpawn = spawnRequest;
    const seen = { warming: 0, rollingWithSurge: 0, asgOff: false, demolished: false };
    const script = {
      0: () => [a, b, c, d].forEach((x) => expect(openLeakPage(x)).not.toBeNull()),
      5: () =>
        [a, b, c, d].forEach((x) => {
          expect(restartNode(x)).toBe(true);
          expect(x.page.surge, `${x.id} surges`).toBe(true);
        }),
      6: () => {
        expect(c.page.surgeLeft).toBeGreaterThan(0);
        expect(toggleAutoscaling(c)).toBe(false);
        seen.asgOff = true;
      },
      12: () => {
        expect(d.page.surgeLeft).toBe(0);
        expect(d.page.rolling).toBe(true);
        removed += new Set([
          ...d.queue,
          ...d.processing.map((job) => job.req),
          ...STATE.requests.filter((r) => r.target === d),
        ]).size;
        deleteObject(d.id);
        seen.demolished = true;
      },
      14: () => {
        expect(b.page.surgeLeft).toBe(0);
        expect(replaceNode(b)).toBe(true);
      },
      25: () => expect(openLeakPage(a)).not.toBeNull(),
      80: () => {
        expect(a.page.phase).toBe("failing");
        expect(restartNode(a)).toBe(true);
      },
    };
    for (let i = 0; i < 1200; i++) {
      const t = Math.round(i * DT * 10) / 10;
      if (script[t]) script[t]();
      // The frame, by hand, so the spawn can be counted; same order as tick().
      STATE.elapsedGameTime += DT;
      STATE.services.forEach((s) => s.update(DT));
      STATE.requests.slice().forEach((r) => r.update(DT));
      STATE.spawnTimer += DT;
      while (STATE.spawnTimer >= 1 / STATE.currentRPS) {
        STATE.spawnTimer -= 1 / STATE.currentRPS;
        realSpawn();
        spawned++;
      }
      STATE.reputation = Math.min(100, STATE.reputation);
      updatePager(DT);
      vi.advanceTimersByTime(DT * 1000);
      for (const x of STATE.services) {
        if (!x.page?.surge) continue;
        if (x.page.surgeLeft > 0) seen.warming++;
        else seen.rollingWithSurge++;
      }
    }
    expect(seen.warming).toBeGreaterThan(0);
    expect(seen.rollingWithSurge).toBeGreaterThan(0);
    expect(seen.asgOff && seen.demolished).toBe(true);
    expect(STATE.services).not.toContain(d);
    // A twice and C by Restart, B by Replace; D's page was dropped.
    expect(STATE.pager.stats.fixed).toBe(4);
    expect(STATE.pager.pages).toEqual([]);
    // Every surge instance retired with its page.
    for (const x of [a, b, c]) expect(instanceCount(x)).toBe(x.instances + x.warming.length);

    STATE.currentRPS = 0;
    for (let i = 0; i < 300; i++) tick();
    vi.advanceTimersByTime(2000);

    expect(STATE.requests).toHaveLength(0);
    for (const s of STATE.services) {
      expect(s.queue, `${s.type} queue`).toHaveLength(0);
      expect(s.processing, `${s.type} processing`).toHaveLength(0);
      expect(s.incomingCount, `${s.type} incoming`).toBe(0);
    }
    const blocked =
      STATE.score.maliciousBlocked / CONFIG.survival.SCORE_POINTS.MALICIOUS_BLOCKED_SCORE;
    expect(spawned).toBeGreaterThan(3000);
    expect(STATE.requestsProcessed + totalFailures() + blocked + removed).toBe(spawned);
  }, SHORT_TIMEOUT_MS);
});

// ============================================================ the go/no-go

// The on-call board (onCallBoard, tests/helpers/survival-run.mjs): the
// reference board as a player who kept building would have it by minute
// ten. Compute at tier 3 on an ASG, Database, Cache and Search at tier 3,
// auto-repair on. It is the board #74 is about: with the pager off and
// nobody at the keyboard it survives the 25:00 cap on every gate seed
// (random events off; see the table). redundantOnCallBoard, beside it, adds
// a second ALB behind the WAF and a second Compute (tier 3, its own ASG),
// each ALB wired to both (wireOnCallRedundancy, the wiring the build script
// of phase C unit 1 uses too). Both moved to the harness in C1, unchanged.

// Random events on or off for one run. Off isolates the pager: with them on,
// a SERVICE_OUTAGE on the one ALB or Compute ends most runs before minute
// ten whoever is playing, and the pager's two draws per slot reshuffle which
// event lands when. Unit 9 of the plan retires three of the four events from
// survival anyway.
function withRandomEvents(on, fn) {
  const cfg = CONFIG.survival.randomEvents;
  const prev = cfg.enabled;
  cfg.enabled = on;
  try {
    return fn();
  } finally {
    cfg.enabled = prev;
  }
}

const GO_SEEDS = SEEDS.slice(0, 5);
const GO_CAP_SEC = SWEEP ? 25 * 60 : 15 * 60;
const GO_TIMEOUT_MS = SWEEP ? 300_000 : 60_000;
const MINUTE_TEN = 600;

function playGo({ bot, pager = true, events = false, seed }) {
  return leakOnly(() =>
    withRandomEvents(events, () =>
      runSurvival({ seed, capSec: GO_CAP_SEC, board: onCallBoard, autoRepair: true, pager, bot })
    )
  );
}

// Decisions per 10 minutes after minute 10, or null for a run that did not
// get there.
function decisionsPer10AfterMinute10(r) {
  if (r.endSec <= MINUTE_TEN + 1e-6) return null;
  const after = r.decisions.filter((d) => d.t >= MINUTE_TEN).length;
  return (after * 600) / (r.endSec - MINUTE_TEN);
}

function goRow(r) {
  const end = r.survived ? `cap ${formatGameTime(r.endSec)}` : `over ${formatGameTime(r.endSec)}`;
  const d10 = decisionsPer10AfterMinute10(r);
  return (
    `0x${r.seed.toString(16).padStart(4, "0")}  ${end.padEnd(14)}` +
    ` minRep ${r.minReputation.toFixed(1).padStart(6)}` +
    ` decisions ${String(r.decisions.length).padStart(3)}` +
    ` per10>10:00 ${d10 === null ? "  n/a" : d10.toFixed(1).padStart(5)}` +
    ` pages ${r.pages.opened}/${r.pages.fixed} fixed, ${r.pages.crashes} crashes`
  );
}

function summarize(label, runs) {
  const med = medianOf(runs.map((r) => r.endSec));
  const d10s = runs.map(decisionsPer10AfterMinute10).filter((x) => x !== null);
  console.log(
    `\n${label}, ${runs.length} seeds, cap ${formatGameTime(GO_CAP_SEC)}\n` +
      runs.map(goRow).join("\n") +
      `\n  median end ${formatGameTime(med)}, median minRep ${medianOf(runs.map((r) => r.minReputation)).toFixed(1)},` +
      ` reached 10:00 ${d10s.length}/${runs.length},` +
      ` median decisions per 10 min after 10:00 ${d10s.length ? medianOf(d10s).toFixed(1) : "n/a"}`
  );
  return { med, d10s };
}

const go = {};
beforeAll(() => {
  go.idle = GO_SEEDS.map((seed) => playGo({ bot: IdleBot, seed }));
  go.pager = GO_SEEDS.map((seed) => playGo({ bot: PagerBot, seed }));
}, GO_TIMEOUT_MS);

describe("GO/NO-GO: IdleBot vs PagerBot on the survival harness", () => {
  it("PagerBot answers every page inside its 10 s window; IdleBot never acts", () => {
    expect(PAGER_BOT_REACT_SEC).toBeLessThanOrEqual(10);
    for (const r of go.idle) {
      expect(r.decisions).toEqual([]);
      expect(r.pages.fixed).toBe(0);
      expect(r.pages.opened).toBeGreaterThan(0);
    }
    for (const r of go.pager) {
      expect(r.decisions.length).toBeGreaterThan(0);
      expect(r.decisions.every((d) => d.kind === "restart" || d.kind === "replace")).toBe(true);
      // Every page it saw open long enough to answer, it answered; none ever
      // reached its crash.
      expect(r.pages.crashes).toBe(0);
      expect(r.pages.fixed).toBeGreaterThanOrEqual(r.pages.opened - 1);
    }
  }, SHORT_TIMEOUT_MS);

  it("the gap: PagerBot survives materially longer, and decisions per 10 minutes move off 0", () => {
    const idle = summarize("IdleBot, pager on, random events off", go.idle);
    const pager = summarize("PagerBot, pager on, random events off", go.pager);
    // The measured verdict (see the table at the top), held as a floor so a
    // later change that erases it goes red instead of passing quietly.
    expect(pager.med).toBeGreaterThan(idle.med + 300);
    expect(idle.d10s).toEqual([]); // no idle run reaches minute ten
    expect(pager.d10s.length).toBeGreaterThanOrEqual(3);
    expect(medianOf(pager.d10s)).toBeGreaterThan(0);
    // B7: with the surge every PagerBot run reaches 15:00 (phase A's roll,
    // with no surge, ended 0xabcd at 7:38.5).
    for (const r of go.pager) {
      expect(r.endSec, `0x${r.seed.toString(16)}`).toBeGreaterThanOrEqual(15 * 60 - 1e-6);
    }
  }, SHORT_TIMEOUT_MS);

  it("is deterministic: a replayed seed gives the same run", () => {
    const again = playGo({ bot: PagerBot, seed: GO_SEEDS[0] });
    expect(again).toEqual(go.pager[0]);
  }, GO_TIMEOUT_MS);

  it.runIf(SWEEP)("SS_SWEEP: the control (pager off) and the game as shipped (random events on)", () => {
    summarize("no pager (control), random events off", GO_SEEDS.map((seed) => playGo({ bot: IdleBot, pager: false, seed })));
    summarize("no pager (control), random events ON", GO_SEEDS.map((seed) => playGo({ bot: IdleBot, pager: false, events: true, seed })));
    summarize("IdleBot, pager on, random events ON", GO_SEEDS.map((seed) => playGo({ bot: IdleBot, events: true, seed })));
    summarize("PagerBot, pager on, random events ON", GO_SEEDS.map((seed) => playGo({ bot: PagerBot, events: true, seed })));
  }, GO_TIMEOUT_MS);

  it.runIf(SWEEP)("SS_SWEEP: B8, both page kinds (the Node down table at the top)", () => {
    // playGo pins the leak alone; this is the schedule as it ships, 1:1.
    // C3 adds PagerBot answering at 15 s and 25 s (makePagerBot's reactSec),
    // and the cause of each end (b10Row: what was open, pulled or not).
    const both = (label, opts) =>
      b10Summarize(
        label,
        GO_SEEDS.map((seed) => playOnCall({ events: false, capSec: GO_CAP_SEC, ...opts, seed })),
        GO_CAP_SEC
      );
    both("B8 PagerBot (5 s), both kinds, random events off", { bot: PagerBot });
    both("B8 PagerBot at 15 s, both kinds, random events off", { bot: makePagerBot({ reactSec: 15 }) });
    both("B8 PagerBot at 25 s, both kinds, random events off", { bot: makePagerBot({ reactSec: 25 }) });
    both("B8 IdleBot, both kinds, random events off", { bot: IdleBot });
    both("B8 PagerBot, both kinds, random events ON", { bot: PagerBot, events: true });
  }, GO_TIMEOUT_MS);
});

// ============================================ B10: the events, the schedule

describe("B10: in On Call the random events are only TRAFFIC_BURST", () => {
  const FOUR = ["COST_SPIKE", "CAPACITY_DROP", "TRAFFIC_BURST", "SERVICE_OUTAGE"];
  const RETIRED = ["COST_SPIKE", "CAPACITY_DROP", "SERVICE_OUTAGE"];

  afterEach(() => {
    if (STATE.intervention?.activeEvent) endRandomEvent();
  });

  // Math.random answering `values` in order, counting the draws. The roll
  // draws the type as floor(r * 4), so (i + 0.5) / 4 lands on types[i].
  function pinDraws(values) {
    const draws = { n: 0 };
    vi.spyOn(Math, "random").mockImplementation(() => values[Math.min(draws.n++, values.length - 1)]);
    return draws;
  }
  const landOn = (type) => (FOUR.indexOf(type) + 0.5) / FOUR.length;

  // What the roll did, read off the state each event writes.
  function aftermath() {
    return {
      active: STATE.intervention.activeEvent,
      cost: STATE.intervention.costMultiplier,
      burst: STATE.intervention.trafficBurstMultiplier,
      dropped: STATE.services.filter((s) => s.tempCapacityReduction < 1).length,
      disabled: STATE.services.filter((s) => s.isDisabled).length,
      outages: STATE.resilience.outages,
    };
  }
  const QUIET = { active: null, cost: 1, burst: 1, dropped: 0, disabled: 0, outages: 0 };

  function survivalBoard({ onCall }) {
    resetWorld({ gameMode: "survival" });
    ["compute", "db", "alb"].forEach((t) => place(t));
    STATE.pager.enabled = onCall;
  }

  it("Classic keeps the four exactly; On Call keeps the burst, in CONFIG.pager", () => {
    expect(CONFIG.survival.randomEvents.types).toEqual(FOUR);
    expect(CONFIG.pager.randomEventTypes).toEqual(["TRAFFIC_BURST"]);
    survivalBoard({ onCall: false });
    for (const type of FOUR) expect(retiredByOnCall(type), type).toBe(false);
    survivalBoard({ onCall: true });
    for (const type of RETIRED) expect(retiredByOnCall(type), type).toBe(true);
    expect(retiredByOnCall("TRAFFIC_BURST")).toBe(false);
  });

  it("On Call: a roll that lands on a retired event passes quietly, the burst fires, with Classic's draws", () => {
    for (const type of RETIRED) {
      survivalBoard({ onCall: true });
      const draws = pinDraws([landOn(type)]);
      triggerRandomEvent();
      expect(aftermath(), type).toEqual(QUIET);
      expect(draws.n, type).toBe(1); // the type roll, as in Classic
    }
    survivalBoard({ onCall: true });
    const draws = pinDraws([landOn("TRAFFIC_BURST")]);
    triggerRandomEvent();
    // C6: the rolled burst is announced and lands CONFIG.pager.burstHeadsUpSec
    // later (game time), at 2x (CONFIG.pager.burstMultiplier); Classic's
    // fires at the roll at 3x (the next test).
    expect(aftermath()).toEqual(QUIET);
    expect(STATE.intervention.pendingBurst).not.toBeNull();
    STATE.elapsedGameTime += CONFIG.pager.burstHeadsUpSec;
    updateRandomEvents(0);
    expect(aftermath()).toEqual({ ...QUIET, active: "TRAFFIC_BURST", burst: 2 });
    expect(STATE.intervention.pendingBurst).toBeNull();
    expect(draws.n).toBe(1);
    endRandomEvent();
  });

  it("On Call: a retired event named by a caller is refused too; the burst named still runs", () => {
    for (const type of RETIRED) {
      survivalBoard({ onCall: true });
      const db = STATE.services.find((s) => s.type === "db");
      triggerRandomEvent(type, 30000, db.id);
      expect(aftermath(), type).toEqual(QUIET);
    }
    survivalBoard({ onCall: true });
    triggerRandomEvent("TRAFFIC_BURST", 30000);
    expect(STATE.intervention.activeEvent).toBe("TRAFFIC_BURST");
  });

  it("Classic: the roll still fires each of the four as before", () => {
    const expected = {
      COST_SPIKE: { ...QUIET, active: "COST_SPIKE", cost: 2 },
      CAPACITY_DROP: { ...QUIET, active: "CAPACITY_DROP", dropped: 3 },
      TRAFFIC_BURST: { ...QUIET, active: "TRAFFIC_BURST", burst: 3 },
      SERVICE_OUTAGE: { ...QUIET, active: "SERVICE_OUTAGE", disabled: 1, outages: 1 },
    };
    for (const type of FOUR) {
      survivalBoard({ onCall: false });
      pinDraws([landOn(type)]);
      triggerRandomEvent();
      expect(aftermath(), type).toEqual(expected[type]);
      endRandomEvent();
    }
  });

  for (const levelId of [14, 25]) {
    it(`campaign level ${levelId} keeps all four, with the preview switch on and the pager forced on`, () => {
      resetWorld();
      globalThis.localStorage.setItem(
        "serverSurvivalCampaignProgress",
        JSON.stringify({ version: 1, completed: {}, highestUnlocked: 25 })
      );
      STATE.animationId = 1; // keep resetGame from starting the rAF loop
      vi.spyOn(console, "warn").mockImplementation(() => {});
      setOnCallPreview(true);
      try {
        startCampaignLevel(levelId);
      } finally {
        setOnCallPreview(false);
      }
      expect(STATE.gameMode).toBe("campaign");
      expect(STATE.campaign.level.enableSurvivalShifts).toBe(true);
      expect(STATE.pager.enabled).toBe(false); // the switch never reaches a level
      STATE.pager.enabled = true; // and even forced on, the mode decides
      for (const type of FOUR) {
        expect(retiredByOnCall(type), type).toBe(false);
        pinDraws([landOn(type)]);
        triggerRandomEvent();
        expect(STATE.intervention.activeEvent, `level ${levelId} ${type}`).toBe(type);
        // C6: the level's burst is Classic's 3x, never On Call's 2x.
        if (type === "TRAFFIC_BURST") expect(STATE.intervention.trafficBurstMultiplier, `level ${levelId}`).toBe(3);
        endRandomEvent();
        vi.mocked(Math.random).mockRestore();
      }
    }, SHORT_TIMEOUT_MS);
  }

  it("through the real roll (updateRandomEvents), On Call fires bursts only, at about Classic's burst rate", () => {
    // Two hours of event checks on one seed, nothing else ticking. Classic
    // fires all four; On Call only bursts, and not every event turned into
    // one (the burst keeps its own share of the rolls, not the others' too).
    function roll(onCall) {
      survivalBoard({ onCall });
      vi.spyOn(Math, "random").mockImplementation(mulberry32(0xc0de));
      const fired = [];
      for (let t = 0; t < 2 * 3600; t += 1) {
        STATE.elapsedGameTime += 1;
        const before = STATE.intervention.activeEvent;
        updateRandomEvents(1);
        const now = STATE.intervention.activeEvent;
        if (now && now !== before) fired.push(now);
      }
      vi.restoreAllMocks();
      return fired;
    }
    const classic = roll(false);
    const onCall = roll(true);
    expect(new Set(classic)).toEqual(new Set(FOUR));
    expect(new Set(onCall)).toEqual(new Set(["TRAFFIC_BURST"]));
    const classicBursts = classic.filter((e) => e === "TRAFFIC_BURST").length;
    // Measured on this seed: Classic 55 events, 13 of them bursts; On Call 12
    // bursts, and 10 since C6's heads-up (a burst announced holds the roll
    // for its 30 s as an active one does, so each burst sits out one more
    // check). A burst-only pool would fire about as many as Classic's 55.
    expect(onCall.length).toBeLessThan(classic.length / 2);
    expect(onCall.length).toBeGreaterThanOrEqual(classicBursts * 0.5);
    expect(onCall.length).toBeLessThanOrEqual(classicBursts * 2);
  });
});

describe("B10: the unlock schedule", () => {
  it("lives in CONFIG.pager: the leak from 3:00, Node down from 5:00, two at once from 10:00", () => {
    expect(CONFIG.pager.unlockSec).toBe(180);
    expect(DOWN.unlockSec).toBe(300);
    expect(CONFIG.pager.twoAtOnceSec).toBe(600);
  });

  it("one page a slot until 10:00, then two at once on two nodes, never two on one node", () => {
    // A wide board, the scheduler for 20 minutes, a player who fixes each
    // page 10 s after it opens (so a slot always has free nodes). No
    // traffic: the schedule alone.
    resetWorld({ money: 1e9, gameMode: "survival" });
    ["compute", "compute", "container", "waf", "alb", "alb", "cache", "db", "s3", "search", "cdn"].forEach(
      (t) => place(t)
    );
    STATE.pager.enabled = true;
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x2468));
    const slots = []; // { at, pages: [{ kind, id }] } per frame that opened any
    const seen = new Set();
    let maxPerNode = 0;
    for (let t = 0; t < 20 * 60; t += DT) {
      STATE.elapsedGameTime += DT;
      updatePager(DT);
      const opened = [];
      const perNode = {};
      for (const p of STATE.pager.pages) {
        perNode[p.serviceId] = (perNode[p.serviceId] || 0) + 1;
        if (!seen.has(p.id)) {
          seen.add(p.id);
          opened.push({ kind: p.kind, id: p.serviceId });
        }
        const svc = STATE.services.find((x) => x.id === p.serviceId);
        if (STATE.elapsedGameTime - p.openedAt >= 10 && p.phase !== "repairing") {
          if (p.kind === "down") expect(repairNow(svc)).toBe(true);
          else expect(replaceNode(svc)).toBe(true);
        }
      }
      maxPerNode = Math.max(maxPerNode, ...Object.values(perNode), 0);
      if (opened.length) slots.push({ at: STATE.elapsedGameTime, pages: opened });
    }
    expect(maxPerNode).toBe(1);
    const early = slots.filter((s) => s.at < CONFIG.pager.twoAtOnceSec);
    const late = slots.filter((s) => s.at >= CONFIG.pager.twoAtOnceSec);
    expect(early[0].at).toBeLessThanOrEqual(CONFIG.pager.unlockSec + DT);
    expect(early.length).toBeGreaterThanOrEqual(6); // 3:00 to 10:00 at 60-80 s
    expect(early.every((s) => s.pages.length === 1)).toBe(true);
    expect(early.filter((s) => s.at < DOWN.unlockSec).every((s) => s.pages[0].kind === "leak")).toBe(true);
    expect(late.length).toBeGreaterThanOrEqual(7); // 10:00 to 20:00
    for (const s of late) {
      expect(s.pages, `slot at ${s.at.toFixed(1)}`).toHaveLength(2);
      expect(s.pages[0].id).not.toBe(s.pages[1].id);
    }
    // The gaps between slots are the same 60-80 s on both sides of 10:00.
    for (let i = 1; i < slots.length; i++) {
      const gap = slots[i].at - slots[i - 1].at;
      expect(gap).toBeGreaterThanOrEqual(CONFIG.pager.minIntervalSec - DT);
      expect(gap).toBeLessThanOrEqual(CONFIG.pager.maxIntervalSec + DT);
    }
    // Both kinds come in pairs too.
    const kinds = new Set(late.flatMap((s) => s.pages.map((p) => p.kind)));
    expect(kinds).toEqual(new Set(["leak", "down"]));
  });

  it("a two-at-once slot draws three times; with one node free it opens one page and draws twice", () => {
    function slotAt10(types) {
      resetWorld({ gameMode: "survival" });
      types.forEach((t) => place(t));
      STATE.pager.enabled = true;
      STATE.elapsedGameTime = CONFIG.pager.twoAtOnceSec;
      STATE.pager.nextPageAt = CONFIG.pager.twoAtOnceSec;
      const draws = { n: 0 };
      const rng = mulberry32(0x5eed);
      vi.spyOn(Math, "random").mockImplementation(() => {
        draws.n++;
        return rng();
      });
      updatePager(DT);
      vi.restoreAllMocks();
      return { pages: STATE.pager.pages.length, draws: draws.n };
    }
    expect(slotAt10(["compute", "db"])).toEqual({ pages: 2, draws: 3 });
    expect(slotAt10(["compute"])).toEqual({ pages: 1, draws: 2 });
    // A slot just before 10:00 is still a one-page slot.
    resetWorld({ gameMode: "survival" });
    ["compute", "db"].forEach((t) => place(t));
    STATE.pager.enabled = true;
    STATE.elapsedGameTime = CONFIG.pager.twoAtOnceSec - DT;
    STATE.pager.nextPageAt = STATE.elapsedGameTime;
    vi.spyOn(Math, "random").mockImplementation(mulberry32(0x5eed));
    updatePager(DT);
    expect(STATE.pager.pages).toHaveLength(1);
  });
});

// ================================================= B10: the idle test flips

const B10_CAP_SEC = 20 * 60;
const B10_TIMEOUT_MS = SWEEP ? 300_000 : 60_000;

function withMix(mix, fn) {
  const cfg = CONFIG.pager.mix;
  const prev = { ...cfg };
  Object.assign(cfg, mix);
  try {
    return fn();
  } finally {
    Object.assign(cfg, prev);
  }
}

// One On Call run as the preview ships it: the pager on with both page kinds
// and the unlock schedule, random events on (so only TRAFFIC_BURST fires),
// on the on-call board, auto-repair on, $500 in the bank. Reports the run,
// the events that ran, and what was open when it ended: the Node down pages
// (node type, and whether it had a redundant sibling) and the event.
// B11 adds `capSec` and two records: every page that opened ({ t, kind }),
// and every restart the Auto-restart runbook started ({ t, type, rolling }).
// C5 adds every leak page the runbook held ({ t, type, instances, phase },
// the frame it held it) and the held leaks open at the end. C7 adds the
// second each burst started (`bursts`).
function playOnCall({ bot, seed, board = onCallBoard, events = true, mix = null, capSec = B10_CAP_SEC }) {
  const fired = new Set();
  let burstAt = -Infinity;
  const bursts = [];
  let last = null;
  const opens = [];
  const runbookActs = [];
  const runbookHolds = [];
  const acted = new Set();
  const heldSeen = new Set();
  let lastSeq = 0;
  const run = () =>
    withRandomEvents(events, () =>
      runSurvival({
        seed,
        capSec,
        board,
        autoRepair: true,
        pager: true,
        bot,
        onFrame: (state) => {
          const ev = state.intervention?.activeEvent || null;
          if (ev && ev !== last) {
            fired.add(ev);
            if (ev === "TRAFFIC_BURST") {
              burstAt = state.elapsedGameTime;
              bursts.push(burstAt);
            }
          }
          last = ev;
          for (const p of state.pager.pages) {
            if (p.id > lastSeq) opens.push({ t: p.openedAt, kind: p.kind });
            if (p.byRunbook && !acted.has(p.id)) {
              acted.add(p.id);
              const node = state.services.find((s) => s.id === p.serviceId);
              runbookActs.push({ t: state.elapsedGameTime, type: node?.type, rolling: p.rolling });
            }
            if (p.runbookHeld && !heldSeen.has(p.id)) {
              heldSeen.add(p.id);
              const node = state.services.find((s) => s.id === p.serviceId);
              runbookHolds.push({ t: state.elapsedGameTime, type: node?.type, instances: node?.instances || 1, phase: p.phase });
            }
          }
          lastSeq = state.pager.seq;
        },
      })
    );
  const r = mix ? withMix(mix, run) : run();
  // C3: `pulled` is whether the node had left rotation (a page in its
  // warning, or repaired in place, ends nothing by itself).
  const downs = STATE.pager.pages
    .filter((p) => p.kind === "down")
    .map((p) => {
      const node = STATE.services.find((s) => s.id === p.serviceId);
      return { type: node.type, spare: hasRedundantSibling(node), at: p.openedAt, pulled: p.offline, phase: p.phase };
    });
  // A leak the runbook was restarting when the run ended, and on what.
  const runbookAtEnd = STATE.pager.pages
    .filter((p) => p.kind === "leak" && p.byRunbook)
    .map((p) => {
      const node = STATE.services.find((s) => s.id === p.serviceId);
      return { type: node.type, rolling: p.rolling, instances: node.instances || 1 };
    });
  // C5: a leak the runbook held, still open at the end (the player's).
  const heldAtEnd = STATE.pager.pages
    .filter((p) => p.kind === "leak" && p.runbookHeld)
    .map((p) => {
      const node = STATE.services.find((s) => s.id === p.serviceId);
      return { type: node.type, instances: node.instances || 1, phase: p.phase };
    });
  return {
    ...r,
    fired: [...fired],
    downs,
    burstAt,
    bursts,
    eventAtEnd: last,
    opens,
    runbookActs,
    runbookAtEnd,
    runbookHolds,
    heldAtEnd,
  };
}

// What a Node down page open at the end was doing: pulled (down, or under a
// repair after the pull) or still in rotation (its warning, a repair in place).
function downCause(d) {
  const state = d.pulled ? (d.phase === "repairing" ? ", repairing" : "") : `, still in rotation (${d.phase})`;
  return `Node down on the ${d.type}${d.spare ? " (has a sibling)" : ""} at ${formatGameTime(d.at)}${state}`;
}

function b10Row(r) {
  const end = r.survived ? `cap ${formatGameTime(r.endSec)}` : `over ${formatGameTime(r.endSec)}`;
  const what = [];
  if (!r.survived) {
    for (const d of r.downs) what.push(downCause(d));
    if (r.eventAtEnd === "TRAFFIC_BURST") what.push(`in a TRAFFIC_BURST from ${formatGameTime(r.burstAt)}`);
  }
  return `${goRow(r)} events ${r.fired.join(",") || "-"} ${what.join("; ")}`;
}

function b10Summarize(label, runs, capSec = B10_CAP_SEC) {
  const past = (sec) => runs.filter((r) => r.endSec >= sec - 1e-6).length;
  console.log(
    `\n${label}, ${runs.length} seeds, cap ${formatGameTime(capSec)}\n` +
      runs.map(b10Row).join("\n") +
      `\n  median end ${formatGameTime(medianOf(runs.map((r) => r.endSec)))},` +
      ` reached ${formatGameTime(capSec)} ${runs.filter((r) => r.survived).length}/${runs.length}` +
      (capSec > 15 * 60 ? `, past 15:00 ${past(15 * 60)}/${runs.length}, past 20:00 ${past(20 * 60)}/${runs.length}` : "")
  );
}

// B10's two arms, IdleBot and PagerBot, played once for the file: B10 pins
// them, and B11's re-run (C5) sets the runbook bots beside them.
const b10 = {};
function b10Arms() {
  b10.idle ??= GO_SEEDS.map((seed) => playOnCall({ bot: IdleBot, seed }));
  b10.pager ??= GO_SEEDS.map((seed) => playOnCall({ bot: PagerBot, seed }));
  return b10;
}

describe("B10: On Call as the preview ships it, IdleBot vs PagerBot (the idle test flips)", () => {
  beforeAll(() => {
    b10Arms();
  }, B10_TIMEOUT_MS);

  it("the idle flip: the on-call board left alone loses before 15:00 on every seed", () => {
    b10Summarize("B10 IdleBot, On Call, TRAFFIC_BURST on", b10.idle);
    for (const r of b10.idle) {
      expect(r.survived, `0x${r.seed.toString(16)}`).toBe(false);
      expect(r.endSec, `0x${r.seed.toString(16)}`).toBeLessThan(15 * 60);
      expect(r.decisions).toEqual([]);
    }
  }, SHORT_TIMEOUT_MS);

  it("only TRAFFIC_BURST fires, and PagerBot answers both page kinds", () => {
    for (const r of [...b10.idle, ...b10.pager]) {
      expect(r.fired.every((e) => e === "TRAFFIC_BURST"), `0x${r.seed.toString(16)}`).toBe(true);
    }
    expect(b10.pager.some((r) => r.fired.length > 0)).toBe(true);
    const kinds = new Set(b10.pager.flatMap((r) => r.decisions.map((d) => d.kind)));
    expect(kinds.has("repair-now")).toBe(true); // Node down, answered
    expect([...kinds].every((k) => ["restart", "replace", "repair-now", "repair-slow"].includes(k))).toBe(true);
    for (const r of b10.pager) expect(r.pages.crashes).toBe(0);
  }, SHORT_TIMEOUT_MS);

  it("the target is NOT met: PagerBot reaches 20:00 on 2 seeds (C6); each other run ends to a single point of failure going down or a burst", () => {
    b10Summarize("B10 PagerBot, On Call, TRAFFIC_BURST on", b10.pager);
    // Recorded, not tuned (see the B10 table in the header, and C6's, which
    // moved it from 0). The target is 5 of 5; a change that moves this number
    // rewrites those tables.
    expect(b10.pager.filter((r) => r.survived).length).toBe(2);
    for (const r of b10.pager.filter((r) => !r.survived)) {
      const seed = `0x${r.seed.toString(16)}`;
      // C3: only a node already pulled can end a run; one in its warning (or
      // repaired in place) is still serving.
      const spofDown = r.downs.some((d) => d.pulled && !d.spare);
      const burst = r.eventAtEnd === "TRAFFIC_BURST";
      expect(spofDown || burst, `${seed} ended to neither`).toBe(true);
    }
    // The pager still matters: answering beats leaving it alone.
    expect(medianOf(b10.pager.map((r) => r.endSec))).toBeGreaterThan(
      medianOf(b10.idle.map((r) => r.endSec)) + 120
    );
  }, SHORT_TIMEOUT_MS);

  it("C6: with the 2x burst and its heads-up, IdleBot still loses before 15:00; PagerBot reaches 20:00 on 2 seeds and the other three end in a burst (pinned)", () => {
    // Recorded, not tuned (the C6 tables at the top, 3x and 2x without the
    // heads-up beside them). PagerBot never reads the heads-up: what moved is
    // when the bursts land, 30 s after their rolls.
    expect(b10.idle.map((r) => formatGameTime(r.endSec))).toEqual(["4:08.0", "4:08.3", "4:08.6", "4:07.8", "4:09.9"]);
    expect(b10.pager.map((r) => formatGameTime(r.endSec))).toEqual(["20:00.0", "19:04.1", "20:00.0", "14:06.1", "14:06.3"]);
    expect(b10.pager.filter((r) => !r.survived).map((r) => r.eventAtEnd)).toEqual(Array(3).fill("TRAFFIC_BURST"));
  }, SHORT_TIMEOUT_MS);

  it("C1: PagerBot built with the default reactSec replays these runs digit for digit", () => {
    // makePagerBot({ reactSec }) is how phase C delays PagerBot's answer; its
    // default is today's 5 s, so the tables above stand as they are.
    expect(PAGER_BOT_REACT_SEC).toBe(5);
    for (let i = 0; i < 2; i++) {
      const again = playOnCall({ bot: makePagerBot({ reactSec: PAGER_BOT_REACT_SEC }), seed: GO_SEEDS[i] });
      expect(again).toEqual(b10.pager[i]);
    }
  }, SHORT_TIMEOUT_MS);

  it.runIf(SWEEP)("SS_SWEEP: B10's two causes, one at a time, and the redundant board", () => {
    // Each cause alone: the bursts with no page at all (mix 0:0, nobody
    // playing), the leak alone with the bursts (PagerBot), both page kinds
    // with no burst (PagerBot; the B8 table), and the on-call board with a
    // second ALB and Compute (PagerBot, both kinds, the bursts).
    const sweep = (label, opts) => b10Summarize(label, GO_SEEDS.map((seed) => playOnCall({ ...opts, seed })));
    sweep("B10 no pages (mix 0:0), IdleBot, TRAFFIC_BURST on", { bot: IdleBot, mix: { leak: 0, down: 0 } });
    sweep("B10 leak only, PagerBot, TRAFFIC_BURST on", { bot: PagerBot, mix: { down: 0 } });
    sweep("B10 both kinds, PagerBot, random events off", { bot: PagerBot, events: false });
    sweep("B10 both kinds, PagerBot, TRAFFIC_BURST on, + ALB + Compute", {
      bot: PagerBot,
      board: redundantOnCallBoard,
    });
  }, B10_TIMEOUT_MS);
});

// =================================================== B11: the runbook

describe("B11: the Auto-restart runbook", () => {
  const RB = CONFIG.pager.runbook;

  it("lives in CONFIG.pager: $200, needs a Load Balancer, leans the mix toward Node down (C5: no trigger level)", () => {
    // C5 deleted triggerFactor (it acted at 50% capacity): the runbook acts
    // at the alert, and only where there is a spare.
    expect(RB).toEqual({ cost: 200, needsType: "alb", mixShift: { leak: 1, down: 2 } });
    expect(runbookCost()).toBe(200);
  });

  it("cannot be bought without a Load Balancer or without the money; then once, at its price, on its own line", () => {
    resetWorld({ money: 1e9, gameMode: "survival" });
    ["waf", "compute", "db"].forEach((t) => place(t));
    STATE.pager.enabled = true;
    const bank = STATE.money;

    expect(runbookBlocker()).toBe("no-lb");
    expect(buyRunbook()).toBe(false);
    expect(STATE.pager.runbook).toBe(false);
    expect(STATE.money).toBe(bank);

    place("alb");
    const services = STATE.finances.expenses.services;
    STATE.money = RB.cost - 1;
    expect(runbookBlocker()).toBe("no-money");
    expect(buyRunbook()).toBe(false);
    expect(STATE.pager.runbook).toBe(false);
    expect(STATE.money).toBe(RB.cost - 1);

    STATE.money = RB.cost;
    expect(runbookBlocker()).toBeNull();
    expect(buyRunbook()).toBe(true);
    expect(STATE.pager.runbook).toBe(true);
    expect(STATE.money).toBe(0);
    expect(STATE.finances.expenses.runbook).toBe(RB.cost);
    expect(STATE.finances.expenses.services).toBe(services); // not a service's cost
    // Once: a second purchase is refused and charges nothing.
    STATE.money = 1000;
    expect(runbookBlocker()).toBe("owned");
    expect(buyRunbook()).toBe(false);
    expect(STATE.money).toBe(1000);
    expect(STATE.finances.expenses.runbook).toBe(RB.cost);
    // Losing the Load Balancer later does not take it back.
    deleteObject(STATE.services.find((s) => s.type === "alb").id);
    expect(runbookBlocker()).toBe("owned");
  });

  it("Classic has no runbook: with the pager off (and in sandbox and campaign) it is never offered or sold", () => {
    for (const mode of ["survival", "sandbox", "campaign"]) {
      resetWorld({ money: 1e9, gameMode: mode });
      ["alb", "compute"].forEach((t) => place(t));
      // Survival with the pager off is Classic; sandbox and campaign are
      // refused even with it forced on.
      STATE.pager.enabled = mode !== "survival";
      const bank = STATE.money;
      expect(runbookBlocker(), mode).toBe("off");
      expect(buyRunbook(), mode).toBe(false);
      expect(STATE.pager.runbook, mode).toBe(false);
      expect(STATE.money, mode).toBe(bank);
      expect(runbookOffered(), mode).toBe(false);
    }
    // A Classic run as the game starts one: nothing on offer, nothing owned.
    const prev = STATE.animationId;
    STATE.animationId = 1;
    resetGame("survival");
    STATE.animationId = prev;
    expect(STATE.pager.enabled).toBe(false);
    expect(STATE.pager.runbook).toBe(false);
    expect(runbookBlocker()).toBe("off");
  });

  it("is offered once the first leak reaches the player: at its warning with Monitoring, at its failures without", () => {
    survivalWorld();
    const compute = STATE.services.find((s) => s.type === "compute");
    expect(runbookOffered()).toBe(false);
    // Node down is not a leak: no offer.
    const down = openDownPage(STATE.services.find((s) => s.type === "db"));
    runFor(1);
    expect(runbookOffered()).toBe(false);
    expect(STATE.pager.runbookOffered).toBe(false);
    repairNow(STATE.services.find((s) => s.id === down.serviceId));
    // No Monitoring on the reference board: a leak is silent through its
    // warning, and so is the offer.
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec - 1);
    expect(page.phase).toBe("warning");
    expect(runbookOffered()).toBe(false);
    runFor(2);
    expect(page.phase).toBe("failing");
    expect(STATE.pager.runbookOffered).toBe(true); // updatePager latched it
    replaceNode(compute);
    runFor(1);
    expect(runbookOffered()).toBe(true); // it stays for the run

    // With Monitoring the leak, and the offer, arrive when the page opens.
    survivalWorld();
    place("monitor");
    openLeakPage(STATE.services.find((s) => s.type === "compute"));
    runFor(DT);
    expect(STATE.pager.runbookOffered).toBe(true);
  });

  // C5: the runbook acts at the alert (pageNotice), only where there is a
  // spare (restartSurges), and holds anywhere else. The reference board has
  // no Monitoring, so a leak's alert is its first failing frame.
  it("C5: on a fleet with room it acts at the alert: without Monitoring on the first failing frame, with the button's rolling restart", () => {
    const { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    forceFleet(compute, 2);
    const page = openLeakPage(compute);
    expect(buyRunbook()).toBe(true);
    let firedAt = null;
    let phaseBefore = null;
    for (let i = 0; i < 1200 && firedAt === null; i++) {
      const was = page.phase;
      tick();
      if (page.phase === "restarting") {
        firedAt = STATE.elapsedGameTime;
        phaseBefore = was;
      } else {
        // Silent through its warning: nothing for the runbook to answer.
        expect(pageNotice(page)).toBeNull();
      }
    }
    // The first frame of the failures is the alert: 45 s in, at about 100%.
    expect(phaseBefore).toBe("warning");
    expect(firedAt).toBeGreaterThanOrEqual(LEAK.warningSec - 1e-6);
    expect(firedAt).toBeLessThanOrEqual(LEAK.warningSec + DT + 1e-6);
    expect(page.frozenFactor).toBeGreaterThan(0.99);
    expect(page.byRunbook).toBe(true);
    expect(page.runbookHeld).toBe(false);
    expect(page.rolling).toBe(true);
    expect(page.surge).toBe(true);
    expect(page.offline).toBe(false);
    expect(instanceCount(compute)).toBe(3); // the surge instance, booting
    runFor(CONFIG.autoscaling.warmupSec + 2 * LEAK.restartSec + 0.5);
    expect(compute.page).toBeNull();
    expect(page.closed).toBe("runbook");
    expect(instanceCount(compute)).toBe(2); // retired with the roll
    expect(STATE.pager.stats).toMatchObject({ fixed: 1, runbookFixes: 1, crashes: 0 });
  }, SHORT_TIMEOUT_MS);

  it("C5: with Monitoring the alert is the warning: a page that opens in a slot is restarted on the frame it opens", () => {
    const { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    place("monitor");
    forceFleet(compute, 2);
    expect(buyRunbook()).toBe(true);
    // The scheduler's own slot (one draw for what and where, one for the gap).
    STATE.pager.nextPageAt = STATE.elapsedGameTime + DT / 2;
    tick();
    const [page] = STATE.pager.pages;
    expect(page.serviceId).toBe(compute.id);
    expect(page.openedAt).toBeCloseTo(STATE.elapsedGameTime, 9);
    expect(page).toMatchObject({ phase: "restarting", byRunbook: true, surge: true, frozenFactor: 1 });
  });

  it("C5: on a lone node it holds: no restart, the page stays the player's, on to its crash", () => {
    const { compute } = survivalWorld({ rps: 5 });
    expect(compute.asgEnabled).toBeFalsy();
    const page = openLeakPage(compute);
    expect(buyRunbook()).toBe(true);
    let heldAt = null;
    for (let i = 0; i < Math.round((LEAK.warningSec + LEAK.rampSec + 1) / DT); i++) {
      tick();
      if (heldAt === null && page.runbookHeld) heldAt = STATE.elapsedGameTime;
      expect(page.phase).not.toBe("restarting");
    }
    // Held at the alert (the first failing frame, no Monitoring), never later.
    expect(heldAt).toBeGreaterThanOrEqual(LEAK.warningSec - 1e-6);
    expect(heldAt).toBeLessThanOrEqual(LEAK.warningSec + DT + 1e-6);
    expect(page.phase).toBe("crashed");
    expect(page.byRunbook).toBe(false);
    expect(page.runbookHeld).toBe(true);
    expect(STATE.pager.stats.runbookFixes).toBe(0);
    // The player's own fix still works, and is the player's.
    expect(replaceNode(compute)).toBe(true);
    expect(page.closed).toBe("replace");
  }, SHORT_TIMEOUT_MS);

  it("C5: a fleet at the cap and a crashed node hold too; a held page stays held when the fleet later has room", () => {
    // At the ASG's cap: no room for the surge instance.
    let { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    place("monitor");
    forceFleet(compute, CONFIG.autoscaling.maxInstances);
    let page = openLeakPage(compute);
    expect(buyRunbook()).toBe(true);
    tick();
    expect(restartRolls(compute)).toBe(true);
    expect(restartSurges(compute)).toBe(false);
    expect(page).toMatchObject({ phase: "warning", runbookHeld: true, byRunbook: false });
    // The fleet then shrinks under the cap: the hold is the page's, it
    // latches, and the runbook does not come back for it.
    forceFleet(compute, 2);
    expect(restartSurges(compute)).toBe(true);
    runFor(LEAK.warningSec);
    expect(page.phase).toBe("failing");
    expect(page.byRunbook).toBe(false);
    // The player's restart is the player's: the page closes as "restart".
    expect(restartNode(compute)).toBe(true);
    runFor(CONFIG.autoscaling.warmupSec + 2 * LEAK.restartSec + 0.5);
    expect(page.closed).toBe("restart");

    // Crashed: a fleet of two, left to its crash, then the runbook bought.
    ({ compute } = survivalWorld({ rps: 5, board: referenceBoardT3 }));
    forceFleet(compute, 2);
    page = openLeakPage(compute);
    runFor(LEAK.warningSec + LEAK.rampSec + 1);
    expect(page.phase).toBe("crashed");
    expect(buyRunbook()).toBe(true);
    tick(); // bought after the alert: it answers on the next frame
    expect(page).toMatchObject({ phase: "crashed", runbookHeld: true, byRunbook: false });
    // Back up after the crash, with room: still the player's.
    runFor(LEAK.oomSec + 1);
    expect(page.phase).toBe("warning");
    expect(restartSurges(compute)).toBe(true);
    runFor(2);
    expect(page.phase).toBe("warning");
    expect(page.byRunbook).toBe(false);
    expect(STATE.pager.stats.runbookFixes).toBe(0);
  }, SHORT_TIMEOUT_MS);

  it("without the runbook the same page goes on to its OOM crash (the control)", () => {
    const { compute } = survivalWorld({ rps: 5 });
    const page = openLeakPage(compute);
    runFor(LEAK.warningSec + LEAK.rampSec + 1);
    expect(page.phase).toBe("crashed");
    expect(page.runbookHeld).toBe(false);
    expect(STATE.pager.stats.runbookFixes).toBe(0);
  });

  it("bought after the alert it answers on the next frame; a restart the player started is left alone", () => {
    // Heard with Monitoring, not yet answered: the purchase acts next frame.
    const { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    place("monitor");
    forceFleet(compute, 2);
    const page = openLeakPage(compute);
    runFor(PAGER_BOT_REACT_SEC);
    expect(page.phase).toBe("warning");
    expect(buyRunbook()).toBe(true);
    expect(page.byRunbook).toBe(false); // nothing happens between frames
    tick();
    expect(page).toMatchObject({ phase: "restarting", byRunbook: true });

    // The player answers first: the restart is the player's, and so is the fix.
    const { compute: c2 } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    place("monitor");
    forceFleet(c2, 2);
    const p2 = openLeakPage(c2);
    runFor(1);
    expect(restartNode(c2)).toBe(true);
    expect(buyRunbook()).toBe(true);
    runFor(CONFIG.autoscaling.warmupSec + 2 * LEAK.restartSec + 0.5);
    expect(p2.closed).toBe("restart");
    expect(p2.byRunbook).toBe(false);
    expect(p2.runbookHeld).toBe(false);
    expect(STATE.pager.stats.runbookFixes).toBe(0);
  });

  it("leaves Node down to the player", () => {
    const { db } = survivalWorld({ rps: 5 });
    const page = openDownPage(db);
    expect(buyRunbook()).toBe(true);
    runFor(30); // through its warning (C3) to the pull
    expect(page.phase).toBe("down");
    expect(db.page).toBe(page);
  });

  it("shifts the mix toward Node down: the same draw lands on Node down once it is bought", () => {
    // Two kinds in play at 6:40 (one page a slot), on a Compute and a DB. The
    // slot draws the kind by weight: 1:1 puts 0.4 in the leak's half, 1:2
    // (the runbook's shift) in Node down's two thirds. Two draws either way.
    function slot(r, bought) {
      resetWorld({ money: 1e9, gameMode: "survival" });
      ["alb", "compute", "db"].forEach((t) => place(t));
      STATE.pager.enabled = true;
      if (bought) expect(buyRunbook()).toBe(true);
      STATE.elapsedGameTime = 400;
      STATE.pager.nextPageAt = 400;
      const draws = { n: 0 };
      vi.spyOn(Math, "random").mockImplementation(() => (draws.n++ === 0 ? r : 0.5));
      updatePager(DT);
      vi.restoreAllMocks();
      expect(STATE.pager.pages).toHaveLength(1);
      return { kind: STATE.pager.pages[0].kind, draws: draws.n };
    }
    expect(slot(0.4, false)).toEqual({ kind: "leak", draws: 2 });
    expect(slot(0.4, true)).toEqual({ kind: "down", draws: 2 });
    expect(slot(0.3, true)).toEqual({ kind: "leak", draws: 2 });
    expect(slot(0.6, false)).toEqual({ kind: "down", draws: 2 });
  });

  it("over a long run, Node down's share of the pages goes from about half to about two thirds", () => {
    // The B10 schedule test's wide board and player (each page fixed 10 s
    // after it opens), 40 minutes, one seed, with and without the runbook.
    // Counted from 5:00, when both kinds are in play.
    function shares(bought) {
      resetWorld({ money: 1e9, gameMode: "survival" });
      ["compute", "compute", "container", "waf", "alb", "alb", "cache", "db", "s3", "search", "cdn"].forEach(
        (t) => place(t)
      );
      STATE.pager.enabled = true;
      if (bought) expect(buyRunbook()).toBe(true);
      vi.spyOn(Math, "random").mockImplementation(mulberry32(0x2468));
      const seen = new Set();
      const counts = { leak: 0, down: 0 };
      for (let t = 0; t < 40 * 60; t += DT) {
        STATE.elapsedGameTime += DT;
        updatePager(DT);
        for (const p of STATE.pager.pages) {
          if (!seen.has(p.id)) {
            seen.add(p.id);
            if (p.openedAt >= DOWN.unlockSec) counts[p.kind]++;
          }
          const svc = STATE.services.find((x) => x.id === p.serviceId);
          if (STATE.elapsedGameTime - p.openedAt >= 10 && p.phase !== "repairing" && p.phase !== "restarting") {
            if (p.kind === "down") repairNow(svc);
            else replaceNode(svc);
          }
        }
      }
      vi.restoreAllMocks();
      return { ...counts, share: counts.down / (counts.leak + counts.down) };
    }
    const before = shares(false);
    const after = shares(true);
    if (SWEEP) console.log(`B11 mix: without the runbook ${JSON.stringify(before)}, with it ${JSON.stringify(after)}`);
    expect(before.leak + before.down).toBeGreaterThan(50);
    expect(before.share).toBeGreaterThan(0.4);
    expect(before.share).toBeLessThan(0.6);
    expect(after.share).toBeGreaterThan(0.58);
    expect(after.share).toBeLessThan(0.76);
    expect(after.share).toBeGreaterThan(before.share + 0.08);
  }, SHORT_TIMEOUT_MS);

  it("is saved with the run: a loaded On Call run keeps it; the same save in a Classic tab has none", () => {
    try { localStorage.clear(); } catch { /* storage unavailable */ }
    const prev = STATE.animationId;
    STATE.animationId = 1; // keep resetGame from starting the rAF loop
    setOnCallPreview(true);
    try {
      resetGame("survival");
      expect(STATE.pager.enabled).toBe(true);
      place("alb");
      const compute = place("compute");
      STATE.money = 1000;
      expect(buyRunbook()).toBe(true);
      STATE.elapsedGameTime = 400;
      saveGameState();

      resetGame("survival"); // a new run: nothing bought
      expect(STATE.pager.runbook).toBe(false);
      loadGameState();
      expect(STATE.pager.enabled).toBe(true);
      expect(STATE.pager.runbook).toBe(true);
      expect(STATE.pager.runbookOffered).toBe(true);
      expect(runbookBlocker()).toBe("owned");
      expect(STATE.money).toBe(1000 - RB.cost);
      expect(STATE.finances.expenses.runbook).toBe(RB.cost);
      // And it still acts on the restored board.
      const restored = STATE.services.find((s) => s.type === "compute");
      expect(restored.id).toBe(compute.id);
      STATE.timeScale = 1;
      STATE.pager.nextPageAt = Infinity;
      // C5: a fleet with room, where it acts (at the alert: no Monitoring
      // here, so the first failing frame).
      forceFleet(restored, 2);
      const page = openLeakPage(restored);
      for (let i = 0; i < 700 && restored.page; i++) {
        STATE.elapsedGameTime += DT;
        updatePager(DT);
      }
      expect(page.closed).toBe("runbook");

      // The same save where the switch is off: Classic, no runbook.
      setOnCallPreview(false);
      loadGameState();
      expect(STATE.pager.enabled).toBe(false);
      expect(STATE.pager.runbook).toBe(false);
      expect(STATE.pager.runbookOffered).toBe(false);
    } finally {
      setOnCallPreview(false);
      STATE.animationId = prev;
    }
  }, SHORT_TIMEOUT_MS);
});

// ============== B11: the decisions with the runbook, 10:00-20:00 (C5's re-run)

// C5 re-ran B11 over a fixed window, 10:00-20:00 (from 10:00 a slot opens two
// pages at once), with the runs to 20:00. Before it the window was the ten
// minutes after the purchase and the cap 15:00 (the B11 and C3 tables at
// the top; the C5 table has both).
const B11_CAP_SEC = 20 * 60;
const B11_FROM_SEC = 10 * 60;
const B11_TIMEOUT_MS = SWEEP ? 300_000 : 60_000;

// The second the runbook was bought (the bot's "runbook" decision, or
// ScriptBot's "runbook" build), or null.
const boughtAt = (r) =>
  r.decisions.find((d) => d.kind === "runbook")?.t ?? r.builds?.find((b) => b.step === "runbook")?.t ?? null;

// The window, cut short by a game over: the decisions in it (the purchase
// is never in it), the seconds the run was alive in it, the rate per 10
// minutes of that time (null for a run over by 10:00), the pages that opened
// in it by kind, and the runbook's restarts in it.
function inWindow(r) {
  const from = B11_FROM_SEC;
  const to = B11_CAP_SEC;
  const alive = Math.max(0, Math.min(r.endSec, to) - from);
  const made = r.decisions.filter((d) => d.kind !== "runbook" && d.t >= from && d.t < to);
  const opened = r.opens.filter((o) => o.t >= from && o.t < to);
  return {
    alive,
    full: r.endSec >= to - 1e-6,
    n: made.length,
    per10: alive > 0 ? (made.length * 600) / alive : null,
    kinds: made.reduce((acc, d) => ({ ...acc, [d.kind]: (acc[d.kind] || 0) + 1 }), {}),
    leaks: opened.filter((o) => o.kind === "leak").length,
    downs: opened.filter((o) => o.kind === "down").length,
    acts: r.runbookActs.filter((a) => a.t >= from && a.t < to).length,
  };
}

function b11Row(r) {
  const w = inWindow(r);
  const end = r.survived ? `cap ${formatGameTime(r.endSec)}` : `over ${formatGameTime(r.endSec)}`;
  const bought = boughtAt(r);
  const what = [];
  if (!r.survived) {
    for (const d of r.downs || []) what.push(downCause(d));
    for (const a of r.runbookAtEnd || []) what.push(`the runbook restarting the ${a.type} x${a.instances}`);
    for (const h of r.heldAtEnd || []) what.push(`a held leak on the ${h.type} x${h.instances} (${h.phase})`);
    if (r.eventAtEnd === "TRAFFIC_BURST") what.push(`in a TRAFFIC_BURST from ${formatGameTime(r.burstAt)}`);
  }
  const acts = r.runbookActs.map((a) => `${formatGameTime(a.t)} ${a.type}`);
  const holds = r.runbookHolds.map((h) => `${formatGameTime(h.t)} ${h.type} x${h.instances} ${h.phase}`);
  return (
    `0x${r.seed.toString(16).padStart(4, "0")} ${end.padEnd(14)} bought ${bought === null ? "-" : formatGameTime(bought)}` +
    ` alive ${w.alive.toFixed(1).padStart(5)}s${w.full ? " (full)" : ""} decisions ${String(w.n).padStart(2)}` +
    ` per10 ${w.per10 === null ? "  n/a" : w.per10.toFixed(1).padStart(5)} ${JSON.stringify(w.kinds)}` +
    ` pages ${w.leaks} leak / ${w.downs} down, runbook ${w.acts} in the window` +
    `\n        runbook acts [${acts.join(", ")}] holds [${holds.join(", ")}] ${what.join("; ")}`
  );
}

function b11Summarize(label, runs) {
  const ws = runs.map(inWindow);
  const per10s = ws.map((w) => w.per10).filter((x) => x !== null);
  console.log(
    `\n${label}, ${runs.length} seeds, window 10:00-20:00\n` +
      runs.map(b11Row).join("\n") +
      `\n  median end ${formatGameTime(medianOf(runs.map((r) => r.endSec)))},` +
      ` reached 20:00 ${runs.filter((r) => r.survived).length}/${runs.length},` +
      ` median per10 ${per10s.length ? medianOf(per10s).toFixed(1) : "n/a"} (${per10s.length} reach 10:00),` +
      ` decisions ${ws.reduce((a, w) => a + w.n, 0)} in ${ws.reduce((a, w) => a + w.alive, 0).toFixed(0)} s alive,` +
      ` full windows ${ws.filter((w) => w.full).length}/${ws.length}`
  );
  return ws;
}

// THE SCHEDULE'S ASK: the same bot on a board's nodes held healthy (no
// traffic, each Compute held at a fleet of 2, so the runbook's restart
// surges, money no object), so no run ends: what the pager alone asks of the
// player. Only the pager ticks; the bot plays once a second, as in the
// harness. The board is the on-call board, or (C5) ScriptBot's: the on-call
// board with ScriptBot's second ALB and Compute and its Monitoring, so every
// leak is heard, and met by the runbook, at its warning.
function scheduleAsk(bot, seed, { scriptBoard = false } = {}) {
  resetWorld({ money: 1e9, gameMode: "survival" });
  vi.spyOn(Math, "random").mockImplementation(mulberry32(seed));
  try {
    const nodes = scriptBoard ? redundantOnCallBoard() : onCallBoard();
    if (scriptBoard) {
      place("monitor");
      forceFleet(nodes.c2, 2);
    }
    forceFleet(nodes.compute, 2);
    STATE.currentRPS = 0;
    STATE.pager.enabled = true;
    const decisions = [];
    const ctx = {
      t: 0,
      decide(kind) {
        decisions.push({ t: ctx.t, kind });
      },
    };
    const opens = [];
    const runbookActs = [];
    const runbookHolds = [];
    const acted = new Set();
    const heldSeen = new Set();
    let lastSeq = 0;
    const frames = Math.round(B11_CAP_SEC / DT);
    for (let n = 1; n <= frames; n++) {
      STATE.elapsedGameTime += DT;
      updatePager(DT);
      for (const p of STATE.pager.pages) {
        if (p.id > lastSeq) opens.push({ t: p.openedAt, kind: p.kind });
        const node = STATE.services.find((x) => x.id === p.serviceId);
        if (p.byRunbook && !acted.has(p.id)) {
          acted.add(p.id);
          runbookActs.push({ t: STATE.elapsedGameTime, type: node?.type, rolling: p.rolling });
        }
        if (p.runbookHeld && !heldSeen.has(p.id)) {
          heldSeen.add(p.id);
          runbookHolds.push({ t: STATE.elapsedGameTime, type: node?.type, instances: node?.instances || 1, phase: p.phase });
        }
      }
      lastSeq = STATE.pager.seq;
      if (n % 10 === 0) {
        ctx.t = n / 10;
        bot(STATE, ctx);
      }
    }
    return {
      seed,
      survived: true,
      endSec: STATE.elapsedGameTime,
      decisions,
      opens,
      runbookActs,
      runbookHolds,
      pages: { ...STATE.pager.stats },
    };
  } finally {
    vi.restoreAllMocks();
  }
}

// The build script without its runbook step, for `fn` (SS_SWEEP: ScriptBot's
// board with and without the runbook).
function withoutRunbookStep(fn) {
  const i = BUILD_SCRIPT.findIndex((s) => s.step === "runbook");
  const [step] = BUILD_SCRIPT.splice(i, 1);
  try {
    return fn();
  } finally {
    BUILD_SCRIPT.splice(i, 0, step);
  }
}

// C5's pins (the C5 table at the top): recorded, not tuned. The schedule's
// ask has no traffic, so no burst: C6 left it as it was.
const C5_ASK = [13, 12, 12, 9, 13]; // the on-call board, RunbookPagerBot
const C5_ASK_BEFORE = [17, 17, 18, 16, 18]; // the same, PagerBot, no runbook
const C5_ASK_SCRIPT = [12, 9, 12, 6, 9]; // ScriptBot's board, RunbookPagerBot
const C5_ASK_SCRIPT_BEFORE = [16, 17, 18, 16, 16]; // the same, PagerBot
// The game runs, re-pinned by C6 (the 2x burst and its heads-up; the C6
// tables at the top have the 3x and the 2x-without-heads-up ends beside them).
const C5_GAME_ENDS = ["20:00.0", "20:00.0", "13:50.7", "20:00.0", "14:06.3"]; // RunbookPagerBot
const C5_TRUSTING_ENDS = ["4:08.0", "12:53.9", "4:08.6", "4:07.8", "14:06.3"]; // RunbookTrustingBot

describe("C5: RunbookPagerBot leaves the runbook what it takes and answers what it holds", () => {
  it("a fleet with room is the runbook's; a fleet at the cap is held at the alert and the bot Restarts it", () => {
    // With Monitoring the alert is the warning: the runbook meets the page on
    // the first frame, and the bot (5 s after it opened) answers the rest.
    let { compute } = survivalWorld({ rps: 10, board: referenceBoardT3 });
    place("monitor");
    forceFleet(compute, 2);
    expect(buyRunbook()).toBe(true);
    let page = openLeakPage(compute);
    expect(driveBot(RunbookPagerBot, PAGER_BOT_REACT_SEC + 1)).toEqual([]);
    expect(page).toMatchObject({ byRunbook: true, runbookHeld: false });

    ({ compute } = survivalWorld({ rps: 10, board: referenceBoardT3 }));
    place("monitor");
    forceFleet(compute, CONFIG.autoscaling.maxInstances);
    expect(buyRunbook()).toBe(true);
    page = openLeakPage(compute);
    expect(driveBot(RunbookPagerBot, PAGER_BOT_REACT_SEC + 1)).toEqual([{ t: PAGER_BOT_REACT_SEC, kind: "restart" }]);
    expect(page).toMatchObject({ phase: "restarting", byRunbook: false, runbookHeld: true });
  });

  it("a lone node is the bot's: it Replaces it 5 s in, before the alert, so the runbook never holds it", () => {
    const { compute } = survivalWorld({ rps: 5 });
    expect(buyRunbook()).toBe(true);
    const page = openLeakPage(compute);
    expect(driveBot(RunbookPagerBot, PAGER_BOT_REACT_SEC + 1)).toEqual([{ t: PAGER_BOT_REACT_SEC, kind: "replace" }]);
    expect(page.closed).toBe("replace");
    expect(page.runbookHeld).toBe(false);
  });
});

describe("B11: the decisions with the runbook, 10:00-20:00 (C5's re-run)", () => {
  const b11 = {};
  beforeAll(() => {
    b10Arms();
    b11.game = GO_SEEDS.map((seed) => playOnCall({ bot: RunbookPagerBot, seed, capSec: B11_CAP_SEC }));
    b11.trusting = GO_SEEDS.map((seed) => playOnCall({ bot: RunbookTrustingBot, seed, capSec: B11_CAP_SEC }));
    b11.ask = GO_SEEDS.map((seed) => scheduleAsk(RunbookPagerBot, seed));
    b11.askBefore = GO_SEEDS.map((seed) => scheduleAsk(PagerBot, seed));
    b11.askScript = GO_SEEDS.map((seed) => scheduleAsk(RunbookPagerBot, seed, { scriptBoard: true }));
    b11.askScriptBefore = GO_SEEDS.map((seed) => scheduleAsk(PagerBot, seed, { scriptBoard: true }));
  }, B11_TIMEOUT_MS);

  it("buys it once the first leak opens; on the healthy boards every leak after it is the runbook's", () => {
    for (const r of [...b11.game, ...b11.trusting, ...b11.ask, ...b11.askScript]) {
      const seed = `0x${r.seed.toString(16)}`;
      const from = boughtAt(r);
      expect(from, seed).not.toBeNull();
      expect(from, seed).toBeGreaterThanOrEqual(CONFIG.pager.unlockSec);
      expect(from, seed).toBeLessThanOrEqual(CONFIG.pager.unlockSec + PAGER_BOT_REACT_SEC);
      expect(r.decisions.filter((d) => d.kind === "runbook"), seed).toHaveLength(1);
    }
    for (const r of [...b11.ask, ...b11.askScript]) {
      const seed = `0x${r.seed.toString(16)}`;
      // Each Compute a fleet of 2 under the cap: the runbook meets every
      // leak at its alert, holds none, and the bot never Restarts or Replaces.
      expect(r.runbookHolds, seed).toEqual([]);
      expect(r.pages.runbookFixes, seed).toBeGreaterThan(0);
      expect(r.pages.crashes, seed).toBe(0);
      expect(r.decisions.filter((d) => d.kind === "restart" || d.kind === "replace"), seed).toEqual([]);
    }
    // ScriptBot's board has Monitoring, so the runbook acts on the frame
    // after the purchase (bought after the alert); the on-call board has
    // none, so it acts at the first leak's failures, 45 s after it opened.
    expect(b11.askScript.map((r) => formatGameTime(r.runbookActs[0].t))).toEqual(Array(5).fill("3:01.1"));
    expect(b11.ask.map((r) => formatGameTime(r.runbookActs[0].t))).toEqual(Array(5).fill("3:45.1"));
  }, SHORT_TIMEOUT_MS);

  it("the schedule's ask, 10:00-20:00: 12 a window on the on-call board, inside the 10-12 target; 9 on ScriptBot's board, under it (pinned)", () => {
    const ask = b11Summarize("B11 the schedule's ask, RunbookPagerBot, on-call board held healthy", b11.ask);
    const before = b11Summarize("B11 the schedule's ask, PagerBot, no runbook, on-call board", b11.askBefore);
    const script = b11Summarize("B11 the schedule's ask, RunbookPagerBot, ScriptBot's board held healthy", b11.askScript);
    const scriptBefore = b11Summarize("B11 the schedule's ask, PagerBot, no runbook, ScriptBot's board", b11.askScriptBefore);
    for (const ws of [ask, before, script, scriptBefore]) expect(ws.every((w) => w.full)).toBe(true);
    expect(ask.map((w) => w.n)).toEqual(C5_ASK);
    expect(before.map((w) => w.n)).toEqual(C5_ASK_BEFORE);
    expect(script.map((w) => w.n)).toEqual(C5_ASK_SCRIPT);
    expect(scriptBefore.map((w) => w.n)).toEqual(C5_ASK_SCRIPT_BEFORE);
    // The runbook takes decisions out of every window, on every seed.
    for (let i = 0; i < GO_SEEDS.length; i++) {
      expect(ask[i].n).toBeLessThan(before[i].n);
      expect(script[i].n).toBeLessThan(scriptBefore[i].n);
    }
    expect(medianOf(ask.map((w) => w.per10))).toBe(12);
    expect(medianOf(script.map((w) => w.per10))).toBe(9);
  }, SHORT_TIMEOUT_MS);

  it("C6: DIRECTION's runbook prediction is met with the 2x burst and its heads-up: RunbookPagerBot's median end (20:00.0) is over PagerBot's (19:04.1) (pinned)", () => {
    b11Summarize("B11 RunbookPagerBot, On Call as shipped (TRAFFIC_BURST on), cap 20:00", b11.game);
    b11Summarize("B11 PagerBot, no runbook (the B10 runs), same window", b10.pager);
    expect(b11.game.map((r) => formatGameTime(r.endSec))).toEqual(C5_GAME_ENDS);
    // Recorded, not tuned (the C6 tables at the top). At C5, with the 3x
    // burst, it was NOT met (7:33.0 against 10:03.4: longer on 0x5eed,
    // shorter on 0x7777, the same on the other three). At 2x without the
    // heads-up it was met (20:00.0 against 12:09.1, longer on four seeds).
    // With the heads-up both arms reach 20:00 on 0x5eed, and they split the
    // others: the runbook arm longer on 0x1234 and 0x0f0f, shorter on 0xabcd.
    expect(medianOf(b11.game.map((r) => r.endSec))).toBeGreaterThan(medianOf(b10.pager.map((r) => r.endSec)));
    const vsPager = b11.game.map((r, i) => {
      const [a, b] = [formatGameTime(r.endSec), formatGameTime(b10.pager[i].endSec)];
      return a === b ? "same" : r.endSec > b10.pager[i].endSec ? "longer" : "shorter";
    });
    expect(vsPager).toEqual(["same", "longer", "shorter", "longer", "same"]);
    for (const r of b11.game) {
      const seed = `0x${r.seed.toString(16)}`;
      // It answers a lone node 5 s after the page opens, inside the 45 s a
      // leak is silent, so the runbook never comes to hold one; no crash.
      expect(r.runbookHolds, seed).toEqual([]);
      expect(r.pages.crashes, seed).toBe(0);
    }
  }, SHORT_TIMEOUT_MS);

  it("DIRECTION's trust prediction is met: RunbookTrustingBot ends no earlier than IdleBot on any seed (pinned)", () => {
    b11Summarize("B11 RunbookTrustingBot (every leak to the runbook), On Call as shipped, cap 20:00", b11.trusting);
    b11Summarize("B11 IdleBot (the B10 runs), same window", b10.idle);
    expect(b11.trusting.map((r) => formatGameTime(r.endSec))).toEqual(C5_TRUSTING_ENDS);
    for (let i = 0; i < GO_SEEDS.length; i++) {
      expect(b11.trusting[i].endSec, `0x${GO_SEEDS[i].toString(16)}`).toBeGreaterThanOrEqual(b10.idle[i].endSec);
    }
    // Where its first Compute is a lone node at the alert the runbook holds
    // it, nobody answers, and the run is IdleBot's to the tenth (before C5
    // the runbook restarted it offline, and 0x5eed and 0x1234 ended 1-4 s
    // sooner than IdleBot). C6, the 2x burst and its heads-up: 0x1234 lives
    // to 12:53.9, the runbook holding a fleet at the cap (x5) from 12:29.4
    // that nobody answers; 0x7777 to 14:06.3 with no hold, the tenth
    // PagerBot's run ends at (in its burst from 14:00.0).
    const holds = b11.trusting.map((r) => r.runbookHolds.map((h) => `${formatGameTime(h.t)} ${h.type} x${h.instances}`));
    expect(holds).toEqual([["3:45.1 compute x1"], ["12:29.4 compute x5"], ["3:45.1 compute x1"], ["3:45.1 compute x1"], []]);
    for (const i of [0, 2, 3]) expect(formatGameTime(b11.trusting[i].endSec)).toBe(formatGameTime(b10.idle[i].endSec));
  }, SHORT_TIMEOUT_MS);

  it.runIf(SWEEP)("SS_SWEEP: the other boards and conditions, the same window", () => {
    const rows = (bot, opts = {}) => GO_SEEDS.map((seed) => playOnCall({ bot, seed, capSec: B11_CAP_SEC, ...opts }));
    b11Summarize("B11 RunbookPagerBot, random events off", rows(RunbookPagerBot, { events: false }));
    b11Summarize("B11 PagerBot, no runbook, random events off", rows(PagerBot, { events: false }));
    b11Summarize("B11 RunbookPagerBot, + ALB + Compute", rows(RunbookPagerBot, { board: redundantOnCallBoard }));
    b11Summarize("B11 PagerBot, no runbook, + ALB + Compute", rows(PagerBot, { board: redundantOnCallBoard }));
    // ScriptBot's board, the runbook arm and the no-runbook arm (C1's pinned
    // ScriptBot and ScriptIdle are the runbook arm).
    b11Summarize("B11 ScriptBot (the C1 runs' bot)", rows(ScriptBot));
    b11Summarize("B11 ScriptBot without the runbook step", withoutRunbookStep(() => rows(ScriptBot)));
    b11Summarize("B11 ScriptIdle without the runbook step", withoutRunbookStep(() => rows(ScriptIdle)));
  }, B11_TIMEOUT_MS);
});

// ================================================ C1: the phase C harness

// One bot driven by hand on a survivalWorld (the pager's scheduler parked,
// so only the pages a test opens are open): frames, and the bot after each
// whole second of game time, as the harness plays. Returns its decisions
// with the second each was made at.
function driveBot(bot, seconds) {
  const decisions = [];
  const ctx = {
    t: 0,
    decide(kind) {
      decisions.push({ t: ctx.t, kind });
    },
  };
  const frames = Math.round(seconds / DT);
  for (let i = 0; i < frames; i++) {
    tick();
    const n = Math.round(STATE.elapsedGameTime / DT);
    if (n % 10 === 0) {
      ctx.t = n / 10;
      bot(STATE, ctx);
    }
  }
  return decisions;
}

describe("C1: PagerBot's reaction delay, and the two ways a bot hears a page", () => {
  it("reactSec: the default is today's 5 s, and a longer one answers that much later", () => {
    expect(PAGER_BOT_REACT_SEC).toBe(5);
    for (const [bot, at] of [
      [PagerBot, 5],
      [makePagerBot(), 5],
      [makePagerBot({ reactSec: 15 }), 15],
      [makePagerBot({ reactSec: 25 }), 25],
    ]) {
      const { compute } = survivalWorld({ rps: 5 });
      openLeakPage(compute); // a lone node: PagerBot Replaces it
      expect(driveBot(bot, 30)).toEqual([{ t: at, kind: "replace" }]);
    }
  });

  it("'state' hears a page when it opens; 'notice' hears a silent leak only at its failures without Monitoring", () => {
    // Without Monitoring the leak is silent for its 45 s warning (B9): the
    // 'notice' bot answers 5 s after the first second it sees the failures,
    // never during the warning, while 'state' (PagerBot) answers at 5 s.
    let { compute } = survivalWorld({ rps: 5 });
    openLeakPage(compute);
    expect(driveBot(makePagerBot(), 10)).toEqual([{ t: 5, kind: "replace" }]);

    ({ compute } = survivalWorld({ rps: 5 }));
    const page = openLeakPage(compute);
    const late = driveBot(makePagerBot({ hearing: "notice" }), LEAK.warningSec + 10);
    expect(late).toHaveLength(1);
    expect(late[0].kind).toBe("replace");
    expect(late[0].t).toBeGreaterThanOrEqual(LEAK.warningSec + PAGER_BOT_REACT_SEC);
    expect(late[0].t).toBeLessThanOrEqual(LEAK.warningSec + PAGER_BOT_REACT_SEC + 1);
    expect(page.phase).toBe("failing"); // answered in its failures, as the player hears it
    expect(page.closed).toBe("replace");
  });

  it("'notice' hears the leak at its warning with Monitoring, and Node down at once either way", () => {
    // A page opens inside a frame (here the first, at 0.1 s, as the
    // scheduler opens one): the 'notice' bot hears it at its next second and
    // answers 5 s after that, the same second 'state' answers 5 s after the
    // page opened. So with Monitoring the two ways play the same.
    const answer = (hearing, monitoring, open) => {
      const { compute } = survivalWorld({ rps: 5 });
      if (monitoring) place("monitor");
      tick();
      open(compute);
      return driveBot(makePagerBot({ hearing }), 10);
    };
    expect(answer("notice", true, openLeakPage)).toEqual([{ t: 6, kind: "replace" }]);
    expect(answer("state", true, openLeakPage)).toEqual([{ t: 6, kind: "replace" }]);
    // Node down is loud: heard at once with no Monitoring on the board.
    expect(answer("notice", false, openDownPage)).toEqual([{ t: 6, kind: "repair-now" }]);
    expect(answer("state", false, openDownPage)).toEqual([{ t: 6, kind: "repair-now" }]);
  });

  it("a sibling with an open page of its own is not spare", () => {
    // Two tier-2 Computes behind the one ALB, each wired like the other.
    const computePair = () => {
      const nodes = buildReferenceBoard();
      nodes.compute.upgrade();
      const twin = place("compute");
      twin.upgrade();
      connect(nodes.alb, twin);
      for (const x of [nodes.cache, nodes.db, nodes.s3, nodes.search]) connect(twin, x);
      return { ...nodes, twin };
    };
    let { compute, twin } = survivalWorld({ rps: 5, board: computePair });
    expect(hasRedundantSibling(compute)).toBe(true);
    // The twin leaks: still routable (the warning), but not a spare.
    openLeakPage(twin);
    expect(isRoutable(twin)).toBe(true);
    expect(hasRedundantSibling(compute)).toBe(false);
    expect(hasRedundantSibling(twin)).toBe(true); // the Compute has no page
    expect(replaceNode(twin)).toBe(true);
    expect(hasRedundantSibling(compute)).toBe(true);

    // So Node down on the Compute while its twin leaks is a Repair now...
    ({ compute, twin } = survivalWorld({ rps: 5, board: computePair }));
    openDownPage(compute);
    openLeakPage(twin);
    expect(driveBot(PagerBot, 6)).toEqual([
      { t: 5, kind: "repair-now" },
      { t: 5, kind: "replace" },
    ]);
    // ...and with the twin healthy, the free one.
    ({ compute } = survivalWorld({ rps: 5, board: computePair }));
    openDownPage(compute);
    expect(driveBot(PagerBot, 6)).toEqual([{ t: 5, kind: "repair-slow" }]);
  });
});

// The wiring of a board by role: each node's links, in order, as the roles
// they lead to.
function wiringByRole(nodes) {
  const roleOf = new Map();
  for (const [role, node] of Object.entries(nodes)) if (role !== "bottleneck") roleOf.set(node.id, role);
  const out = {};
  for (const [role, node] of Object.entries(nodes)) {
    if (role !== "bottleneck") out[role] = node.connections.map((id) => roleOf.get(id) ?? id);
  }
  return out;
}

describe("C1: ScriptBot's build script", () => {
  it("buys the fixed list in order, each at the first frame the money covers its price plus $100", () => {
    // $200 in the bank, so the steps wait for the money (the tables start
    // with $500, where the first three land at once).
    const seen = [];
    let nodes = null;
    const r = withRandomEvents(false, () =>
      runSurvival({
        seed: GO_SEEDS[0],
        capSec: 8 * 60,
        board: () => (nodes = onCallBoard()),
        money: 200,
        autoRepair: true,
        pager: true,
        bot: ScriptBot,
        // After each frame and before the bot's build step on it: the money
        // it sees, and whether the runbook is on offer yet.
        onFrame: (state, n) => {
          seen[n] = { money: state.money, offered: !!state.pager.runbookOffered };
        },
      })
    );
    console.log(
      `C1 build script from $200, 0x${r.seed.toString(16)}: ` +
        r.builds.map((b) => `${b.step} ${formatGameTime(b.t)} ($${b.money.toFixed(0)} left)`).join(", ")
    );
    expect(r.builds.map((b) => b.step)).toEqual(BUILD_SCRIPT.map((s) => s.step));
    expect(SCRIPT_BUFFER).toBe(100);
    let prev = 0;
    let leftAfterPrev = null;
    r.builds.forEach((b, i) => {
      const step = BUILD_SCRIPT[i];
      const need = step.price() + SCRIPT_BUFFER;
      const ready = (m) => step.step !== "runbook" || seen[m].offered;
      const n = Math.round(b.t / SURVIVAL_DT);
      // The money covered price + $100 when it landed...
      expect(ready(n), step.step).toBe(true);
      expect(b.money + step.price(), step.step).toBeGreaterThanOrEqual(need - 1e-9);
      // ...and on no earlier frame since the step before it landed.
      if (n > prev) {
        if (i > 0) expect(!ready(prev) || leftAfterPrev < need, `${step.step}, frame ${prev}`).toBe(true);
        for (let m = prev + 1; m < n; m++) {
          expect(!ready(m) || seen[m].money < need, `${step.step}, frame ${m}`).toBe(true);
        }
      }
      prev = n;
      leftAfterPrev = b.money;
    });
    // At least one step had to wait for the money, so the rule was tested.
    expect(r.builds.some((b, i) => i > 0 && i !== 3 && b.t > r.builds[i - 1].t + 1)).toBe(true);
    expect(r.decisions.length).toBeGreaterThan(0); // and it answered pages

    // What it built: Monitoring, the second ALB and the second Compute at
    // tier 3 on its ASG, wired exactly as redundantOnCallBoard wires them,
    // and the runbook.
    const extra = (type, known) => STATE.services.filter((s) => s.type === type && s !== known);
    expect(extra("monitor", null)).toHaveLength(1);
    const [alb2] = extra("alb", nodes.alb);
    const [c2] = extra("compute", nodes.compute);
    expect(c2.tier).toBe(3);
    expect(c2.asgEnabled).toBe(true);
    expect(STATE.pager.runbook).toBe(true);
    const built = wiringByRole({ ...nodes, alb2, c2 });
    resetWorld({ money: 1e9, gameMode: "survival" });
    expect(built).toEqual(wiringByRole(redundantOnCallBoard()));
    expect(built.waf).toEqual(["alb", "alb2"]);
    expect(built.alb2).toEqual(["compute", "c2"]);
    expect(built.c2).toEqual(["cache", "db", "s3", "search"]);
  }, SHORT_TIMEOUT_MS);
});

// The phase C baseline: ScriptBot and ScriptIdle under B10's conditions, on
// TODAY's rules (the C1 table at the top). Recorded, not a target: the gate
// pins it digit for digit so that each later unit of phase C rewrites it.
// C2 (no scale-in during a restart) moved 0x1234 from 8:35.2 to 8:03.8 (the
// C2 table at the top); the other four and ScriptIdle are unchanged. C3 (the
// Node down warning) moved every ScriptBot run and four ScriptIdle runs, and
// 0x7777 reaches 20:00 (the C3 table at the top). C5 (the runbook at the
// alert, where there is a spare) moved every ScriptIdle run and no ScriptBot
// end (the C5 table at the top). C6 (the 2x burst in On Call) moved every
// ScriptBot run but 0x7777's survival, which it ended at 19:46.2, and four
// ScriptIdle runs; three ScriptBot runs reached 20:00. Its heads-up (the
// bursts land 30 s after their rolls) moved the other two to 20:00 and four
// ScriptIdle runs (the C6 tables at the top). ScriptBot never reads the
// heads-up: the move is when the bursts land, not an answer to them.
const C1_SCRIPT_ENDS = Array(5).fill("20:00.0");
const C1_IDLE_ENDS = ["6:22.0", "7:43.6", "5:21.8", "7:25.6", "5:45.4"];
const C1_BUILDS = [
  "0:00.1 0:00.1 0:00.1 3:00.1 3:00.1 3:02.0",
  "0:00.1 0:00.1 0:00.1 3:00.1 3:00.1 3:00.1",
  "0:00.1 0:00.1 0:00.1 3:00.1 3:00.1 3:00.1",
  "0:00.1 0:00.1 0:00.1 3:00.1 3:00.1 3:00.1",
  "0:00.1 0:00.1 0:00.1 3:00.1 3:00.1 3:04.3",
];

function c1Row(r) {
  const builds = r.builds.map((b) => `${b.step} ${formatGameTime(b.t)}`).join(", ");
  return `${b10Row(r)}\n        builds: ${builds}; min money $${r.minMoney.toFixed(0)}, end money $${r.endMoney.toFixed(0)}`;
}

function c1Summarize(label, runs) {
  console.log(
    `\n${label}, ${runs.length} seeds, cap ${formatGameTime(B10_CAP_SEC)}\n` +
      runs.map(c1Row).join("\n") +
      `\n  median end ${formatGameTime(medianOf(runs.map((r) => r.endSec)))},` +
      ` reached ${formatGameTime(B10_CAP_SEC)} ${runs.filter((r) => r.survived).length}/${runs.length}`
  );
}

// C1's two arms, ScriptBot and ScriptIdle, played once for the file: C1 pins
// them, and C7's 20:00 gate reads the same runs (the gate is these runs, so
// it costs the suite no time of its own).
const c1 = {};
function c1Arms() {
  c1.script ??= GO_SEEDS.map((seed) => playOnCall({ bot: ScriptBot, seed }));
  c1.idle ??= GO_SEEDS.map((seed) => playOnCall({ bot: ScriptIdle, seed }));
  return c1;
}

describe("C1: the phase C baseline, ScriptBot and ScriptIdle on today's rules (B10's conditions)", () => {
  beforeAll(() => {
    c1Arms();
  }, B10_TIMEOUT_MS);

  it("the money: $500 and the income pay for the whole script by 3:04.3 on every seed", () => {
    for (const runs of [c1.script, c1.idle]) {
      expect(runs.map((r) => r.builds.map((b) => formatGameTime(b.t)).join(" "))).toEqual(C1_BUILDS);
      for (const r of runs) {
        expect(r.builds.map((b) => b.step)).toEqual(BUILD_SCRIPT.map((s) => s.step));
        // The bank's lowest point is right after a build: never under the
        // $100 the script keeps, so the money never ran short.
        expect(r.minMoney).toBeGreaterThanOrEqual(SCRIPT_BUFFER);
      }
    }
  }, SHORT_TIMEOUT_MS);

  it("ScriptBot: every run reaches 20:00 (C6, the 2x burst and its heads-up); a run that ends would end to a pulled node with no spare or a burst (pinned)", () => {
    c1Summarize("C1 ScriptBot, On Call as the preview ships it (TRAFFIC_BURST on)", c1.script);
    expect(c1.script.map((r) => formatGameTime(r.endSec))).toEqual(C1_SCRIPT_ENDS);
    expect(c1.script.map((r) => r.survived)).toEqual(Array(5).fill(true));
    // C6: at 2x without the heads-up two runs ended inside a burst (0x0f0f
    // 17:33.0, 0x7777 19:46.2), the count decision 1's heads-up was built
    // on; with it, none does.
    expect(c1.script.filter((r) => !r.survived && r.eventAtEnd === "TRAFFIC_BURST")).toHaveLength(0);
    for (const r of c1.script) {
      const seed = `0x${r.seed.toString(16)}`;
      if (!r.survived) {
        // C3: only a node already pulled can end a run; one in its warning
        // (or repaired in place) is still serving.
        const spofDown = r.downs.some((d) => d.pulled && !d.spare);
        expect(spofDown || r.eventAtEnd === "TRAFFIC_BURST", `${seed} ended to neither`).toBe(true);
      }
      expect(r.pages.crashes, seed).toBe(0);
      expect(r.decisions.length, seed).toBeGreaterThan(0);
    }
  }, SHORT_TIMEOUT_MS);

  it("ScriptIdle: the same board, nobody answering, loses before 15:00 on every seed (pinned)", () => {
    c1Summarize("C1 ScriptIdle, On Call as the preview ships it (TRAFFIC_BURST on)", c1.idle);
    expect(c1.idle.map((r) => formatGameTime(r.endSec))).toEqual(C1_IDLE_ENDS);
    for (const r of c1.idle) {
      const seed = `0x${r.seed.toString(16)}`;
      expect(r.decisions, seed).toEqual([]);
      expect(r.survived, seed).toBe(false);
      expect(r.endSec, seed).toBeLessThan(15 * 60);
    }
    // C5: the runbook it bought at 3:00.1 meets the 3:00 leak on the next
    // frame (Monitoring: the alert is the warning). It restarts a fleet with
    // room for its surge and holds the rest; what it held nobody answered.
    // C6 (the 2x burst and its heads-up): the 3:00 leak's Compute is a fleet
    // with room on 0x5eed, 0x1234, 0x0f0f and 0x7777 (restarted) and a lone
    // node on 0xabcd (held), and every run meets a later leak on a lone node,
    // which it holds. (At 2x without the heads-up it was a lone node on
    // 0x1234 and 0x0f0f; at 3x a fleet with room on 0x1234 and a fleet at the
    // cap on 0xabcd: the C5 table. Which node a leak lands on is a draw, and
    // the bursts move the draws.)
    const first = (r) => [...r.runbookActs, ...r.runbookHolds].map((x) => x.t).sort((a, b) => a - b)[0];
    expect(c1.idle.map((r) => formatGameTime(first(r)))).toEqual(Array(5).fill("3:00.2"));
    expect(c1.idle.map((r) => r.runbookActs.length > 0)).toEqual([true, true, false, true, true]);
    expect(c1.idle.map((r) => r.runbookHolds.length > 0)).toEqual([true, true, true, true, true]);
    expect(c1.idle.map((r) => r.pages.runbookFixes > 0)).toEqual([true, true, false, true, true]);
  }, SHORT_TIMEOUT_MS);

  it.runIf(SWEEP)("SS_SWEEP: the floor and the ceiling beside it, and ScriptBot's causes one at a time", () => {
    const sweep = (label, opts) => c1Summarize(label, GO_SEEDS.map((seed) => playOnCall({ ...opts, seed })));
    sweep("C1 floor: PagerBot, on-call board, never builds (the B10 row)", { bot: PagerBot });
    sweep("C1 ceiling: PagerBot, redundantOnCallBoard from 0:00", { bot: PagerBot, board: redundantOnCallBoard });
    sweep("C1 ScriptBot, random events off (Node down without the bursts)", { bot: ScriptBot, events: false });
    sweep("C1 ScriptBot, no Node down (mix down 0), TRAFFIC_BURST on", { bot: ScriptBot, mix: { down: 0 } });
    sweep("C1 ScriptIdle, random events off", { bot: ScriptIdle, events: false });
  }, B10_TIMEOUT_MS);
});

// ============================== C2: no scale-in while a restart runs

// The scaler alone, by hand: `frames` calls of updateAutoscaling on a quiet
// reading (smoothedLoad 0, survival's signal; with no traffic totalLoad,
// campaign's and sandbox's, is 0 too), and the call on which it first
// retired an instance, or null.
function firstRetire(service, frames) {
  const start = service.instances;
  for (let i = 1; i <= frames; i++) {
    service.smoothedLoad = 0;
    updateAutoscaling(service, DT);
    if (service.instances < start) return i;
  }
  return null;
}

// The first call on which a hold of `sec` is met, adding DT a call as the
// scaler's streak does (floating point included).
function holdFrames(sec) {
  let acc = 0;
  let k = 0;
  while (acc < sec) {
    acc += DT;
    k++;
  }
  return k;
}

describe("C2: no scale-in while a restart runs", () => {
  it("a quiet fleet does not scale in while it restarts, and does a fresh hold after the restart ends", () => {
    // No traffic, so the fleet reads quiet the whole time: before C2 the
    // scaler retired one of the three 10 s into the restart (it reads the
    // instance that is out as serving), and again after its cooldown.
    const { compute } = survivalWorld({ rps: 0 });
    const sustain = CONFIG.autoscaling.survivalScaleInSustainSec;
    forceFleet(compute, 3);
    compute.asgCooldown = 0; // the scaler free to act
    const page = openLeakPage(compute);
    expect(restartSurges(compute)).toBe(true);
    expect(restartNode(compute)).toBe(true);
    const sizes = new Set();
    let closedAt = null;
    for (let i = 0; i < 600 && closedAt === null; i++) {
      tick();
      sizes.add(compute.instances + compute.warming.length);
      if (!compute.page) closedAt = STATE.elapsedGameTime;
    }
    expect(page.closed).toBe("restart");
    // The surge's warmup and three 6 s turns: twice the scale-in hold.
    expect(closedAt).toBeGreaterThan(2 * sustain);
    expect([...sizes]).toEqual([3]);
    // After it: a quiet reading during the restart fed no streak, so the
    // first retire waits a whole hold from the close, then the fleet goes
    // on down to minInstances as before.
    let retiredAt = null;
    for (let i = 0; i < 600 && retiredAt === null; i++) {
      tick();
      if (compute.instances < 3) retiredAt = STATE.elapsedGameTime;
    }
    expect(retiredAt).not.toBeNull();
    expect(retiredAt - closedAt).toBeGreaterThanOrEqual(sustain - 1e-6);
    expect(retiredAt - closedAt).toBeLessThanOrEqual(sustain + 3 * DT);
    runFor(60);
    expect(compute.instances).toBe(CONFIG.autoscaling.minInstances);
  }, SHORT_TIMEOUT_MS);

  it("holds through a roll at the cap (no surge) and a lone node's offline restart; scale-out still runs", () => {
    // At the cap: the B7 case (0x1234 at 15:22), a quiet reading mid-roll.
    let { compute } = survivalWorld({ rps: 0 });
    const max = CONFIG.autoscaling.maxInstances;
    forceFleet(compute, max);
    compute.asgCooldown = 0;
    openLeakPage(compute);
    expect(restartSurges(compute)).toBe(false);
    expect(restartNode(compute)).toBe(true);
    expect(firstRetire(compute, 300)).toBeNull();
    expect(compute.instances).toBe(max);

    // A fleet of one with a boot warming restarts as a lone node (offline):
    // scale-in would cancel the boot; it is held too.
    ({ compute } = survivalWorld({ rps: 0 }));
    forceFleet(compute, 1);
    compute.warming.push({ remaining: Infinity });
    compute.asgCooldown = 0;
    const lone = openLeakPage(compute);
    expect(restartNode(compute)).toBe(true);
    expect(lone.rolling).toBe(false);
    for (let i = 0; i < 300; i++) {
      compute.smoothedLoad = 0;
      updateAutoscaling(compute, DT);
    }
    expect(compute.warming).toHaveLength(1);

    // Scale-OUT is not held: far over the target mid-restart, it boots.
    ({ compute } = survivalWorld({ rps: 0 }));
    forceFleet(compute, 2);
    compute.asgCooldown = 0;
    openLeakPage(compute);
    expect(restartNode(compute)).toBe(true);
    compute.smoothedLoad = 1;
    for (let i = 0; i < 20; i++) updateAutoscaling(compute, DT);
    expect(compute.warming).toHaveLength(1);
  });

  it("only a restart holds it: no page (Classic), a leak's warning and failing, and Node down retire on the plain rule", () => {
    const sustain = CONFIG.autoscaling.survivalScaleInSustainSec;
    const due = holdFrames(sustain);
    const fleet = () => {
      const { compute } = survivalWorld({ rps: 0 });
      forceFleet(compute, 3);
      compute.asgCooldown = 0;
      return compute;
    };
    // No page: what every fleet outside an On Call run has.
    let compute = fleet();
    expect(firstRetire(compute, 300)).toBe(due);
    // A leak in its warning, and in its failing phase.
    compute = fleet();
    openLeakPage(compute);
    expect(firstRetire(compute, 300)).toBe(due);
    compute = fleet();
    const leak = openLeakPage(compute);
    for (let i = 0; i < Math.round((LEAK.warningSec + 1) / DT); i++) {
      STATE.elapsedGameTime += DT;
      updatePager(DT);
    }
    expect(leak.phase).toBe("failing");
    expect(firstRetire(compute, 300)).toBe(due);
    // Node down, down and repairing.
    compute = fleet();
    openDownPage(compute);
    expect(firstRetire(compute, 300)).toBe(due);
    compute = fleet();
    openDownPage(compute);
    expect(repairSlowly(compute)).toBe(true);
    expect(firstRetire(compute, 300)).toBe(due);

    // Sandbox (campaign's rules too): no pager at all, the plain rule on
    // totalLoad and sustainSec.
    resetWorld({ money: 1e9, gameMode: "sandbox" });
    compute = place("compute");
    forceFleet(compute, 3);
    compute.asgCooldown = 0;
    expect(compute.page ?? null).toBeNull();
    expect(firstRetire(compute, 300)).toBe(holdFrames(CONFIG.autoscaling.sustainSec));
  });
});

// ======================================== C4: a pulled CDN, STATIC only

describe("C4: a pulled CDN is skipped by STATIC only", () => {
  afterEach(() => {
    if (STATE.intervention?.activeEvent) endRandomEvent();
  });

  // Where routeRequestToEntry sends one request of `type`: the type of the
  // entry node it flies to, or null when it fails at the Internet. A probe:
  // the request is taken back off the board, its slot on the target given
  // back, so it leaves nothing behind.
  function entryOf(type) {
    const req = new Request(type);
    STATE.requests.push(req);
    routeRequestToEntry(req, type);
    const to = req.isMoving ? req.target : null;
    if (to) to.incomingCount--;
    removeRequest(req);
    return to ? to.type : null;
  }
  const TYPES = ["STATIC", "READ", "WRITE", "UPLOAD", "SEARCH", "MALICIOUS"];
  const entries = () => Object.fromEntries(TYPES.map((t) => [t, entryOf(t)]));
  // The reference board's two doors: everything by the WAF, STATIC by the CDN.
  const VIA_WAF = Object.fromEntries(TYPES.map((t) => [t, "waf"]));
  const AS_BUILT = { ...VIA_WAF, STATIC: "cdn" };
  const STATIC_ONLY = { STATIC: 1, READ: 0, WRITE: 0, UPLOAD: 0, SEARCH: 0, MALICIOUS: 0, INFERENCE: 0 };

  // The types of whatever is on the CDN or flying to it right now, added to `into`.
  function onNode(node, into) {
    for (const r of STATE.requests) if (r.isMoving && r.target === node) into.add(r.type);
    for (const r of [...node.queue, ...node.processing.map((job) => job.req)]) into.add(r.type);
    return into;
  }

  it("STATIC leaves the CDN only while it is pulled: not in its warning, not repaired in place, and back once repaired", () => {
    const { cdn } = survivalWorld({ rps: 0 });
    expect(entries()).toEqual(AS_BUILT);
    // Failing its health checks, the CDN is still in rotation.
    openDownPage(cdn);
    expect(cdn.page.phase).toBe("warning");
    expect(entries()).toEqual(AS_BUILT);
    // Repaired in place: it never leaves rotation.
    expect(repairNow(cdn)).toBe(true);
    expect(cdn.page.offline).toBe(false);
    expect(entries()).toEqual(AS_BUILT);
    runFor(DOWN.repairNowSec + 0.5);
    expect(cdn.page).toBeNull();
    // Pulled: STATIC takes the WAF path; nothing else ever came to the CDN.
    openDownPage(cdn, { pulled: true });
    expect(entries()).toEqual(VIA_WAF);
    // Under its repair after the pull it is still out of rotation.
    expect(repairSlowly(cdn)).toBe(true);
    expect(entries()).toEqual(VIA_WAF);
    runFor(DOWN.repairSlowSec + 0.5);
    expect(cdn.page).toBeNull();
    expect(entries()).toEqual(AS_BUILT);
  });

  it("with a second CDN, STATIC stays at the edge: the pulled one is skipped for the one in rotation", () => {
    const { cdn, s3 } = survivalWorld({ rps: 0 });
    const cdn2 = place("cdn");
    connect("internet", cdn2);
    connect(cdn2, s3);
    openDownPage(cdn, { pulled: true });
    for (let i = 0; i < 4; i++) expect(entryOf("STATIC")).toBe("cdn");
    const req = new Request("STATIC");
    STATE.requests.push(req);
    routeRequestToEntry(req, "STATIC");
    expect(req.target).toBe(cdn2);
  });

  it("with the CDN pulled, STATIC is served by the WAF path (WAF, ALB, Compute, S3): no failure, nothing lands on the CDN", () => {
    vi.useFakeTimers();
    const { cdn, waf } = survivalWorld({ rps: 8, board: referenceBoardT3 });
    STATE.trafficDistribution = { ...STATIC_ONLY };
    runFor(10);
    // What was on the CDN or flying to it ends with the pull, as on any node.
    openDownPage(cdn, { pulled: true });
    tick();
    const failed = STATE.failures.STATIC;
    const served = STATE.requestsProcessed;
    const seen = new Set();
    let viaWaf = 0;
    runFor(30, () => {
      onNode(cdn, seen);
      viaWaf += waf.queue.length + waf.processing.length;
    });
    expect([...seen]).toEqual([]);
    expect(cdn.incomingCount).toBe(0);
    expect(viaWaf).toBeGreaterThan(0);
    expect(STATE.failures.STATIC - failed).toBe(0);
    // 8 rps for 30 s, all of it STATIC: served, less what is still in the air.
    expect(STATE.requestsProcessed - served).toBeGreaterThan(200);
  }, SHORT_TIMEOUT_MS);

  it("a pulled lone WAF still fails its traffic: READ, WRITE and attacks never reach the CDN, attacks are removed, not breaches", () => {
    vi.useFakeTimers();
    const { waf, cdn } = survivalWorld({ rps: 10 });
    runFor(10);
    openDownPage(waf, { pulled: true });
    // The front door is closed, and the CDN in rotation keeps its STATIC.
    expect(entries()).toEqual(AS_BUILT);
    const breaches = STATE.failures.MALICIOUS;
    const blocked = STATE.score.maliciousBlocked;
    const noRoute = STATE.failuresByReason[FAIL_REASONS.NO_ROUTE] || 0;
    const staticFailed = STATE.failures.STATIC;
    const seen = new Set();
    runFor(10, () => {
      expect(waf.queue).toHaveLength(0);
      onNode(cdn, seen);
    });
    expect([...seen]).toEqual(["STATIC"]);
    expect(STATE.failures.MALICIOUS).toBe(breaches);
    expect(STATE.score.maliciousBlocked).toBe(blocked);
    expect(STATE.failuresByReason[FAIL_REASONS.BREACH]).toBeUndefined();
    expect(STATE.failuresByReason[FAIL_REASONS.NO_ROUTE] - noRoute).toBeGreaterThan(30);
    expect(STATE.failures.STATIC).toBe(staticFailed);

    // The CDN pulled too: STATIC has no door left but the dead WAF, and
    // fails there with the rest. Nothing at all goes to the CDN.
    openDownPage(cdn, { pulled: true });
    expect(entries()).toEqual(VIA_WAF);
    const staticBefore = STATE.failures.STATIC;
    seen.clear();
    runFor(10, () => onNode(cdn, seen));
    expect([...seen]).toEqual([]);
    expect(STATE.failures.STATIC - staticBefore).toBeGreaterThan(5);
    expect(STATE.failures.MALICIOUS).toBe(breaches);
    expect(STATE.failuresByReason[FAIL_REASONS.BREACH]).toBeUndefined();
  });

  it("Classic routing is unchanged: STATIC at the CDN, the WAF way only while a SERVICE_OUTAGE has the CDN, and a lone tripped CDN still gets it", () => {
    resetWorld({ money: 1e9, gameMode: "survival" });
    const { cdn } = buildReferenceBoard();
    expect(STATE.pager.enabled).toBe(false);
    expect(entries()).toEqual(AS_BUILT);
    // Classic's outage disables the CDN (isDisabled): STATIC takes the WAF
    // path until it ends, as it always has.
    triggerRandomEvent("SERVICE_OUTAGE", 30000, cdn.id);
    expect(cdn.isDisabled).toBe(true);
    expect(entries()).toEqual(VIA_WAF);
    endRandomEvent();
    expect(cdn.isDisabled).toBe(false);
    expect(entries()).toEqual(AS_BUILT);
    // An open breaker is not a pull: the entry picker's no-alternative rule
    // still sends the only CDN its STATIC.
    cdn.breakerState = "open";
    expect(isRoutable(cdn)).toBe(false);
    expect(entries()).toEqual(AS_BUILT);
    // No Classic node ever has a page.
    expect(STATE.services.every((s) => (s.page ?? null) === null)).toBe(true);
  });
});

// ============================== C6: TRAFFIC_BURST at 2x in On Call

// The first TRAFFIC_BURST of a run on the on-call board (IdleBot, random
// events on), in Classic (the pager off) or On Call (on): the frame its roll
// announced it (`rolledAt`, On Call only: Classic fires at the roll), the
// frame it started, its deadline, its multiplier, the requests spawned in
// its frames (`spawned`) against what the base rate alone spawns in the same
// frames (`base`, the sum of currentRPS times dt), and the run's warnings. A
// frame spawns at the rate and multiplier left by the frame before it, so
// that is what is summed. `monitor` adds a Monitoring node to the board,
// "live" or "knocked-out" (isDisabled: hasMonitoring()'s own rule): placing
// one draws its id from the seeded stream, so a run with one is compared
// with a run with one knocked out, not with a board without it.
function firstBurst(seed, onCall, { monitor = null } = {}) {
  const seen = new WeakSet();
  let prev = null;
  const b = { rolledAt: null, start: null, endsAt: null, end: null, multiplier: null, spawned: 0, base: 0, warnings: [] };
  const board = monitor
    ? () => {
        const nodes = onCallBoard();
        const m = place("monitor");
        if (monitor === "knocked-out") m.isDisabled = true;
        return nodes;
      }
    : onCallBoard;
  // STATE.intervention.warnings outlives a run (nothing resets it), so this
  // run's are the ones pushed after this point.
  const w0 = STATE.intervention.warnings.length;
  runSurvival({
    seed,
    capSec: 130,
    board,
    autoRepair: true,
    pager: onCall,
    bot: IdleBot,
    onFrame: (state) => {
      const fresh = state.requests.filter((r) => !seen.has(r));
      for (const r of fresh) seen.add(r);
      if (prev && prev.multiplier > 1 && b.end === null) {
        b.spawned += fresh.length;
        b.base += prev.rps * SURVIVAL_DT;
      }
      if (state.intervention.pendingBurst && b.rolledAt === null) b.rolledAt = state.elapsedGameTime;
      const ev = state.intervention.activeEvent;
      if (ev === "TRAFFIC_BURST" && b.start === null) {
        b.start = state.elapsedGameTime;
        b.endsAt = state.intervention.eventEndTime;
        b.multiplier = state.intervention.trafficBurstMultiplier;
      }
      if (b.start !== null && b.end === null && ev !== "TRAFFIC_BURST") b.end = state.elapsedGameTime;
      prev = { multiplier: state.intervention.trafficBurstMultiplier, rps: state.currentRPS };
    },
  });
  b.warnings = STATE.intervention.warnings.slice(w0).map((w) => w.message);
  return b;
}

const EMOJI = /\p{Extended_Pictographic}/u;

describe("C6: TRAFFIC_BURST is 2x for 30 s in On Call, 3x everywhere else, with a heads-up for Monitoring", () => {
  afterEach(() => {
    if (STATE.intervention?.activeEvent) endRandomEvent();
  });

  it("lives in CONFIG.pager: 2x in an On Call run; Classic Survival, sandbox and campaign keep 3x", () => {
    expect(CONFIG.pager.burstMultiplier).toBe(2);
    resetWorld({ gameMode: "survival" });
    expect(STATE.pager.enabled).toBe(false);
    expect(trafficBurstMultiplier()).toBe(3);
    STATE.pager.enabled = true;
    expect(trafficBurstMultiplier()).toBe(2);
    // Only a survival run is On Call, whatever the flag says.
    for (const gameMode of ["sandbox", "campaign"]) {
      resetWorld({ gameMode });
      STATE.pager.enabled = true;
      expect(trafficBurstMultiplier(), gameMode).toBe(3);
      triggerRandomEvent("TRAFFIC_BURST", 30000);
      expect(STATE.intervention.trafficBurstMultiplier, gameMode).toBe(3);
      endRandomEvent();
      expect(STATE.intervention.trafficBurstMultiplier, gameMode).toBe(1);
    }
  });

  it("the same seed in both modes: rolled on the same frame, the burst runs 30 s at 3x the base rate in Classic (at the roll) and 2x in On Call (30 s after it)", () => {
    // 0x1234's first random event is a burst rolled at 1:00 in either mode
    // (no page opens before 3:00, so the two runs are the same up to it).
    const classic = firstBurst(0x1234, false);
    const onCall = firstBurst(0x1234, true);
    expect(classic.rolledAt).toBeNull(); // Classic fires at the roll
    expect(formatGameTime(classic.start)).toBe("1:00.0");
    expect(formatGameTime(onCall.rolledAt)).toBe("1:00.0");
    // On Call's lands CONFIG.pager.burstHeadsUpSec later, on the first frame
    // at or past it (summed frames drift, so that can be the frame after).
    expect(CONFIG.pager.burstHeadsUpSec).toBe(30);
    expect(onCall.start - onCall.rolledAt).toBeGreaterThanOrEqual(30 - 1e-6);
    expect(onCall.start - onCall.rolledAt).toBeLessThanOrEqual(30 + SURVIVAL_DT + 1e-6);
    for (const b of [classic, onCall]) {
      expect(b.endsAt - b.start).toBeCloseTo(30, 6);
      // It ends on the first frame at or past its deadline.
      expect(b.end - b.start).toBeGreaterThanOrEqual(30 - 1e-6);
      expect(b.end - b.start).toBeLessThanOrEqual(30 + SURVIVAL_DT + 1e-6);
    }
    expect(classic.multiplier).toBe(3);
    expect(onCall.multiplier).toBe(2);
    // The burst multiplies the run's base rate, to within a request of the
    // spawner's rounding.
    for (const b of [classic, onCall]) expect(b.base).toBeGreaterThan(100);
    expect(Math.abs(classic.spawned - 3 * classic.base)).toBeLessThan(2);
    expect(Math.abs(onCall.spawned - 2 * onCall.base)).toBeLessThan(2);
  }, SHORT_TIMEOUT_MS);

  it("the heads-up: with a live Monitoring node On Call says so at the roll, 30 s ahead; knocked out or absent, nothing; the burst lands at the same moment either way", () => {
    // 0x7777 with a Monitoring node on the board rolls its first burst at 0:30.
    const heard = firstBurst(0x7777, true, { monitor: "live" });
    const unheard = firstBurst(0x7777, true, { monitor: "knocked-out" });
    const text = i18n.t("oncall_burst_heads_up", { t: 30, x: 2, s: 30 });
    const burst = i18n.t("oncall_burst_warning", { x: 2, s: 30 });
    expect(text).toBe("Monitoring: TRAFFIC BURST in 30s (2x requests for 30s)");
    expect(formatGameTime(heard.rolledAt)).toBe("0:30.0");
    expect(heard.start - heard.rolledAt).toBeGreaterThanOrEqual(30 - 1e-6);
    expect(heard.start - heard.rolledAt).toBeLessThanOrEqual(30 + SURVIVAL_DT + 1e-6);
    // Heard once, before the burst's own warning.
    expect(heard.warnings.filter((w) => w === text)).toHaveLength(1);
    expect(heard.warnings.indexOf(text)).toBeLessThan(heard.warnings.indexOf(burst));
    // Knocked out, nothing; the burst still comes, with its own warning.
    expect(unheard.warnings).not.toContain(text);
    expect(unheard.warnings).toContain(burst);
    // The notice is information only: the same roll, start, end and size.
    for (const k of ["rolledAt", "start", "end", "multiplier", "spawned"]) expect(heard[k], k).toBe(unheard[k]);
    // The on-call board the gate plays has no Monitoring node: no heads-up.
    expect(firstBurst(0x1234, true).warnings).not.toContain(text);
    // Classic has none, with Monitoring or not: its burst fires at the roll.
    const classic = firstBurst(0x7777, false, { monitor: "live" });
    expect(classic.rolledAt).toBeNull();
    expect(classic.warnings).not.toContain(text);
    expect(classic.warnings).toContain(i18n.t("traffic_burst_warning"));
  }, SHORT_TIMEOUT_MS);

  it("the heads-up toast has no emoji, and every locale fills in all three numbers", () => {
    if (i18n.currentLocale !== "en") {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      i18n.setLocale("en");
      spy.mockRestore();
    }
    resetWorld({ gameMode: "survival" });
    place("monitor");
    STATE.pager.enabled = true;
    const types = CONFIG.survival.randomEvents.types;
    vi.spyOn(Math, "random").mockReturnValue((types.indexOf("TRAFFIC_BURST") + 0.5) / types.length);
    try {
      triggerRandomEvent();
    } finally {
      vi.restoreAllMocks();
    }
    expect(STATE.intervention.activeEvent).toBeNull();
    expect(STATE.intervention.pendingBurst).not.toBeNull();
    const toast = [...document.querySelectorAll("#intervention-warnings .intervention-warning")].at(-1).textContent;
    expect(toast.trim()).toBe("Monitoring: TRAFFIC BURST in 30s (2x requests for 30s)");
    for (const [code, table] of Object.entries(i18n.translations)) {
      const text = table.oncall_burst_heads_up;
      expect(text, code).toBeTypeOf("string");
      expect(EMOJI.test(text), `${code}: ${text}`).toBe(false);
      for (const p of ["{t}", "{x}", "{s}"]) expect(text, code).toContain(p);
    }
    resetWorld({ gameMode: "survival" });
    expect(STATE.intervention.pendingBurst).toBeNull();
  });

  it("the warning per mode: On Call's own text with no emoji, Classic's as before", () => {
    const lastWarning = () => STATE.intervention.warnings.at(-1)?.message;
    if (i18n.currentLocale !== "en") {
      const spy = vi.spyOn(console, "log").mockImplementation(() => {});
      i18n.setLocale("en");
      spy.mockRestore();
    }
    // What the player sees: the toast and the event bar's icon.
    const lastToast = () => [...document.querySelectorAll("#intervention-warnings .intervention-warning")].at(-1)?.textContent ?? "";
    const barIcon = () => document.getElementById("active-event-icon").textContent;

    resetWorld({ gameMode: "survival" });
    STATE.pager.enabled = true;
    triggerRandomEvent("TRAFFIC_BURST", 30000);
    expect(lastWarning()).toBe("TRAFFIC BURST: 2x requests for 30s");
    expect(lastWarning()).toBe(i18n.t("oncall_burst_warning", { x: CONFIG.pager.burstMultiplier, s: 30 }));
    // No emoji anywhere on it: not in the text, not as the toast's badge, not
    // on the event bar.
    expect(lastToast().trim()).toBe("TRAFFIC BURST: 2x requests for 30s");
    expect(barIcon()).toBe("");
    endRandomEvent();
    // A resume after a pause starts the burst again with the seconds it had
    // left, and the On Call text says how many.
    triggerRandomEvent("TRAFFIC_BURST", 11500);
    expect(lastWarning()).toBe("TRAFFIC BURST: 2x requests for 12s");
    endRandomEvent();

    resetWorld({ gameMode: "survival" });
    triggerRandomEvent("TRAFFIC_BURST", 30000);
    expect(lastWarning()).toBe(i18n.t("traffic_burst_warning"));
    expect(lastWarning()).toContain("3×");
    // Classic's toast keeps its badge and its bar its rocket, as before.
    expect(lastToast()).toContain("📢");
    expect(lastToast()).toContain(i18n.t("traffic_burst_warning"));
    expect(barIcon()).toBe("🚀");
    endRandomEvent();

    // No locale's On Call warning carries an emoji, and each fills both
    // numbers in.
    for (const [code, table] of Object.entries(i18n.translations)) {
      const text = table.oncall_burst_warning;
      expect(text, code).toBeTypeOf("string");
      expect(EMOJI.test(text), `${code}: ${text}`).toBe(false);
      expect(text, code).toContain("{x}");
      expect(text, code).toContain("{s}");
    }
  });
});

// ========================== C7: the 20:00 gate (decision 2), ScriptBot's runs

// The rules the gate was measured under (the C7 table at the top): On Call as
// the preview ships it. A change to any of them re-measures the gate.
const C7_RULES = {
  startBudget: 500,
  randomEvents: true,
  randomEventTypes: ["TRAFFIC_BURST"],
  burstMultiplier: 2,
  burstHeadsUpSec: 30,
  mix: { leak: 1, down: 1 },
  unlockSec: 180,
  downUnlockSec: 300,
  twoAtOnceSec: 600,
  downWarningSec: 20,
  leakWarningSec: 45,
  runbookCost: 200,
};
const C7_NEEDED = 4; // of the 5 seeds (DIRECTION.md, "The competent player")
// The bursts each ScriptBot run met, by when they started (recorded).
const C7_BURSTS = [
  [],
  ["1:30.1", "10:00.0"],
  ["3:00.1", "13:30.0"],
  ["1:00.0", "7:30.0", "11:00.0", "14:30.0", "18:00.1"],
  ["4:00.1", "5:30.0", "7:00.0", "9:00.0", "13:00.0"],
];
// B11's density on ScriptBot's board, 10:00-20:00, recorded (the C7 table).
const C7_DECISIONS = [10, 8, 11, 11, 13];
const C7_RUNBOOK_ACTS = [6, 10, 6, 7, 3];
const C7_WINDOW_PAGES = { leaks: [7, 10, 7, 7, 3], downs: [9, 8, 9, 11, 15] };
const C7_KINDS = { "repair-now": 35, "repair-slow": 16, replace: 2 };
// 16 seeds beyond SEEDS for the SS_SWEEP rows, drawn once from
// mulberry32(0xc7c7) (Math.floor(x * 0x10000)), not picked.
const C7_MORE_SEEDS = [
  0x93ea, 0x76c6, 0xf567, 0xee61, 0x0b18, 0xeb19, 0x4632, 0xea2a,
  0x836d, 0x50a9, 0xf148, 0x0688, 0x4423, 0x2873, 0x4f76, 0xd4a1,
];

describe("C7: the 20:00 gate, ScriptBot from $500 on the on-call board under the shipped rules", () => {
  beforeAll(() => {
    c1Arms();
  }, B10_TIMEOUT_MS);

  it("is measured under the shipped rules: both page kinds, the 2x burst with its heads-up, the runbook, $500", () => {
    expect({
      startBudget: CONFIG.survival.startBudget,
      randomEvents: CONFIG.survival.randomEvents.enabled,
      randomEventTypes: CONFIG.pager.randomEventTypes,
      burstMultiplier: CONFIG.pager.burstMultiplier,
      burstHeadsUpSec: CONFIG.pager.burstHeadsUpSec,
      mix: CONFIG.pager.mix,
      unlockSec: CONFIG.pager.unlockSec,
      downUnlockSec: DOWN.unlockSec,
      twoAtOnceSec: CONFIG.pager.twoAtOnceSec,
      downWarningSec: DOWN.warningSec,
      leakWarningSec: LEAK.warningSec,
      runbookCost: CONFIG.pager.runbook.cost,
    }).toEqual(C7_RULES);
    for (const r of [...c1.script, ...c1.idle]) {
      const seed = `0x${r.seed.toString(16)}`;
      expect(r.capSec, seed).toBe(20 * 60);
      // The burst is the only event; every ScriptBot run met both kinds of
      // page (ScriptIdle's 0x5eed ends at 6:22.0 before a Node down).
      expect(r.fired.every((e) => e === "TRAFFIC_BURST"), seed).toBe(true);
      if (c1.script.includes(r)) {
        expect(new Set(r.opens.map((o) => o.kind)), seed).toEqual(new Set(["leak", "down"]));
      }
      // Built from the start budget: the first three steps cost $185 at 0:00.1.
      expect(r.builds.map((b) => b.step), seed).toEqual(BUILD_SCRIPT.map((s) => s.step));
      expect(r.builds[2].money, seed).toBeGreaterThan(C7_RULES.startBudget - 185 - 1);
      expect(r.builds[2].money, seed).toBeLessThan(C7_RULES.startBudget - 185 + 1);
    }
  }, SHORT_TIMEOUT_MS);

  it("THE GATE: ScriptBot reaches 20:00 on at least 4 of 5 seeds (measured: 5 of 5)", () => {
    c1Summarize("C7 the 20:00 gate: ScriptBot (C1's runs)", c1.script);
    const reached = c1.script.filter((r) => r.survived && r.endSec >= B10_CAP_SEC - 1e-6);
    expect(reached.length).toBeGreaterThanOrEqual(C7_NEEDED);
    // How many 2x bursts each run met by 20:00 (recorded, the C7 table): the
    // heads-up holds the roll a check longer, and 0x5eed's one roll, at
    // 19:30.0, would land at the cap. A pass on a seed with no burst says
    // nothing about the burst.
    expect(c1.script.map((r) => r.bursts.map((t) => formatGameTime(t)))).toEqual(C7_BURSTS);
    // Answering, not a quiet run: every run answered Node down, and no leak
    // reached its crash.
    for (const r of c1.script) {
      const seed = `0x${r.seed.toString(16)}`;
      expect(r.decisions.some((d) => d.kind === "repair-now"), seed).toBe(true);
      expect(r.pages.crashes, seed).toBe(0);
    }
  }, SHORT_TIMEOUT_MS);

  it("THE GATE: ScriptIdle, the same script with nobody answering, ends before 15:00 on 5 of 5", () => {
    for (const r of c1.idle) {
      const seed = `0x${r.seed.toString(16)}`;
      expect(r.survived, seed).toBe(false);
      expect(r.endSec, seed).toBeLessThan(15 * 60);
      expect(r.decisions, seed).toEqual([]);
      // It built the same board ScriptBot did, runbook included.
      expect(r.builds.map((b) => b.step), seed).toEqual(BUILD_SCRIPT.map((s) => s.step));
    }
    // The gap the gate is about: the same board, answered or not.
    expect(Math.min(...c1.script.map((r) => r.endSec))).toBeGreaterThan(Math.max(...c1.idle.map((r) => r.endSec)));
  }, SHORT_TIMEOUT_MS);

  it("B11's density on ScriptBot's board, 10:00-20:00: 10, 8, 11, 11 and 13 decisions, median 11 a window, inside the 10-12 target (recorded, pinned)", () => {
    const ws = b11Summarize("C7 ScriptBot, On Call as the preview ships it (the gate's runs)", c1.script);
    // Recorded, not tuned (the C7 table at the top).
    expect(ws.every((w) => w.full)).toBe(true);
    expect(ws.map((w) => w.n)).toEqual(C7_DECISIONS);
    expect(ws.map((w) => w.acts)).toEqual(C7_RUNBOOK_ACTS);
    expect({ leaks: ws.map((w) => w.leaks), downs: ws.map((w) => w.downs) }).toEqual(C7_WINDOW_PAGES);
    const kinds = {};
    for (const w of ws) for (const [k, n] of Object.entries(w.kinds)) kinds[k] = (kinds[k] || 0) + n;
    expect(kinds).toEqual(C7_KINDS);
    const median = medianOf(ws.map((w) => w.per10));
    expect(median).toBe(11);
    // DIRECTION.md's prediction for B11 with the runbook: 10-12 a window.
    expect(median).toBeGreaterThanOrEqual(10);
    expect(median).toBeLessThanOrEqual(12);
  }, SHORT_TIMEOUT_MS);

  // Recorded as a todo with its numbers, not as a gate (the C7 table at the
  // top): the gate as written is met, on its five seeds only.
  it.todo(
    "C7 beyond the gate's five seeds (SS_SWEEP=1): ScriptBot reaches 20:00 on 7 of 19 other seeds (0/3 of SEEDS, 7/16 more), 12 of 24 in all; of its 12 ends, 9 are inside a 2x burst and 3 a Compute pulled by its own free repair"
  );

  it.runIf(SWEEP)("SS_SWEEP: beyond the gate's five seeds, and ScriptBot answering at 15 s", () => {
    const rows = (bot, seeds) => seeds.map((seed) => playOnCall({ bot, seed }));
    const both = (label, runs) => {
      c1Summarize(label, runs);
      b11Summarize(label, runs);
      console.log(
        `  bursts met: ` +
          runs.map((r) => `0x${r.seed.toString(16)} [${r.bursts.map((t) => formatGameTime(t)).join(" ")}]`).join(", ")
      );
    };
    const others = SEEDS.slice(GO_SEEDS.length);
    both("C7 ScriptBot, the other SEEDS", rows(ScriptBot, others));
    c1Summarize("C7 ScriptIdle, the other SEEDS", rows(ScriptIdle, others));
    both("C7 ScriptBot, 16 more seeds", rows(ScriptBot, C7_MORE_SEEDS));
    c1Summarize("C7 ScriptIdle, 16 more seeds", rows(ScriptIdle, C7_MORE_SEEDS));
    both("C7 ScriptBot answering at 15 s, SEEDS", rows(makeScriptBot({ reactSec: 15 }), SEEDS));
  }, B10_TIMEOUT_MS);
});
