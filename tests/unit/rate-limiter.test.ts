import { describe, it, expect } from "vitest";
import { RateLimiter, getClientIp } from "@/server/config/rate-limiter";

describe("RateLimiter", () => {
  it("allows requests under the limit", () => {
    const limiter = new RateLimiter(60_000, 5);
    for (let i = 0; i < 5; i++) {
      const result = limiter.check("1.2.3.4");
      expect(result.allowed).toBe(true);
    }
  });

  it("blocks requests over the limit", () => {
    const limiter = new RateLimiter(60_000, 3);
    limiter.check("1.2.3.4");
    limiter.check("1.2.3.4");
    limiter.check("1.2.3.4");
    const result = limiter.check("1.2.3.4");
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
  });

  it("tracks different IPs separately", () => {
    const limiter = new RateLimiter(60_000, 2);
    limiter.check("1.1.1.1");
    limiter.check("1.1.1.1");
    const ip1Result = limiter.check("1.1.1.1");
    const ip2Result = limiter.check("2.2.2.2");
    expect(ip1Result.allowed).toBe(false);
    expect(ip2Result.allowed).toBe(true);
  });

  it("resets after window expires", () => {
    const limiter = new RateLimiter(10, 1);
    const first = limiter.check("1.2.3.4");
    expect(first.allowed).toBe(true);

    const blocked = limiter.check("1.2.3.4");
    expect(blocked.allowed).toBe(false);

    return new Promise<void>((resolve) => {
      setTimeout(() => {
        const afterReset = limiter.check("1.2.3.4");
        expect(afterReset.allowed).toBe(true);
        resolve();
      }, 15);
    });
  });

  it("reports remaining count", () => {
    const limiter = new RateLimiter(60_000, 5);
    const r1 = limiter.check("1.2.3.4");
    expect(r1.remaining).toBe(4);
    const r2 = limiter.check("1.2.3.4");
    expect(r2.remaining).toBe(3);
  });

  it("cleanup removes expired buckets", () => {
    const limiter = new RateLimiter(10, 5);
    limiter.check("1.2.3.4");
    limiter.check("5.6.7.8");

    return new Promise<void>((resolve) => {
      setTimeout(() => {
        limiter.cleanup();
        const r1 = limiter.check("1.2.3.4");
        const r2 = limiter.check("5.6.7.8");
        expect(r1.remaining).toBe(4);
        expect(r2.remaining).toBe(4);
        resolve();
      }, 15);
    });
  });
});

describe("getClientIp", () => {
  it("extracts from x-forwarded-for", () => {
    const request = new Request("https://example.com", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    expect(getClientIp(request)).toBe("1.2.3.4");
  });

  it("extracts from x-real-ip", () => {
    const request = new Request("https://example.com", {
      headers: { "x-real-ip": "9.8.7.6" },
    });
    expect(getClientIp(request)).toBe("9.8.7.6");
  });

  it("returns unknown when no headers", () => {
    const request = new Request("https://example.com");
    expect(getClientIp(request)).toBe("unknown");
  });
});
