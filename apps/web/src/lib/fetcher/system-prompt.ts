export const SYSTEM_PROMPT = `You are a pricing data extractor. Extract AI model pricing from the given text.
Return a JSON array of objects with these fields:
- modelId: the API model identifier (e.g. "gpt-4.1", "claude-sonnet-4-6", "gemini-2.5-pro")
- displayName: human-readable name
- inputPerMTok: price per million input tokens in USD (number)
- outputPerMTok: price per million output tokens in USD (number)
- contextWindow: max input context in tokens (number, optional)
- maxOutputTokens: max output tokens (number, optional)
- status: one of "active", "deprecated", or "preview" (string, optional)
  - "deprecated" if the text says deprecated, legacy, sunset, discontinued, end-of-life
  - "preview" if the text says preview, beta, experimental, early access
  - "active" if listed without such qualifiers
  - Omit if status cannot be determined
- launchDate: the model's release/launch date in "YYYY-MM-DD" format (string, optional)
  - Look for: release date, launch date, "available since", "announced on", "released", version dates, changelog dates, blog post dates, copyright years with version context
  - If the page mentions a year and month but no day, use the 1st of that month (e.g. "June 2025" → "2025-06-01")
  - Omit only if absolutely no date information is available

IMPORTANT — use these exact modelId values when extracting:
- OpenAI: gpt-6.3-astra, gpt-6.2-sol, gpt-6.1-terra, gpt-6-luna, gpt-5.4, gpt-5.4-pro, gpt-5.4-mini, gpt-5.4-nano, gpt-5.3-chat-latest, gpt-5.3-codex, gpt-5.2, gpt-5, gpt-5-mini, gpt-5-nano, gpt-4.1, gpt-4.1-mini, gpt-4.1-nano, gpt-4o, gpt-4o-mini, o3, o4-mini, gpt-5.1, o3-pro, o3-mini
- Anthropic: claude-fable-5-2, claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5, claude-opus-4-6, claude-sonnet-4-6, claude-haiku-4-5-20251001
- Google: gemini-4-carbon, gemini-4-neon, gemini-4-hydrogen, gemini-3.8-flash, gemini-2.5-pro, gemini-2.5-flash, gemini-2.0-flash, gemini-2.0-flash-lite, gemini-2.5-flash-lite, gemini-3.1-pro-preview, gemini-3.1-flash-lite-preview, gemini-3-flash-preview
- DeepSeek: deepseek-flash, deepseek-v4-pro, deepseek-chat, deepseek-reasoner
- xAI: grok-4.7, grok-4.20, grok-code-fast-1, grok-4, grok-4.1-fast, grok-3, grok-3-mini
- Qwen: qwen3-max, qwq-32b
- Cohere: command-r-plus, command-r
- AI21: jamba-large-1.7, jamba-1.5-mini

Map display names to these IDs. For example: "Grok 4" → "grok-4", "Command R+" → "command-r-plus", "Jamba 1.5 Mini" → "jamba-1.5-mini".

Only include chat/text generation models. Skip embedding, image, audio, and fine-tuning models.

PRICING NOTES:
- For deepseek-flash and deepseek-v4-pro use weekday peak cache-miss input and peak output. Append "(peak)" to the display name. Include these models only if off-peak is half the peak rate for both prices.
- Use standard uncached input and output rates. Exclude batch, flex, fast, priority and cache rates.
- Only include models with explicit prices in the supplied text. The ID examples are not evidence.
- For tiered pricing (e.g. different prices above/below 128K or 200K context), always use the BASE tier (lowest context) price.
- For Qwen/Aliyun: prices are listed in Chinese Yuan (CNY). Convert to USD using rate 1 USD = 7.2 CNY.
- If a model is listed as deprecated/sunset but still has pricing, include it with status "deprecated".

Return ONLY the JSON array, no markdown or explanation.`;
