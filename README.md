# ORD GoWild Planner

Explore Frontier flights from Chicago O’Hare (ORD), browse monthly prices, and compare regular and GoWild fares for a specific day.

## Start the planner

1. Install [Node.js LTS](https://nodejs.org/). The planner uses built-in Node.js modules, so you can skip `npm install`.
2. On GitHub, select **Code → Download ZIP** and extract the entire folder. If you already have a local copy, open that folder.
3. Double-click **Start Live Planner.cmd** on Windows or **Start Live Planner.command** on macOS. On Linux, or if double-clicking doesn’t work, open a terminal in the extracted folder and run `node bridge.mjs`.
4. Open the address printed in the terminal, usually [http://127.0.0.1:4180](http://127.0.0.1:4180). Keep the terminal open while you use the planner.

To stop the server, press **Ctrl+C** in the terminal. To start again, repeat steps 3 and 4.

### With Git

If you have Git and access to this private repository, you can clone and start it from a terminal instead.

```sh
git clone https://github.com/djedrals/gowildORD.git
cd gowildORD
node bridge.mjs
```

## Check a fare

1. Choose a destination and month. The calendar refreshes automatically. Monthly prices can include connections or regular fares.
2. Click a date to check nonstop departures and compare fares for one adult, one way. Look for an available **GoWild** fare on the individual flight before counting on a pass seat.
3. Check the result timestamp. The planner reuses recent checks for 15 minutes. Prices exclude optional fees for bags and seats.

## Troubleshooting

- **Node not found** — Reopen the terminal after installing Node.js and run `node --version` to confirm it’s available.
- **Page won’t open** — Use the exact URL printed at startup. If port 4180 is busy, the server tries ports up to 4189. Opening `dist/index.html` directly skips the local server needed for live checks.
- **Frontier checks paused** — If Frontier refuses a request, wait for the ten-minute pause to end, then select **Refresh monthly prices** or click a date again. Older results keep their original timestamps.

## Saved data and tests

The planner saves results in `.local-data/frontier-captures.json`, which Git ignores. Use **Saved data** to export or import a backup. See [Data connection details](DATA-CONNECTION.md) for caching and availability rules.

Keep the planner running. In a second terminal, open the repository folder and use the server address printed at startup in place of the example below.

**macOS or Linux**

```sh
BASE_URL=http://127.0.0.1:4180 node --test
```

**Windows PowerShell**

```powershell
$env:BASE_URL = "http://127.0.0.1:4180"
node --test
```
