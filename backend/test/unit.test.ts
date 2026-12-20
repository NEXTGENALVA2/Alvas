import { describe, expect, it } from "vitest";
import { decrypt, encrypt, safeEqual } from "../src/lib/crypto.ts";
import { inviteMail, renderMail, resetMail } from "../src/lib/email.ts";
import { fromBanglaDigits, toBanglaDigits, toPaisa } from "../src/lib/money.ts";
import { PRESETS, check, normalize, roleDefault } from "../src/services/permissions.ts";

describe("money", () => {
  it("keeps whole paisa, without float errors", () => {
    expect(toPaisa(19.99)).toBe(1999);
    expect(toPaisa(0.1 + 0.2)).toBe(30);
  });
  it("converts Bangla digits both ways", () => {
    expect(toBanglaDigits("1650")).toBe("১৬৫০");
    expect(fromBanglaDigits("০১৭১১")).toBe("01711");
  });
});

describe("stored keys", () => {
  it("are encrypted and readable again", () => {
    const secret = encrypt("courier-key");
    expect(secret).not.toContain("courier-key");
    expect(decrypt(secret)).toBe("courier-key");
  });
  it("are refused when someone changed them", () => {
    const s = encrypt("courier-key");
    const at = s.length - 4;
    expect(() => decrypt(s.slice(0, at) + (s[at] === "A" ? "B" : "A") + s.slice(at + 1))).toThrow();
  });
  it("compares secrets of different lengths without failing", () => {
    expect(safeEqual("a", "abc")).toBe(false);
    expect(safeEqual("abc", "abc")).toBe(true);
  });
});

describe("permissions", () => {
  it("lets the owner do everything", () => {
    expect(check(roleDefault("OWNER"), "DELETE", "/orders/1").ok).toBe(true);
  });
  it("blocks downloads without the download permission", () => {
    const p = normalize({ modules: { orders: "edit" }, flags: {} }, "AGENT");
    expect(check(p, "GET", "/export/orders.csv").ok).toBe(false);
  });
  it("has no job preset that can manage users, except full access", () => {
    for (const p of PRESETS.filter((x) => x.role !== "ADMIN")) expect(check(p.permissions, "POST", "/users").ok, p.key).toBe(false);
  });
});

describe("emails", () => {
  it("escapes names people typed, and keeps the subject on one line", () => {
    const m = renderMail(inviteMail("a@b.co", "<script>x</script>\r\nBcc: all@b.co", "Eve <b>", "tok"));
    expect(m.html).not.toContain("<script>");
    expect(m.html).not.toContain("<b>");
    expect(m.subject).not.toMatch(/[\r\n]/);
  });
  it("puts the link in both versions", () => {
    const m = renderMail(resetMail("a@b.co", "Ayesha", "tok123"));
    expect(m.text).toContain("/reset-password?token=tok123");
    expect(m.html).toContain("/reset-password?token=tok123");
  });
});
