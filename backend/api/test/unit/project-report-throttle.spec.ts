import { ProjectReportThrottleGuard } from "../../src/common/guards/project-report-throttle.guard";
describe("Verified project report throttle identity", () => {
  const guard = () => {
    const value = Object.create(ProjectReportThrottleGuard.prototype) as any;
    value.auth = { authenticate: jest.fn() };
    return value;
  };
  const request = (token = "token", path = "/v1/projects/p/report-workspaces/FINAL") => ({
    ip: "127.0.0.1",
    headers: { authorization: "Bearer " + token },
    originalUrl: path,
  });
  it("separates verified accounts using the same campus IP", async () => {
    const g = guard();
    g.auth.authenticate
      .mockResolvedValueOnce({ account: { id: "a" } })
      .mockResolvedValueOnce({ account: { id: "b" } });
    expect(await g.getTracker(request())).toBe("report-account:a:workspace");
    expect(await g.getTracker(request())).toBe("report-account:b:workspace");
  });
  it.each(["/v1/auth/login", "/v1/auth/reset", "/v1/projects/p/tasks", "/v1/health"])(
    "preserves the existing IP quota for %s",
    async (path) => {
      const g = guard();
      expect(await g.getTracker(request("token", path))).toBe("127.0.0.1");
      expect(g.auth.authenticate).not.toHaveBeenCalled();
    },
  );
  it("does not create independent quotas for forged or revoked tokens", async () => {
    const g = guard();
    g.auth.authenticate.mockRejectedValue(Error("invalid"));
    expect(await g.getTracker(request("forged-one"))).toBe("127.0.0.1");
    expect(await g.getTracker(request("forged-two"))).toBe("127.0.0.1");
  });
  it("retains the IP quota for missing and malformed authorization", async () => {
    const g = guard();
    expect(await g.getTracker({ ip: "127.0.0.1", url: "/v1/projects/p/weekly-reports" })).toBe(
      "127.0.0.1",
    );
    expect(
      await g.getTracker({
        ip: "127.0.0.1",
        originalUrl: "/v1/projects/p/report-files",
        headers: { authorization: ["Bearer bad"] },
      }),
    ).toBe("127.0.0.1");
  });
  it("tracks weekly and attachment requests including query strings by verified account", async () => {
    const g = guard();
    g.auth.authenticate.mockResolvedValue({ account: { id: "a" } });
    for (const path of ["/v1/projects/p/weekly-reports?search=x", "/v1/projects/p/report-files/f"])
      expect(await g.getTracker(request("token", path))).toBe(
        path.includes("/report-files") ? "report-account:a:assets" : "report-account:a:workspace",
      );
  });
});

it.each([
  ["report-sources/FINAL", "sources"],
  ["report-imports/FINAL", "imports"],
  ["report-files/id", "assets"],
])("isolates %s from draft operations", async (path, bucket) => {
  const g = Object.create(ProjectReportThrottleGuard.prototype) as any;
  g.auth = { authenticate: jest.fn().mockResolvedValue({ account: { id: "a" } }) };
  expect(
    await g.getTracker({
      ip: "127.0.0.1",
      originalUrl: "/v1/projects/p/" + path,
      headers: { authorization: "Bearer token" },
    }),
  ).toBe("report-account:a:" + bucket);
});
