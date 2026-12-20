declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    LLM_PROVIDER?: string;
    GEMINI_API_KEY?: string;
    GEMINI_MODEL?: string;
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
    ANTHROPIC_API_KEY?: string;
    ANTHROPIC_MODEL?: string;
    BUCKET?: R2Bucket;
  }
}
