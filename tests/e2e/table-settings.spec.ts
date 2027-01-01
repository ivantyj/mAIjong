import { expect, test } from "@playwright/test";

test("the lobby remembers the last opened table and ignores unsubmitted edits", async ({ page }) => {
  await page.goto("/");
  const fields = ["座位 2", "座位 3", "座位 4", "每次行動時限", "打幾圈", "台數規則"]
    .map((name) => page.getByRole("combobox", { name }));
  const values = ["open", "5", "1", "none", "4", "north"];
  const create = page.getByRole("button", { name: "開桌" });
  for (const [i, field] of fields.entries()) await field.selectOption(values[i]);
  await create.click();
  await page.waitForURL(/\/room\//);
  await page.getByRole("button", { name: "離開座位" }).click();
  await expect(create).toBeEnabled();
  for (const [i, field] of fields.entries()) await expect(field).toHaveValue(values[i]);
  await fields[3].selectOption("15");
  await page.reload();
  await expect(create).toBeEnabled();
  await expect(fields[3]).toHaveValue("none");
});
