# Contributing to Server Survival

First off, thanks for taking the time to contribute! 🎉

The following is a set of guidelines for contributing to Server Survival. These are mostly guidelines, not rules. Use your best judgment, and feel free to propose changes to this document in a pull request.

## Getting Started

1.  **Fork the repository** on GitHub.
2.  **Clone your fork** locally:
    ```bash
    git clone https://github.com/your-username/server-survival.git
    cd server-survival
    ```
3.  **Create a branch** for your feature or bugfix:
    ```bash
    git checkout -b feature/amazing-feature
    ```

## Development Workflow

This project uses vanilla JavaScript, HTML, and CSS with Three.js. No build step is currently required for the core game, but we use a modular structure in `src/`.

1.  Serve the folder — `python3 -m http.server 8000` — and open `http://localhost:8000`.

    **Not `file://`.** The game is native ES modules, and browsers fetch module scripts in CORS mode, so a `file://` origin is blocked outright. Double-clicking `index.html` gives you the UI shell over an empty canvas, which looks exactly like a broken checkout. It is not; it was loaded wrong.

    To try the On Call pager before it ships, open `http://localhost:8000/?oncall=1` and start Survival: pages and their cards arrive in that tab only (the switch is read once at load and never saved), a memory leak from 3:00, Node down from 5:00 and two pages at once from 10:00 (place a Monitoring node to see a leak at its warning; without one its card arrives with the failures), a Node down card first reads "failing health checks" for 20 s while the node still serves (Repair now then repairs it in place; Repair slowly pulls it at once) and "is down" once it is pulled, counts the healthy nodes of its type behind the same upstream ("Healthy Compute: 1 of 2"; the count, never advice), and after a pull that left none healthy says "Next time: a second Compute makes this free." for 6 s (a pulled CDN sends its STATIC traffic the WAF way instead of failing it), a fleet does not scale in while its Restart runs, and its AUTO label reads the surge instance as "+1" ("AUTO 2/5 +1"), the stack offers the $200 Auto-restart runbook once a leak has reached you (it needs a Load Balancer; once bought it restarts a leaking fleet at the alert when there is room for a spare, and on a lone node, a fleet at its cap or a crashed node it holds and the card says "Runbook held: no spare capacity. Your call."), of the random events only the traffic burst fires, at 2x for 30 s ("TRAFFIC BURST: 2x requests for 30s", no emoji on the toast or the event bar; Classic keeps 3x and its icons) and lands 30 s after its roll, which a Monitoring node announces ("Monitoring: TRAFFIC BURST in 30s"; no Monitoring, no notice), and a save made there keeps the open pages, which pick up where they were when you load it in a tab with the switch; campaign, sandbox and a tab without it play as before.
2.  Make changes in the `src/` directory or `game.js`.
3.  Reload the browser to see your changes.

### Project Structure

*   `index.html`: Main entry point and UI structure.
*   `game.js`: Main game loop and logic (currently under refactoring).
*   `src/`: Modularized code.
    *   `entities/`: Game entities like `Service` and `Request`.
    *   `services/`: Systems like `SoundService`.
    *   `ui/`: DOM and in-scene UI, such as the failure badges, the node labels and the on-call page cards.
    *   `config.js`: Game configuration constants.
    *   `state.js`: Global game state.

## Code Style

*   **JavaScript**: Use modern ES6+ syntax (const/let, arrow functions, classes).
*   **Formatting**: Keep code clean and readable.
*   **Comments**: Comment complex logic, but aim for self-documenting code.

## Pull Request Process

1.  Ensure your code works and doesn't break existing features.
2.  Update the `README.md` if you change any game mechanics or controls.
3.  Open a Pull Request against the `main` branch.
4.  Describe your changes clearly in the PR description.

## Reporting Bugs

Bugs are tracked as GitHub issues. When filing an issue, please include:

*   A clear title and description.
*   Steps to reproduce the bug.
*   Expected vs. actual behavior.
*   Screenshots if applicable.

## License

By contributing, you agree that your contributions will be licensed under its MIT License.
