import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MESSAGES, isValidLocale } from "../i18n";

function flattenKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...flattenKeys(v as Record<string, unknown>, full));
    } else {
      keys.push(full);
      assert.equal(typeof v, "string", `Expected string value at ${full}`);
      assert.ok((v as string).trim().length > 0, `Empty translation at ${full}`);
    }
  }
  return keys.sort();
}

describe("i18n EN / ID dictionary parity", () => {
  it("validates supported locale tags strictly", () => {
    assert.equal(isValidLocale("en"), true);
    assert.equal(isValidLocale("id"), true);
    assert.equal(isValidLocale("fr"), false);
    assert.equal(isValidLocale(null), false);
    assert.equal(isValidLocale(undefined), false);
  });

  it("maintains identical non-empty keys across English and Indonesian", () => {
    const enKeys = flattenKeys(MESSAGES.en as unknown as Record<string, unknown>);
    const idKeys = flattenKeys(MESSAGES.id as unknown as Record<string, unknown>);
    assert.deepEqual(idKeys, enKeys);
    assert.ok(enKeys.length >= 90, "Expected comprehensive EN/ID translation coverage");
  });
});
