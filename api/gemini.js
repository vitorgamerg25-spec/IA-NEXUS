export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "GEMINI_API_KEY não configurada nas Environment Variables da Vercel."
    });
  }

  const { system, parts } = req.body || {};
  const payload = JSON.stringify({
    system_instruction: { parts: [{ text: system || "Você é o NEXUS AI, assistente em português brasileiro." }] },
    contents: [{ role: "user", parts: parts || [{ text: "Olá" }] }]
  });

  const models = [
    "gemini-3.5-flash-lite",
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite"
  ];

  let lastStatus = 500;
  let lastError = "Erro na API do Gemini.";

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
      const upstream = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload
      });

      const data = await upstream.json();
      if (upstream.ok) {
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "Sem resposta.";
        return res.status(200).json({ text, model });
      }

      lastStatus = upstream.status;
      lastError = data.error?.message || `Erro HTTP ${upstream.status} no modelo ${model}.`;

      const retryable =
        upstream.status === 503 ||
        upstream.status === 429 ||
        upstream.status === 404 ||
        /high demand|overloaded|unavailable|no longer available|not found|deprecated|quota/i.test(lastError);

      if (!retryable) {
        return res.status(upstream.status).json({ error: lastError });
      }
    } catch (err) {
      lastError = err.message || "Erro interno no servidor.";
    }
  }

  if (lastStatus === 503 || /high demand|overloaded|unavailable/i.test(lastError)) {
    return res.status(503).json({
      error: "Os servidores do Google Gemini estão temporariamente sobrecarregados agora. Tente novamente em alguns segundos!"
    });
  }

  return res.status(lastStatus).json({ error: lastError });
}
