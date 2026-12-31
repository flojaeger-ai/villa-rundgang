import { test, expect } from "@playwright/test";
import path from "path";

const SHOTS_DIR = path.resolve(process.cwd(), "screenshots-final");

test.describe("Villa Weinberg v2.0.0 — Full Free-Walk 3D & Regression Suite", () => {
  test("3D exterior, fly-in, walkable stairs, free-walk movement & collision, 360° Fotomodus, floorplan teleport, gallery, form & zero errors", async ({ page }, testInfo) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("./", { waitUntil: "domcontentloaded" });

    // 1. Exterior 3D loads & v2.0.0 DEMO banner visible
    await expect(page.locator(".demo-ribbon")).toContainText("DEMO");
    await expect(page.locator(".demo-version")).toContainText("v2.0.0");
    const extCanvas = page.getByTestId("exterior-canvas");
    await expect(extCanvas).toBeVisible();
    await page.waitForTimeout(1500);

    if (testInfo.project.name === "desktop") {
      await page.screenshot({ path: path.join(SHOTS_DIR, "exterior-desktop.png"), fullPage: false });
    } else {
      await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-view.png"), fullPage: false });
    }

    // 2. Orbit-drag exterior canvas
    const box = await extCanvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.46, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(200);
    }

    // 3. Desktop hover highlight & unit tooltip
    if (testInfo.project.name === "desktop") {
      const pt = await page.evaluate(() => {
        const app = (window as unknown as { __villaApp: { getUnitScreenCenter: (u: string) => { x: number; y: number } | null } }).__villaApp;
        return app.getUnitScreenCenter("we2");
      });
      if (pt) {
        await page.mouse.move(pt.x, pt.y, { steps: 4 });
        await page.waitForTimeout(200);
        await expect(page.locator("#exterior-tooltip")).toBeVisible();
      }
    }

    // 4. Shared Entrance & Walkable 3-Story Staircase (Free-Walk 3D default!)
    await page.getByTestId("enter-common").click();
    await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "interior");
    await expect(page.getByTestId("walk-canvas")).toBeVisible();
    await expect(page.locator("#tour-loader")).toBeHidden({ timeout: 20_000 });
    await page.waitForTimeout(600);
    await expect(page.locator("#hud-room-name")).toContainText("Foyer (EG)");

    // Verify Foyer elevation = 0.0 (eye ~1.65m), then navigate up staircase to 1. OG (y=3.2m) & Penthouse (y=6.4m)
    const foyerPose = await page.evaluate(() => (window as any).__villaApp.getPlayerPose());
    expect(foyerPose.areaId).toBe("common");
    expect(Math.abs(foyerPose.eyeY - 1.65)).toBeLessThan(0.15);

    if (testInfo.project.name === "desktop") {
      await page.locator("#tour-stage").scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await page.locator("#tour-stage").screenshot({ path: path.join(SHOTS_DIR, "staircase-walk-desktop.png") });
    }

    await page.getByTestId("room-btn-stairs_og1").click();
    await expect(page.locator("#hud-room-name")).toContainText("1. Obergeschoss");
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__villaApp.getPlayerPose());
      return p.y;
    }, { timeout: 6000 }).toBeGreaterThan(2.6);

    await page.getByTestId("room-btn-stairs_ph").click();
    await expect(page.locator("#hud-room-name")).toContainText("Penthouse-Ebene");

    // 5. Enter WE 01 in Free-Walk 3D, verify walking + wall collision + mobile joystick
    await page.locator('[data-switch-unit="we1"]').click();
    await expect(page.locator("#tour-loader")).toBeHidden({ timeout: 20_000 });
    await page.waitForTimeout(700);
    await expect(page.locator("#hud-unit-code")).toContainText("WE 01");

    const beforeWalk = await page.evaluate(() => (window as any).__villaApp.getPlayerPose());
    // Walk forward 1.2m via stepMove + verify real position change
    const afterWalk = await page.evaluate(() => (window as any).__villaApp.stepMove(1.2, 0));
    const movedDist = Math.hypot(afterWalk.x - beforeWalk.x, afterWalk.z - beforeWalk.z);
    expect(movedDist).toBeGreaterThan(0.25);
    expect(Math.abs(afterWalk.eyeY - 1.65)).toBeLessThan(0.15);

    // Wall collision test: try walking 20m forward -> must clamp inside WE 01 bounds (|x| <= 5.2, |z| <= 7.4)
    const afterWall = await page.evaluate(() => (window as any).__villaApp.stepMove(20, 0));
    expect(Math.abs(afterWall.x)).toBeLessThanOrEqual(5.25);
    expect(Math.abs(afterWall.z)).toBeLessThanOrEqual(7.45);

    // Return smoothly to WE 01 living center and wait for glide to arrive before capturing crisp interior walk screenshot
    await page.getByTestId("room-btn-we1_living").click();
    await expect.poll(async () => {
      const p = await page.evaluate(() => (window as any).__villaApp.getPlayerPose());
      return Math.hypot(p.x - 1.65, p.z - 1.85);
    }, { timeout: 6000 }).toBeLessThan(0.35);
    await page.waitForTimeout(300);

    if (testInfo.project.name === "desktop") {
      await page.locator("#tour-stage").scrollIntoViewIfNeeded();
      await page.locator("#tour-stage").screenshot({ path: path.join(SHOTS_DIR, "interior-walk-desktop.png") });
    } else {
      await expect(page.getByTestId("walk-joystick")).toBeVisible();
      await page.locator("#tour-stage").scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-walk.png"), fullPage: false });
    }

    // 6. Verify WE 02 & WE 03 Free-Walk 3D GLBs load cleanly
    for (const [uid, label] of [["we2", "WE 02"], ["we3", "WE 03"]] as const) {
      await page.locator(`[data-switch-unit="${uid}"]`).click();
      await expect(page.locator("#tour-loader")).toBeHidden({ timeout: 20_000 });
      await expect(page.locator("#hud-unit-code")).toContainText(label);
    }

    // 7. Toggle optional 360°-Fotomodus and back to 3D-Rundgang
    await page.locator("#tour-stage").scrollIntoViewIfNeeded();
    await page.getByTestId("btn-mode-pano").click();
    await expect(page.getByTestId("pano-canvas")).toBeVisible();
    await page.waitForTimeout(500);
    await page.getByTestId("btn-mode-walk").click();
    await expect(page.getByTestId("walk-canvas")).toBeVisible();

    // 8. Back to 3D exterior
    await page.getByTestId("btn-back-exterior").click();
    await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "exterior");
    await expect(extCanvas).toBeVisible();

    // 9. Interactive floor-plan room teleport into 3D Free-Walk interior
    const fpJump = page.getByTestId("fp-jump-we1_kitchen");
    await fpJump.scrollIntoViewIfNeeded();
    await fpJump.click();
    await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "interior");
    await expect(page.locator("#hud-room-name")).toContainText(/Küche/i);
    await expect(page.getByTestId("walk-canvas")).toBeVisible();

    // 10. All 4 Blender Cycles gallery images load cleanly
    await page.locator("#galerie").scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const loadedGalleryCount = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>("#gallery-grid img"));
      return imgs.filter((i) => i.complete && i.naturalWidth > 0).length;
    });
    expect(loadedGalleryCount).toBe(4);

    // 11. Contact form demo thank-you state
    await page.locator("#besichtigung").scrollIntoViewIfNeeded();
    await page.fill("#f-name", "Dr. Anna Beispiel");
    await page.fill("#f-email", "anna.beispiel@demo.local");
    await page.selectOption("#f-unit", { index: 1 });
    await page.click("#btn-submit-form");
    await expect(page.locator("#form-success")).toBeVisible();
    await expect(page.locator("#form-success-detail")).toContainText("Dr. Anna Beispiel");

    // 12. Strict zero console/page errors
    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
  });
});
