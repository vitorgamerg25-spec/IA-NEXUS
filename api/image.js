async function generateWithGemini(apiKey, prompt) {
  const models = [
    "gemini-2.5-flash-image",
    "gemini-2.0-flash-preview-image-generation",
    "gemini-2.0-flash-exp-image-generation"
  ];

  let lastError = "Não foi possível gerar imagem com o Gemini.";

  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
    const upstream = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: String(prompt).trim() }] }],
        generationConfig: {
          responseModalities: ["TEXT", "IMAGE"]
        }
      })
    });

    const data = await upstream.json();
    if (!upstream.ok) {
      lastError = data.error?.message || `Erro HTTP ${upstream.status} no modelo ${model}.`;
      // Se o modelo não existir ou estiver indisponível, tenta o próximo
      if (upstream.status === 404 || /not found|no longer available|deprecated/i.test(lastError)) {
        continue;
      }
      throw new Error(lastError);
    }

    const parts = data.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find(p => p.inlineData?.data || p.inline_data?.data);
    if (imgPart) {
      const inline = imgPart.inlineData || imgPart.inline_data;
      const mime = inline.mimeType || inline.mime_type || "image/png";
      return {
        imageUrl: `data:${mime};base64,${inline.data}`,
        model
      };
    }

    const textPart = parts.find(p => p.text)?.text;
    lastError = textPart || `O modelo ${model} não retornou uma imagem.`;
  }

  throw new Error(lastError);
}

async function generateWithOpenAI(apiKey, prompt, size, quality) {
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
    throw new Error(data.error?.message || "Erro na API de imagens da OpenAI.");
  }

  const b64 = data.data?.[0]?.b64_json;
  const url = data.data?.[0]?.url;
  if (b64) return { imageUrl: `data:image/png;base64,${b64}`, model: "gpt-image-1" };
  if (url) return { imageUrl: url, model: "gpt-image-1" };
  throw new Error("A OpenAI não retornou nenhuma imagem.");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { prompt, provider = "gemini", size = "1024x1024", quality = "medium" } = req.body || {};
    if (!prompt || !String(prompt).trim()) {
      return res.status(400).json({ error: "Prompt vazio." });
    }

    if (provider === "openai") {
      const openaiKey = process.env.OPENAI_API_KEY;
      if (!openaiKey) {
        return res.status(500).json({
          error: "OPENAI_API_KEY não configurada nas Environment Variables da Vercel. Use o motor Gemini Imagem (já configurado!) ou adicione sua chave da OpenAI."
        });
      }
      const result = await generateWithOpenAI(openaiKey, prompt, size, quality);
      return res.status(200).json(result);
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      return res.status(500).json({
        error: "GEMINI_API_KEY não configurada nas Environment Variables da Vercel."
      });
    }

    const result = await generateWithGemini(geminiKey, prompt);
    return res.status(200).json(result);
  } catch (err) {
    return res.status(500).json({ error: err.message || "Erro interno ao gerar imagem." });
  }
}
