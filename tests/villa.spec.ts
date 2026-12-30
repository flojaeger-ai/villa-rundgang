import { test, expect } from "@playwright/test";
import path from "path";

const SHOTS_DIR = "/workspace/villa-rundgang/screenshots-final";

test.describe("Villa Weinberg — Full Regression Suite", () => {
  test("3D exterior, hover highlight, staircase walkthrough, 360° tour for all 3 units, hotspots, floorplan jump, form & zero errors", async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });
    page.on("pageerror", (err) => {
      errors.push(`pageerror: ${err.message}`);
    });

    await page.goto("./", { waitUntil: "networkidle" });

    // 1. Exterior 3D loads & demo banner visible
    await expect(page.locator(".demo-ribbon")).toContainText("DEMO");
    const extCanvas = page.getByTestId("exterior-canvas");
    await expect(extCanvas).toBeVisible();
    await page.waitForTimeout(1800);

    if (testInfo.project.name === "desktop") {
      await page.screenshot({ path: path.join(SHOTS_DIR, "exterior-desktop.png"), fullPage: false });
      await page.locator(".facts-band").scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      await page.locator(".facts-band").screenshot({ path: path.join(SHOTS_DIR, "facts-band-desktop.png") });
      await page.evaluate(() => window.scrollTo(0, 0));
    } else {
      await page.screenshot({ path: path.join(SHOTS_DIR, "mobile-view.png"), fullPage: false });
    }

    // 2. Orbit drag on exterior canvas
    const box = await extCanvas.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.45, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(200);
    }

    // 3. Hover highlight tooltip on desktop
    if (testInfo.project.name === "desktop") {
      const pt = await page.evaluate(() => {
        const app = (window as unknown as { __villaApp?: { getUnitScreenCenter: (u: string) => { x: number; y: number } | null } }).__villaApp;
        return app?.getUnitScreenCenter("we2") || null;
      });
      if (pt) {
        await page.mouse.move(pt.x, pt.y, { steps: 4 });
        await page.waitForTimeout(250);
        await expect(page.locator("#exterior-tooltip")).toBeVisible();
      }
    }

    // 4. Shared Staircase Walkthrough: Exterior -> Foyer (EG) -> Stairs 1. OG -> Stairs Penthouse -> Back to Exterior
    await page.getByTestId("enter-common").click();
    await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "interior");
    await expect(page.locator("#hud-room-name")).toContainText("Foyer (EG)");
    await page.getByTestId("room-btn-stairs_og1").click();
    await expect(page.locator("#hud-room-name")).toContainText("1. Obergeschoss");
    await page.getByTestId("room-btn-stairs_ph").click();
    await expect(page.locator("#hud-room-name")).toContainText("Penthouse-Ebene");
    await page.getByTestId("btn-back-exterior").click();
    await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "exterior");

    // 5. Enter each of the 3 sellable units
    for (const uid of ["we1", "we2", "we3"] as const) {
      if (uid !== "we1") {
        await page.getByTestId("btn-back-exterior").click();
        await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "exterior");
      }
      await page.getByTestId(`enter-${uid}`).click();
      await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "interior");
      await expect(page.getByTestId("pano-canvas")).toBeVisible();
      await page.waitForTimeout(500);
    }

    // Return to WE 01 living for panorama drag + hotspot + room list + interior screenshot
    await page.getByTestId("btn-back-exterior").click();
    await page.getByTestId("enter-we1").click();
    await page.waitForTimeout(700);

    if (testInfo.project.name === "desktop") {
      await page.screenshot({ path: path.join(SHOTS_DIR, "interior-pano-desktop.png"), fullPage: false });
    }

    // 6. Drag inside 360° panorama
    const pbox = await page.getByTestId("pano-canvas").boundingBox();
    if (pbox) {
      await page.mouse.move(pbox.x + pbox.width * 0.5, pbox.y + pbox.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(pbox.x + pbox.width * 0.35, pbox.y + pbox.height * 0.5, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(150);
    }

    // 7. Hotspot navigation (from we1_living -> we1_terrace)
    const terraceHotspot = page.getByTestId("hotspot-we1_terrace");
    if (await terraceHotspot.isVisible()) {
      await terraceHotspot.click({ force: true });
      await expect(page.locator("#hud-room-name")).toContainText("Gartenterrasse");
    }

    // 8. Room list navigation (to we1_kitchen) & back to exterior
    await page.getByTestId("room-btn-we1_kitchen").click();
    await expect(page.locator("#hud-room-name")).toContainText("Designerküche");
    await page.getByTestId("btn-back-exterior").click();
    await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "exterior");

    // 9. Listing section + Interactive Floor-Plan Jump
    await page.evaluate(() => document.querySelector("#wohnungen")?.scrollIntoView());
    await page.waitForTimeout(250);
    if (testInfo.project.name === "desktop") {
      await page.screenshot({ path: path.join(SHOTS_DIR, "listing-desktop.png"), fullPage: false });
    }

    await page.getByTestId("fp-jump-we1_bedroom").click();
    await expect(page.locator("#tour-stage")).toHaveAttribute("data-mode", "interior");
    await expect(page.locator("#hud-room-name")).toContainText("Master-Schlafzimmer");

    // 10. Verify all 4 gallery images load cleanly
    await page.evaluate(() => {
      document.querySelector("#galerie")?.scrollIntoView();
      document.querySelectorAll<HTMLImageElement>("#gallery-grid img").forEach((img) => {
        img.loading = "eager";
      });
    });
    const galleryImgs = page.locator("#gallery-grid img");
    expect(await galleryImgs.count()).toBe(4);
    for (let i = 0; i < 4; i++) {
      await expect.poll(async () => galleryImgs.nth(i).evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    }

    // 11. Contact / Besichtigung form thank-you state
    await page.locator("#f-name").fill("Florian Test");
    await page.locator("#f-email").fill("florian@beispiel.de");
    await page.locator("#f-msg").fill("Ich interessiere mich für eine Besichtigung der WE 01.");
    await page.getByTestId("btn-submit-form").click();
    await expect(page.getByTestId("form-success")).toBeVisible();
    await expect(page.getByTestId("form-success")).toContainText("Vielen Dank");

    // 12. Zero console or page errors
    expect(errors, `Unexpected browser errors: ${errors.join("; ")}`).toEqual([]);
  });
});
