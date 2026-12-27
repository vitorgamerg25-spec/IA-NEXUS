export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "OPENAI_API_KEY não configurada nas Environment Variables da Vercel. Adicione sua chave da OpenAI em Settings → Environment Variables e faça Redeploy."
    });
  }

  try {
    const { prompt, size = "1024x1024", quality = "medium" } = req.body || {};
    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({ error: "Prompt vazio." });
    }

    const allowedSizes = ["1024x1024", "1536x1024", "1024x1536", "auto"];
    const safeSize = allowedSizes.includes(size) ? size : "1024x1024";
    const allowedQualities = ["low", "medium", "high", "auto"];
    const safeQuality = allowedQualities.includes(quality) ? quality : "medium";

    const upstream = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey.trim()}`
      },
      body: JSON.stringify({
        model: "gpt-image-1",
        prompt: String(prompt).trim(),
        size: safeSize,
        quality: safeQuality,
        n: 1
      })
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      return res.status(upstream.status).json({
        error: data.error?.message || "Erro na API de imagens da OpenAI."
      });
    }

    const b64 = data.data?.[0]?.b64_json;
    const url = data.data?.[0]?.url;
    if (b64) {
      return res.status(200).json({ imageUrl: `data:image/png;base64,${b64}` });
    }
    if (url) {
      return res.status(200).json({ imageUrl: url });
    }
    return res.status(500).json({ error: "A OpenAI não retornou nenhuma imagem." });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Erro interno ao gerar imagem." });
  }
}
