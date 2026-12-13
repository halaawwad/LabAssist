import { GoogleGenAI } from "@google/genai";
export function wiringProvider() {
  const provider = process.env.CIRCUIT_AI_PROVIDER?.trim().toLowerCase(),
    model = process.env.CIRCUIT_AI_MODEL?.trim();
  if (!model || model.length > 150 || !["groq", "gemini"].includes(provider ?? "")) return null;
  const key = (provider === "groq" ? process.env.GROQ_API_KEY : process.env.GEMINI_API_KEY)?.trim();
  return key ? { provider: provider as "groq" | "gemini", model, key } : null;
}
export async function selectWiringEvidence(
  config: NonNullable<ReturnType<typeof wiringProvider>>,
  system: string,
  context: string,
): Promise<unknown> {
  if (config.provider === "gemini") {
    const answer = await new GoogleGenAI({ apiKey: config.key }).models.generateContent({
      model: config.model,
      contents: context,
      config: {
        systemInstruction: system,
        temperature: 0,
        maxOutputTokens: 700,
        responseMimeType: "application/json",
        abortSignal: AbortSignal.timeout(12000),
      },
    });
    return JSON.parse(answer.text ?? "null");
  }
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + config.key, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({
      model: config.model,
      temperature: 0,
      max_tokens: 700,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: context },
      ],
    }),
  });
  if (!response.ok) throw Error("Wiring provider unavailable");
  const payload = (await response.json()) as { choices?: { message?: { content?: string } }[] };
  return JSON.parse(payload.choices?.[0]?.message?.content ?? "null");
}
