export type Status = "on track" | "blocked" | "absent";
export type Extraction = {
  contractor: string;
  client: string;
  hours: number | null;
  tasks_done: string[];
  status: Status;
  blockers: string[];
};
export type StoredRow = {
  id: string;
  position: number;
  raw: string;
  data: Extraction | null;
  error: string | null;
  attempts: {
    attempt: number;
    input_tokens: number | null;
    output_tokens: number | null;
    outcome: string;
  }[];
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
  billing: "demo" | "free-tier" | "paid" | "unknown";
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
export type ProviderStatus =
  | "ready"
  | "rate_limited"
  | "missing_key"
  | "unconfirmed"
  | "model_not_allowed"
  | "missing_model"
  | "paid_disabled";
export type AppConfig = {
  active_provider: string;
  providers: {
    id: string;
    label: string;
    model: string;
    models: string[];
    paid: boolean;
    configured: boolean;
    status: ProviderStatus;
    note: string;
  }[];
  limits: { rows: number; characters: number };
};
