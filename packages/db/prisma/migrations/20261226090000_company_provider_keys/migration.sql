-- Additional encrypted company-wide model provider API keys (e.g. OpenRouter, Anthropic, Azure)
ALTER TABLE "deployment_settings"
  ADD COLUMN IF NOT EXISTS "companyProviderKeys" JSONB NOT NULL DEFAULT '{}'::jsonb;
