// Backend-only wrapper around the Google Gemini API (gemini-2.5-flash).

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

async function callGemini(
  system: string,
  user: string,
  history: ChatMessage[],
  jsonMode: boolean
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in .env.local");
  }

  const contents = [
    ...history.slice(-8).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: user }] },
  ];

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: {
      temperature: jsonMode ? 0.2 : 0.5,
      ...(jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const content: string | undefined = data?.candidates?.[0]?.content?.parts
    ?.map((p: { text?: string }) => p.text ?? "")
    .join("");

  if (!content || !content.trim()) {
    throw new Error("Empty response from Gemini");
  }
  return content;
}

/** Core completion call. */
export async function complete(
  system: string,
  user: string,
  history: ChatMessage[] = [],
  opts: { retries?: number; jsonMode?: boolean } = {}
): Promise<string> {
  const retries = opts.retries ?? 2;
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await callGemini(system, user, history, !!opts.jsonMode);
    } catch (e) {
      lastError = e;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
    }
  }
  throw lastError ?? new Error("AI call failed");
}

function extractJSON(text: string): string | null {
  let t = text.trim();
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
      attempt === 0
        ? jsonSystem
        : `${jsonSystem}\nIMPORTANT: your previous answer was not parseable JSON. Output raw JSON only.`,
      user,
      [],
      { retries: opts.retries ?? 1, jsonMode: true }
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
