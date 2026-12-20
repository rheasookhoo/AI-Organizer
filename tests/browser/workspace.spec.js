import { expect, test } from "@playwright/test";

test("capture, create linked task, complete it and find both sources after refresh",async({page})=>{
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading",{name:/Good (morning|afternoon|evening)/})).toBeVisible();
  await page.getByRole("button",{name:"Quick capture"}).click();
  await page.getByLabel("Title",{exact:true}).fill("Browser handover capture");
  await page.getByLabel("Content",{exact:true}).fill("Ari needs to check the second set of fictional brand files.");
  await page.getByRole("button",{name:"Save to inbox"}).click();
  await expect(page.getByRole("heading",{name:"Smart Inbox",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Process with AI"}).click();
  await expect(page.getByText("Add OPENROUTER_API_KEY to .env.local and restart the app to enable AI.")).toBeVisible();
  await page.getByRole("button",{name:"Add linked task"}).click();
  await page.getByRole("dialog").getByLabel("Title",{exact:true}).fill("Browser linked task");
  await page.getByRole("dialog").getByLabel("Owner",{exact:true}).fill("Ari");
  await page.getByRole("button",{name:"Save task"}).click();
  await expect(page.getByRole("link",{name:"Browser linked task",exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Browser linked task",exact:true}).click();
  const task=page.getByRole("dialog",{name:"Task details"});
  await expect(task.getByRole("link",{name:"Browser handover capture"})).toBeVisible();
  await task.getByRole("combobox",{name:"Status",exact:true}).selectOption("completed");
  await task.getByRole("button",{name:"Save task"}).click();
  await expect(task).not.toBeVisible();
  await page.reload();
  await page.getByLabel("Filter tasks",{exact:true}).selectOption("completed");
  await expect(page.getByRole("row").filter({hasText:"Browser linked task"})).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByLabel("Search workspace records").fill("Browser handover");
  await page.getByRole("button",{name:/Browser handover capture/}).click();
  await expect(page.getByRole("heading",{name:"Knowledge Base",exact:true})).toBeVisible();
  await expect(page.getByText("Ari needs to check the second set of fictional brand files.",{exact:true}).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("mobile navigation and dark mode, document preview and microphone failure",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:/Good (morning|afternoon|evening)/})).toBeVisible();
  await page.getByRole("button",{name:"Toggle theme"}).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.getByRole("button",{name:"Open navigation"}).click();
  await page.getByRole("link",{name:"Calendar",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Calendar",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Week",exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button",{name:"Quick capture"}).click();
  await page.getByRole("button",{name:"Document",exact:true}).click();
  await page.getByLabel("Choose a document").setInputFiles({name:"example.csv",mimeType:"text/csv",buffer:Buffer.from("Name,Task\nAri,Review copy")});
  await page.getByRole("button",{name:"Extract preview"}).click();
  await expect(page.getByLabel("Extraction preview")).toHaveValue(/Ari\tReview copy/);
  await page.getByRole("button",{name:"Save to inbox"}).click();
  await expect(page.getByRole("link",{name:"Download example.csv"})).toBeVisible();
  await page.evaluate(()=>Object.defineProperty(navigator.mediaDevices,"getUserMedia",{value:()=>Promise.reject(new DOMException("Denied","NotAllowedError"))}));
  await page.getByRole("button",{name:"Quick capture"}).click();
  await page.getByRole("button",{name:"Voice",exact:true}).click();
  await page.getByRole("button",{name:"Record",exact:true}).click();
  await expect(page.getByText("Microphone access was denied. Allow it in your browser or upload audio.")).toBeVisible();
});

test("route guards reject cross-origin mutations and non-local hosts",async({request})=>{
  const cross=await request.post("/api/task",{headers:{Origin:"https://example.com"},data:{data:{title:"Unexpected request"}}});
  expect(cross.status()).toBe(403);
  const untrusted=await request.get("/api/workspace",{headers:{Host:"example.com"}});
  expect(untrusted.status()).toBe(403);
  const local=await request.get("/api/workspace");
  expect(local.ok()).toBeTruthy();
  const data=await local.json();
  expect(data.database).toBe("embedded");
  expect(data.ai).toBe(false);
});

test("edit a fictional AI suggestion and approve it individually",async({page})=>{
  await page.goto("/?view=inbox&id=20000000-0000-4000-8000-000000000002");
  await expect(page.getByRole("heading",{name:"AI review"})).toBeVisible();
  const row=page.getByRole("article").filter({hasText:"When should Ari finish checking permissions?"});
  await expect(row.getByText("When should Ari finish checking permissions?",{exact:false})).toBeVisible();
  await row.getByRole("button",{name:"Edit suggestion",exact:true}).click();
  await row.getByLabel("Title",{exact:true}).fill("Review sharing permissions with Ari");
  await row.getByLabel("Due date",{exact:true}).fill("2027-01-25");
  await row.getByRole("button",{name:"Approve",exact:true}).click();
  await expect(page.getByRole("link",{name:"Review sharing permissions with Ari",exact:true})).toBeVisible();
  await expect(page.getByText("1 pending",{exact:true})).toBeVisible();
  await page.getByRole("link",{name:"Review sharing permissions with Ari",exact:true}).click();
  const task=page.getByRole("dialog",{name:"Task details"});
  await expect(task.getByLabel("Due date",{exact:true})).toHaveValue("2027-01-25");
  await expect(task.getByText("Ari will verify the sharing permissions on the client brand files.",{exact:true})).toBeVisible();
});

test("focus timer pause survives refresh and the session is saved",async({page})=>{
  await page.goto("/?view=focus");
  await expect(page.getByRole("heading",{name:"Focus Centre",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Stopwatch",exact:true}).click();
  await page.getByRole("button",{name:"Start",exact:true}).click();
  await expect(page.locator(".timer-ring strong")).not.toHaveText("00:00");
  await page.getByRole("button",{name:"Pause",exact:true}).click();
  const paused=await page.locator(".timer-ring strong").textContent();
  await page.reload();
  await expect(page.getByRole("button",{name:"Resume",exact:true})).toBeVisible();
  await expect(page.locator(".timer-ring strong")).toHaveText(paused);
  await page.getByRole("button",{name:"Finish & save",exact:true}).click();
  await expect(page.getByText("Focus session recorded",{exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"Session history"}).getByText("Stopwatch",{exact:true})).toBeVisible();
});
