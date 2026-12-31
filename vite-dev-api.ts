// Runs the Vercel functions in /api under `npm run dev`. Not used in production.
import fs from "fs";
import path from "path";
import { loadEnv, type Plugin } from "vite";

export function devApi(): Plugin {
  return {
    name: "dev-api",
    apply: "serve",
    configureServer(server) {
      // The functions read server-side secrets from process.env
      Object.assign(process.env, loadEnv(server.config.mode, server.config.root, ""));

      server.middlewares.use("/api", async (req: any, res: any, next) => {
        res.status = (code: number) => ((res.statusCode = code), res);
        res.json = (body: unknown) => {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(body));
          return res;
        };

        // Only top-level files are endpoints; "_lib" is shared code
        const name = (req.url ?? "").split("?")[0].slice(1);
        const file = path.join(server.config.root, "api", `${name}.ts`);
        if (!/^[a-z][a-z0-9-]*$/i.test(name) || !fs.existsSync(file)) return next();

        try {
          let raw = "";
          req.setEncoding("utf8");
          for await (const chunk of req) raw += chunk;
          req.body = raw ? JSON.parse(raw) : {};

          const { default: handler } = await server.ssrLoadModule(`/api/${name}.ts`);
          await handler(req, res);
        } catch (err: any) {
          server.config.logger.error(`[api/${name}] ${err.stack ?? err.message}`);
          if (!res.writableEnded) res.status(500).json({ error: err.message });
        }
      });
    },
  };
}
