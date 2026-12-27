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

  try {
    const { system, parts } = req.body || {};
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: system || "Você é o NEXUS AI, assistente em português brasileiro." }] },
        contents: [{ role: "user", parts: parts || [{ text: "Olá" }] }]
      })
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: data.error?.message || "Erro na API do Gemini." });
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "Sem resposta.";
    return res.status(200).json({ text });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Erro interno no servidor." });
  }
}
