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
  const note=page.getByRole("region",{name:"Browser handover transcript"});
  await expect(note.getByText(text,{exact:true})).toBeVisible();
  await expect(note.getByText("Author",{exact:true})).toBeVisible();
  await expect(note.getByText("Owner",{exact:true})).toBeVisible();
  await expect(note.getByText("You",{exact:true})).toHaveCount(2);
  await expect(page.getByText("You · Workspace owner",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Add action",exact:true}).click();
  const form=page.getByRole("dialog",{name:"Add an action item"});
  await form.getByLabel("Action",{exact:true}).fill("Check fictional brand files");
  await form.getByLabel("Assignee",{exact:true}).fill("Ari");
  await form.getByRole("button",{name:"Save action"}).click();
  await page.getByRole("link",{name:"Check fictional brand files",exact:true}).click();
  const details=page.getByRole("dialog",{name:"Action details"});
  await expect(details.getByText("You",{exact:true})).toHaveCount(2);
  await expect(details.getByLabel("Assignee",{exact:true})).toHaveValue("Ari");
  await expect(details.getByRole("link",{name:"Browser handover transcript"})).toBeVisible();
  await details.getByRole("button",{name:"Close",exact:true}).click();
  const action=page.getByRole("listitem").filter({has:page.getByRole("link",{name:"Check fictional brand files",exact:true})});
  await expect(action.getByText("Owner · You",{exact:true})).toBeVisible();
  await expect(action.getByText("Assigned to Ari",{exact:true})).toBeVisible();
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
  await expect(chosen.getByText("Assigned to Ari · No due date",{exact:true})).toBeVisible();
  const unchecked=page.getByRole("article").filter({hasText:"Find a welcome email reviewer"});
  await expect(unchecked.getByText("No assignee · No due date",{exact:true})).toBeVisible();
  await unchecked.getByRole("checkbox").uncheck();
  await chosen.getByText("Edit details and view source",{exact:true}).click();
  await chosen.getByLabel("Category",{exact:true}).fill("Work");
  await chosen.getByLabel("Action",{exact:true}).fill("Review permissions with Ari");
  await page.getByRole("article").filter({hasText:"Review permissions with Ari"}).getByLabel("Due date",{exact:true}).fill("2027-01-25");
  await page.getByRole("button",{name:"Save summary and 1 action item",exact:true}).click();
  await expect(page.getByRole("link",{name:"Review permissions with Ari",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Find a welcome email reviewer",exact:true})).toHaveCount(0);
  await page.getByRole("link",{name:"Review permissions with Ari",exact:true}).click();
  const details=page.getByRole("dialog",{name:"Action details"});
  await expect(details.getByLabel("Due date",{exact:true})).toHaveValue("2027-01-25");
  await expect(details.getByLabel("Category",{exact:true})).toHaveValue("Work");
  await expect(details.getByText("Ari will verify the sharing permissions on the client brand files.",{exact:true})).toBeVisible();
});

test("mobile tabs and the More sheet reach every workspace view",async({page})=>{
  await page.setViewportSize({width:390,height:664});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  const nav=page.getByRole("navigation",{name:"Main navigation"});
  const main=page.getByRole("main");
  const title=main.getByRole("heading",{level:1});
  await expect(title).toHaveClass("sr-only");
  await expect(main).toHaveAccessibleName("Notes");
  await expect(nav.getByRole("link")).toHaveCount(4);
  const analyse=page.getByRole("button",{name:"Analyse note",exact:true});
  await expect(analyse).toBeDisabled();
  await expect(analyse).toBeInViewport({ratio:1});
  const [actionBounds,navBounds]=await Promise.all([analyse.boundingBox(),nav.boundingBox()]);
  expect(actionBounds.y + actionBounds.height).toBeLessThanOrEqual(navBounds.y);
  const mainBounds=await main.boundingBox();
  expect(mainBounds.y + mainBounds.height).toBeLessThanOrEqual(navBounds.y);
  await page.getByRole("link",{name:"Saved notes",exact:true}).click();
  await expect(page.getByRole("complementary",{name:"Saved notes"})).toBeInViewport();
  await expect.poll(() => main.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect((await nav.boundingBox()).y).toBe(navBounds.y);
  await nav.getByRole("link",{name:"Action items",exact:true}).click();
  await expect(main).toHaveAccessibleName("Action items");
  expect(await main.evaluate(node => node.scrollTop)).toBe(0);
  await main.getByRole("group",{name:"Action item controls"}).getByRole("button",{name:"Add action",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Add an action item"});
  const save=dialog.getByRole("button",{name:"Save action",exact:true});
  const saveBounds=await save.boundingBox();
  await dialog.getByLabel("Details",{exact:true}).scrollIntoViewIfNeeded();
  expect((await save.boundingBox()).y).toBe(saveBounds.y);
  await expect(save).toBeInViewport({ratio:1});
  await dialog.getByRole("button",{name:"Close",exact:true}).click();
  await page.getByRole("button",{name:/^Due soon\b/}).click();
  await expect(page.getByText("Overdue items and deadlines in the next 7 days")).toBeVisible();
  await nav.getByRole("link",{name:"Daily planner"}).click();
  await expect(main).toHaveAccessibleName("Daily planner");
  await expect(page.getByRole("heading",{name:/You have \d+ tasks? due today and \d+ overdue tasks?/})).toBeVisible();
  await nav.getByRole("link",{name:"Ask your workspace"}).click();
  await expect(main).toHaveAccessibleName("Ask your workspace");
  await nav.getByRole("button",{name:"More",exact:true}).click();
  const more=page.getByRole("dialog",{name:"More",exact:true});
  await more.getByRole("link",{name:"Weekly recap",exact:true}).click();
  await expect(more).toHaveCount(0);
  await expect(main).toHaveAccessibleName("Weekly recap");
  await nav.getByRole("button",{name:"More",exact:true}).click();
  await more.getByRole("link",{name:/^Reminders/}).click();
  await expect(main).toHaveAccessibleName("Reminders");
  await expect(title).toHaveClass("sr-only");
  await expect(nav.getByRole("button",{name:"More",exact:true})).toHaveAttribute("aria-current","page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("daily planner updates when tasks are completed and tasks group by category",async({page,request,baseURL})=>{
  const {day}=await (await request.get("/api/workspace")).json();
  const task=await request.post("/api/task",{headers:{Origin:baseURL},
    data:{data:{title:"Submit thermodynamics assignment",category:"University",priority:"urgent",due_date:day}}});
  await expect(task).toBeOK();
  await page.goto("/?view=tasks");
  await expect(page.getByRole("region",{name:"University",exact:true}).getByRole("link",{name:"Submit thermodynamics assignment"})).toBeVisible();
  await page.getByRole("link",{name:"Daily planner"}).click();
  const today=page.getByRole("region",{name:"Due today",exact:true});
  await today.getByRole("link",{name:"Submit thermodynamics assignment"}).click();
  await expect(page.getByRole("dialog",{name:"Action details"})).toBeVisible();
  await page.getByRole("button",{name:"Close",exact:true}).click();
  await today.getByRole("button",{name:"Mark Submit thermodynamics assignment done"}).click();
  await expect(today.getByRole("link",{name:"Submit thermodynamics assignment"})).toHaveCount(0);
});

test("the mobile calendar switches views and keeps the date when actions are edited",async({page,request,baseURL})=>{
  await page.setViewportSize({width:320,height:740});
  await page.emulateMedia({reducedMotion:"reduce"});
  const date="2040-02-29";
  const task=await request.post("/api/task",{headers:{Origin:baseURL},data:{
    data:{title:"Review the leap day schedule",due_date:date,owner:"Ari"},
  }});
  await expect(task).toBeOK();
  await page.goto("/?view=planner&month=2040-01");
  await page.getByRole("link",{name:"Next month",exact:true}).click();
  const month=page.getByRole("table",{name:"February 2040"});
  await month.getByRole("link",{name:"Review the leap day schedule",exact:true}).click();
  const details=page.getByRole("dialog",{name:"Action details"});
  await expect(details.getByLabel("Assignee")).toHaveValue("Ari");
  await details.getByRole("button",{name:"Close",exact:true}).click();
  await expect(month).toBeVisible();

  const previous=month.getByRole("link",{name:/28 February 2040/});
  const leapDay=month.getByRole("link",{name:/29 February 2040.*1 open, 0 completed/});
  await previous.focus();
  await previous.press("ArrowRight");
  await expect(leapDay).toBeFocused();
  await leapDay.click();
  await expect(page).toHaveURL(/date=2040-02-29/);
  await expect(page.getByRole("heading",{name:/29 February 2040/})).toBeVisible();
  const agenda=page.getByRole("region",{name:"Due on this day",exact:true});
  await agenda.getByRole("link",{name:"Review the leap day schedule"}).click();
  await expect(details.getByLabel("Assignee")).toHaveValue("Ari");
  await details.getByRole("button",{name:"Close",exact:true}).click();
  await expect(page).toHaveURL(/date=2040-02-29/);

  await page.getByRole("button",{name:"Add action",exact:true}).click();
  const create=page.getByRole("dialog",{name:"Add an action item"});
  await expect(create.getByLabel("Due date")).toHaveValue(date);
  await create.getByLabel("Action",{exact:true}).fill("Publish the leap day schedule");
  await create.getByRole("button",{name:"Save action",exact:true}).click();
  await expect(agenda.getByRole("link",{name:"Publish the leap day schedule"})).toBeVisible();
  await agenda.getByRole("button",{name:"Mark Review the leap day schedule done"}).click();
  await expect(page.getByRole("region",{name:"Completed",exact:true}).getByRole("link",{name:"Review the leap day schedule"})).toBeVisible();

  await page.getByRole("link",{name:"Next day",exact:true}).click();
  await expect(page.getByText("Nothing due on this day",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Previous day",exact:true}).click();
  const calendarViews=page.getByRole("navigation",{name:"Calendar views"});
  await calendarViews.getByRole("link",{name:"Week",exact:true}).click();
  await expect(page.getByRole("group",{name:"Weekly deadlines"}).getByRole("link",{name:"Publish the leap day schedule"})).toBeVisible();
  await expect(page.getByRole("group",{name:"Days this week"}).getByRole("link",{name:/29 February 2040/})).toBeVisible();
  await calendarViews.getByRole("link",{name:"Month",exact:true}).click();
  await expect(month.getByRole("link",{name:/29 February 2040.*1 open, 1 completed/})).toBeVisible();
  expect(await page.getByRole("main").evaluate(node=>node.scrollWidth<=node.clientWidth)).toBe(true);
});

test("notes chat cites a saved document and keeps the chat after reloading",async({page,request,baseURL})=>{
  const saved=await request.post("/api/note",{headers:{Origin:baseURL},
    data:{data:{title:"Orchid handover",kind:"document",content:"Sarah will send the orchid invoice on Friday."}}});
  await expect(saved).toBeOK();
  await page.goto("/?view=ask");
  await page.getByLabel("Your question").fill("What did Sarah say she would send me?");
  const threadReads=[];
  page.on("request",request => {
    if (request.method() === "GET" && new URL(request.url()).pathname === "/api/notes-chat") threadReads.push(request.url());
  });
  await page.getByRole("button",{name:"Send",exact:true}).click();
  const source=page.getByRole("list",{name:"Sources"}).getByRole("link",{name:"Orchid handover"});
  await expect(source).toBeVisible();
  expect(threadReads).toHaveLength(0);
  await page.reload();
  await expect(source).toBeVisible();
  expect(threadReads).toHaveLength(1);
  await source.click();
  await expect(page.getByRole("heading",{name:"Orchid handover"})).toBeVisible();

  await expect(await request.post("/api/task",{headers:{Origin:baseURL},data:{data:{
    title:"Check the Indigo prototype",owner:"Indigo Finch",
  }}})).toBeOK();
  await page.goto("/?view=ask");
  await page.getByLabel("Your question").fill("Show action items assigned to Indigo Finch");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await page.getByRole("list",{name:"Sources"}).getByRole("link",{name:"Check the Indigo prototype"}).click();
  await expect(page.getByRole("dialog",{name:"Action details"}).getByLabel("Assignee")).toHaveValue("Indigo Finch");

  await page.goto("/?view=ask");
  await page.getByLabel("Your question").fill("What is the weather tomorrow in Paris?");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await expect(page.getByText("I can help with notes, action items, projects, planning, and progress in this workspace.")).toBeVisible();
  await expect(page.getByRole("list",{name:"Sources"})).toHaveCount(0);
});

test("weekly recap and smart reminders reflect completion and dismissal",async({page,request,baseURL})=>{
  const {day}=await (await request.get("/api/workspace")).json();
  const submit=async (title,status)=>await expect(await request.post("/api/task",{headers:{Origin:baseURL},
    data:{data:{title,status,due_date:day}}})).toBeOK();
  await submit("Send the annual filing","todo");
  await submit("Collect the signed papers","todo");
  await submit("Complete the inventory","completed");
  await page.goto("/?view=reports");
  await expect(page.getByRole("region",{name:"Completed this week"}).getByRole("link",{name:"Complete the inventory"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Upcoming deadlines"}).getByRole("link",{name:"Send the annual filing"})).toBeVisible();

  await page.getByRole("link",{name:/^Reminders/}).click();
  await page.getByRole("button",{name:"Dismiss reminder for Send the annual filing"}).click();
  await expect(page.getByRole("link",{name:"Send the annual filing"})).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading",{name:"Reminders",exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Send the annual filing"})).toHaveCount(0);
  await page.getByRole("link",{name:"Collect the signed papers"}).click();
  const task=page.getByRole("dialog",{name:"Action details"});
  await task.getByLabel("Status",{exact:true}).selectOption("completed");
  await task.getByRole("button",{name:"Save action"}).click();
  await expect(page.getByRole("link",{name:"Collect the signed papers"})).toHaveCount(0);
  await page.getByRole("link",{name:"Weekly recap"}).click();
  await expect(page.getByRole("region",{name:"Completed this week"}).getByRole("link",{name:"Collect the signed papers"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Upcoming deadlines"}).getByRole("link",{name:"Send the annual filing"})).toBeVisible();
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
  expect(data.attribution).toEqual({author:"You",owner:"You"});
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
  await expect(page.getByRole("region",{name:"handover",exact:true}).getByText("Ari will confirm the new handover schedule.",{exact:true})).toBeVisible();
  const download=page.waitForEvent("download");
  await page.getByRole("link",{name:"Download handover.docx"}).click();
  expect((await download).suggestedFilename()).toBe("handover.docx");
});

test("recorded audio can be transcribed, edited, and saved",async({page})=>{
  await page.addInitScript(()=>{
    const BrowserRecorder=window.MediaRecorder;
    window.MediaRecorder=class extends BrowserRecorder {
      constructor(...args){
        super(...args);
        this.addEventListener("dataavailable",event=>{
          if(event.data.size)window.recordedAudioChunk=true;
        });
      }
    };
    navigator.mediaDevices.getUserMedia=async ()=>{
      const context=new AudioContext();
      const output=context.createMediaStreamDestination();
      const oscillator=context.createOscillator();
      window.audioFixture={context,output,oscillator};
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
  await expect.poll(()=>page.evaluate(()=>Boolean(window.recordedAudioChunk)),{timeout:15000}).toBe(true);
  await page.getByRole("button",{name:"Stop",exact:true}).click();
  await page.getByRole("button",{name:"Transcribe audio",exact:true}).click();
  const transcript=page.getByLabel("Transcript",{exact:true});
  await expect(transcript).toHaveValue("Maya will send the handover checklist.");
  await transcript.fill("Maya will send the revised handover checklist.");
  await page.getByRole("button",{name:"Save note",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Voice note",exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"Voice note",exact:true}).getByText("Maya will send the revised handover checklist.",{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:/Download Voice note\./})).toBeVisible();
});
