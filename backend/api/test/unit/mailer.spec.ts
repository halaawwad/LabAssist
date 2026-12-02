import { createTransport } from "nodemailer";
import { Mailer } from "../../src/mail/services/mailer.service";
jest.mock("nodemailer", () => ({ createTransport: jest.fn() }));
describe("mail recipient restriction", () => {
  const previous = process.env.SMTP_RECIPIENT_ALLOWLIST;
  afterEach(() => {
    if (previous === undefined) delete process.env.SMTP_RECIPIENT_ALLOWLIST;
    else process.env.SMTP_RECIPIENT_ALLOWLIST = previous;
    jest.resetAllMocks();
  });
  it("blocks a recipient outside the configured list before opening SMTP", async () => {
    process.env.SMTP_RECIPIENT_ALLOWLIST = "allowed@stu.najah.edu";
    await expect(
      new Mailer().send("other@stu.najah.edu", "http://localhost/activate"),
    ).rejects.toThrow("Recipient not enabled");
    expect(createTransport).not.toHaveBeenCalled();
  });
  it("sends to the original allowed recipient and closes the connection", async () => {
    process.env.SMTP_RECIPIENT_ALLOWLIST = " ALLOWED@stu.najah.edu ";
    const sendMail = jest.fn().mockResolvedValue({});
    const close = jest.fn();
    (createTransport as jest.Mock).mockReturnValue({ sendMail, close });
    await new Mailer().send("allowed@stu.najah.edu", "http://localhost/activate");
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: "allowed@stu.najah.edu" }));
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("closes SMTP after delivery failure so the queue can retry", async () => {
    delete process.env.SMTP_RECIPIENT_ALLOWLIST;
    const close = jest.fn();
    (createTransport as jest.Mock).mockReturnValue({
      sendMail: jest.fn().mockRejectedValue(new Error("offline")),
      close,
    });
    await expect(
      new Mailer().send("allowed@stu.najah.edu", "http://localhost/activate"),
    ).rejects.toThrow("offline");
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("uses configured secure authenticated SMTP settings and sender", async () => {
    const keys = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM"] as const;
    const previousValues = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
      Object.assign(process.env, {
        SMTP_HOST: "smtp.example.test", SMTP_PORT: "465", SMTP_SECURE: "true",
        SMTP_USER: "test-user", SMTP_PASSWORD: "test-password", SMTP_FROM: "sender@example.test",
      });
      delete process.env.SMTP_RECIPIENT_ALLOWLIST;
      const sendMail = jest.fn().mockResolvedValue({});
      const close = jest.fn();
      (createTransport as jest.Mock).mockReturnValue({ sendMail, close });
      await new Mailer().send("allowed@stu.najah.edu", "http://localhost/activate");
      expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
        host: "smtp.example.test", port: 465, secure: true,
        auth: { user: "test-user", pass: "test-password" },
      }));
      expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ from: "sender@example.test" }));
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      for (const key of keys) {
        if (previousValues[key] === undefined) delete process.env[key];
        else process.env[key] = previousValues[key];
      }
    }
  });
  it("uses local SMTP defaults when delivery settings are absent", async () => {
    const keys = ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_FROM"] as const;
    const previousValues = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
      for (const key of keys) delete process.env[key];
      delete process.env.SMTP_RECIPIENT_ALLOWLIST;
      const sendMail = jest.fn().mockResolvedValue({});
      (createTransport as jest.Mock).mockReturnValue({ sendMail, close: jest.fn() });
      await new Mailer().send("allowed@stu.najah.edu", "http://localhost/activate");
      expect(createTransport).toHaveBeenCalledWith(expect.objectContaining({
        host: "localhost", port: 1026, secure: false, auth: undefined,
      }));
      expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
        from: "LabAssist <no-reply@labassist.local>",
      }));
    } finally {
      for (const key of keys) {
        if (previousValues[key] === undefined) delete process.env[key];
        else process.env[key] = previousValues[key];
      }
    }
  });
});
