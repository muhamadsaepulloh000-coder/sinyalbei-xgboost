// Playwright verification script for SinyalBEI v2 (Python FastAPI + React/TSX + real IDX data).
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { chromium } = require(process.env.PW_MODULE_PATH || "playwright");

const targetUrl = process.env.TARGET_URL || "http://127.0.0.1:8000";
const artifactDir = process.env.PW_ARTIFACT_DIR || path.join(os.tmpdir(), "sinyalbei-v2-artifacts");
const executablePath = process.env.PW_EXECUTABLE_PATH || undefined;

fs.mkdirSync(artifactDir, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function checkNoOverflow(page, label) {
  const res = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  assert(res.sw <= res.cw + 1, `${label}: horizontal overflow (${res.sw} > ${res.cw})`);
}

(async () => {
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await page.goto(targetUrl, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: /BBCA|BMRI|BBRI|ARTO/i }).waitFor();
    await page.waitForTimeout(500);
    await checkNoOverflow(page, "Desktop Desk");
    await page.screenshot({ path: path.join(artifactDir, "v2-01-desk-1440.png"), fullPage: true });

    // Switch to Bank BEI filter in watchlist
    await page.getByRole("button", { name: "Bank BEI" }).click();
    await page.waitForTimeout(200);
    const bankCount = await page.locator(".wl-row").count();
    assert(bankCount >= 20, `Expected >= 20 IDX banks in watchlist, got ${bankCount}`);

    // View 2: Screener Bank & BEI
    await page.getByRole("button", { name: "Screener Bank & BEI" }).click();
    await page.getByRole("heading", { name: /Screener bank dan emiten/i }).waitFor();
    await page.waitForTimeout(300);
    await checkNoOverflow(page, "Desktop Screener");
    await page.screenshot({ path: path.join(artifactDir, "v2-02-screener-1440.png"), fullPage: false });

    // View 3: Kalibrasi CP & ADWIN
    await page.getByRole("button", { name: "Kalibrasi CP & ADWIN" }).click();
    await page.getByRole("heading", { name: /Kalibrasi Conformal Prediction/i }).waitFor();
    await page.waitForTimeout(400);
    await checkNoOverflow(page, "Desktop Calibration");
    await page.screenshot({ path: path.join(artifactDir, "v2-03-calibration-1440.png"), fullPage: true });

    // View 4: Filter Anomali
    await page.getByRole("button", { name: "Filter Anomali", exact: true }).click();
    await page.getByRole("heading", { name: /Deteksi anomali volume/i }).waitFor();
    await page.waitForTimeout(400);
    await checkNoOverflow(page, "Desktop Anomaly");
    await page.screenshot({ path: path.join(artifactDir, "v2-04-anomaly-1440.png"), fullPage: false });

    // View 5: Ablation & Backtest
    await page.getByRole("button", { name: "Ablation & Backtest" }).click();
    await page.getByRole("heading", { name: /Ablation study dan walk-forward backtest/i }).waitFor();
    await page.waitForTimeout(500);
    await checkNoOverflow(page, "Desktop Ablation");
    await page.screenshot({ path: path.join(artifactDir, "v2-05-ablation-1440.png"), fullPage: true });

    // Data & Training Drawer
    await page.getByRole("button", { name: "Data & Training" }).click();
    await page.getByRole("dialog").waitFor();
    await page.screenshot({ path: path.join(artifactDir, "v2-06-drawer-1440.png"), fullPage: false });
    await page.keyboard.press("Escape");

    // Mobile 375px check
    await page.getByRole("button", { name: "Meja Keputusan" }).click();
    await page.setViewportSize({ width: 375, height: 844 });
    await page.waitForTimeout(400);
    await checkNoOverflow(page, "Mobile 375");
    await page.screenshot({ path: path.join(artifactDir, "v2-07-mobile-375.png"), fullPage: false });

    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(" | ")}`);
    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(" | ")}`);
    console.log("V2 FULLSTACK VERIFICATION PASSED");
    console.log("Artifacts:", artifactDir);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
