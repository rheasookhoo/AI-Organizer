import { expect, test } from "@playwright/test";

test("pasted transcript stays searchable and manual actions stay linked",async({page})=>{
  const errors=[];
  page.on("pageerror",error => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"New note",exact:true})).toBeVisible();
  await page.getByLabel("Title (optional)",{exact:true}).fill("Browser handover transcript");
  const text="Ari needs to check the second set of fictional brand files. Unique-search-marker.";
  await page.getByLabel("Note text",{exact:true}).fill(text);
  await page.getByRole("button",{name:"Save note",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Browser handover transcript"})).toBeVisible();
  await expect(page.getByText(text,{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Add action",exact:true}).click();
  const form=page.getByRole("dialog",{name:"Add an action item"});
  await form.getByLabel("Action",{exact:true}).fill("Check fictional brand files");
  await form.getByLabel("Owner",{exact:true}).fill("Ari");
  await form.getByRole("button",{name:"Save action"}).click();
  await page.getByRole("link",{name:"Check fictional brand files",exact:true}).click();
  const details=page.getByRole("dialog",{name:"Action details"});
  await expect(details.getByRole("link",{name:"Browser handover transcript"})).toBeVisible();
  await details.getByRole("button",{name:"Close",exact:true}).click();
  await page.getByRole("button",{name:"Mark Check fictional brand files done",exact:true}).click();
  await page.getByRole("button",{name:/^Done\b/}).click();
  await expect(page.getByRole("link",{name:"Check fictional brand files",exact:true})).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button",{name:"Reopen Check fictional brand files",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Source note: Browser handover transcript"}).click();
  await expect(page.getByRole("heading",{name:"Browser handover transcript"})).toBeVisible();
  await page.getByLabel("Search notes").fill("Unique-search-marker");
  const saved=page.getByRole("complementary",{name:"Saved notes"});
  await expect(saved.getByRole("link")).toHaveCount(1);
  await expect(saved.getByRole("link",{name:/Browser handover transcript/})).toBeVisible();
  expect(errors).toEqual([]);
});

test("review only saves selected actions and leaves unsupported fields blank",async({page})=>{
  await page.goto("/?view=inbox&id=20000000-0000-4000-8000-000000000002");
  await expect(page.getByRole("heading",{name:"Suggested action items"})).toBeVisible();
  const chosen=page.getByRole("article").filter({hasText:"Verify client brand file permissions"});
  await expect(chosen.getByText("Ari · No due date",{exact:true})).toBeVisible();
  const unchecked=page.getByRole("article").filter({hasText:"Find a welcome email reviewer"});
  await expect(unchecked.getByText("Unassigned · No due date",{exact:true})).toBeVisible();
  await unchecked.getByRole("checkbox").uncheck();
  await chosen.getByText("Edit details and view source",{exact:true}).click();
  await chosen.getByLabel("Action",{exact:true}).fill("Review permissions with Ari");
  await page.getByRole("article").filter({hasText:"Review permissions with Ari"}).getByLabel("Due date",{exact:true}).fill("2027-01-25");
  await page.getByRole("button",{name:"Save summary and 1 action item",exact:true}).click();
  await expect(page.getByRole("link",{name:"Review permissions with Ari",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Find a welcome email reviewer",exact:true})).toHaveCount(0);
  await page.getByRole("link",{name:"Review permissions with Ari",exact:true}).click();
  const details=page.getByRole("dialog",{name:"Action details"});
  await expect(details.getByLabel("Due date",{exact:true})).toHaveValue("2027-01-25");
  await expect(details.getByText("Ari will verify the sharing permissions on the client brand files.",{exact:true})).toBeVisible();
});

test("mobile workspace has two views and a due-soon filter",async({page})=>{
  await page.setViewportSize({width:375,height:800});
  await page.goto("/");
  const nav=page.getByRole("navigation",{name:"Main navigation"});
  await expect(nav.getByRole("link")).toHaveCount(2);
  await expect(page.getByRole("button",{name:"Analyse note",exact:true})).toBeDisabled();
  await nav.getByRole("link",{name:"Action items",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Action items",exact:true})).toBeVisible();
  await page.getByRole("button",{name:/^Due soon\b/}).click();
  await expect(page.getByText("Overdue items and deadlines in the next 7 days")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("protected routes enforce origin and retired features are removed",async({request})=>{
  const cross=await request.post("/api/task",{headers:{Origin:"https://example.com"},data:{data:{title:"Unexpected request"}}});
  expect(cross.status()).toBe(403);
  const untrusted=await request.get("/api/workspace",{headers:{Host:"example.com"}});
  expect(untrusted.status()).toBe(403);
  const local=await request.get("/api/workspace");
  expect(local.ok()).toBeTruthy();
  const data=await local.json();
  expect(data.database).toBe("embedded");
  expect(data.ai).toBe(false);
  expect(data).not.toHaveProperty("calendar");
  expect(data).not.toHaveProperty("reports");
  expect((await request.get("/api/plan")).status()).toBe(404);
  expect((await request.get("/api/thread")).status()).toBe(404);
});

test("a document becomes an editable note with its original file",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"Upload file",exact:true}).click();
  await page.getByLabel("Choose a document").setInputFiles("tests/fixtures/handover.docx");
  await page.getByRole("button",{name:"Extract text",exact:true}).click();
  const preview=page.getByLabel("Extracted text",{exact:true});
  await expect(preview).toHaveValue(/confirm the schedule/i);
  await preview.fill("Ari will confirm the new handover schedule.");
  await page.getByRole("button",{name:"Save note",exact:true}).click();
  await expect(page.getByRole("heading",{name:"handover",exact:true})).toBeVisible();
  await expect(page.getByText("Ari will confirm the new handover schedule.",{exact:true})).toBeVisible();
  const download=page.waitForEvent("download");
  await page.getByRole("link",{name:"Download handover.docx"}).click();
  expect((await download).suggestedFilename()).toBe("handover.docx");
});

test("recorded audio can be transcribed, edited, and saved",async({page})=>{
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=async ()=>{
      const context=new AudioContext();
      const output=context.createMediaStreamDestination();
      const oscillator=context.createOscillator();
      oscillator.connect(output);
      oscillator.start();
      await context.resume();
      return output.stream;
    };
  });
  await page.route("**/api/workspace",async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{ ...await response.json(),ai:true }});
  });
  await page.route("**/api/transcribe",async route=>{
    const request=route.request();
    expect(request.method()).toBe("POST");
    expect(request.headers()["content-type"]).toMatch(/^multipart\/form-data/);
    expect(request.postDataBuffer().includes(Buffer.from('filename="Voice note.'))).toBeTruthy();
    await route.fulfill({json:{content:"Maya will send the handover checklist."}});
  });
  await page.goto("/");
  await page.getByRole("button",{name:"Voice note",exact:true}).click();
  await expect(page.getByLabel("Upload audio")).toBeVisible();
  await page.getByRole("button",{name:"Record",exact:true}).click();
  await expect(page.getByText("Recording",{exact:true})).toBeVisible();
  await expect(page.getByText(/^0:0[1-9] \/ 5:00$/)).toBeVisible();
  await page.getByRole("button",{name:"Stop",exact:true}).click();
  await page.getByRole("button",{name:"Transcribe audio",exact:true}).click();
  const transcript=page.getByLabel("Transcript",{exact:true});
  await expect(transcript).toHaveValue("Maya will send the handover checklist.");
  await transcript.fill("Maya will send the revised handover checklist.");
  await page.getByRole("button",{name:"Save note",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Voice note",exact:true})).toBeVisible();
  await expect(page.getByText("Maya will send the revised handover checklist.",{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:/Download Voice note\./})).toBeVisible();
});
