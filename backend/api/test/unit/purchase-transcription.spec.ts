import { PurchaseAIProvider } from "../../src/project-finance/purchase-ai.provider";
describe("Arabic purchase transcription", () => {
  const oldKey = process.env.GROQ_API_KEY;
  afterEach(() => {
    jest.restoreAllMocks();
    if (oldKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = oldKey;
  });
  it("requests Arabic explicitly and retains English component names inside Arabic speech", async () => {
    process.env.GROQ_API_KEY = "test-only";
    const mock = jest
      .spyOn(global, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ text: "اشتريت Arduino Uno ب15 شيكل" }), { status: 200 }),
      );
    expect(await new PurchaseAIProvider().transcribe("YXVkaW8=", "webm")).toContain("Arduino");
    const form = mock.mock.calls[0][1]!.body as FormData;
    expect(form.get("language")).toBe("ar");
    expect(form.get("temperature")).toBe("0");
  });
  it("rejects unrelated Spanish output instead of presenting it as Arabic purchase speech", async () => {
    process.env.GROQ_API_KEY = "test-only";
    jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ text: "A ver, me pongo en tema y te receta." }), {
        status: 200,
      }),
    );
    await expect(new PurchaseAIProvider().transcribe("YXVkaW8=", "webm")).rejects.toThrow("Arabic");
  });
  it("supports English explicitly without requiring Arabic letters", async () => {
    process.env.GROQ_API_KEY = "test-only";
    const mock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ text: "I bought two resistors for fifteen shekels." }), {
        status: 200,
      }),
    );
    expect(await new PurchaseAIProvider().transcribe("YXVkaW8=", "webm", "en")).toContain(
      "two resistors",
    );
    expect((mock.mock.calls[0][1]!.body as FormData).get("language")).toBe("en");
  });
  it("uses the full transcription model with component vocabulary hints and rejects low-confidence speech", async () => {
    process.env.GROQ_API_KEY = "test-only";
    const mock = jest.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          text: "نص غير واضح",
          segments: [{ avg_logprob: -1.4, no_speech_prob: 0.9 }],
        }),
        { status: 200 },
      ),
    );
    await expect(new PurchaseAIProvider().transcribe("YXVkaW8=", "wav", "ar")).rejects.toThrow(
      "unclear",
    );
    const form = mock.mock.calls[0][1]!.body as FormData;
    expect(form.get("model")).toBe("whisper-large-v3");
    expect(form.get("prompt")).toContain("Raspberry Pi");
    expect(form.get("response_format")).toBe("verbose_json");
  });
  it.each([
    [429, 429],
    [400, 502],
    [503, 503],
  ])("separates upstream status %s from quota errors", async (status, expected) => {
    process.env.GROQ_API_KEY = "test-only";
    jest.spyOn(global, "fetch").mockResolvedValue(new Response("{}", { status }));
    let error: any;
    try {
      await new PurchaseAIProvider().transcribe("YXVkaW8=", "wav", "en");
    } catch (e) {
      error = e;
    }
    expect(error.getStatus()).toBe(expected);
  });
});
