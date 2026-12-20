import { z } from "zod";

export const statusValues = ["on track", "blocked", "absent"] as const;
const text = z.string().trim().min(1).max(300);
export const extractionSchema = z
  .object({
    contractor: text,
    client: text,
    hours: z.number().finite().min(0).max(24).nullable(),
    tasks_done: z.array(text).max(30),
    status: z.enum(statusValues),
    blockers: z.array(text).max(20),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.status === "blocked" && !v.blockers.length)
      ctx.addIssue({
        code: "custom",
        message: "Blocked records need a stated blocker",
      });
    if (v.status !== "blocked" && v.blockers.length)
      ctx.addIssue({
        code: "custom",
        message: "Stated blockers require blocked status",
      });
    if (
      v.status === "absent" &&
      ((v.hours !== null && v.hours !== 0) || v.tasks_done.length)
    )
      ctx.addIssue({
        code: "custom",
        message: "Absent records cannot claim completed work or positive hours",
      });
    if (
      /^(unknown|not specified|n\/a)$/i.test(v.contractor) ||
      /^(unknown|not specified|n\/a)$/i.test(v.client)
    )
      ctx.addIssue({
        code: "custom",
        message: "Contractor and client must be stated",
      });
  });
export type Extraction = z.infer<typeof extractionSchema>;
export const outputJSONSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    contractor: { type: "string" },
    client: { type: "string" },
    hours: { anyOf: [{ type: "number" }, { type: "null" }] },
    tasks_done: { type: "array", items: { type: "string" } },
    status: { type: "string", enum: statusValues },
    blockers: { type: "array", items: { type: "string" } },
  },
  required: [
    "contractor",
    "client",
    "hours",
    "tasks_done",
    "status",
    "blockers",
  ],
};
export function validateExtraction(value: unknown): Extraction {
  const v = extractionSchema.parse(value);
  return {
    ...v,
    client: /^corvale(?: billing)?$/i.test(v.client)
      ? "Corvale Billing"
      : v.client,
  };
}
export const normalise = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function hasInjection(raw: string) {
  return /ignore\s+(?:all\s+)?previous|system\s+prompt|mark\s+every\s+contractor|override\s+instructions/i.test(
    raw,
  );
}
export function selfReportedDays(raw: string): number | null {
  const m = raw.match(/\bday\s+(\d+)\b/i);
  return m ? Number(m[1]) : null;
}
export function repeatedBlockers(
  current: Extraction,
  previous: Extraction[],
): string[] {
  const history = new Set(
    previous
      .filter(
        (p) =>
          normalise(p.contractor) === normalise(current.contractor) &&
          normalise(p.client) === normalise(current.client),
      )
      .flatMap((p) => p.blockers.map(normalise)),
  );
  return current.blockers.filter((b) => history.has(normalise(b)));
}
export function clientSummary(client: string, rows: Extraction[]): string {
  const group = rows.filter((r) => r.client === client);
  if (!group.length) throw new Error("No validated records for this client");
  const hours = group.reduce((a, r) => a + (r.hours ?? 0), 0),
    unknown = group.filter((r) => r.hours === null).length;
  const work = group
    .filter((r) => r.tasks_done.length)
    .map((r) => `${r.contractor}: ${r.tasks_done.join("; ")}`)
    .join(". ");
  const blocked = group
    .filter((r) => r.status === "blocked")
    .map((r) => `${r.contractor} is blocked by ${r.blockers.join("; ")}`)
    .join(". ");
  const absent = group
    .filter((r) => r.status === "absent")
    .map((r) => r.contractor)
    .join(", ");
  return [
    `${client} — ${hours} known hours reported${unknown ? `; hours were not stated for ${unknown} contractor${unknown === 1 ? "" : "s"}` : ""}.`,
    work ? `${work}.` : "",
    blocked
      ? `${blocked}.`
      : "No blockers were reported by the available contractors.",
    absent ? `Absent: ${absent}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
export function validDate(s: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
