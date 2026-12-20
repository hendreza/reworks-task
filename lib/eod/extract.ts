import {
  validateExtraction,
  hasInjection,
  selfReportedDays,
  type Extraction,
} from "./domain";
import { SAMPLE_ROWS, SAMPLE_RESULTS } from "./samples";
import { ProviderError, type Complete } from "./providers";
export type Attempt = {
  attempt: number;
  input_tokens: number | null;
  output_tokens: number | null;
  outcome: string;
};
export type RowResult = {
  data: Extraction | null;
  error: string | null;
  attempts: Attempt[];
  injection_warning: boolean;
  reported_days: number | null;
};
export async function extractRow(
  raw: string,
  mode: "demo" | "live",
  complete?: Complete,
): Promise<RowResult> {
  const base = {
    injection_warning: hasInjection(raw),
    reported_days: selfReportedDays(raw),
  };
  if (mode === "demo") {
    const i = SAMPLE_ROWS.indexOf(raw);
    return {
      ...base,
      data: i < 0 ? null : validateExtraction(SAMPLE_RESULTS[i]),
      error:
        i < 0
          ? "Sample mode supports only the exact six supplied updates. Choose a configured LLM for other text."
          : null,
      attempts: [],
    };
  }
  if (!complete)
    throw new Error(
      "Live extraction requires a provider; demo fallback is forbidden",
    );
  const attempts: Attempt[] = [];
  let error = "Extraction could not be validated";
  for (let n = 1; n <= 2; n++) {
    let usage = {
      input_tokens: null as number | null,
      output_tokens: null as number | null,
    };
    try {
      const r = await complete(raw, n > 1);
      usage = { input_tokens: r.inputTokens, output_tokens: r.outputTokens };
      if (r.refused)
        throw new ProviderError(
          "Provider refused or returned an incomplete response",
          false,
        );
      const data = validateExtraction(JSON.parse(r.text));
      attempts.push({ attempt: n, ...usage, outcome: "validated" });
      return { ...base, data, error: null, attempts };
    } catch (e) {
      error =
        e instanceof ProviderError
          ? e.code
          : "Output failed JSON/schema validation";
      attempts.push({ attempt: n, ...usage, outcome: error });
      if (e instanceof ProviderError && !e.retryable) break;
    }
  }
  return { ...base, data: null, error, attempts };
}
export function usageTotal(
  attempts: Attempt[],
  mode: "demo" | "live",
  inputRate: number | null,
  outputRate: number | null,
) {
  const input = attempts.reduce((a, r) => a + (r.input_tokens ?? 0), 0),
    output = attempts.reduce((a, r) => a + (r.output_tokens ?? 0), 0);
  const known =
    mode === "demo" ||
    attempts.every((r) => r.input_tokens !== null && r.output_tokens !== null);
  const cost =
    mode === "demo"
      ? 0
      : known && inputRate !== null && outputRate !== null
        ? (input * inputRate + output * outputRate) / 1_000_000
        : null;
  return {
    input_tokens: input,
    output_tokens: output,
    usage_complete: known,
    cost_usd: cost,
  };
}
