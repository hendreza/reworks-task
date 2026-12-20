import { z } from "zod";
import {
  owner,
  guardWrite,
  readJSON,
  reply,
  failure,
  readBatch,
  HttpError,
} from "@/lib/eod/server";
import { clientSummary, type Extraction } from "@/lib/eod/domain";
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = owner(req);
    guardWrite(req);
    const { client } = z
      .object({ client: z.string().min(1).max(300) })
      .strict()
      .parse(await readJSON(req));
    const b = await readBatch((await ctx.params).id, user);
    const records = b.rows?.flatMap((r) =>
      r.data ? [r.data] : [],
    ) as Extraction[];
    if (!records.some((r) => r.client === client))
      throw new HttpError(404, "Client not found in this batch");
    return reply({
      summary: clientSummary(client, records),
      method: "validated-record template",
      needs_review: true,
    });
  } catch (e) {
    return failure(e);
  }
}
