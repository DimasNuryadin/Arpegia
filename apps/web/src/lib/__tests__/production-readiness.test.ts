import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ArpegiaApiClient,
  resolveApiBaseUrl,
  resolveWsBaseUrl,
} from "../api";
import { MOCK_ANALYSIS_RESPONSE } from "../mock-data";

describe("Production Readiness — Dynamic API & WS URL resolution", () => {
  it("uses same-origin relative base on remote ngrok HTTPS domain", () => {
    assert.equal(
      resolveApiBaseUrl({ envApiUrl: "", windowHostname: "abc.ngrok-free.app" }),
      ""
    );
    assert.equal(
      resolveApiBaseUrl({
        envApiUrl: "http://localhost:8000/api/v1/analyze",
        windowHostname: "abc.ngrok-free.app",
      }),
      ""
    );
    assert.equal(
      resolveApiBaseUrl({
        envApiUrl: "http://127.0.0.1:8000",
        windowHostname: "arpegia.example.com",
      }),
      ""
    );
  });

  it("honors explicit remote HTTPS API base URL", () => {
    assert.equal(
      resolveApiBaseUrl({
        envApiUrl: "https://api.arpegia.example.com/api/v1/analyze",
        windowHostname: "arpegia.example.com",
      }),
      "https://api.arpegia.example.com"
    );
  });

  it("falls back to HTTP polling (null WS) on remote origin without explicit WS URL", () => {
    assert.equal(
      resolveWsBaseUrl("", { envWsUrl: "", windowHostname: "abc.ngrok-free.app" }),
      null
    );
    assert.equal(
      resolveWsBaseUrl("", {
        envWsUrl: "ws://localhost:8000",
        windowHostname: "abc.ngrok-free.app",
      }),
      null
    );
    assert.equal(
      resolveWsBaseUrl("https://api.arpegia.example.com", {
        envWsUrl: "",
        windowHostname: "arpegia.example.com",
      }),
      "wss://api.arpegia.example.com"
    );
    assert.equal(
      resolveWsBaseUrl("", { envWsUrl: "", windowHostname: "localhost" }),
      "ws://127.0.0.1:8000"
    );
  });
});

describe("Production Readiness — Backend health check states", () => {
  it("reports online, offline (503), and offline (network error) truthfully", async () => {
    const client = new ArpegiaApiClient();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () =>
        new Response(
          JSON.stringify({ status: "ok", service: "arpegia-api", version: "0.1.0" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      const online = await client.checkHealth();
      assert.equal(online.ok, true);
      assert.equal(online.status, "online");
      assert.equal(online.service, "arpegia-api");

      globalThis.fetch = async () => new Response("down", { status: 503 });
      const down = await client.checkHealth();
      assert.equal(down.ok, false);
      assert.equal(down.status, "offline");

      globalThis.fetch = async () => {
        throw new TypeError("Failed to fetch");
      };
      const err = await client.checkHealth();
      assert.equal(err.ok, false);
      assert.equal(err.status, "offline");
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Production Readiness — Explicit offline fallback labels", () => {
  it("labels offline edit and arrangement fallbacks clearly", async () => {
    const client = new ArpegiaApiClient();
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = async () => {
        throw new TypeError("Backend unreachable");
      };

      const editResult = await client.updateTablature(
        MOCK_ANALYSIS_RESPONSE.job_id,
        { capo: 2 },
        MOCK_ANALYSIS_RESPONSE,
        false
      );
      assert.equal(editResult.persistedToBackend, false);
      assert.match(editResult.notice, /Offline fallback/i);
      assert.match(editResult.notice, /NOT synced/i);

      const arrResult = await client.generateArrangement(
        MOCK_ANALYSIS_RESPONSE.job_id,
        { style: "Fingerstyle", difficulty: "Intermediate", capo: 2, tempo_scale: 1.0 },
        MOCK_ANALYSIS_RESPONSE,
        false
      );
      assert.equal(arrResult.persistedToBackend, false);
      assert.match(arrResult.notice, /Offline fallback/i);
      assert.match(arrResult.notice, /NOT AI backend/i);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Production Readiness — Next.js proxy limits for audio uploads", () => {
  it("configures proxyClientMaxBodySize above 50MB and extended proxyTimeout", () => {
    const configPath = path.resolve(process.cwd(), "next.config.ts");
    const content = fs.readFileSync(configPath, "utf8");

    const sizeMatch = content.match(
      /proxyClientMaxBodySize\s*:\s*["'](\d+)\s*mb["']/i
    );
    assert.ok(
      sizeMatch,
      "Expected experimental.proxyClientMaxBodySize to be configured in MB in next.config.ts"
    );
    assert.ok(
      Number(sizeMatch[1]) >= 50,
      `Expected proxyClientMaxBodySize >= 50mb for FastAPI 50MB uploads, got ${sizeMatch[1]}mb`
    );

    const timeoutMatch = content.match(/proxyTimeout\s*:\s*(\d+)/);
    assert.ok(
      timeoutMatch,
      "Expected experimental.proxyTimeout to be configured in next.config.ts"
    );
    assert.ok(
      Number(timeoutMatch[1]) >= 120000,
      `Expected proxyTimeout >= 120000ms, got ${timeoutMatch[1]}ms`
    );
  });
});
