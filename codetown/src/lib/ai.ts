// Backend-only AI wrapper: uses Google Gemini (primary) with automatic
// fallback to Groq if Gemini fails or is unavailable.

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GROQ_MODEL = process.env.GROQ_MODEL || "llama-3.3-70b-versatile";

async function callGemini(
  apiKey: string,
  system: string,
  user: string,
  history: ChatMessage[],
  jsonMode: boolean
): Promise<string> {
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
    signal: AbortSignal.timeout(45000),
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

async function callGroq(
  apiKey: string,
  system: string,
  user: string,
  history: ChatMessage[],
  jsonMode: boolean
): Promise<string> {
  const messages = [
    { role: "system", content: system },
    ...history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: user },
  ];

  const body: Record<string, unknown> = {
    model: GROQ_MODEL,
    messages,
    temperature: jsonMode ? 0.2 : 0.5,
    ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
  };

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Groq API error (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  const content: string | undefined = data?.choices?.[0]?.message?.content;
  if (!content || !content.trim()) {
    throw new Error("Empty response from Groq");
  }
  return content;
}

/** Core completion call: tries Gemini first, then falls back to Groq if configured. */
export async function complete(
  system: string,
  user: string,
  history: ChatMessage[] = [],
  opts: { retries?: number; jsonMode?: boolean } = {}
): Promise<string> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();

  if (!geminiKey && !groqKey) {
    throw new Error("Neither GEMINI_API_KEY nor GROQ_API_KEY is configured");
  }

  const retries = opts.retries ?? 2;
  let lastError: unknown = null;

  if (geminiKey) {
    const geminiAttempts = groqKey ? 2 : retries + 1;
    for (let attempt = 0; attempt < geminiAttempts; attempt++) {
      try {
        return await callGemini(geminiKey, system, user, history, !!opts.jsonMode);
      } catch (e) {
        lastError = e;
        if (attempt + 1 < geminiAttempts) {
          const msg = e instanceof Error ? e.message : "";
          const delay = /429|503/.test(msg) ? 2000 * (attempt + 1) : 1000 * (attempt + 1);
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    }
    if (groqKey) {
      console.warn("Gemini failed, falling back to Groq:", lastError);
    }
  }

  if (groqKey) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await callGroq(groqKey, system, user, history, !!opts.jsonMode);
      } catch (e) {
        lastError = e;
        if (attempt < retries) {
          const msg = e instanceof Error ? e.message : "";
          const delay = /429|503/.test(msg) ? 2000 * (attempt + 1) : 1000 * (attempt + 1);
          await new Promise((r) => setTimeout(r, delay));
        }
      }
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
