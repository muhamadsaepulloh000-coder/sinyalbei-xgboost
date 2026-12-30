// Reusable Playwright verification & screenshot capture script for SinyalBEI.
// Run with: node frontend/tests/e2e/verify-ui.js
// Expects TARGET_URL (default http://127.0.0.1:4173) and PW_ARTIFACT_DIR (default ./playwright-artifacts).

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { chromium } = require(process.env.PW_MODULE_PATH || "playwright");

const targetUrl = process.env.TARGET_URL || "http://127.0.0.1:4173";
const artifactDir = process.env.PW_ARTIFACT_DIR || path.join(os.tmpdir(), "sinyalbei-artifacts");
const executablePath = process.env.PW_EXECUTABLE_PATH || undefined;

fs.mkdirSync(artifactDir, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function checkNoHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(() => {
    const cw = document.documentElement.clientWidth;
    const sw = document.documentElement.scrollWidth;
    const offenders = [];
    if (sw > cw + 1) {
      document.querySelectorAll("*").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.right > cw + 2 && r.width > 0 && r.height > 0) {
          offenders.push(`${el.tagName}.${el.className || ""}#${el.id || ""}(r=${Math.round(r.right)})`);
        }
      });
    }
    return { scrollWidth: sw, clientWidth: cw, offenders: offenders.slice(0, 8) };
  });
  assert(
    overflow.scrollWidth <= overflow.clientWidth + 1,
    `${label}: horizontal overflow detected (${overflow.scrollWidth} > ${overflow.clientWidth}) offenders=${overflow.offenders.join(", ")}`
  );
}

(async () => {
  const launchOpts = { headless: true };
  if (executablePath) launchOpts.executablePath = executablePath;

  const browser = await chromium.launch(launchOpts);
  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
    await page.getByRole("heading", { name: /BBCA/i }).waitFor();

    // 1. Desktop Meja Keputusan (BBCA — Lolos / Beli terkendali)
    await checkNoHorizontalOverflow(page, "Desktop Desk BBCA");
    await page.screenshot({ path: path.join(artifactDir, "01-desk-bbca-1440.png"), fullPage: true });

    // Switch to TLKM (Diblokir anomali volume despite positive XGBoost return!)
    await page.getByRole("option", { name: /TLKM/i }).click();
    await page.getByRole("heading", { name: /TLKM/i }).waitFor();
    const lotTextTlkm = await page.locator("#calc-result").innerText();
    assert(lotTextTlkm.includes("0 lot"), `TLKM should lock recommended lots to 0, got: ${lotTextTlkm}`);
    await page.screenshot({ path: path.join(artifactDir, "02-desk-tlkm-blocked-1440.png"), fullPage: false });

    // Switch global alpha to 0.05 (95% CP) and verify label & horizon update
    await page.getByLabel("Pilih tingkat signifikansi alpha Conformal Prediction").selectOption("0.05");
    const cpLabel = await page.locator("#lbl-cp-range").innerText();
    assert(cpLabel.includes("95%"), `Expected 95% CP label after alpha=0.05, got ${cpLabel}`);
    await page.getByLabel("Pilih tingkat signifikansi alpha Conformal Prediction").selectOption("0.10");

    // Test Candle Berongga & Horizon 10H & Back to BBCA
    await page.getByRole("option", { name: /BBCA/i }).click();
    await page.getByRole("button", { name: "Candle berongga" }).click();
    await page.getByRole("button", { name: "10H" }).click();
    const horizonLbl = await page.locator("#lbl-pred-horizon").innerText();
    assert(horizonLbl.includes("10H"), `Expected 10H horizon label, got ${horizonLbl}`);
    await page.getByRole("button", { name: "5H" }).click();
    await page.getByRole("button", { name: "Candle berongga" }).click();

    // Test keyboard arrow scrub on canvas
    await page.locator("#main-price-canvas").focus();
    await page.keyboard.press("ArrowLeft");
    const readout = await page.locator("#chart-readout").innerText();
    assert(readout.includes("Vol"), `Expected OHLC readout after ArrowLeft, got ${readout}`);

    // 2. Screener Harian
    await page.getByRole("button", { name: "Screener Harian" }).click();
    await page.getByRole("heading", { name: "Screener harian emiten BEI" }).waitFor();
    await checkNoHorizontalOverflow(page, "Desktop Screener");
    await page.screenshot({ path: path.join(artifactDir, "03-screener-1440.png"), fullPage: true });

    // Test empty state filter
    await page.getByLabel("Cari emiten").fill("ZZZZNOTFOUND");
    assert(await page.locator("#screener-empty").isVisible(), "Screener empty state should be visible");
    await page.getByRole("button", { name: "Reset filter" }).click();
    assert(!(await page.locator("#screener-empty").isVisible()), "Screener empty state should hide after reset");

    // 3. Kalibrasi CP
    await page.getByRole("button", { name: "Kalibrasi CP" }).click();
    await page.getByRole("heading", { name: "Diagnostik kalibrasi Conformal Prediction" }).waitFor();
    await checkNoHorizontalOverflow(page, "Desktop Calibration");
    await page.screenshot({ path: path.join(artifactDir, "04-calibration-1440.png"), fullPage: true });

    // 4. Filter Anomali Volume + dynamic slider test
    await page.getByRole("button", { name: "Filter Anomali" }).click();
    await page.getByRole("heading", { name: "Monitor dan simulasi filter anomali volume" }).waitFor();
    const beforeSummary = await page.locator("#anom-impact-summary").innerText();
    await page.locator("#slider-z-block").fill("1.8");
    await page.locator("#slider-z-block").dispatchEvent("input");
    const afterSummary = await page.locator("#anom-impact-summary").innerText();
    assert(beforeSummary !== afterSummary, `Anomaly slider should change summary (${beforeSummary})`);
    await page.getByRole("button", { name: "Kembalikan default" }).click();
    await checkNoHorizontalOverflow(page, "Desktop Anomaly");
    await page.screenshot({ path: path.join(artifactDir, "05-anomaly-1440.png"), fullPage: true });

    // 5. Simulasi & Backtest
    await page.getByRole("button", { name: "Simulasi & Backtest" }).click();
    await page.getByRole("heading", { name: "Walk-forward backtest (2024–2026)" }).waitFor();
    await checkNoHorizontalOverflow(page, "Desktop Backtest");
    await page.screenshot({ path: path.join(artifactDir, "06-backtest-1440.png"), fullPage: true });

    // Toggle fee & period
    await page.getByRole("button", { name: "2026" }).click();
    await page.getByRole("button", { name: /Biaya BEI aktif/i }).click();
    await page.getByRole("group", { name: "Pilih periode backtest" }).getByRole("button", { name: "Semua" }).click();

    // 6. Pipeline Drawer
    await page.getByRole("button", { name: "Pipeline & Model" }).click();
    await page.getByRole("dialog").waitFor();
    await page.screenshot({ path: path.join(artifactDir, "07-pipeline-drawer-1440.png"), fullPage: false });
    await page.keyboard.press("Escape");
    assert(await page.locator("#pipeline-drawer").isHidden(), "Drawer should close on Escape");

    // 7. Responsive Checks (1024, 768, 375)
    await page.getByRole("button", { name: "Meja Keputusan", exact: true }).click();
    for (const vp of [
      { name: "tablet-1024", width: 1024, height: 768 },
      { name: "tablet-768", width: 768, height: 1024 },
      { name: "mobile-375", width: 375, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(200);
      await checkNoHorizontalOverflow(page, vp.name);
      await page.screenshot({ path: path.join(artifactDir, `08-${vp.name}.png`), fullPage: true });
    }

    assert(consoleErrors.length === 0, `Console errors found: ${consoleErrors.join(" | ")}`);
    assert(pageErrors.length === 0, `Page errors found: ${pageErrors.join(" | ")}`);

    console.log("VERIFICATION PASSED");
    console.log("Artifacts saved to:", artifactDir);
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
