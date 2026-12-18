#!/usr/bin/env node
/**
 * The rendered UK page (PLAN-US.md section 2): for each tab and sub-tab,
 * the visible text, every <head> tag and a full-page screenshot, written
 * to <outdir>. Script and style addresses are normalised (the prefix and
 * build hashes), so two builds can be compared:
 *
 *   PLAYWRIGHT_CORE=/path/to/playwright-core node scripts/uk-render-compare.mjs <base> <outdir>
 *   node scripts/uk-render-compare.mjs --compare <dirA> <dirB>
 *
 * playwright-core is not a dependency of this repo: point PLAYWRIGHT_CORE at
 * any install; it drives the local Google Chrome.
 */
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { UK_PAGES } from "./uk-url-inventory.mjs";

const normalise = (html) =>
  html
    .replace(/\/(uk\/economy|_zones\/country-diagnostic)\/_next\//g, "/@NEXT/")
    .replace(/\/@NEXT\/static\/[^"' )]+/g, "/@NEXT/static/@ASSET")
    .replace(/"buildId":"[^"]+"/g, '"buildId":"@"');

async function capture(base, out) {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE);
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`);
  });
  mkdirSync(out, { recursive: true });
  for (const q of UK_PAGES) {
    const name = q.replace(/[?&=]/g, "_");
    await page.goto(`${base}/economy-tracker/uk${q}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    // Every card revealed (scroll-reveal), so the screenshot shows them all
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(800);
    const text = await page.evaluate(() => document.body.innerText);
    const head = await page.evaluate(() =>
      [...document.head.children]
        .filter((el) => el.tagName !== "SCRIPT" && el.tagName !== "STYLE" && !(el.tagName === "LINK" && /stylesheet|preload/.test(el.rel)))
        .map((el) => el.outerHTML)
        .concat(`lang=${document.documentElement.lang}`)
        .join("\n"),
    );
    writeFileSync(path.join(out, `${name}.text.txt`), text);
    writeFileSync(path.join(out, `${name}.head.txt`), normalise(head));
    await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true, animations: "disabled" });
  }
  writeFileSync(path.join(out, "errors.txt"), errors.join("\n"));
  await browser.close();
}

/** The share of pixels that differ between two PNGs (drawn in the browser). */
async function pixelDiff(page, x, y) {
  return page.evaluate(
    async ([a, b]) => {
      const load = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      if (ia.width !== ib.width || ia.height !== ib.height) return { size: `${ia.width}x${ia.height} vs ${ib.width}x${ib.height}`, share: 1 };
      const draw = (img) => { const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const da = draw(ia), db = draw(ib);
      let n = 0;
      for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 30) n++;
      return { share: n / (da.length / 4) };
    },
    [`data:image/png;base64,${x.toString("base64")}`, `data:image/png;base64,${y.toString("base64")}`],
  );
}

async function compare(a, b) {
  const diffs = [];
  for (const f of readdirSync(a).filter((n) => n.endsWith(".txt"))) {
    if (readFileSync(path.join(a, f), "utf8") !== readFileSync(path.join(b, f), "utf8")) diffs.push(f);
  }
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE);
  const browser = await chromium.launch({ channel: "chrome" });
  const page = await browser.newPage();
  const report = [];
  for (const f of readdirSync(a).filter((n) => n.endsWith(".png"))) {
    const x = readFileSync(path.join(a, f));
    const y = readFileSync(path.join(b, f));
    if (x.equals(y)) continue;
    const d = await pixelDiff(page, x, y);
    report.push(`${f}: ${d.size ?? ""} ${(d.share * 100).toFixed(3)}% of pixels differ`);
    if (d.size || d.share > 0.001) diffs.push(`${f} (pixels)`);
  }
  await browser.close();
  if (report.length) console.log(report.join("\n"));
  return diffs;
}

const args = process.argv.slice(2);
if (args[0] === "--compare") {
  const diffs = await compare(args[1], args[2]);
  console.log(diffs.length ? `Differs: ${diffs.join(", ")}` : "Text, head tags and screenshots identical.");
  process.exit(diffs.length ? 1 : 0);
} else {
  await capture(args[0].replace(/\/$/, ""), args[1]);
}
