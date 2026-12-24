import { describe, expect, it } from "vitest";
import {
  averageStorageMb,
  buildLines,
  computeTax,
  describeVersion,
  pricingForContractor,
  prorationCharge,
  siteCharge,
  staffCharge,
  storageCharge,
} from "./billing";
import type { PricingVersion, TaxRule } from "./types";

const p: PricingVersion = {
  id: "pv",
  effectiveFrom: "2026-01-01",
  siteRate: 109,
  freeSites: 3,
  staffRate: 29,
  freeStaff: 1,
  storageFreeMb: 250,
  storageBlockMb: 250,
  storageBlockRate: 5,
  billingDays: 30,
  createdBy: "t",
  createdAt: "",
  note: "",
};

describe("CuboSites legacy pricing (₹109 / 3 free) stays correct", () => {
  it("first 3 active sites are free, then ₹109 each", () => {
    expect(siteCharge(3, p).amount).toBe(0);
    expect(siteCharge(5, p).amount).toBe(218);
  });
  it("first additional staff is free, then ₹29 each (owner excluded by caller)", () => {
    expect(staffCharge(1, p).amount).toBe(0);
    expect(staffCharge(4, p).amount).toBe(87);
  });
  it("first 250 MB free, ₹5 per started 250 MB block", () => {
    expect(storageCharge(250, p).amount).toBe(0);
    expect(storageCharge(250.01, p).amount).toBe(5);
    expect(storageCharge(500, p).amount).toBe(5);
    expect(storageCharge(760, p).amount).toBe(15);
  });
  it("average is arithmetic mean of measured daily snapshots", () => {
    expect(averageStorageMb([{ mb: 100 }, { mb: 200 }, { mb: null }]).average).toBe(150);
  });
  it("prorates site reactivation by active days over 30", () => {
    expect(prorationCharge(15, p).amount).toBe(54.5);
    expect(prorationCharge(10, p).amount).toBe(36.33);
  });
  it("applies exclusive and inclusive tax", () => {
    const rule: TaxRule = {
      id: "t",
      name: "GST",
      rate: 18,
      inclusive: false,
      appliesTo: ["site"],
      effectiveFrom: "2026-01-01",
      invoiceLabel: "",
      registration: "",
    };
    const lines = [{ type: "site" as const, description: "", qty: 1, unitPrice: 100, amount: 100 }];
    expect(computeTax(lines, rule).total).toBe(118);
    expect(computeTax(lines, { ...rule, inclusive: true }).tax).toBe(15.25);
  });
});

const v2: PricingVersion = {
  id: "pv-2",
  effectiveFrom: "2026-10-28",
  siteRate: 149,
  freeSites: 2,
  staffRate: 29,
  freeStaff: 1,
  ownerCountsAsUser: true,
  walletBilling: true,
  minRecharge: 199,
  storageFreeMb: 100,
  storageBlockMb: 1024,
  storageBlockRate: 19,
  billingDays: 30,
  createdBy: "t",
  createdAt: "",
  note: "Free forever + pay as you grow (2026)",
};

describe("CuboSites pricing: free forever + pay as you grow", () => {
  it("2 sites free, ₹149 per extra site", () => {
    expect(siteCharge(2, v2).amount).toBe(0);
    expect(siteCharge(5, v2).amount).toBe(447);
  });
  it("owner counts as the one free user; every other user is ₹29", () => {
    // owner only → free; owner + 1 staff → 1 paid; owner + 3 staff → 3 paid
    expect(staffCharge(1, v2).amount).toBe(0);
    expect(staffCharge(2, v2).amount).toBe(29);
    expect(staffCharge(4, v2).amount).toBe(87);
  });
  it("storage: 100 MB free, ₹19 per started GB", () => {
    expect(storageCharge(100, v2).amount).toBe(0);
    expect(storageCharge(101, v2).amount).toBe(19);
    expect(storageCharge(1124, v2).amount).toBe(19);
    expect(storageCharge(1125, v2).amount).toBe(38);
  });
  it("reactivation prorates ₹149 ÷ 30 per day left", () => {
    expect(prorationCharge(15, v2).amount).toBe(74.5);
    expect(prorationCharge(30, v2).amount).toBe(149);
  });
  it("bill lines count the owner and add GST separately (never hardcoded)", () => {
    const lines = buildLines(
      { activeSites: 3, enabledNonOwnerStaff: 1, averageMb: 101, reactivations: [] },
      v2,
    );
    expect(lines.map((l) => l.amount)).toEqual([149, 29, 19]);
    const rule: TaxRule = {
      id: "t",
      name: "GST",
      rate: 18,
      inclusive: false,
      appliesTo: ["site", "staff", "storage"],
      effectiveFrom: "2026-01-01",
      invoiceLabel: "",
      registration: "",
    };
    const t = computeTax(lines, rule);
    expect(t.subtotal).toBe(197);
    expect(t.tax).toBe(35.46);
    expect(t.total).toBe(232.46);
  });
  it("a workspace stays on its pinned version until switched", () => {
    const versions = [{ ...p, id: "pv-1", effectiveFrom: "2025-04-01" }, v2];
    expect(pricingForContractor(versions, { pricingVersionId: "pv-1" }, "2026-11-01").id).toBe(
      "pv-1",
    );
    expect(pricingForContractor(versions, { pricingVersionId: "pv-2" }, "2026-11-01").id).toBe(
      "pv-2",
    );
    // unpinned → whatever is effective on the date
    expect(pricingForContractor(versions, undefined, "2026-11-01").id).toBe("pv-2");
  });
  it("uses the required wording", () => {
    const d = describeVersion(v2);
    expect(d.free).toBe("Free forever: 2 sites · 1 user · 100 MB");
    expect(d.site).toBe("₹149 per extra site / month");
    expect(d.user).toBe("₹29 per extra user / month");
    expect(d.storage).toBe("₹19 per extra GB / month");
  });
});
