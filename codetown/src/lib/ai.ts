import ZAI from "z-ai-web-dev-sdk";

// Backend-only wrapper around the z-ai SDK (GLM model).

let zaiPromise: Promise<any> | null = null;

async function getZAI() {
  if (!zaiPromise) zaiPromise = ZAI.create() as Promise<any>;
  return zaiPromise;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Core completion call. */
export async function complete(
  system: string,
  user: string,
  history: ChatMessage[] = [],
  opts: { retries?: number } = {}
): Promise<string> {
  const retries = opts.retries ?? 2;
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const zai = await getZAI();
      const messages: ChatMessage[] = [
        { role: "assistant", content: system },
        ...history.slice(-8),
        { role: "user", content: user },
      ];
      const completion = await zai.chat.completions.create({
        messages,
        thinking: { type: "disabled" },
      });
      const content = completion?.choices?.[0]?.message?.content;
      if (!content || !content.trim()) throw new Error("Empty response from AI");
      return content as string;
    } catch (e) {
      lastError = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
    }
  }
  throw lastError ?? new Error("AI call failed");
}

function extractJSON(text: string): string | null {
  let t = text.trim();
  // strip ``` fences if present
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return t.slice(start, end + 1);
}

/** Completion that must return JSON; retries once with a reminder. */
export async function completeJSON<T>(
  system: string,
  user: string,
  opts: { retries?: number } = {}
): Promise<T> {
  const jsonSystem = `${system}\nRespond with ONLY valid JSON. No markdown fences, no commentary.`;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await complete(
      attempt === 0 ? jsonSystem : `${jsonSystem}\nIMPORTANT: your previous answer was not parseable JSON. Output raw JSON only.`,
      user,
      [],
      { retries: opts.retries ?? 1 }
    );
    const raw = extractJSON(text);
    if (raw) {
      try {
        return JSON.parse(raw) as T;
      } catch (e) {
        lastError = e;
      }
    } else {
      lastError = new Error("No JSON found in response");
    }
  }
  throw lastError ?? new Error("Failed to get JSON from AI");
}
