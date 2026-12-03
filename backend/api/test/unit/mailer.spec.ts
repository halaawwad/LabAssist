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
  it.each(['student@stu.najah.edu','doctor@najah.edu'])('blocks every recipient when delivery allowlist is empty: %s',async email=>{process.env.SMTP_RECIPIENT_ALLOWLIST='';await expect(new Mailer().send(email,'http://localhost/activate')).rejects.toThrow('Recipient not enabled');expect(createTransport).not.toHaveBeenCalled();});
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
});

it("supports explicit SMTP credentials and defaults without leaking secrets", async () => {
  const keys = [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASSWORD",
    "SMTP_FROM",
    "SMTP_SECURE",
    "SMTP_RECIPIENT_ALLOWLIST",
    "NODE_ENV",
  ];
  const original = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const sendMail = jest.fn().mockResolvedValue({}),
    close = jest.fn();
  (createTransport as jest.Mock).mockReturnValue({ sendMail, close });
  try {
    for (const k of keys) delete process.env[k];
    await new Mailer().send("test@najah.edu", "http://localhost/action");
    expect(createTransport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        host: "localhost",
        port: 1026,
        auth: undefined,
        requireTLS: false,
      }),
    );
    process.env.SMTP_HOST = "smtp.example.test";
    process.env.SMTP_PORT = "465";
    process.env.SMTP_USER = "test";
    process.env.SMTP_PASSWORD = "fixture-only";
    process.env.SMTP_FROM = "test@najah.edu";
    process.env.SMTP_SECURE = "true";
    process.env.NODE_ENV = "production";
    await new Mailer().send("test@najah.edu", "http://localhost/action");
    expect(createTransport).toHaveBeenLastCalledWith(
      expect.objectContaining({
        secure: true,
        requireTLS: true,
        auth: { user: "test", pass: "fixture-only" },
      }),
    );
  } finally {
    for (const k of keys)
      if (original[k] === undefined) delete process.env[k];
      else process.env[k] = original[k];
  }
});
