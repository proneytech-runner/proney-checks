import { chromium } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";

const RUN_ID = process.env.RUN_ID || "local";
const TARGET = process.env.TARGET_URL || "";
const PROJECT = process.env.PROJECT || "unknown";
const results = [];
const rec = (id, ok, detail = "") => results.push({ id, ok, detail });

function finish(status, reason) {
  const payload = {
    run_id: RUN_ID,
    project: PROJECT,
    url: TARGET,
    status,
    reason: reason || null,
    conditions: results,
    finished_at: new Date().toISOString(),
  };
  mkdirSync("results", { recursive: true });
  writeFileSync("results/" + RUN_ID + ".json", JSON.stringify(payload, null, 2));
  console.log("RESULT " + JSON.stringify(payload));
}

const has = async (page, text) => (await page.getByText(text, { exact: false }).count()) > 0;

async function main() {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  const token = "اختبار بروني " + Math.random().toString(36).slice(2, 7);

  let resp = null;
  try {
    resp = await page.goto(TARGET, { waitUntil: "domcontentloaded", timeout: 45000 });
  } catch (e) {
    rec("load", false, "الصفحة مافتحتش: " + String(e.message).split("\n")[0]);
    finish("failed", "load");
    await browser.close();
    return;
  }
  const code = resp ? resp.status() : 0;
  if (!code || code >= 400) {
    rec("load", false, "HTTP " + code);
    finish("failed", "load");
    await browser.close();
    return;
  }
  await page.waitForTimeout(1500);
  rec("load", true, "HTTP " + code);

  const input = page.locator('input[type="text"]:visible, input[type="search"]:visible, input:not([type]):visible, textarea:visible').first();
  if ((await input.count()) === 0) {
    rec("input", false, "مفيش خانة لكتابة التاسك");
    finish("failed", "input");
    await browser.close();
    return;
  }
  rec("input", true);
  await input.fill(token);
  const addBtn = page
    .locator('button:visible, input[type="submit"]:visible, [role="button"]:visible')
    .filter({ hasText: /(add|أضف|اضف|إضافة|اضافة|ضيف|save|حفظ|submit|إرسال|ارسال)/i })
    .first();
  if ((await addBtn.count()) > 0) await addBtn.click().catch(() => {});
  else await input.press("Enter").catch(() => {});
  await page.waitForTimeout(1800);

  if (!(await has(page, token))) {
    rec("appear", false, "التاسك ما ظهرتش في الصفحة بعد الإضافة");
    finish("failed", "appear");
    await browser.close();
    return;
  }
  rec("appear", true);

  await page.reload({ waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(2000);
  if (!(await has(page, token))) {
    rec("persist", false, "التاسك اختفت بعد إعادة تحميل الصفحة (مفيش تخزين)");
    finish("failed", "persist");
    await browser.close();
    return;
  }
  rec("persist", true);

  const handled = await page.evaluate((txt) => {
    const holders = Array.from(document.querySelectorAll("li, tr, div"));
    const holder = holders.find((el) => (el.textContent || "").includes(txt) && el.querySelector('input[type="checkbox"], button'));
    if (!holder) return false;
    const cb = holder.querySelector('input[type="checkbox"]');
    const btn = Array.from(holder.querySelectorAll("button")).find((b) => /حذف|مسح|delete|remove|تم|done|×|✕/i.test(b.textContent || ""));
    const target = cb || btn;
    if (!target) return false;
    target.click();
    return true;
  }, token);
  if (handled) {
    await page.waitForTimeout(1600);
    const stillThere = await has(page, token);
    const checkedNow = await page.evaluate((txt) => {
      const holder = Array.from(document.querySelectorAll("li, tr, div")).find((el) => (el.textContent || "").includes(txt) && el.querySelector('input[type="checkbox"]'));
      return holder ? !!holder.querySelector('input[type="checkbox"]:checked') : false;
    }, token);
    if (!stillThere || checkedNow) rec("control", true, checkedNow ? "اتحددت كتم" : "اتمسحت");
    else rec("control", false, "في زرار تحكم بس الضغط عليه ماغيّرش حاجة");
  } else {
    rec("control", false, "مفيش زرار تم ولا حذف على التاسك");
  }

  const ok = results.every((r) => r.ok);
  finish(ok ? "passed" : "failed", ok ? null : (results.find((r) => !r.ok) || {}).id || "unknown");
  await browser.close();
}

main().catch(async (e) => {
  rec("crash", false, String(e.message).split("\n")[0].slice(0, 200));
  finish("failed", "crash");
  process.exit(0);
});
