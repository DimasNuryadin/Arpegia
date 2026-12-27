import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CAGED_SHAPES,
  CHEAT_SHEET_ITEMS,
  generateEarQuestion,
  resolveCagedShape,
} from "../theory-phase3";

describe("Theory Phase 3 — Ear Training Generator", () => {
  it("generates valid beginner and pro interval questions deterministically", () => {
    const qBeg = generateEarQuestion("interval", "beginner", () => 0);
    assert.equal(qBeg.mode, "interval");
    assert.equal(qBeg.optionIds.length, 6);
    assert.ok(qBeg.secondMidi! > qBeg.rootMidi);
    assert.ok(qBeg.optionIds.includes(qBeg.correctId));

    const qPro = generateEarQuestion("interval", "pro", () => 0.5);
    assert.equal(qPro.optionIds.length, 12);
    assert.ok(qPro.optionIds.includes(qPro.correctId));
  });

  it("generates valid chord quality questions", () => {
    const q = generateEarQuestion("chord", "pro", () => 0.8);
    assert.equal(q.mode, "chord");
    assert.equal(q.optionIds.length, 7);
    assert.ok(q.chordSymbol && q.chordSymbol.length >= 1);
    assert.ok(q.optionIds.includes(q.correctId));
  });
});

describe("Theory Phase 3 — CAGED Movable Shapes & Cheat Sheet", () => {
  it("shifts A-shape up 2 frets to B Major and E-shape up 3 frets to G Major", () => {
    assert.equal(CAGED_SHAPES.length, 5);

    const bUsingA = resolveCagedShape("A", 11); // B = 11
    assert.equal(bUsingA.chordSymbol, "B");
    assert.equal(bUsingA.shiftFrets, 2);
    assert.deepEqual(bUsingA.frets, [-1, 2, 4, 4, 4, 2]);

    const gUsingE = resolveCagedShape("E", 7); // G = 7
    assert.equal(gUsingE.chordSymbol, "G");
    assert.equal(gUsingE.shiftFrets, 3);
    assert.deepEqual(gUsingE.frets, [3, 5, 5, 4, 3, 3]);
  });

  it("provides bilingual cheat sheet items with non-empty EN & ID copy", () => {
    assert.ok(CHEAT_SHEET_ITEMS.length >= 8);
    for (const item of CHEAT_SHEET_ITEMS) {
      assert.ok(item.titleEn.trim().length > 0);
      assert.ok(item.titleId.trim().length > 0);
      assert.ok(item.bodyEn.trim().length > 0);
      assert.ok(item.bodyId.trim().length > 0);
    }
  });
});
