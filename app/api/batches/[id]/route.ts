import {
  owner,
  guardWrite,
  reply,
  failure,
  db,
  readBatch,
} from "@/lib/eod/server";
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    return reply(await readBatch((await ctx.params).id, owner(req)));
  } catch (e) {
    return failure(e);
  }
}
export async function DELETE(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const user = owner(req);
    guardWrite(req);
    const { id } = await ctx.params;
    await readBatch(id, user);
    await db()
      .prepare("DELETE FROM batches WHERE id = ? AND owner = ?")
      .bind(id, user)
      .run();
    return reply({ deleted: true });
  } catch (e) {
    return failure(e);
  }
}
