import { owner, config, reply, failure } from "@/lib/eod/server";
export function GET(req: Request) {
  try {
    owner(req);
    return reply(config());
  } catch (e) {
    return failure(e);
  }
}
