import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const BASE = {
  DATABASE_URL: "postgres://x",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_PUBLISHABLE_KEY: "pub",
  SUPABASE_SECRET_KEY: "sec",
  QR_MASTER_KEY: Buffer.alloc(32, 1).toString("base64"),
  PUBLIC_APP_URL: "http://localhost:3000",
  SMTP_URL: "smtp://127.0.0.1:25",
};

describe("loadConfig", () => {
  it("applies safe defaults", () => {
    const config = loadConfig(BASE);
    expect(config).toMatchObject({ NODE_ENV: "development", HOST: "127.0.0.1", PORT: 8787, CORS_ORIGINS: ["http://localhost:3000"] });
  });

  it("splits and trims the CORS list", () => {
    const config = loadConfig({ ...BASE, CORS_ORIGINS: " https://a.example , https://b.example ,," });
    expect(config.CORS_ORIGINS).toEqual(["https://a.example", "https://b.example"]);
  });

  it("names the bad keys but never prints their values", () => {
    const secret = "postgres://user:s3cr3t@host/db";
    let message = "";
    try {
      loadConfig({ ...BASE, DATABASE_URL: secret, PORT: "not-a-port", LOG_LEVEL: "loud" });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("PORT");
    expect(message).toContain("LOG_LEVEL");
    expect(message).not.toContain("s3cr3t");
    expect(message).not.toContain("not-a-port");
  });

  it("requires every secret the API needs, by name", () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...BASE, QR_MASTER_KEY: undefined })).toThrow(/QR_MASTER_KEY/);
    expect(() => loadConfig({ ...BASE, SUPABASE_SECRET_KEY: undefined })).toThrow(/SUPABASE_SECRET_KEY/);
  });

  it("rejects a QR master key that is not 32 bytes, without printing it", () => {
    let message = "";
    try {
      loadConfig({ ...BASE, QR_MASTER_KEY: Buffer.alloc(16, 9).toString("base64") });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("QR_MASTER_KEY");
    expect(message).not.toContain(Buffer.alloc(16, 9).toString("base64"));
  });

  it("refuses a wildcard CORS origin in production", () => {
    expect(() => loadConfig({ ...BASE, NODE_ENV: "production", CORS_ORIGINS: "*" })).toThrow(/CORS_ORIGINS/);
  });
});
