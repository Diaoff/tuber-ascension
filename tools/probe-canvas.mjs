import { chromium } from "playwright";

const URL = process.argv[2] || "http://localhost:5174/";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push("PAGEERR " + e.message + "\n" + (e.stack || "")));

await page.goto(URL, { waitUntil: "load" });
await page.waitForFunction(() => !!window.__world, { timeout: 20000 });

const info = await page.evaluate(() => {
  const cs = [...document.querySelectorAll("canvas")].map((c, i) => ({
    i,
    id: c.id,
    cls: c.className,
    w: c.width,
    h: c.height,
    cw: c.clientWidth,
    ch: c.clientHeight,
    style: c.getAttribute("style") || "",
    parent: c.parentElement ? c.parentElement.tagName + "." + c.parentElement.className : "",
  }));
  const el = document.querySelector("canvas");
  let ctxInfo = "none";
  if (el) {
    const c2d = el.getContext("2d");
    ctxInfo = c2d ? "2d" : "non2d";
  }
  return {
    canvases: cs,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    htmlBg: getComputedStyle(document.documentElement).backgroundColor,
    dpr: devicePixelRatio,
    innerW: innerWidth,
    innerH: innerHeight,
    hasWorld: !!window.__world,
    hasQuality: typeof window.__qualityState,
  };
});
console.log(JSON.stringify(info, null, 2));
console.log("logs:", logs.slice(-20));
await browser.close();
