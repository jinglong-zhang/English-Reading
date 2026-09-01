import { Hono } from "hono";
import type { Env } from "./env";
import { api } from "./routes";
import { handleQueue } from "./queue";
import type { QueueMessage } from "../shared/types";
import { login, logout, sessionStatus } from "./auth";
import { queueFigureBackfill, syncDiscovery } from "./discovery";

const app = new Hono<{ Bindings: Env }>();
app.get("/api/session", sessionStatus);
app.post("/api/session", login);
app.delete("/api/session", logout);
app.route("/api", api);
app.get("/health", (c) => c.json({ ok: true }));
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default {
  fetch: app.fetch,
  queue: (batch: MessageBatch<QueueMessage>, env: Env) => handleQueue(batch, env),
  scheduled: async (_controller: ScheduledController, env: Env) => {
    await syncDiscovery(env, true);
    await queueFigureBackfill(env);
  }
} satisfies ExportedHandler<Env, QueueMessage>;
