import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPayload,
  checkBeforeSave,
  engRequired,
  formFromLatest,
  gradeOptions,
  issueField,
  mergeOptions,
  validateForm,
  type LatestOnboarding,
} from "./onboarding-form";

const latest: LatestOnboarding = {
  id: "s1",
  writtenByStaff: false,
  countryCode: "mm",
  highSchoolGraduationYear: 2020,
  answers: { edu: "hs_grad", goal: "degree", field: ["it"], birth: "2002", grade: "hs_500_549", topik: "0", eng: "", when: "year" },
  contact: { phone: "+95 9 123 456 78", contactBy: "viber", passport: "no" },
  savedUniversities: [
    { universityId: "1", universityName: "A", routeId: "r1", valid: true },
    { universityId: "2", universityName: "B", routeId: "r2", valid: false },
    { universityId: "3", universityName: "C", routeId: "", valid: true },
  ],
};

describe("formFromLatest", () => {
  it("starts empty without a snapshot", () => {
    const { form, dropped } = formFromLatest(null);
    assert.equal(form.phone, "");
    assert.deepEqual(form.saved, []);
    assert.equal(dropped, 0);
  });
  it("prefills from the latest and drops dead and route-less saved rows", () => {
    const { form, dropped } = formFromLatest(latest);
    assert.equal(form.country, "mm");
    assert.equal(form.gradYear, "2020");
    assert.equal(form.phone, "+95 9 123 456 78");
    assert.deepEqual(form.saved, [{ universityId: "1", routeId: "r1" }]);
    assert.equal(dropped, 2);
  });
  it("a legacy snapshot without a country opens with none chosen", () => {
    assert.equal(formFromLatest({ ...latest, countryCode: null }).form.country, "");
  });
});

describe("checkBeforeSave", () => {
  it("returns the parsed answers for a form that is valid (Save must not be blocked by the requestId)", () => {
    const result = checkBeforeSave(formFromLatest(latest).form);
    assert.equal(result.errors, null);
    assert.ok(result.data);
  });
  it("returns the fields to fix, and no data, for an invalid form", () => {
    const result = checkBeforeSave(formFromLatest(null).form);
    assert.equal(result.data, null);
    assert.ok(Object.keys(result.errors ?? {}).length > 0);
  });
});

describe("validateForm", () => {
  it("accepts the prefill of a complete snapshot", () => {
    assert.deepEqual(validateForm(formFromLatest(latest).form), {});
  });
  it("flags every empty required answer", () => {
    const errors = validateForm(formFromLatest(null).form);
    for (const key of ["country", "edu", "goal", "field", "grade", "topik", "when", "passport"])
      assert.equal(errors[key as keyof typeof errors], true, key);
  });
  it("requires English for a bachelor's graduate and a graduation year for a high school graduate", () => {
    const base = formFromLatest(latest).form;
    assert.equal(validateForm({ ...base, edu: "bachelor", grade: "uni_3_0_3_4", gradYear: "" }).eng, true);
    assert.equal(validateForm({ ...base, gradYear: "" }).gradYear, true);
    assert.equal(validateForm({ ...base, gradYear: "9999" }).gradYear, true);
  });
  it("lets Not sure stand only alone, and an empty phone through", () => {
    const base = formFromLatest(latest).form;
    assert.equal(validateForm({ ...base, field: ["any", "it"] }).field, true);
    assert.deepEqual(validateForm({ ...base, phone: "" }), {});
    assert.equal(validateForm({ ...base, phone: "12" }).phone, true);
  });
  it("accepts a legacy grade band only while a birth year is given", () => {
    const base = { ...formFromLatest(latest).form, grade: "top" };
    assert.deepEqual(validateForm(base), {});
    assert.equal(validateForm({ ...base, birth: "" }).grade, true);
  });
});

describe("buildPayload", () => {
  it("sends no graduation year unless she is a high school graduate", () => {
    const base = formFromLatest(latest).form;
    assert.equal(buildPayload(base, "x").highSchoolGraduationYear, 2020);
    assert.equal(buildPayload({ ...base, edu: "diploma" }, "x").highSchoolGraduationYear, null);
  });
  it("trims the phone and keeps an empty one empty", () => {
    const base = formFromLatest(latest).form;
    assert.equal(buildPayload({ ...base, phone: "  " }, "x").contact.phone, "");
  });
});

describe("options", () => {
  it("picks the grade list by education and keeps a legacy band", () => {
    assert.equal(gradeOptions("bachelor", "")[0], "uni_4_5_5_0");
    assert.equal(gradeOptions("hs_grad", "")[0], "hs_550_600");
    assert.equal(gradeOptions("hs_grad", "top").at(-1), "top");
    assert.equal(gradeOptions("hs_grad", "").includes("top"), false);
  });
  it("English is required from bachelor's up", () => {
    assert.equal(engRequired("master"), true);
    assert.equal(engRequired("diploma"), false);
  });
  it("keeps a kept saved school the offer list lacks", () => {
    const merged = mergeOptions([{ universityId: "9", universityName: "Z", routeIds: ["r9"] }], [{ universityId: "1", routeId: "r1" }], latest);
    assert.deepEqual(merged.map((o) => o.universityId), ["9", "1"]);
  });
});

describe("issueField", () => {
  it("maps the server's issue paths to a field", () => {
    assert.equal(issueField(["answers", "grade"]), "grade");
    assert.equal(issueField("answers.field.0"), "field");
    assert.equal(issueField(["highSchoolGraduationYear"]), "gradYear");
    assert.equal(issueField(["contact", "phone"]), "phone");
    assert.equal(issueField(["savedUniversities", 1, "routeId"]), "saved");
    assert.equal(issueField(["nothing"]), null);
  });
});

import { adoptLive, attemptFor, deadRows, type Frozen } from "./onboarding-form";

const opts = [{ universityId: "1", universityName: "A", routeIds: ["r1"] }];
const frozen: Frozen = { latest, options: opts, refreshed: false, changed: false, key: 0 };

describe("attemptFor", () => {
  const ids = () => {
    let n = 0;
    return () => "id" + ++n;
  };
  it("keeps the requestId for a retry of the same answers", () => {
    const first = attemptFor({ id: "open", sig: null }, "a", ids());
    assert.deepEqual(first, { id: "open", sig: "a" });
    assert.equal(attemptFor(first, "a", ids()).id, "open");
  });
  it("makes a new requestId once the answers change", () => {
    const next = attemptFor({ id: "open", sig: "a" }, "b", ids());
    assert.equal(next.id, "id1");
    assert.equal(next.sig, "b");
  });
});

describe("adoptLive", () => {
  const newer = { ...latest, id: "s2", writtenByStaff: true };
  it("ignores the refetch after its own save: base stays the one from open, no banner", () => {
    const out = adoptLive(frozen, null, { latest: newer, options: opts });
    assert.equal(out.frozen, frozen);
    assert.equal(out.frozen.latest?.id, "s1");
    assert.equal(out.frozen.changed, false);
  });
  it("reloads with the banner only after ANSWERS_CHANGED and a new latest", () => {
    assert.equal(adoptLive(frozen, "answers", { latest, options: opts }).frozen, frozen);
    const out = adoptLive(frozen, "answers", { latest: newer, options: opts });
    assert.equal(out.frozen.latest?.id, "s2");
    assert.equal(out.frozen.changed, true);
    assert.equal(out.frozen.key, 1);
    assert.equal(out.awaiting, null);
  });
  it("refreshes only the picker after SAVED_INVALID, keeping the answers", () => {
    const fresh = [{ universityId: "9", universityName: "Z", routeIds: ["r9"] }];
    const out = adoptLive(frozen, "options", { latest: newer, options: fresh });
    assert.equal(out.frozen.options, fresh);
    assert.equal(out.frozen.refreshed, true);
    assert.equal(out.frozen.latest?.id, "s1");
    assert.equal(out.frozen.key, 0);
  });
});

describe("deadRows", () => {
  it("marks saved pairs the list no longer offers", () => {
    assert.deepEqual(
      deadRows([{ universityId: "1", routeId: "r1" }, { universityId: "1", routeId: "x" }, { universityId: "", routeId: "" }], opts),
      [1],
    );
  });
});
