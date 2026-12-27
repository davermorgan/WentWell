import { type Browser, expect, type Page, test } from '@playwright/test'

async function personIn(browser: Browser, path: string, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  page.on('dialog', (dialog) => dialog.accept())
  await page.goto(path)
  await page.getByRole('link', { name: 'Sign in with GitHub' }).click()
  await page.getByRole('link', { name: `Sign in as ${name}` }).click()
  return page
}

test('a team runs a retro, from comments beforehand to a GitHub issue', async ({ browser }, testInfo) => {
  const shot = (page: Page, name: string) => page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true })

  // Runs share a database, so each has an organisation of its own.
  const organisation = `Acme ${Date.now()}`

  // Ada sets up an organisation, a team and a retro with a column of her own.
  const ada = await personIn(browser, '/', 'Ada')
  await ada.getByLabel("New organisation's name").fill(organisation)
  await ada.getByRole('button', { name: 'Create organisation' }).click()
  await ada.getByLabel("New team's name").fill('Platform')
  await ada.getByRole('button', { name: 'Create team' }).click()
  await expect(ada.getByRole('heading', { name: 'Platform' })).toBeVisible()
  const invite = await ada.getByLabel('Invite link').inputValue()
  await ada.getByRole('link', { name: 'New retro' }).click()
  await ada.getByLabel('Title', { exact: true }).fill('Sprint 12')
  await ada.getByRole('button', { name: 'Add column' }).click()
  await ada.getByLabel('Column 4 title').fill('Kudos')
  await shot(ada, 'new-retro')
  await ada.getByRole('button', { name: 'Create retro' }).click()
  await expect(ada.getByRole('heading', { name: 'Sprint 12' })).toBeVisible()

  // Bo joins by the link and comments; Ada sees a count straight away, not the words.
  const bo = await personIn(browser, new URL(invite).pathname, 'Bo')
  await bo.getByRole('button', { name: 'Join team' }).click()
  await bo.getByRole('link', { name: /Sprint 12/ }).click()
  await bo.getByLabel('Comment on What went wrong').fill('The build broke twice')
  await bo.getByRole('region', { name: 'What went wrong' }).getByRole('button', { name: 'Add' }).click()
  await expect(bo.getByText('The build broke twice')).toBeVisible()
  await expect(ada.getByText('1 comment from others')).toBeVisible()
  await expect(ada.getByText('The build broke twice')).toHaveCount(0)
  await ada.getByLabel('Comment on What went well').fill('Pairing on the migration')
  await ada.getByRole('region', { name: 'What went well' }).getByRole('button', { name: 'Add' }).click()
  await shot(ada, 'collecting')

  // The meeting starts, and Bo's page follows Ada's.
  await ada.getByRole('button', { name: 'Start meeting' }).click()
  await expect(bo.getByRole('heading', { name: 'What went well' })).toBeVisible()
  await expect(bo.getByText('Pairing on the migration')).toBeVisible()
  await expect(bo.getByRole('button', { name: /^Next/ })).toHaveCount(0)
  await ada.getByRole('button', { name: 'Next: What went wrong' }).click()
  await expect(bo.getByRole('heading', { name: 'What went wrong' })).toBeVisible()

  // Bo captures an action from the comment, and Ada sees it.
  await bo.getByRole('button', { name: 'Capture this' }).click()
  await expect(bo.getByLabel('What will we do?')).toHaveValue('The build broke twice')
  await bo.getByLabel('What will we do?').fill('Make the build reliable')
  await bo.getByLabel('Owner').selectOption('Bo Lindqvist')
  await bo.getByRole('button', { name: 'Capture', exact: true }).click()
  const actions = ada.getByRole('region', { name: 'Actions', exact: true })
  await expect(actions.getByText('Make the build reliable')).toBeVisible()
  await ada.getByRole('button', { name: 'Learning', exact: true }).click()
  await ada.getByLabel('What did we learn?').fill('Small changes are easier to undo')
  await ada.getByRole('button', { name: 'Capture', exact: true }).click()
  await expect(bo.getByText('Small changes are easier to undo')).toBeVisible()
  await ada.getByLabel('Discussed').check()
  await expect(bo.getByLabel('Discussed')).toBeChecked()
  await shot(ada, 'discussing')

  // Ada turns the action into an issue, after reading it through.
  await actions.getByRole('button', { name: 'Create GitHub issue' }).click()
  await ada.getByRole('combobox', { name: 'Repo' }).selectOption('acme/handbook')
  await expect(ada.getByText('This repo is public')).toBeVisible()
  await ada.getByRole('combobox', { name: 'Repo' }).selectOption('acme/website')
  await expect(ada.getByText('This repo is public')).toHaveCount(0)
  await expect(ada.getByLabel('Title', { exact: true })).toHaveValue('Make the build reliable')
  await shot(ada, 'issue')
  await ada.getByRole('button', { name: 'Create issue', exact: true }).click()
  await expect(bo.getByRole('link', { name: /acme\/website#\d+/ })).toBeVisible()

  // They finish, and the open action shows in the team.
  await ada.getByRole('button', { name: 'Next: What we can do better' }).click()
  await ada.getByRole('button', { name: 'Next: Kudos' }).click()
  await ada.getByRole('button', { name: 'Finish retro' }).click()
  await expect(bo.getByRole('heading', { name: 'What was said' })).toBeVisible()
  await shot(ada, 'summary')
  await bo.setViewportSize({ width: 390, height: 800 })
  await shot(bo, 'summary-phone')
  await bo.getByRole('link', { name: 'Platform' }).click()
  await expect(bo.getByText('Make the build reliable')).toBeVisible()
  await shot(bo, 'team-phone')

  // Ada makes Cy an organisation admin, who can read the retro but not take part until added.
  await ada.goto('/')
  await ada.getByRole('region', { name: organisation }).getByRole('link', { name: 'Manage teams and people' }).click()
  await ada.getByLabel('Add an organisation admin by GitHub username').fill('cy')
  await ada.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(ada.getByText('Cy Marlow')).toBeVisible()
  await shot(ada, 'organisation')
  const cy = await personIn(browser, new URL(ada.url()).pathname, 'Cy')
  await cy.getByRole('link', { name: /Platform/ }).click()
  await expect(cy.getByRole('link', { name: 'New retro' })).toHaveCount(0)
  await cy.getByRole('link', { name: /Sprint 12/ }).click()
  await expect(cy.getByText('You can read this as an admin of the organisation')).toBeVisible()
  await expect(cy.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0)
  await cy.getByRole('link', { name: 'add yourself to the team' }).click()
  await shot(cy, 'team-as-organisation-admin')
  await cy.getByRole('button', { name: 'Add yourself' }).click()
  await expect(cy.getByRole('link', { name: 'New retro' })).toBeVisible()

  // Bo is removed, and loses the team.
  await cy.getByRole('button', { name: 'Remove Bo Lindqvist' }).click()
  await expect(bo.getByText("you don't have access to it")).toBeVisible()
})
