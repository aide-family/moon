import { expect, test } from "@playwright/test"

import { createApi, storageState } from "./fixtures"

test.use({ storageState: storageState("light") })

async function seedGroup(api: ReturnType<typeof createApi>, name: string) {
  const created = await api.post("/v1/alert-rule-group", { name })
  expect(created.status).toBe(200)
  return created.json.group.uid as string
}

// 步骤表单的「下一步」只能推进到下一段，校验失败必须留在当前步骤。
test.describe("告警规则步骤校验", () => {
  test("当前步骤校验不通过时不能进入下一步", async ({ page }) => {
    const api = createApi()
    const groupUid = await seedGroup(api, `e2e-step-${Date.now()}`)
    try {
      await page.goto(`/alert-rules?groupUid=${groupUid}`)
      await expect(page.getByRole("heading", { name: "告警规则" })).toBeVisible()

      await page.getByRole("button", { name: "新建", exact: true }).click()
      const dialog = page.getByRole("dialog")
      await expect(dialog.getByText("1 / 3")).toBeVisible()
      await dialog.getByRole("button", { name: "下一步" }).click()
      await expect(dialog.getByText("1 / 3")).toBeVisible()
      await expect(dialog.getByText("请填写名称")).toBeVisible()

      await dialog.locator("#rule-name").fill(`e2e-gated-${Date.now()}`)
      await dialog.locator(".monaco-editor").first().click()
      await page.keyboard.type("up")
      await dialog.getByRole("button", { name: "下一步" }).click()
      await expect(dialog.getByText("2 / 3")).toBeVisible()

      await dialog.getByRole("button", { name: "下一步" }).click()
      await expect(dialog.getByText("3 / 3")).toBeVisible()

      // 默认会带一行空级别条件；保存必须留在第三步并标出告警级别。
      await dialog.getByRole("button", { name: "保存" }).click()
      await expect(dialog.getByText("3 / 3")).toBeVisible()
      await expect(dialog.getByText("请填写告警级别")).toBeVisible()
    } finally {
      await api.delete(`/v1/alert-rule-group/${groupUid}`)
      await api.dispose()
    }
  })
})

test.describe("告警规则移动", () => {
  test("可以把规则移动到其他规则组", async ({ page }) => {
    const api = createApi()
    const stamp = Date.now()
    const sourceName = `e2e-source-${stamp}`
    const targetName = `e2e-target-${stamp}`
    const ruleName = `e2e-move-${stamp}`
    const sourceUid = await seedGroup(api, sourceName)
    const targetUid = await seedGroup(api, targetName)
    const created = await api.post("/v1/alert-rule", {
      groupUid: sourceUid,
      name: ruleName,
      driver: "METRICS_PROMETHEUS",
      expr: "up",
      levels: [],
    })
    expect(created.status).toBe(200)
    const ruleUid = created.json.rule.uid as string
    try {
      await page.goto(`/alert-rules?groupUid=${sourceUid}`)
      await expect(page.getByRole("heading", { name: "告警规则" })).toBeVisible()
      const row = page.locator("tbody tr").filter({ hasText: ruleName })
      await expect(row).toBeVisible()

      await row.getByRole("button", { name: "更多" }).click()
      await page.getByRole("menuitem", { name: "移动" }).click()
      const dialog = page.getByRole("dialog", { name: "移动规则" })
      await expect(dialog).toBeVisible()
      await dialog.getByRole("combobox").click()
      await page
        .getByRole("option", { name: new RegExp(targetName) })
        .click()
      await dialog.getByRole("button", { name: "移动" }).click()

      await expect(
        page.getByText(`规则「${ruleName}」已移动`)
      ).toBeVisible()
      const moved = await api.get(`/v1/alert-rule/${ruleUid}`)
      expect(moved.json.rule.groupUid).toBe(targetUid)
      // 移出当前组后列表只剩空态，避免用户误以为规则丢了。
      await expect(page.getByText("这个组里还没有规则。")).toBeVisible()
    } finally {
      await api.delete(`/v1/alert-rule/${ruleUid}`)
      await api.delete(`/v1/alert-rule-group/${sourceUid}`)
      await api.delete(`/v1/alert-rule-group/${targetUid}`)
      await api.dispose()
    }
  })
})
