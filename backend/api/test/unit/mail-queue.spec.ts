import { MailQueue } from "../../src/mail/services/mail-queue.service";

describe("authentication mail queue recovery", () => {
  const originalKey = process.env.MAIL_ENCRYPTION_KEY;
  const originalEnabled = process.env.MAIL_QUEUE_ENABLED;
  afterEach(() => {
    if (originalKey === undefined) delete process.env.MAIL_ENCRYPTION_KEY;
    else process.env.MAIL_ENCRYPTION_KEY = originalKey;
    if (originalEnabled === undefined) delete process.env.MAIL_QUEUE_ENABLED;
    else process.env.MAIL_QUEUE_ENABLED = originalEnabled;
    jest.useRealTimers();
  });
  function setup() {
    process.env.MAIL_ENCRYPTION_KEY = "ab".repeat(32);
    const tx = {};
    const repository = {
      enqueue: jest.fn().mockResolvedValue(undefined),
      transaction: jest.fn(async (work: (tx: unknown) => Promise<void>) => work(tx)),
      lockPendingBatch: jest.fn().mockResolvedValue([]),
      markSent: jest.fn().mockResolvedValue(undefined),
      scheduleRetry: jest.fn().mockResolvedValue(undefined),
    };
    const mailer = { send: jest.fn().mockResolvedValue(undefined) };
    const queue = new MailQueue(repository as never, mailer as never);
    return { repository, mailer, queue, tx };
  }
  it.each([undefined, "", "short", "zz".repeat(32)])(
    "rejects an invalid encryption key (%s)",
    (key) => {
      if (key === undefined) delete process.env.MAIL_ENCRYPTION_KEY;
      else process.env.MAIL_ENCRYPTION_KEY = key;
      expect(() => new MailQueue({} as never, {} as never)).toThrow("MAIL_ENCRYPTION_KEY");
    },
  );
  it("encrypts the reset link at rest and delivers it to the original recipient", async () => {
    const { queue, repository, mailer, tx } = setup();
    const url = "https://example.test/reset-password?token=private-test-token";
    await queue.enqueue(tx as never, "account-1", url);
    const payload = repository.enqueue.mock.calls[0][1];
    expect(payload).not.toContain("private-test-token");
    repository.lockPendingBatch.mockResolvedValue([
      { id: "mail-1", email: "student@example.test", payload },
    ]);
    await queue.flush();
    expect(mailer.send).toHaveBeenCalledWith("student@example.test", url);
    expect(repository.markSent).toHaveBeenCalledWith("mail-1", tx);
    expect(repository.scheduleRetry).not.toHaveBeenCalled();
  });
  it("does not deliver a tampered payload and schedules retry", async () => {
    const { queue, repository, mailer, tx } = setup();
    repository.lockPendingBatch.mockResolvedValue([
      { id: "broken", email: "student@example.test", payload: "invalid" },
    ]);
    await queue.flush();
    expect(mailer.send).not.toHaveBeenCalled();
    expect(repository.markSent).not.toHaveBeenCalled();
    expect(repository.scheduleRetry).toHaveBeenCalledWith("broken", tx);
  });
  it("retries failed delivery without marking the message sent", async () => {
    const { queue, repository, mailer, tx } = setup();
    await queue.enqueue(tx as never, "account-1", "https://example.test/activate");
    repository.lockPendingBatch.mockResolvedValue([
      { id: "mail-1", email: "student@example.test", payload: repository.enqueue.mock.calls[0][1] },
    ]);
    mailer.send.mockRejectedValueOnce(new Error("SMTP offline"));
    await queue.flush();
    expect(repository.markSent).not.toHaveBeenCalled();
    expect(repository.scheduleRetry).toHaveBeenCalledWith("mail-1", tx);
    await queue.flush();
    expect(repository.markSent).toHaveBeenCalledWith("mail-1", tx);
  });
  it("recovers after a database failure and suppresses overlapping flushes", async () => {
    const { queue, repository } = setup();
    repository.transaction.mockRejectedValueOnce(new Error("database offline"));
    await expect(queue.flush()).resolves.toBeUndefined();
    let release!: () => void;
    repository.lockPendingBatch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve([]);
        }),
    );
    const pending = queue.flush();
    await queue.flush();
    expect(repository.transaction).toHaveBeenCalledTimes(2);
    release();
    await pending;
    await queue.flush();
    expect(repository.transaction).toHaveBeenCalledTimes(3);
  });
  it("starts and stops background retries cleanly", async () => {
    process.env.MAIL_QUEUE_ENABLED = "true";
    jest.useFakeTimers();
    const { queue } = setup();
    const flush = jest.spyOn(queue, "flush").mockResolvedValue(undefined);
    queue.onModuleDestroy();
    queue.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(5000);
    expect(flush).toHaveBeenCalledTimes(1);
    queue.onModuleDestroy();
    await jest.advanceTimersByTimeAsync(10000);
    expect(flush).toHaveBeenCalledTimes(1);
  });
  it("does not start background transactions when the queue is explicitly disabled", async () => {
    process.env.MAIL_QUEUE_ENABLED = "false";
    jest.useFakeTimers();
    const { queue, repository } = setup();
    const flush = jest.spyOn(queue, "flush");
    queue.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(15000);
    expect(flush).not.toHaveBeenCalled();
    expect(repository.transaction).not.toHaveBeenCalled();
    queue.onModuleDestroy();
  });});
