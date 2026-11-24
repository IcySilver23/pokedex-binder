import { readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const FILE = "binder-data.json";
const MAX_BYTES = 8 * 1024 * 1024;

/**
 * Keeps the binder in a real file beside the project. Clearing the browser's
 * storage, or opening the binder in another browser, no longer loses the
 * collection: the page compares timestamps and uses whichever copy is fresher.
 */
function binderStore(): Plugin {
  const file = resolve(process.cwd(), FILE);
  const temp = `${file}.tmp`;

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("cache-control", "no-store");

    if (req.method === "GET") {
      let body = "";
      try {
        body = await readFile(file, "utf8");
      } catch {
        body = "";
      }
      res.setHeader("content-type", "application/json");
      res.end(body || JSON.stringify({ cards: [], updatedAt: 0 }));
      return;
    }

    if (req.method === "PUT" || req.method === "POST") {
      let body = "";
      for await (const chunk of req) {
        body += String(chunk);
        if (body.length > MAX_BYTES) {
          res.statusCode = 413;
          res.end();
          return;
        }
      }
      try {
        const parsed = JSON.parse(body) as { cards?: unknown; custom?: unknown };
        if (!Array.isArray(parsed.cards)) throw new Error("cards must be an array");
        if (parsed.custom !== undefined && !Array.isArray(parsed.custom)) {
          throw new Error("custom must be an array");
        }
        // Write-then-rename so a half-written file can never be read back.
        await writeFile(temp, body, "utf8");
        await rename(temp, file);
        res.statusCode = 204;
        res.end();
      } catch {
        res.statusCode = 400;
        res.end();
      }
      return;
    }

    res.statusCode = 405;
    res.end();
  };

  return {
    name: "binder-store",
    configureServer(server) {
      server.middlewares.use("/api/binder", handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/binder", handle);
    },
  };
}

export default defineConfig({
  // Relative asset paths so the build runs from any folder or subpath, not just
  // a domain root.
  base: "./",
  plugins: [react(), binderStore()],
  server: {
    host: "127.0.0.1",
    port: 5173,
  },
});
