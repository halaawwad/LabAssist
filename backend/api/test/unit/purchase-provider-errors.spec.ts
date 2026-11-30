import { PurchaseAIProvider } from "../../src/project-finance/purchase-ai.provider";
import { verifiedPrice } from "../../src/project-finance/purchase-evidence";
describe("Purchase provider defensive responses", () => {
  const oldKey = process.env.GROQ_API_KEY,
    oldModel = process.env.GROQ_PURCHASE_MODEL;
  afterEach(() => {
    jest.restoreAllMocks();
    if (oldKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = oldKey;
    if (oldModel === undefined) delete process.env.GROQ_PURCHASE_MODEL;
    else process.env.GROQ_PURCHASE_MODEL = oldModel;
  });
  it("requires server configuration without sending an external request", async () => {
    delete process.env.GROQ_API_KEY;
    const send = jest.spyOn(global, "fetch");
    await expect(new PurchaseAIProvider().extract("purchase", "2026-11-29")).rejects.toThrow(
      "not configured",
    );
    expect(send).not.toHaveBeenCalled();
  });
  it("maps network failure and unreadable HTTP output to safe errors", async () => {
    process.env.GROQ_API_KEY = "test-only";
    const send = jest.spyOn(global, "fetch").mockRejectedValueOnce(Error("PRIVATE_SECRET"));
    await expect(new PurchaseAIProvider().extract("text", "2026-11-29")).rejects.toThrow(
      "connection failed",
    );
    send.mockResolvedValueOnce(new Response("not-json", { status: 200 }));
    await expect(new PurchaseAIProvider().extract("text", "2026-11-29")).rejects.toThrow(
      "unreadable",
    );
  });
  it.each([{}, { choices: [] }, { choices: [{ message: { content: "not-json" } }] }])(
    "rejects malformed extraction envelopes %#",
    async (body) => {
      process.env.GROQ_API_KEY = "test-only";
      jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify(body)));
      await expect(new PurchaseAIProvider().extract("text", "2026-11-29")).rejects.toThrow(
        "could not be understood",
      );
    },
  );
  it("extracts JSON with the configured model and a server-only authorization header", async () => {
    process.env.GROQ_API_KEY = "test-only";
    process.env.GROQ_PURCHASE_MODEL = "test-model";
    const payload = {
      items: [
        {
          name: "Resistor",
          quantity: 2,
          amount: "15",
          basis: "total",
          priceEvidence: "15 shekels",
        },
      ],
    };
    const send = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] }),
        ),
      );
    await expect(
      new PurchaseAIProvider().extract("two resistors 15 shekels", "2026-11-29"),
    ).resolves.toEqual(payload);
    const request = JSON.parse(send.mock.calls[0][1]!.body as string);
    expect(request.model).toBe("test-model");
    expect(request.messages[1].content).toBe("two resistors 15 shekels");
  });
  it.each([{}, { text: null }, { text: " " }, { text: "x".repeat(2001) }])(
    "rejects absent or excessive transcripts %#",
    async (body) => {
      process.env.GROQ_API_KEY = "test-only";
      jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify(body)));
      await expect(new PurchaseAIProvider().transcribe("YXVkaW8=", "wav", "en")).rejects.toThrow(
        "No clear purchase speech",
      );
    },
  );
  it("retains a transcript when at least one segment is clear and handles unknown segment confidence", async () => {
    process.env.GROQ_API_KEY = "test-only";
    jest
      .spyOn(global, "fetch")
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            text: "اشتريت Arduino",
            segments: [{ avg_logprob: -2 }, { no_speech_prob: 0.1 }, {}],
          }),
        ),
      );
    await expect(new PurchaseAIProvider().transcribe("YXVkaW8=", "wav")).resolves.toBe(
      "اشتريت Arduino",
    );
  });
  it.each([
    ["وخمسة شيكل", "5.00"],
    ["بخمسة وعشرين شيكل", "25.00"],
    ["بخمسةوعشرين شيكل", "25.00"],
    ["١٥ شيكل", "15.00"],
    ["15.50 ILS", "15.50"],
    ["0 shekels", "0.00"],
  ])("checks exact spoken or numeric evidence %s", (evidence, expected) =>
    expect(
      verifiedPrice({ amount: "999", basis: "total", priceEvidence: evidence }, evidence).amount,
    ).toBe(expected),
  );
  it.each(["unknown price", "", null, 123])(
    "does not invent a numeric price from unknown evidence %#",
    (evidence) => {
      const item = { amount: null, basis: "unknown", priceEvidence: evidence };
      expect(
        verifiedPrice(item, typeof evidence === "string" ? evidence : "purchase").amount,
      ).toBeNull();
    },
  );
  it("keeps unknown phrases for clarification and handles partial Arabic joins", () => {
    expect(
      verifiedPrice({ amount: null, priceEvidence: "كلمةوغيرمعروفة" }, "كلمةوغيرمعروفة").amount,
    ).toBeNull();
    expect(
      verifiedPrice({ amount: null, priceEvidence: "1000000000000 شيكل" }, "1000000000000 شيكل")
        .amount,
    ).toBeNull();
  });
});
