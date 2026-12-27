import { expect } from "@playwright/test";
import { writeRiverEcosystemLevel } from "../fixtures/riverEcosystemLevel.ts";
import { named, openEditor, patient, smokeProject, test } from "./support.ts";

test("Braided River explains its absence on a single channel and allows a different profile", async ({ page }) => {
  const level = "content/levels/river-braided-counterexample";
  writeRiverEcosystemLevel(smokeProject(), level);
  const errors = await openEditor(page, { level, drawn: true });
  await named(page, "Test River").click();
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: patient(60_000) });
  await page.getByTestId("detail-add-component").click();
  await page.locator('[data-testid="component-picker-item"][data-id="forge.riverEcosystem"]').click();
  const profile = page.getByTestId("detail-riverEcosystem-profile");
  const choose = async (id: string) => {
    await profile.locator("xpath=..").getByRole("button", { name: "Select asset" }).click();
    await page.locator(`[data-testid="asset-picker-item"][data-id="${id}"]`).click();
    await expect(profile).toHaveAttribute("title", id);
  };
  const notice = page.getByTestId("river-profile-inactive");
  const select = page.getByTestId("river-layer-select"), add = page.getByTestId("river-layer-add");
  await choose("ast_92e48d55a1b3428babe7ac9647a8cd18");
  await expect(notice).toBeVisible({ timeout: patient(60_000) });
  await expect(notice).toContainText("kuru bir ada bulunamadı");
  await expect(select).toBeDisabled();
  await expect(add).toBeDisabled();
  await choose("ast_c11df84fcf5c4e99a40a8c8f5f90209a");
  await expect(notice).toBeHidden();
  await expect(select).toBeEnabled();
  await expect(add).toBeEnabled();
  expect(errors).toEqual([]);
});
