# Market Week Readiness (`2aa9aa4d07b44617140e4daeffdb96194f93d483`)

> **Window**: Opens Friday, December 25 at 09:00; closes Saturday, December 26 at 23:00.
> **Baseline**: `npm.cmd test` (**28/28 passed**), `node evals/run-four-week-eval.mjs` (exit `0`, `simulated: true`).

## 1. Endpoint & Contract Readiness
- **Server**: `src/operator-server.mjs` listens on `HOST:PORT/mcp` (default `127.0.0.1:3000/mcp`) using `StreamableHTTPServerTransport`.
- **Auth**: Requires `OPERATOR_WEBHOOK_SECRET` starting with `whsec_` (`verifyStandardWebhook` in `src/webhook-auth.mjs`).
- **Five-Tool MCP Contract**: `describe`, `start_session`, `deliver`, `status`, `stop` (`OperatorContract` in `src/operator-contract.mjs`).
- **Safety**: Production delivery remains disabled (`NEVER` policy tier), and `FailClosedSimHoursAdapter` remains fail-closed until live Sim Hours schemas are verified.

## 2. Interim Scenario `scripts/check.py`
- No Scenario Author ZIP (`scripts/check.py`) is present in this workspace; structural validation via `scripts/check.py` was not executed here.

## 3. Manual Sim Hours Market Week Checklist
1. **Start Operator Server**:
   - Set `OPERATOR_WEBHOOK_SECRET=whsec_<your_registered_secret>` and `PORT=3000`.
   - Run `npm.cmd start` (or expose via tunnel/public HTTPS URL for Sim Hours).
2. **Register Endpoint**:
   - In Sim Hours, go to **My agents → Endpoints** and register your `/mcp` URL and `whsec_` secret.
3. **Pass Pre-Flight Checks**:
   - Run **Check health** in Sim Hours.
   - Run **Check contract** in Sim Hours (verifies `describe`, `start_session`, `deliver`, `status`, `stop`).
4. **Practice Market**:
   - Run the **practice market** in Sim Hours and verify event handling and kill-switch behavior.
5. **Graded Market Week & Repo Submission**:
   - Complete the graded Market Week run and submit the GitHub repository (`https://github.com/habtamuararsie/TRP2-Week-3-The-Operator-Agent`) before **Saturday 23:00**.

## 4. Public HTTPS Exposure, Startup, Shutdown & Recovery
- **Installed Tunnel Tools Check**: `cloudflared`, `ngrok`, and `lt` are not currently installed on this machine (`ssh` is installed at `C:\windows\System32\OpenSSH\ssh.exe`).
- **Recommended Safest Method**: Install `cloudflared` (or `ngrok`) and forward only local port `3000` (`127.0.0.1:3000`):
  - `cloudflared tunnel --url http://127.0.0.1:3000`
  - Register the resulting `https://<tunnel-host>/mcp` URL in Sim Hours **My agents → Endpoints**.
- **Startup**:
  - `$env:OPERATOR_WEBHOOK_SECRET="whsec_<your_secret>"`
  - `npm.cmd start`
- **Shutdown**:
  - Send `SIGINT` (`Ctrl+C`) or `SIGTERM`; `src/operator-server.mjs` closes the HTTP server and SQLite store cleanly.
- **Recovery**:
  - On restart, `SqliteStore` preserves `operator_runs`, `operator_events`, `operator_stops`, `operator_webhooks`, and `outbox_actions` in `OPERATOR_DB_PATH` (`./operator-state.sqlite`).
