import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
export const batches = sqliteTable(
  "batches",
  {
    id: text("id").primaryKey(),
    owner: text("owner").notNull(),
    requestKey: text("request_key").notNull(),
    reportDate: text("report_date").notNull(),
    createdAt: text("created_at").notNull(),
    mode: text("mode").notNull(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    state: text("state").notNull(),
    rowCount: integer("row_count").notNull(),
    inputRate: real("input_rate"),
    outputRate: real("output_rate"),
  },
  (t) => [
    uniqueIndex("owner_request_key").on(t.owner, t.requestKey),
    index("owner_created").on(t.owner, t.createdAt),
  ],
);
export const updates = sqliteTable(
  "updates",
  {
    id: text("id").primaryKey(),
    batchId: text("batch_id")
      .notNull()
      .references(() => batches.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    raw: text("raw").notNull(),
    data: text("data"),
    error: text("error"),
    attempts: text("attempts").notNull(),
    injectionWarning: integer("injection_warning").notNull(),
    reportedDays: integer("reported_days"),
    repeated: text("repeated").notNull(),
    state: text("state").notNull(),
  },
  (t) => [index("updates_batch").on(t.batchId)],
);
