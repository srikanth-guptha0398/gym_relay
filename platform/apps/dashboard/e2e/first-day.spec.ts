import { expect, test, type Page } from "@playwright/test";
import { createGymWithCli, emailTo, inviteLinkIn, memberAcceptsAndMakesCode, PASSWORD, unique } from "./support";

// The first day at a gym, as people experience it, in a real browser against the real services: the platform operator
// creates the gym; the owner accepts the emailed invitation, brands the gym and invites reception; reception adds and
// imports members; a member joins and shows a code; reception checks people in; a visit is cancelled; people sign out.

const run = unique();
const gymName = `E2E Gym ${run}`;
const ownerEmail = `owner-${run}@example.test`;
const receptionEmail = `desk-${run}@example.test`;
const memberEmail = `mia-${run}@example.test`;

let ownerLink = "";

async function acceptInvitation(page: Page, link: string, name: string): Promise<void> {
  await page.goto(link);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Choose a password").fill(PASSWORD);
  await page.getByLabel("Type it again").fill(PASSWORD);
  await page.getByRole("button", { name: "Create my account" }).click();
}

/** Opens a section from the navigation bar (the same words also appear on the overview's cards). */
const goTo = (page: Page, name: string) => page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name, exact: true }).click();

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
}

test.describe.serial("first day at the gym", () => {
  test.beforeAll(() => {
    ownerLink = createGymWithCli(gymName, ownerEmail);
  });

  test("a signed-out visitor is sent to sign in, and the sign-in page has no tokens or secrets", async ({ page }) => {
    await page.goto("/members?query=asha");
    await expect(page).toHaveURL(/\/login\?next=%2Fmembers%3Fquery%3Dasha$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    const html = await page.content();
    expect(html).not.toMatch(/service_role|sb_secret|QR_MASTER_KEY/);
  });

  test("the owner accepts the emailed invitation and lands on their gym", async ({ page }) => {
    await page.goto(ownerLink);
    await expect(page.getByRole("heading", { name: "You are invited" })).toBeVisible();
    await expect(page.getByText(gymName).first()).toBeVisible();
    await acceptInvitation(page, ownerLink, "Olive Owner");
    await expect(page.getByRole("heading", { name: gymName })).toBeVisible();
    await expect(page.getByText("Visits today")).toBeVisible();
    await expect(page.getByText("Owner", { exact: true })).toBeVisible();
    // The session lives in HttpOnly cookies: page scripts cannot read them.
    expect(await page.evaluate(() => document.cookie)).toBe("");
    const cookies = await page.context().cookies();
    expect(cookies.filter((c) => c.name === "gr_at" || c.name === "gr_rt").every((c) => c.httpOnly && c.sameSite === "Lax")).toBe(true);
    // The invitation link cannot be used a second time.
    await page.context().clearCookies();
    await page.goto(ownerLink);
    await expect(page.getByText("already been accepted")).toBeVisible();
  });

  test("the owner chooses a brand colour, and a colour that hides text is refused", async ({ page }) => {
    await signIn(page, ownerEmail);
    await goTo(page, "Settings");
    await expect(page.getByRole("heading", { name: "Brand colour" })).toBeVisible();

    await page.getByLabel("Or type it").fill("#101820");
    await expect(page.getByText("This colour would make text hard to read in the app.").first()).toBeVisible();
    await page.getByRole("button", { name: "Save colour" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "hard to read" })).toBeVisible();

    await page.getByLabel("Or type it").fill("#FFB020");
    await expect(page.getByText(/Readable: /)).toBeVisible();
    await page.getByRole("button", { name: "Save colour" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Colour saved" })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Or type it")).toHaveValue("#FFB020");
  });

  test("the owner invites reception by email, and reception joins", async ({ page, browser }) => {
    await signIn(page, ownerEmail);
    await goTo(page, "Settings");
    await page.getByLabel("Email", { exact: true }).fill(receptionEmail);
    await page.getByLabel("Role", { exact: true }).selectOption("reception");
    await page.getByRole("button", { name: "Send invitation" }).click();
    await expect(page.getByRole("status").filter({ hasText: `Invitation sent to ${receptionEmail}` })).toBeVisible();
    await page.reload();
    await expect(page.getByText(receptionEmail)).toBeVisible();

    const link = inviteLinkIn(await emailTo(receptionEmail));
    const desk = await (await browser.newContext()).newPage();
    await acceptInvitation(desk, link, "Rhea Reception");
    await expect(desk.getByText("Reception", { exact: true })).toBeVisible();
    await goTo(desk, "Settings");
    await expect(desk.getByRole("button", { name: "Save colour" }), "reception cannot change the gym's settings").toHaveCount(0);
    await expect(desk.getByText("Only an owner or admin can change these.")).toBeVisible();
    await desk.context().close();
  });

  test("reception adds a member, imports a spreadsheet, and sees the roster", async ({ page }) => {
    await signIn(page, receptionEmail);
    await goTo(page, "Members");
    await page.getByRole("link", { name: "Add member" }).click();
    await page.getByLabel("Full name").fill("Mia Member");
    await page.getByLabel("Email").fill(memberEmail);
    await page.getByRole("button", { name: "Add member" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Member added." })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Mia Member" })).toBeVisible();

    await page.goto("/members/import");
    await page.getByLabel("Or paste CSV text").fill(`Name,Email,Phone\nRavi Kumar,ravi-${run}@example.test,98765\n,missing@example.test,\nMia Member,${memberEmail},\nWalk In Wendy,,555\n`);
    await page.getByRole("button", { name: "Check the file" }).click();
    await expect(page.getByRole("heading", { name: "What will happen" })).toBeVisible();
    await expect(page.getByText("Will be added", { exact: true })).toHaveCount(2);
    await expect(page.getByText("Already a member", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Cannot be read", { exact: true })).toHaveCount(1);
    await page.getByRole("button", { name: "Add 2 members" }).click();
    await expect(page.getByRole("heading", { name: "Done" })).toBeVisible();
    await page.getByRole("link", { name: "See the members" }).click();
    for (const name of ["Mia Member", "Ravi Kumar", "Walk In Wendy"]) await expect(page.getByRole("link", { name })).toBeVisible();
    await page.getByLabel("Search by name, email, number or phone").fill("ravi");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page.getByRole("link", { name: "Ravi Kumar" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Mia Member" })).toHaveCount(0);
  });

  let memberPayload = "";
  test("reception invites the member; the member joins as the phone app would", async ({ page }) => {
    await signIn(page, receptionEmail);
    await page.goto("/members?query=mia");
    await page.getByRole("link", { name: "Mia Member" }).click();
    await page.getByRole("button", { name: "Invite to the app" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Invitation sent." })).toBeVisible();

    const link = inviteLinkIn(await emailTo(memberEmail));
    const { payload } = await memberAcceptsAndMakesCode(link, "Mia");
    memberPayload = payload;
    expect(payload).toMatch(/^GR1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{14}$/);

    await page.reload();
    await expect(page.getByText("Using the app").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset entry code" })).toBeVisible();
  });

  test("reception scans the member's code with the camera and the visit is recorded", async ({ browser: _unused }) => {
    // A real camera is replaced by a video of the member's real QR code, so the scanner reads it exactly as it would from a phone.
    const { chromium } = await import("@playwright/test");
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { execFileSync } = await import("node:child_process");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const QRCode = (await import("qrcode")).default;
    const dir = mkdtempSync(join(tmpdir(), "gr-e2e-"));
    const png = join(dir, "code.png");
    const y4m = join(dir, "camera.y4m");
    await QRCode.toFile(png, memberPayload, { width: 520, margin: 4, errorCorrectionLevel: "M" });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-loop", "1", "-i", png, "-t", "4", "-r", "10", "-vf", "scale=640:480:force_original_aspect_ratio=decrease,pad=640:480:(ow-iw)/2:(oh-ih)/2:white,format=yuv420p", y4m]);
    writeFileSync(join(dir, "note.txt"), "fake camera input for the end-to-end test");

    const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${y4m}`] });
    try {
      const context = await browser.newContext({ baseURL: "http://localhost:3000", permissions: ["camera"] });
      const page = await context.newPage();
      await signIn(page, receptionEmail);
      await goTo(page, "Attendance");
      await page.getByRole("button", { name: "Start the camera" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Checked in" })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("status").filter({ hasText: "Mia Member" })).toBeVisible();
      await page.getByRole("button", { name: "Stop the camera" }).click();
      await expect(page.getByRole("heading", { name: /Today, .*: 1 visit/ })).toBeVisible();
      await expect(page.getByText("scanned")).toBeVisible();
    } finally {
      await browser.close();
    }
  });

  test("a second check-in the same day is recognised, and a member can be checked in by name", async ({ page }) => {
    await signIn(page, receptionEmail);
    await page.goto("/attendance");
    await page.getByLabel("Name, number, email or phone").fill("mia");
    await page.getByRole("button", { name: "Find" }).click();
    await page.getByRole("button", { name: "Check in" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Already checked in today" })).toBeVisible();

    await page.getByLabel("Name, number, email or phone").fill("wendy");
    await page.getByRole("button", { name: "Find" }).click();
    await page.getByRole("button", { name: "Check in" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Checked in" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /Today, .*: 2 visits/ })).toBeVisible();
  });

  test("only an owner or admin can cancel a visit", async ({ page }) => {
    await signIn(page, receptionEmail);
    await page.goto("/attendance");
    await expect(page.getByText("Cancel", { exact: true })).toHaveCount(0);
    await page.context().clearCookies();

    await signIn(page, ownerEmail);
    await page.goto("/attendance");
    await page.getByText("Cancel", { exact: true }).first().click();
    await page.getByLabel("Reason for cancelling").first().fill("scanned by mistake");
    await page.getByRole("button", { name: "Cancel visit" }).first().click();
    await expect(page.getByRole("status").filter({ hasText: "Visit cancelled." })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Today, .*: 1 visit/ })).toBeVisible();
    await page.goto("/");
    await expect(page.getByText("Visits today")).toBeVisible();
  });

  test("signing out ends the session", async ({ page }) => {
    await signIn(page, ownerEmail);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/login\?next=%2Fsettings/);
    expect((await page.context().cookies()).filter((c) => c.name.startsWith("gr_"))).toEqual([]);
  });

  test("a wrong password and an unknown account get the same plain answer", async ({ page }) => {
    await page.goto("/login");
    for (const email of [ownerEmail, `nobody-${run}@example.test`]) {
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill("definitely-not-right");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("alert").filter({ hasText: "The email or password is not right." })).toHaveCount(1);
    }
  });
});
