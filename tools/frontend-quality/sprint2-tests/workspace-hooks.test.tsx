import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "../../../shared/auth/session-client";
import { useLiveProject } from "../../../shared/project-work/useLiveProject";
import { useProjectFinance } from "../../../shared/project-work/useProjectFinance";
import { useSupervisedProjects } from "../../../shared/project-work/useSupervisedProjects";
import { useDepartmentProjectGroups } from "../../../shared/project-work/useDepartmentProjectGroups";
afterEach(cleanup);
const project = { id: "project", updatedAt: "2026-11-29T00:00:00Z", name: "Project" };
const data = {
  projectId: "project",
  budget: { amount: "100", currency: "ILS", revision: 0 },
  readOnly: false,
  bom: [],
  expenses: [],
};
const fake = () => ({ authorizedRequest: vi.fn().mockResolvedValue(project) });
it.each([404, 503])(
  "workspace shows missing versus unavailable (%s) and recovers",
  async (status) => {
    const client = fake();
    client.authorizedRequest.mockRejectedValueOnce(new ApiError(status));
    const { result } = renderHook(() => useLiveProject(client as never, "student"));
    await waitFor(() => expect(result.current.error).toBe(status === 404 ? "missing" : "load"));
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.project).toEqual(project);
  },
);
it.each([409, 503])("workspace preserves project after failed mutation (%s)", async (status) => {
  const client = fake();
  const { result } = renderHook(() => useLiveProject(client as never, "student"));
  await waitFor(() => expect(result.current.project).toEqual(project));
  client.authorizedRequest.mockRejectedValueOnce(new ApiError(status));
  await act(async () => {
    expect(await result.current.save("/tasks", "POST", {})).toBe(false);
  });
  expect(result.current.error).toBe(status === 409 ? "conflict" : "save");
  expect(result.current.project).toEqual(project);
});
it("workspace prevents writes without a loaded identity and serializes saves", async () => {
  const client = fake();
  const absent = renderHook(() => useLiveProject(null, undefined));
  await act(async () => {
    expect(await absent.result.current.save("/tasks", "POST", {})).toBe(false);
  });
  expect(client.authorizedRequest).not.toHaveBeenCalled();
  absent.unmount();
  const { result } = renderHook(() => useLiveProject(client as never, "student"));
  await waitFor(() => expect(result.current.project).toEqual(project));
  let finish!: (v: any) => void;
  client.authorizedRequest.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  let pending!: Promise<boolean>;
  act(() => {
    pending = result.current.save("/tasks", "POST", {});
  });
  await act(async () => {
    expect(await result.current.save("/tasks", "POST", {})).toBe(false);
    finish({});
    await pending;
  });
  expect(result.current.saving).toBe(false);
});
it("workspace ignores stale account loads", async () => {
  const client = fake();
  let finish!: (v: any) => void;
  client.authorizedRequest.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const { result, rerender } = renderHook(({ id }) => useLiveProject(client as never, id), {
    initialProps: { id: "old" },
  });
  rerender({ id: "new" });
  await waitFor(() => expect(result.current.project).toEqual(project));
  await act(async () => finish({ ...project, id: "obsolete" }));
  expect(result.current.project).toEqual(project);
});
it.each([409, 503])(
  "finance preserves loaded state and surfaces write failure (%s)",
  async (status) => {
    const client = fake();
    client.authorizedRequest.mockResolvedValue(data);
    const { result } = renderHook(() => useProjectFinance(client as never, "student", "project"));
    await waitFor(() => expect(result.current.data).toEqual(data));
    client.authorizedRequest.mockRejectedValueOnce(new ApiError(status));
    await act(async () => {
      expect(await result.current.save("budget", "PUT", {})).toBe(false);
    });
    expect(result.current.data).toEqual(data);
    expect(result.current.error).toBe(status === 409 ? "conflict" : "save");
  },
);
it("finance restores after load failure and retains data on a later failed read", async () => {
  const client = fake();
  client.authorizedRequest.mockRejectedValueOnce(Error("offline")).mockResolvedValue(data);
  const { result } = renderHook(() => useProjectFinance(client as never, "student", "project"));
  await waitFor(() => expect(result.current.error).toBe("load"));
  await act(async () => {
    await result.current.reload();
  });
  client.authorizedRequest.mockRejectedValueOnce(Error("offline"));
  await act(async () => {
    await result.current.reload();
  });
  expect(result.current.data).toEqual(data);
});
it("finance guards absent, read-only and overlapping saves and checks stale assistant responses", async () => {
  const empty = renderHook(() => useProjectFinance(null, undefined, undefined));
  await act(async () => {
    expect(await empty.result.current.save("expenses", "POST", {})).toBe(false);
    expect(await empty.result.current.reload()).toBeNull();
    await expect(empty.result.current.assistantRequest("preview", {})).rejects.toThrow("No active");
  });
  empty.unmount();
  const client = fake();
  client.authorizedRequest.mockResolvedValue({ ...data, readOnly: true });
  const ro = renderHook(() => useProjectFinance(client as never, "student", "project"));
  await waitFor(() => expect(ro.result.current.data).toBeTruthy());
  await act(async () => {
    expect(await ro.result.current.save("expenses", "POST", {})).toBe(false);
    await expect(ro.result.current.assistantRequest("preview", {})).rejects.toThrow();
  });
  ro.unmount();
  client.authorizedRequest.mockResolvedValue(data);
  const { result, rerender } = renderHook(
    ({ id }) => useProjectFinance(client as never, "student", id),
    { initialProps: { id: "project" } },
  );
  await waitFor(() => expect(result.current.data).toEqual(data));
  let finish!: (v: any) => void;
  client.authorizedRequest.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  const pending = result.current.assistantRequest("preview", { text: "purchase" });
  const assertion = expect(pending).rejects.toThrow("Project changed");
  rerender({ id: "other" });
  await act(async () => finish({}));
  await assertion;
});
it("supervisor project loading recovers and excludes stale responses", async () => {
  const client = fake();
  const absent = renderHook(() => useSupervisedProjects(client as never));
  await act(async () => absent.result.current.reload());
  expect(client.authorizedRequest).not.toHaveBeenCalled();
  absent.unmount();
  client.authorizedRequest.mockRejectedValueOnce(Error("offline")).mockResolvedValue([project]);
  const { result } = renderHook(() => useSupervisedProjects(client as never, "supervisor"));
  await waitFor(() => expect(result.current.failed).toBe(true));
  await act(async () => result.current.reload());
  expect(result.current.projects).toEqual([project]);
});
it("head groups map identity/status and preserve write intent with explicit revision and confirmation", async () => {
  const rows = ["ACTIVE", "PENDING_ACTIVATION", "REFERENCE_ONLY", "DISABLED"].map((status, i) => ({
    id: "student" + i,
    role: "STUDENT",
    fullName: "Student",
    universityNumber: "12345678",
    status,
  }));
  rows.push({
    id: "supervisor",
    role: "SUPERVISOR",
    fullName: "Advisor",
    employeeNumber: "1234",
    status: "ACTIVE",
  } as any);
  rows.push({ id: "manager", role: "WORKSHOP_MANAGER" } as any);
  const client = {
    authorizedRequest: vi.fn(async (path: string) =>
      path === "/accounts" ? rows : { groups: [], openTerms: [{ id: "term", name: "Term" }] },
    ),
  };
  const { result } = renderHook(() => useDepartmentProjectGroups(client as never, true));
  await waitFor(() => expect(result.current.accounts).toHaveLength(6));
  expect(result.current.accounts.at(-1)?.role).toBe("Workshop Manager");
  expect(result.current.accounts[3].status).toBe("DISABLED");
  const group = {
    id: "project",
    termId: "term",
    title: "Group",
    projectNumber: "T1",
    studentIds: ["student0", "student1"],
    supervisorIds: ["supervisor"],
  };
  await act(async () => {
    expect(await result.current.save(group, true)).toBe(true);
  });
  expect(client.authorizedRequest).toHaveBeenCalledWith(
    "/department/project-groups",
    "POST",
    expect.objectContaining({ confirmedTransfer: true }),
  );
  await act(async () => {
    await result.current.save({ ...group, updatedAt: "revision" }, false);
  });
  expect(client.authorizedRequest).toHaveBeenCalledWith(
    "/department/project-groups/project",
    "PATCH",
    expect.objectContaining({ expectedUpdatedAt: "revision" }),
  );
});
it("serializes individual assignments and leaves invalid or missing choices unresolved", async () => {
  const client = fake();
  const { result } = renderHook(() => useDepartmentProjectGroups(client as never, false));
  const group = { id: "p", termId: "term", studentIds: ["s1", "s2", "s3"], supervisorIds: ["a", "b"], studentSupervisors: [
    { studentId: "s1", supervisorId: "a" },
    { studentId: "s2", supervisorId: "outside" },
  ] };
  await act(async () => { await result.current.save(group, false); });
  expect(client.authorizedRequest).toHaveBeenLastCalledWith("/department/project-groups", "POST", expect.objectContaining({
    studentSupervisors: [{ studentId: "s1", supervisorId: "a" }, { studentId: "s2", supervisorId: "" }, { studentId: "s3", supervisorId: "" }],
  }));
  await act(async () => { await result.current.save({ ...group, supervisorIds: ["b"] }, false); });
  expect(client.authorizedRequest).toHaveBeenLastCalledWith("/department/project-groups", "POST", expect.objectContaining({
    studentSupervisors: group.studentIds.map(studentId => ({ studentId, supervisorId: "b" })),
  }));
});
it.each([409, 503])(
  "head group saves surface controlled error and release busy flag (%s)",
  async (status) => {
    const client = fake();
    client.authorizedRequest.mockResolvedValue({ groups: [], openTerms: [] });
    const { result } = renderHook(() => useDepartmentProjectGroups(client as never, false));
    await act(async () => {
      expect(await result.current.save({ id: "p", studentIds: [], supervisorIds: [] }, false)).toBe(
        false,
      );
    });
    client.authorizedRequest.mockRejectedValueOnce(new ApiError(status));
    await act(async () => {
      await expect(
        result.current.save({ id: "p", termId: "term", studentIds: [], supervisorIds: [] }, false),
      ).rejects.toThrow(status === 409 ? "group changed" : "Could not save");
    });
    expect(result.current.saving).toBe(false);
  },
);
it("head group load failure supports reload and inactive hooks do not fetch", async () => {
  const client = fake();
  const idle = renderHook(() => useDepartmentProjectGroups(null, false));
  await act(async () => idle.result.current.reload());
  expect(client.authorizedRequest).not.toHaveBeenCalled();
  idle.unmount();
  client.authorizedRequest
    .mockRejectedValueOnce(Error("offline"))
    .mockImplementation(async (path: string) =>
      path === "/accounts" ? [] : { groups: [], openTerms: [] },
    );
  const { result } = renderHook(() => useDepartmentProjectGroups(client as never, true));
  await waitFor(() => expect(result.current.loadFailed).toBe(true));
  await act(async () => result.current.reload());
  expect(result.current.loadFailed).toBe(false);
});
it("finance serializes overlapping writes and accepts current assistant responses", async () => {
  const client = fake();
  client.authorizedRequest.mockResolvedValue(data);
  const { result } = renderHook(() => useProjectFinance(client as never, "student", "project"));
  await waitFor(() => expect(result.current.data).toEqual(data));
  let finish!: (v: any) => void;
  client.authorizedRequest.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      }),
  );
  let pending!: Promise<boolean>;
  act(() => {
    pending = result.current.save("budget", "PUT", {});
  });
  await act(async () => {
    expect(await result.current.save("budget", "PUT", {})).toBe(false);
    finish({});
    await pending;
  });
  client.authorizedRequest.mockResolvedValueOnce({ label: "Resistor" });
  await expect(result.current.assistantRequest("preview", {})).resolves.toEqual({
    label: "Resistor",
  });
});
it.each([true, false])("supervisor ignores obsolete response (failure=%s)", async (failure) => {
  const client = fake();
  let resolve!: (v: any) => void;
  let reject!: (e: Error) => void;
  client.authorizedRequest
    .mockImplementationOnce(
      () =>
        new Promise((yes, no) => {
          resolve = yes;
          reject = no;
        }),
    )
    .mockResolvedValue([project]);
  const { result, rerender } = renderHook(({ id }) => useSupervisedProjects(client as never, id), {
    initialProps: { id: "old" },
  });
  rerender({ id: "new" });
  await waitFor(() => expect(result.current.projects).toEqual([project]));
  await act(async () => {
    if (failure) reject(Error("old failure"));
    else resolve([{ id: "obsolete" }]);
  });
  expect(result.current.projects).toEqual([project]);
  expect(result.current.failed).toBe(false);
});

it("Excel import validates on the server before confirming and reloads persisted records", async () => {
  const review = { errors: [], rows: [], summary: {}, accounts: [], groups: [] };
  const client = {
    authorizedRequest: vi.fn(async (path: string, _method?: string, payload?: any) =>
      path === "/accounts"
        ? []
        : path.endsWith("/import")
          ? review
          : { groups: [], openTerms: [{ id: "term", name: "Term" }] },
    ),
  };
  const { result } = renderHook(() => useDepartmentProjectGroups(client as never, true));
  await waitFor(() => expect(result.current.openTerms).toHaveLength(1));
  await act(async () => {
    await result.current.importWorkbook({ headers: [], rows: [] }, {} as never, [], false);
  });
  expect(client.authorizedRequest).toHaveBeenCalledWith(
    "/department/project-groups/import",
    "POST",
    expect.objectContaining({ confirm: false, termId: "term" }),
  );
  expect(client.authorizedRequest).toHaveBeenCalledWith(
    "/department/project-groups/import",
    "POST",
    expect.objectContaining({ confirm: true }),
  );
  expect(result.current.saving).toBe(false);
});
it("Excel validation failure never sends the confirmation request", async () => {
  const client = {
    authorizedRequest: vi.fn(async (path: string) =>
      path === "/accounts"
        ? []
        : path.endsWith("/import")
          ? { errors: ["Invalid row"], rows: [] }
          : { groups: [], openTerms: [{ id: "term", name: "Term" }] },
    ),
  };
  const { result } = renderHook(() => useDepartmentProjectGroups(client as never, true));
  await waitFor(() => expect(result.current.openTerms).toHaveLength(1));
  await act(async () => {
    await result.current.importWorkbook({ headers: [], rows: [] }, {} as never, [], false);
  });
  expect(
    client.authorizedRequest.mock.calls.filter(([path]) => path.endsWith("/import")),
  ).toHaveLength(1);
});
