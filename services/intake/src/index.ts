// The intake Worker's entry (wrangler.jsonc's `main`, D156): every request through ./worker.ts's `serve`, with the real
// fetch and clock. It exports nothing else: workerd takes each named export of the entry as an entrypoint and refuses
// to start on one that isn't a handler, so the routes and their helpers live in ./worker.ts, which the tests import.
import { serve, type Env } from "./worker.ts";

export default { fetch: (req: Request, env: Env): Promise<Response> => serve(req, env) };
