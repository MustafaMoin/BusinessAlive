# Local reference verification

Chromium/Playwright: 48 route/viewport combinations (12 routes × 1440, 1024, 768, 360), all rendered with no page-level horizontal overflow. Local simulated outage, two queued requests, restoration, filter, detail dialog and form-to-receipt transitions passed; no uncaught page errors. Screenshots are design-only. No application API, actual security, durable storage or real failover tested. Full accessibility and production acceptance are pending.

Method: rendered HTML with inline CSS/SVG assets using Playwright set_content because local file/HTTP navigation was blocked by the browser environment. This exercises rendered views and local script; external file loading and hosted deployment were not verified. Desktop and mobile overview screenshots visually inspected.
