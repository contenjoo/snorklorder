import test from "node:test";
import assert from "node:assert/strict";
import { readAcademicTermNote, writeAcademicTermNote, defaultAcademicTermNote } from "../src/lib/academic-term-note.ts";
import { buildProcessingEmail } from "../src/lib/account-processing.ts";

test("existing notes survive enabling, editing, reopening and disabling term alignment", () => {
  const other = "Keep this note.\n\nSecond paragraph.";
  assert.deepEqual(readAcademicTermNote(other), { otherNotes: other, termNote: null });
  for (const memo of [defaultAcademicTermNote, "Please align with the term.\nThe school will confirm dates."]) {
    const saved = writeAcademicTermNote(other, memo);
    assert.deepEqual(readAcademicTermNote(saved), { otherNotes: other, termNote: memo });
    assert.equal(writeAcademicTermNote(readAcademicTermNote(saved).otherNotes, null), other);
    assert.equal(readAcademicTermNote(writeAcademicTermNote("", memo)).termNote, memo);
    const row = { id: 1, type: "upgrade", accountType: "teacher", schoolNameEn: "Example School", quantity: 1, emails: "t@example.test", notes: saved };
    for (const batch of [false, true]) {
      assert.ok(buildProcessingEmail([row], [], { baseUrl: "https://example.test", batch }).body.includes(memo));
    }
  }
});
