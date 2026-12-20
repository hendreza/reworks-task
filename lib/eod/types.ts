import type { Extraction } from "./domain";
import type { Attempt } from "./extract";
export type StoredRow = {
  id: string;
  position: number;
  raw: string;
  data: Extraction | null;
  error: string | null;
  attempts: Attempt[];
  injection_warning: boolean;
  reported_days: number | null;
  repeated: string[];
  state: string;
};
export type Batch = {
  id: string;
  report_date: string;
  created_at: string;
  mode: "demo" | "live";
  provider: string;
  model: string;
  state: string;
  row_count: number;
  valid_count: number;
  failed_count: number;
  input_tokens: number;
  output_tokens: number;
  usage_complete: boolean;
  cost_usd: number | null;
  rows?: StoredRow[];
};
export type AppConfig = {
  active_provider: string;
  providers: {
    id: string;
    label: string;
    model: string;
    configured: boolean;
  }[];
  limits: { rows: number; characters: number };
};
