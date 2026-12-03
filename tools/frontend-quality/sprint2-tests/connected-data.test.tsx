import { act, renderHook, waitFor, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useWeeklyReports } from "../../../shared/reports/useWeeklyReports";
import { useSupervisedWeekly } from "../../../shared/reports/useSupervisedWeekly";
import { useStaffMessages } from "../../../shared/communication/useStaffMessages";
import { projectActivity, projectDeadlines } from "../../../shared/project-work/presentation";
afterEach(cleanup);
const content = {
  work: "Built sensor",
  progress: 20,
  progressNote: "Wiring",
  tasks: "Sensor",
  hasDelays: false,
  delayReason: "",
  delayAction: "",
  problems: "",
  plan: "Test",
};
const period = {
  id: "week",
  weekNumber: 1,
  weekStart: "2026-11-30",
  opensAt: "",
  dueAt: "",
  lateUntil: "",
};
const doc = {
  id: "doc",
  periodId: "week",
  state: "DRAFT",
  revision: 2,
  draft: content,
  submissions: [],
};
it("uses actual persisted activity and only unfinished real task deadlines", () => {
  expect(projectActivity(null, [])).toEqual([]);
  expect(projectDeadlines(null)).toEqual([]);
  const project = {
    students: [{ id: "a", name: "Noor" }],
    tasks: [
      { title: "Later", dueOn: "2026-12-04", assignedTo: "missing", status: "TODO" },
      { title: "First", dueOn: "2026-12-03", assignedTo: "a", status: "IN_PROGRESS" },
      { title: "Done", dueOn: "2026-12-02", status: "DONE" },
      { title: "No date", status: "TODO" },
    ],
    activity: [
      {
        id: "1",
        actorId: "a",
        actorName: "Noor",
        title: "Sensor",
        action: "CREATED",
        createdAt: "2026-12-02T10:00:00Z",
        status: "TODO",
      },
      {
        id: "2",
        actorId: "former",
        actorName: "Former",
        title: "Task",
        action: "UPDATED",
        createdAt: "2026-12-02T10:00:00Z",
      },
    ],
  } as any;
  expect(projectActivity(project, ["a"])[0]).toMatchObject({
    owner: 0,
    actorName: "Noor",
    text: "Created Sensor · TODO",
  });
  expect(projectActivity(project, ["a"], "ar")[1].text).toContain("حدّث");
  expect(projectDeadlines(project).map((d) => [d.name, d.owner])).toEqual([
    ["First", "Noor"],
    ["Later", "Former teammate"],
  ]);
});
it("retains one idempotency key for ambiguous message retries and hides another account history", async () => {
  let fail = true;
  const client = {
    account: { id: "head" },
    authorizedRequest: vi.fn(async (_path: string, method?: string) => {
      if (method === "POST" && fail) throw Error("offline");
      return [{ id: "m", senderId: "head", body: "Hello", at: "now", sequence: "1" }];
    }),
  };
  const { result, rerender } = renderHook(() => useStaffMessages(client as never, "advisor", true));
  await waitFor(() => expect(result.current.messages).toHaveLength(1));
  await act(async () => {
    expect(await result.current.send("Hello")).toBe(false);
  });
  fail = false;
  await act(async () => {
    expect(await result.current.send("Hello")).toBe(true);
  });
  const posts = client.authorizedRequest.mock.calls.filter((c) => c[1] === "POST") as any[];
  expect(posts[0][2].requestKey).toBe(posts[1][2].requestKey);
  client.account = { id: "other" };
  rerender();
  await waitFor(() => expect(client.authorizedRequest).toHaveBeenCalledTimes(5));
});
it("report saves preserve captured revision and ambiguous submit retries never save twice", async () => {
  let failed = false;
  const client = {
    account: { id: "a", role: "STUDENT" },
    authorizedRequest: vi.fn(async (path: string, method?: string) => {
      if (!method) return { periods: [period], documents: [doc] };
      if (method === "PATCH") return { ...doc, revision: 3 };
      if (path.endsWith("/submissions")) {
        if (!failed) {
          failed = true;
          throw Error("lost response");
        }
        return { id: "sub" };
      }
    }),
  };
  const { result } = renderHook(() => useWeeklyReports(client as never, "p", "a"));
  await waitFor(() => expect(result.current.documents).toHaveLength(1));
  await act(async () => {
    expect(await result.current.save(period.weekStart, content, { revision: 1 })).toBe(true);
  });
  expect(client.authorizedRequest.mock.calls.find((c) => c[1] === "PATCH")?.[2]).toMatchObject({
    expectedRevision: 1,
  });
  await act(async () => {
    expect(await result.current.submit(period.weekStart, content)).toBe(false);
  });
  await act(async () => {
    expect(await result.current.submit(period.weekStart, content)).toBe(true);
  });
  const posts = client.authorizedRequest.mock.calls.filter((c) =>
    c[0].endsWith("/submissions"),
  ) as any[];
  expect(posts[0][2]).toEqual(posts[1][2]);
  expect(client.authorizedRequest.mock.calls.filter((c) => c[1] === "PATCH")).toHaveLength(2);
});
it("report loading errors recover, uploads reuse identity, and account changes hide drafts", async () => {
  let fail = true;
  const client = {
    account: { id: "a", role: "STUDENT" },
    authorizedRequest: vi.fn(async (path: string, method?: string, body?: any) => {
      if (fail) throw Error("offline");
      if (method === "POST") return { id: body.id, name: body.name, mime: "text/plain" };
      return { periods: [period], documents: [doc] };
    }),
  };
  let account = "a";
  const { result, rerender } = renderHook(() => useWeeklyReports(client as never, "p", account));
  await waitFor(() => expect(result.current.error).toContain("Could not load"));
  fail = false;
  await act(async () => {
    await result.current.reload();
  });
  expect(result.current.documents).toHaveLength(1);
  await act(async () => {
    const a = await result.current.upload("x.txt", "data:text/plain;base64,eA==");
    const b = await result.current.upload("x.txt", "data:text/plain;base64,eA==");
    expect(a.id).toBe(b.id);
  });
  account = "b";
  client.account.id = "b";
  fail = true;
  rerender();
  expect(result.current.documents).toEqual([]);
});
it("supervisor listing does not mark reports viewed; explicit open and feedback use real submission IDs", async () => {
  const submission = {
    id: "sub",
    versionId: "v",
    state: "SUBMITTED",
    submittedAt: "now",
    isLate: false,
    firstViewedAt: null,
  };
  const client = {
    account: { id: "sup" },
    authorizedRequest: vi.fn(async (path: string, method?: string) => {
      if (path === "/projects/supervised") return [{ id: "p", status: "IN_PROGRESS", term: { id:"term",name:"Current" } }];
      if (path.endsWith("/weekly-reports"))
        return { periods: [period], documents: [{ ...doc, submissions: [submission] }] };
      if (method === "POST") return { id: "feedback" };
      return { ...submission, content, feedback: [] };
    }),
  };
  const { result } = renderHook(() => useSupervisedWeekly(client as never, "sup"));
  await waitFor(() => expect(result.current.entries).toHaveLength(1));
  expect(client.authorizedRequest.mock.calls).toHaveLength(2);
  await act(async () => {
    expect(await result.current.open("missing")).toBe(false);
    expect(await result.current.open("sub")).toBe(true);
  });
  expect(result.current.entries[0].opened?.content.work).toBe("Built sensor");
  await act(async () => {
    expect(await result.current.review("sub", "Fix the wiring", "NEEDS_CHANGES")).toBe(true);
  });
  expect(client.authorizedRequest).toHaveBeenCalledWith(
    "/projects/p/weekly-reports/doc/submissions/sub/feedback",
    "POST",
    expect.objectContaining({ body: "Fix the wiring", decision: "NEEDS_CHANGES" }),
  );
});
it("renders safely before project/session loading completes without requesting private records", async () => {
  const client = { authorizedRequest: vi.fn() };
  const { result } = renderHook(() => useWeeklyReports(client as never, undefined, undefined));
  expect(result.current.documents).toEqual([]);
  await act(async () => {
    expect(await result.current.save("2026-11-30", content)).toBe(false);
  });
  expect(client.authorizedRequest).not.toHaveBeenCalled();
});

it('archived supervisor reports remain readable but cannot post feedback',async()=>{
 const client={authorizedRequest:vi.fn(async(path:string)=>{
   if(path==='/projects/supervised')return [{id:'p',status:'COMPLETED',readOnly:true,term:{id:'old',name:'Old'}}];
   return {periods:[period],documents:[{...doc,submissions:[{id:'archive-sub',versionId:'v',state:'SUBMITTED',submittedAt:'now',isLate:false,firstViewedAt:null}]}]};
 })};
 const {result}=renderHook(()=>useSupervisedWeekly(client as never,'sup'));
 await waitFor(()=>expect(result.current.entries).toHaveLength(1));
 await act(async()=>expect(await result.current.review('archive-sub','Cannot save','REVIEWED')).toBe(false));
 expect(client.authorizedRequest).toHaveBeenCalledTimes(2);
 expect(result.current.error).toContain('read only');
});
