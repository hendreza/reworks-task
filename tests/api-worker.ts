import * as batches from "../app/api/batches/route";
import * as detail from "../app/api/batches/[id]/route";
import * as summary from "../app/api/batches/[id]/summary/route";
import * as config from "../app/api/config/route";
export default {
  async fetch(req: Request) {
    const p = new URL(req.url).pathname;
    if (p === "/api/config") return config.GET(req);
    if (p === "/api/batches")
      return req.method === "POST" ? batches.POST(req) : batches.GET(req);
    const m = p.match(/^\/api\/batches\/([^/]+)(\/summary)?$/);
    if (m) {
      const c = { params: Promise.resolve({ id: m[1] }) };
      return m[2]
        ? summary.POST(req, c)
        : req.method === "DELETE"
          ? detail.DELETE(req, c)
          : detail.GET(req, c);
    }
    return new Response("Missing", { status: 404 });
  },
};
