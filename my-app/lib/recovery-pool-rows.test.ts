import assert from "node:assert/strict";
import test from "node:test";
import type { LeadRowModel } from "@/lib/leads-filter";
import {
  hubNumericLeadIdFromRow,
  hubNumericLeadIdFromString,
  numericLeadIdFromRecoveryRow,
} from "./recovery-pool-rows";

test("hubNumericLeadIdFromString parses composite recovery id", () => {
  assert.equal(hubNumericLeadIdFromString("addlead:1020"), "1020");
  assert.equal(hubNumericLeadIdFromString("formlead:99"), "99");
});

test("hubNumericLeadIdFromString passes through plain numeric id", () => {
  assert.equal(hubNumericLeadIdFromString("42"), "42");
  assert.equal(hubNumericLeadIdFromString("  1020  "), "1020");
});

test("numericLeadIdFromRecoveryRow matches composite tail", () => {
  const row = { id: "ivrlead:5001" } as LeadRowModel;
  assert.equal(numericLeadIdFromRecoveryRow(row), 5001);
  assert.equal(hubNumericLeadIdFromRow(row), "5001");
});