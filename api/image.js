async function enhancePromptWithGemini(apiKey, prompt) {
  if (!apiKey) return String(prompt).trim();
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [{
            text: `Translate this image request into an ultra-detailed, high-quality English prompt for the FLUX image generator (include lighting, composition, texture, camera quality). Return ONLY the English prompt, no quotes, max 50 words: ${prompt}`
          }]
        }]
      })
    });
    if (!res.ok) return String(prompt).trim();
    const data = await res.json();
    const txt = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return txt || String(prompt).trim();
  } catch {
    return String(prompt).trim();
  }
}

async function generateWithFlux(geminiKey, prompt, width = 1024, height = 1024, model = "flux") {
  const safeModel = ["flux", "flux-realism", "flux-anime", "turbo"].includes(model) ? model : "flux";
  const safeW = Math.min(1280, Math.max(512, parseInt(width, 10) || 1024));
  const safeH = Math.min(1280, Math.max(512, parseInt(height, 10) || 1024));
  const engPrompt = await enhancePromptWithGemini(geminiKey, prompt);
  const seed = Math.floor(Math.random() * 9999999);
  const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(engPrompt)}?width=${safeW}&height=${safeH}&model=${encodeURIComponent(safeModel)}&seed=${seed}&nologo=true`;

  const upstream = await fetch(imageUrl);
  if (!upstream.ok) {
    throw new Error(`Erro ao gerar imagem com ${safeModel} (HTTP ${upstream.status}). Tente novamente em alguns segundos.`);
  }
  const mime = upstream.headers.get("content-type") || "image/jpeg";
  if (!mime.startsWith("image/")) {
    throw new Error("O gerador gratuito está temporariamente congestionado. Tente novamente em instantes.");
  }
  const buf = Buffer.from(await upstream.arrayBuffer());
  return {
    imageUrl: `data:${mime};base64,${buf.toString("base64")}`,
    enhancedPrompt: engPrompt,
    model: safeModel
  };
}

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
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
      })
    });
    const data = await upstream.json();
    if (!upstream.ok) {
      lastError = data.error?.message || `Erro HTTP ${upstream.status} no modelo ${model}.`;
      if (upstream.status === 429 || /limit:\s*0|quota exceeded/i.test(lastError)) {
        throw new Error("A chave grátis do Google Gemini tem limite 0 para imagens (exige faturamento ativo no Google AI Studio). Use o motor ⚡ Flux HD (Grátis) que já está funcionando!");
      }
      if (upstream.status === 404 || /not found|no longer available|deprecated/i.test(lastError)) continue;
      throw new Error(lastError);
    }
    const parts = data.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find(p => p.inlineData?.data || p.inline_data?.data);
    if (imgPart) {
      const inline = imgPart.inlineData || imgPart.inline_data;
      const mime = inline.mimeType || inline.mime_type || "image/png";
      return { imageUrl: `data:${mime};base64,${inline.data}`, model };
    }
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
    body: JSON.stringify({ model: "gpt-image-1", prompt: String(prompt).trim(), size: safeSize, quality: safeQuality, n: 1 })
  });
  const data = await upstream.json();
  if (!upstream.ok) throw new Error(data.error?.message || "Erro na API de imagens da OpenAI.");
  const b64 = data.data?.[0]?.b64_json;
  const url = data.data?.[0]?.url;
  if (b64) return { imageUrl: `data:image/png;base64,${b64}`, model: "gpt-image-1" };
  if (url) return { imageUrl: url, model: "gpt-image-1" };
  throw new Error("A OpenAI não retornou nenhuma imagem.");
}

async function generateWithHuggingFace(hfToken, geminiKey, prompt) {
  const engPrompt = await enhancePromptWithGemini(geminiKey, prompt);
  const url = "https://router.huggingface.co/hf-inference/models/black-forest-labs/FLUX.1-dev";
  const upstream = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${hfToken.trim()}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ inputs: engPrompt })
  });
  if (!upstream.ok) {
    const errText = await upstream.text();
    throw new Error(`Erro no Hugging Face (HTTP ${upstream.status}): ${errText.slice(0, 180)}`);
  }
  const mime = upstream.headers.get("content-type") || "image/jpeg";
  const buf = Buffer.from(await upstream.arrayBuffer());
  return {
    imageUrl: `data:${mime};base64,${buf.toString("base64")}`,
    enhancedPrompt: engPrompt,
    model: "FLUX.1-dev"
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  try {
    const { prompt, provider = "flux", model = "flux", width = 1024, height = 1024, size = "1024x1024", quality = "medium" } = req.body || {};
    if (!prompt || !String(prompt).trim()) return res.status(400).json({ error: "Prompt vazio." });

    const geminiKey = process.env.GEMINI_API_KEY;
    if (provider === "huggingface") {
      const hfToken = process.env.HF_TOKEN;
      if (!hfToken) {
        return res.status(500).json({
          error: "HF_TOKEN não configurado na Vercel. Crie um token grátis em huggingface.co/settings/tokens e adicione em Settings → Environment Variables com o nome HF_TOKEN."
        });
      }
      return res.status(200).json(await generateWithHuggingFace(hfToken, geminiKey, prompt));
    }
    if (provider === "openai") {
      const openaiKey = process.env.OPENAI_API_KEY;
      if (!openaiKey) return res.status(500).json({ error: "OPENAI_API_KEY não configurada na Vercel. Use o motor ⚡ Flux HD (Grátis)!" });
      return res.status(200).json(await generateWithOpenAI(openaiKey, prompt, size, quality));
    }
    if (provider === "gemini") {
      if (!geminiKey) return res.status(500).json({ error: "GEMINI_API_KEY não configurada na Vercel." });
      return res.status(200).json(await generateWithGemini(geminiKey, prompt));
    }
    return res.status(200).json(await generateWithFlux(geminiKey, prompt, width, height, model));
  } catch (err) {
    return res.status(500).json({ error: err.message || "Erro interno ao gerar imagem." });
  }
}
