import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { handleSubtitleTranslation, sessionHasSubtitleAccess, subtitleTicket } from "./video-subtitles";
import type { SubtitleCue } from "../src/components/VideoSubtitles";
import { verifyRelease } from "./verify";
import { createCaseSearch } from "../local-server/case-search";
import { requestAuthorization } from "../local-server/session-auth";
const upstream = process.env.BEEEVAL_UPSTREAM || "https://open.beeeval.com";
const search = createCaseSearch(upstream, (r) => {
  console.log(
    JSON.stringify({
      event: "search",
      status: r.status,
      error: r.error,
      index_total: r.index_total,
      hidden_vehicle_records: r.hidden_vehicle_records,
      missing_vehicle_records: r.missing_vehicle_records,
      visible_vehicle_records: r.visible_vehicle_records,
      total: r.total,
      returned: r.returned,
      index_records: r.index_records,
      duration_ms: r.duration_ms,
    }),
  );
});
const subtitleCatalog = new Map<string, SubtitleCue[]>();
try {
  const subtitleFile = new URL("../private/video-subtitles.json", import.meta.url);
  const catalog = JSON.parse(readFileSync(subtitleFile, "utf8"));
  for (const [path, cues] of Object.entries(catalog)) {
    if (Array.isArray(cues) && cues.length) subtitleCatalog.set(path, cues);
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("Could not load the video subtitle catalog");
}

let verified = false;
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    const authorization = requestAuthorization(req);
    if (url.pathname === "/api/video/subtitles/translate") {
      await handleSubtitleTranslation(req, res, upstream, authorization);
      return;
    }
    if (url.pathname === "/health") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ service: "BeeEVAL Light", ok: true }));
      return;
    }
    if (url.pathname === "/api/cases/search" && req.method !== "GET") {
      res.writeHead(405);
      res.end();
      return;
    }
    // The upstream now queries a single live page. Never warm a per-account
    // full-bank index on login, metadata reads or video browsing.
    if (url.pathname === "/api/cases/search") {
      if (!authorization) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ detail: "unauthorized" }));
        return;
      }
      url.pathname = "/api/video/case-search";
    }
    if (
      !url.pathname.startsWith("/api/") &&
      !url.pathname.startsWith("/screenshots/")
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    const headers = new Headers({ "X-BeeEVAL-Website": "1" });
    for (const name of [
      "authorization",
      "content-type",
      "range",
      "if-range",
      "accept",
      "cookie",
      "origin",
      "referer",
      "x-forwarded-host",
      "x-forwarded-proto",
    ]) {
      const value = req.headers[name];
      if (typeof value === "string") headers.set(name, value);
    }
    if (authorization) headers.set("authorization", authorization);
    const method = req.method || "GET";
    const init: any = {
      method,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(600000),
    };
    if (!["GET", "HEAD"].includes(method)) {
      init.body = req;
      init.duplex = "half";
    }
    const started = Date.now();
    const response = await fetch(upstream + url.pathname + url.search, init);
    console.log(
      JSON.stringify({
        event: "upstream",
        path: url.pathname,
        method,
        status: response.status,
        range: !!req.headers.range,
        header_ms: Date.now() - started,
      }),
    );
    if (
      !verified &&
      process.env.BEEEVAL_VERIFY_ONCE === "1" &&
      response.ok &&
      authorization
    ) {
      verified = true;
      void verifyRelease(upstream, authorization, search);
    }
    res.statusCode = response.status;
    for (const [name, value] of response.headers) {
      if (
        ![
          "content-length",
          "content-encoding",
          "transfer-encoding",
          "connection",
          "set-cookie",
        ].includes(name)
      )
        res.setHeader(name, value);
    }
    const cookies = response.headers.getSetCookie();
    if (cookies.length) res.setHeader("set-cookie", cookies);
    if (method === "HEAD" || !response.body) res.end();
    else if (method === "POST" && url.pathname === "/api/video/stream/sign" && response.ok) {
      // The upstream must authorize the exact video before any captions are returned.
      const signed = await response.text();
      let payload;
      try { payload = JSON.parse(signed); } catch { res.end(signed); return; }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        res.end(signed);
        return;
      }
      delete payload.subtitles;
      delete payload.subtitle_ticket;
      const subtitles = typeof payload.path === "string" ? subtitleCatalog.get(payload.path) : undefined;
      res.setHeader("Cache-Control", "private, no-store");
      res.end(JSON.stringify(subtitles && await sessionHasSubtitleAccess(upstream, authorization) ? {
        ...payload, subtitles, subtitle_ticket: subtitleTicket(payload.path, subtitles, authorization),
      } : payload));
    } else await pipeline(Readable.fromWeb(response.body as any), res);
  } catch {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "upstream_unavailable" }));
    } else res.destroy();
  }
});
server.listen(Number(process.env.PORT || 5188), "127.0.0.1");
