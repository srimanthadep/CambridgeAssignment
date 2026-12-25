const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await b.newPage();
    p.on("pageerror", (e) => console.error(e));
    p.setDefaultTimeout(4500);
    // A silent two-second PCM fixture exercises the browser media controls.
    const wav = Buffer.alloc(32044);
    wav.write("RIFF");
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(wav.length - 44, 40);
    await p.route("**/api/clip/fixture/*", (route) =>
      route.fulfill({ body: wav, contentType: "audio/wav" }),
    );
    let firstData = true;
    await p.route("**/api/data", async (route) => {
      if (firstData) {
        firstData = false;
        await new Promise((r) => setTimeout(r, 250));
      }
      const response = await route.fetch();
      const people = await response.json();
      for (const person of people)
        for (const row of person.rows) row.audio = "fixture";
      const vikram = people.find((person) => person.name.startsWith("Vikram"));
      const [older, newer] = vikram.rows.map(({ call }) => ({
        call: call.call_id,
        turn: call.turns[0].turn,
        quote: call.turns[0].text,
      }));
      vikram.brief_ready = true;
      vikram.changes = [
        { ...older, summary: "Older change", label: "Plan" },
        { ...newer, summary: "Newer change", label: "Objection", before: older, before_value: "Wait", after_value: "Restart" },
      ];
      await route.fulfill({ response, json: people });
    });
    await p.goto("http://127.0.0.1:" + process.argv[2]);
    await p.locator('.skeleton[aria-busy="true"]').waitFor();
    await p.getByText("Recent calls").waitFor();
    if (!(await p.title()).includes("Cambridge Wealth"))
      throw Error("Unexpected application title");
    const logo = p.locator("aside .brand-logo");
    await logo.evaluate((node) => node.decode());
    if (
      !(await logo.evaluate((node) => node.complete && node.naturalWidth > 0))
    )
      throw Error("Brand emblem failed to load");
    const add = p.locator(".add");
    const queue = p.locator(".next");
    const single = await p.addStyleTag({
      content: ".next > button + button { display: none }",
    });
    const first = queue.locator(":scope > button").first();
    await first.hover();
    const row = await first.boundingBox();
    const heading = await queue.locator(".between").boundingBox();
    if (row.height > 80 || row.y - heading.y - heading.height > 12)
      throw Error("Single follow-up should sit directly beneath the heading");
    await queue.screenshot({ path: ".runtime/single-follow-up.png" });
    await single.evaluate((node) => node.remove());
    for (const appearance of ["light", "dark"]) {
      if (appearance === "dark")
        await p.locator(".tools [aria-label='Toggle theme']").click();
      await add.hover();
      if (
        !(await add.evaluate((node) =>
          getComputedStyle(node).backgroundImage.includes("gradient"),
        ))
      )
        throw Error(
          "Primary action lost its gradient on hover in " + appearance,
        );
    }
    await p.locator(".tools [aria-label='Toggle theme']").click();
    const range = p.getByRole("combobox", { name: "Chart range" });
    await range.focus();
    await range.press("ArrowDown");
    await p.getByRole("option", { name: "12 months" }).click();
    if (!(await range.innerText()).includes("12 months"))
      throw Error("Chart range selection failed");
    for (let width of [
      1440, 1200, 1199, 1024, 1023, 768, 767, 640, 639, 390, 320,
    ]) {
      await p.setViewportSize({ width, height: 850 });
      await p.waitForTimeout(300);
      console.log(
        width,
        await p.evaluate(() => [
          document.body.scrollWidth,
          ...[...document.querySelectorAll("button,.card")]
            .filter((x) => x.scrollWidth > x.clientWidth + 2)
            .map((x) => x.className),
        ]),
      );
      if ([1440, 390].includes(width))
        await p.screenshot({ path: ".runtime/" + width + ".png" });
    }
    await p.setViewportSize({ width: 1360, height: 790 });
    let click = async (s) => p.locator(s).first().click();
    await click("aside [title=Investors]");
    await p.fill("input[type=search]", "meera");
    await click("button.line");
    let comparisons = 0;
    p.on("request", (r) => (comparisons += r.url().endsWith("/api/brief")));
    await click('button:text-is("Changes")');
    await p.getByText("These calls haven’t been compared yet").waitFor();
    await p.waitForTimeout(300);
    if (comparisons) throw Error("Opening Changes must not start a comparison");
    await click('button:text-is("Compare calls")');
    await p.getByText("No changes detected between calls").waitFor();
    await click('button:text-is("Brief")');
    await p.getByText("Model overview fixture").waitFor();
    await click("summary");
    await click('button:text-is("Calls")');
    await p.locator("dialog").screenshot({ path: ".runtime/actions.png" });
    const card = p.locator("dialog .signal").first();
    await card.locator("summary").first().click();
    await card.getByRole("button", { name: "Play clip" }).click();
    await card.getByRole("button", { name: "Pause clip" }).click();
    for (const width of [1360, 360, 320]) {
      await p.setViewportSize({ width, height: 790 });
      await card.screenshot({ path: ".runtime/signal-" + width + ".png" });
      if (
        !(await card.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.querySelector(".clip-player").clientWidth > el.clientWidth - 70,
        ))
      )
        throw Error("Evidence player width at " + width);
    }
    await p.setViewportSize({ width: 1360, height: 790 });
    await click('button:text-is("Changes")');
    await p.getByText("No changes detected between calls").waitFor();
    if (comparisons !== 1) throw Error("A saved comparison must not run again");
    await p.keyboard.press("Escape");
    if (await p.getByRole("button", { name: "Analytics" }).count())
      throw Error("Analytics should be gone");
    // The screen changes while the save is still waiting, and a refused save puts the investor back.
    await p.fill("input[type=search]", "vikram");
    let answer;
    const answered = new Promise((resolve) => (answer = resolve));
    await p.route("**/api/manage", async (route) => {
      await answered;
      await route.fulfill({ status: 400, json: { error: "Refused." } });
    });
    await click("button.line");
    await click('button:text-is("Edit investor")');
    p.once("dialog", (d) => d.accept());
    await click('button:text-is("Delete investor")');
    await p.getByText("No matching investors.").waitFor({ timeout: 500 });
    await p.getByText("Saving…").waitFor();
    answer();
    await p.getByText("Couldn’t delete Vikram Nair").waitFor();
    await p.locator("button.line").first().waitFor();
    await p.unroute("**/api/manage");
    await click('[aria-label="Dismiss"]');
    await click("button.line");
    await click('button:text-is("Changes (2)")');
    const changes = p.locator(".change");
    if ((await changes.locator(".change-after b").allInnerTexts()).join() !== "Restart,Older change")
      throw Error("Changes should list the newest call first");
    await changes.first().locator("del", { hasText: "Wait" }).waitFor();
    await changes.first().locator("summary").click();
    if ((await changes.first().getByRole("button", { name: "Play clip" }).count()) !== 2)
      throw Error("Both quotes should be playable");
    await p.unroute("**/api/data");
    console.log((await p.locator("dialog").innerText()).slice(0, 440));
    await p.keyboard.press("Escape");
    for (let x of ["Follow-ups", "Settings"])
      await click('aside [title="' + x + '"]');
    await p.getByRole("combobox", { name: "Accent" }).click();
    await p.getByRole("option", { name: "Cambridge Gold" }).waitFor();
    if ((await p.locator(".select-option .swatch").count()) !== 6)
      throw Error("Missing accent swatches");
    await p.getByRole("option", { name: "Cambridge Gold" }).click();
    await p.locator("aside").screenshot({ path: ".runtime/nav.png" });
    await click("aside [title=Dashboard]");
    await click(".collapse");
    await p.getByRole("button", { name: "Expand sidebar" }).waitFor();
    await click(".tools [aria-label='Toggle theme']");
    await click(".add");
    await p.locator("dialog").screenshot({ path: ".runtime/upload-dark.png" });
    const zone = p.locator(".call-file-zone");
    const transfer = await p.evaluateHandle(() => {
      const data = new DataTransfer();
      data.items.add(
        new File(["Example"], "conversation.txt", { type: "text/plain" }),
      );
      return data;
    });
    await zone.dispatchEvent("dragenter", { dataTransfer: transfer });
    await p.getByText("Drop your file here").waitFor();
    await zone.dispatchEvent("drop", { dataTransfer: transfer });
    await p.getByText("conversation.txt").waitFor();
    await p.setViewportSize({ width: 360, height: 760 });
    await p
      .locator("dialog")
      .screenshot({ path: ".runtime/upload-selected.png" });
    await p.setViewportSize({ width: 1360, height: 790 });
    const replacement = p.waitForEvent("filechooser");
    await p.getByRole("button", { name: "Replace" }).click();
    await (await replacement).setFiles("../backend/transcripts/C01.json");
    await p.getByText("C01.json", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Remove file" }).click();
    const browse = p.waitForEvent("filechooser");
    await p.getByRole("button", { name: "Browse files" }).click();
    await (await browse).setFiles("../backend/transcripts/C01.json");
    await click('button:text-is("Extract call signals")');
    await p.getByText("This call ID already exists.").waitFor();
    await p.keyboard.press("Escape");
    await click(".add");
    await p.locator("input[type=file]").setInputFiles({
      name: "new.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Investor: I need thirty lakh for college.\nCounsellor: I'll call after one week.",
      ),
    });
    await p.fill("input[name=name]", "Test Caller");
    const investor = p.getByRole("combobox", { name: "Investor", exact: true });
    await investor.click();
    await p.getByRole("option", { name: /Meera/ }).click();
    if (!(await investor.innerText()).includes("Meera"))
      throw Error("Modal dropdown selection failed");
    await investor.click();
    await p.getByRole("option", { name: "New investor" }).click();
    await p.fill("input[name=name]", "Test Caller");
    await click('button:text-is("Extract call signals")');
    await click('button:text-is("View call")');
    await p.getByText("₹30,00,000", { exact: false }).first().waitFor();
    await p.keyboard.press("Escape");
    await p.route("**/api/uploads", (route) =>
      route.fulfill({ status: 202, json: { job: "fixture-job" } }),
    );
    await p.route("**/api/uploads/fixture-job", (route) =>
      route.fulfill({
        json: {
          result: {
            key: "fixture",
            reviews: [
              {
                turn: 1,
                text: "Fifteen lakh",
                label: "Amount",
                choices: [1500000, 5000000],
              },
            ],
            turns: [],
          },
        },
      }),
    );
    await p.route("**/api/confirm", (route) =>
      route.fulfill({ json: { id: "INV-01" } }),
    );
    await click(".add");
    await p.locator("input[type=file]").setInputFiles({
      name: "fixture.wav",
      mimeType: "audio/wav",
      buffer: Buffer.alloc(0),
    });
    await p.getByText("This file is empty.").waitFor();
    await p.locator("input[type=file]").setInputFiles({
      name: "fixture.wav",
      mimeType: "audio/wav",
      buffer: Buffer.from("Mock file for intercepted upload"),
    });
    await p.fill("input[name=name]", "Test Caller");
    await click('button:text-is("Extract call signals")');
    await click('button:text-is("Play clip")');
    await p.waitForFunction(
      () => document.querySelector("audio")?.currentTime > 0.1,
    );
    await click('[aria-label="Pause clip"]');
    await p.getByRole("slider").press("Home");
    await p.getByRole("slider").press("End");
    await p.waitForFunction(
      () => document.querySelector("audio").currentTime === 2,
    );
    await p.locator(".clip-player").screenshot({ path: ".runtime/player.png" });
    await click('button:text-is("₹50,00,000")');
    const sent = p.waitForRequest("**/api/confirm");
    await click('button:text-is("Save reviewed call")');
    await p.locator("dialog").waitFor({ state: "detached", timeout: 500 });
    if ((await sent).postDataJSON().values[0] !== 5000000)
      throw Error("Confirmation mismatch");
    console.log("OK");
  } finally {
    await b.close();
  }
})();

