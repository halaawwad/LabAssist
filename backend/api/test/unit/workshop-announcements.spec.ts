import { WorkshopAnnouncementsController } from "../../src/notifications/workshop-announcements";

describe("Workshop announcement endpoints", () => {
  it("delegates to the announcement service for the authenticated actor", async () => {
    const actor = { id: "9e772c9d-749c-46eb-a643-f8401d447b14" } as never;
    const send = jest.fn().mockResolvedValue({ id: "notice" }), groups = jest.fn().mockResolvedValue([]), requestId = jest.fn().mockReturnValue({ id: "request" });
    const controller = new WorkshopAnnouncementsController({ send, groups, requestId } as never);
    await expect(controller.groups({ actor })).resolves.toEqual([]);
    const dto = { title: "a" } as never;
    await expect(controller.send({ actor }, dto)).resolves.toEqual({ id: "notice" });
    expect(send).toHaveBeenCalledWith(actor, dto);
    expect(controller.requestId({ actor })).toEqual({ id: "request" });
  });
});
