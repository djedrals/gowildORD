# Frontier monthly overview and selected-date fares

The planner now separates the monthly price overview from exact flight checks:

1. Monthly overview prices refresh automatically when the planner opens, when the destination changes, or when either displayed month changes. **Refresh monthly prices** remains available for a manual check. These checks read only Frontier’s low-fare calendars and do not scan every flight date.
2. **Click a date** to check that date’s nonstop Frontier flight times, regular fare, explicit GoWild fare, and savings for each flight.
3. The calendar keeps its generic overview price and lists every departure time from previously checked Frontier flight days. Unchecked dates say **Click for times**.

No extension or third-party API account is needed. Monthly minimums can include regular fares or connections; they do not confirm a nonstop GoWild seat. Exact availability is confirmed only from an enabled GoWild fare in the selected flight’s details.

## How checks work

Frontier requests use a normal anonymous booking-search session. Results appear with their own check times. Recent monthly and selected-date checks are reused for 15 minutes. Duplicate requests for the same day are combined, and new searches are spaced apart. Browsing months and routes refreshes only the monthly price overviews and does not request individual flight fares. Rapid navigation waits briefly and checks only the latest selection. If you switch route or month while another monthly refresh is running, the open calendars go next: the request already sent to Frontier finishes and is saved, and the rest of the earlier view is skipped. The calendar you used last loads first. Recent calendars are reused; repeated page updates do not trigger more checks. Choosing another date while a check is running does not attach the previous date’s result to the new selection.

Flight details compare ordinary **Regular** (not Discount Den) and explicit **GoWild** fares for one adult, one way. Dollar savings appear only when both fares are available. Bags, seats, and other optional extras are separate.

Frontier can refuse automated requests. The planner keeps completed results, reports the failure, and pauses further checks for ten minutes. This includes captcha and “access denied” pages. A pause does not promise that Frontier will accept the next request. It never retries Frontier automatically or bypasses a challenge. A saved result remains dated; it is not presented as a successful new check.

Older public timetable snapshots remain a dated fallback in flight details when no Frontier result is loaded. They are not extended to unobserved dates or used to claim GoWild availability.

## Run this local copy

Use `Start Live Planner.command` on macOS or `Start Live Planner.cmd` on Windows. Node.js is required. Keep that window open while using the site. Open the address printed by the planner (normally http://127.0.0.1:4180, or another nearby port when busy).

Saved Frontier results live in `.local-data/frontier-captures.json`. If that file can’t be read at startup, the planner keeps a copy beside it with `damaged` in its name, shows a notice and starts a fresh file. Optional **Saved data** controls let you import or export a validated JSON copy. Older imported snapshots cannot replace newer ones. Exports do not contain anonymous booking-session cookies.

This copy runs locally. Frontier’s booking interface is not a guaranteed public developer API and can change or refuse requests. A complete new monthly price refresh and fresh selected-date fares depend on Frontier accepting those requests.

Destination list: [FlightsFrom — Frontier from ORD](https://www.flightsfrom.com/ORD/F9), checked December 10, 2026. The 16 destinations include New Orleans (MSY), with Frontier service listed to begin February 4, 2027. This route directory is a dated snapshot; prices, times, and GoWild availability still come from the Frontier checks.
