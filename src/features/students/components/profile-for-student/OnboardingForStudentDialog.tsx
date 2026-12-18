"use client";
import { useId, useMemo, useRef, useState } from "react";
import { saveOnboardingForStudent } from "@/app/(workspace)/students/profile-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { useLocale } from "@/providers/locale-provider";
import { FieldBlock, CheckChoices, RadioChoices, SelectChoice } from "./OnboardingChoices";
import { SavedUniversityRows } from "./SavedUniversityRows";
import {
  MAX_FIELDS,
  checkBeforeSave,
  contactByOptions,
  countryOptions,
  eduOptions,
  engOptions,
  engRequired,
  fieldOptions,
  formFromLatest,
  goalOptions,
  gradeOptions,
  issueField,
  mergeOptions,
  validateForm,
  passportOptions,
  topikOptions,
  whenOptions,
  type FieldKey,
  type Frozen,
  type Awaiting,
  type Attempt,
  adoptLive,
  attemptFor,
  deadRows,
  type LatestOnboarding,
  type OnboardingForm,
  type SavedUniversityOption,
} from "./onboarding-form";
import { useProfileForStudentWrite, type ProfileWriteResult } from "./useProfileForStudentWrite";

type Props = {
  studentId: number;
  studentName: string;
  /** Her latest snapshot, live: a new id (she or someone saved meanwhile) reloads the form from it. */
  latest: LatestOnboarding | null;
  options: SavedUniversityOption[];
  onClose: () => void;
  returnFocus: () => void;
};

/**
 * 36.6: staff fill in the student's onboarding. Mount per open. What it sends is frozen at open; a real
 * conflict (ANSWERS_CHANGED, SAVED_INVALID) asks for a reload, the dialog's own save never does.
 */
export function OnboardingForStudentDialog(props: Props) {
  const [frozen, setFrozen] = useState<Frozen>(() => ({ latest: props.latest, options: props.options, refreshed: false, changed: false, key: 0 }));
  const [awaiting, setAwaiting] = useState<Awaiting>(null);
  const next = adoptLive(frozen, awaiting, props);
  if (next.frozen !== frozen) setFrozen(next.frozen);
  if (next.awaiting !== awaiting) setAwaiting(next.awaiting);
  return <OnboardingForm key={frozen.key} {...props} frozen={frozen} onConflict={setAwaiting} />;
}

type Failure = Extract<ProfileWriteResult, { ok: false }>;

function OnboardingForm({ studentId, studentName, frozen, onConflict, onClose, returnFocus }: Props & { frozen: Frozen; onConflict: (kind: Awaiting) => void }) {
  const { latest, changed, refreshed } = frozen;
  const { dictionary } = useLocale();
  const t = dictionary.profileForStudent.onboarding;
  const fieldErrors: Record<string, string> = dictionary.profileForStudent.fieldErrors;
  const fieldNames: Record<string, string> = t.labels;
  const detail: Record<string, Record<string, string>> = dictionary.students.detailOptions;
  const own: Record<string, Record<string, string>> = dictionary.profileForStudent.options;
  const id = useId();

  // Everything the dialog sends is frozen at open: her snapshot, its id and the picker's list.
  const [start] = useState(() => formFromLatest(latest));
  const options = useMemo(
    () => (refreshed ? frozen.options : mergeOptions(frozen.options.map((o) => ({ ...o })), start.form.saved, latest)),
    [refreshed, frozen.options, start.form.saved, latest],
  );
  const [form, setForm] = useState<OnboardingForm>(start.form);
  const [touched, setTouched] = useState(false);
  const [serverFields, setServerFields] = useState<Partial<Record<FieldKey, true>>>({});
  const [legacyGrade] = useState(["top", "mid"].includes(start.form.grade) ? start.form.grade : "");
  const [legacyEdu] = useState(start.form.edu);
  const attempt = useRef<Attempt>({ id: crypto.randomUUID(), sig: null });
  const formEl = useRef<HTMLFormElement>(null);
  const body = useRef<Parameters<typeof saveOnboardingForStudent>[0] | null>(null);

  const label = (group: string, code: string) => {
    const list = Object.hasOwn(detail, group) ? detail[group] : undefined;
    return list && Object.hasOwn(list, code) ? list[code] : code;
  };
  const ownLabel = (group: string, code: string) => {
    const list = Object.hasOwn(own, group) ? own[group] : undefined;
    return list && Object.hasOwn(list, code) ? list[code] : code;
  };

  const { submit, isPending, error } = useProfileForStudentWrite(
    () => {
      if (!body.current) throw new Error("no body");
      return saveOnboardingForStudent(body.current);
    },
    (replayed) => (replayed ? t.toastReplayed : t.toast),
    onClose,
  );

  const dead = refreshed ? deadRows(form.saved, options) : [];
  const shown: Partial<Record<FieldKey, true>> = touched ? { ...validateForm(form), ...(dead.length ? { saved: true as const } : {}), ...serverFields } : {};
  const set = <K extends keyof OnboardingForm>(key: K, value: OnboardingForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setServerFields({});
  };
  function setEdu(edu: string) {
    // A grade band of another education no longer applies.
    setForm((prev) => ({ ...prev, edu, grade: gradeOptions(edu, legacyGrade).includes(prev.grade) ? prev.grade : "" }));
    setServerFields({});
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (isPending) return;
    // One requestId per open, kept for a retry of the same answers; new answers after a failure get a new one.
    const result = checkBeforeSave(form);
    if (!result.data || dead.length) {
      // The first field to fix comes into view and takes focus (the errors render after this tick).
      setTimeout(() => {
        const box = formEl.current?.querySelector('[role="alert"]')?.parentElement;
        const target = box?.querySelector<HTMLElement>("input:not(:disabled), select, button");
        (target ?? box)?.scrollIntoView({ block: "center" });
        target?.focus({ preventScroll: true });
      }, 0);
      return;
    }
    attempt.current = attemptFor(attempt.current, JSON.stringify(form), () => crypto.randomUUID());
    body.current = { ...result.data, requestId: attempt.current.id, studentId, baseSubmissionId: latest?.id ?? null };
    const failure: Failure | null = await submit();
    if (!failure) return;
    if (failure.code === "REQUEST_REUSED") attempt.current = { id: crypto.randomUUID(), sig: null };
    if (failure.code === "ANSWERS_CHANGED") onConflict("answers");
    if (failure.code === "SAVED_INVALID") onConflict("options");
    if (failure.code === "INVALID" && failure.issues) {
      const marked: Partial<Record<FieldKey, true>> = {};
      for (const issue of failure.issues) {
        const key = issueField(issue.path);
        if (key) marked[key] = true;
      }
      setServerFields(marked);
    }
  }

  const err = (key: FieldKey) => (shown[key] ? fieldErrors[key] : undefined);
  const serverNames = Object.keys(serverFields).map((key) => fieldNames[key] ?? key);
  const message = error && serverNames.length ? `${error} ${t.check.replace("{fields}", serverNames.join(", "))}` : error;
  const formId = id + "form";
  const needEng = engRequired(form.edu);
  const grades = gradeOptions(form.edu, legacyGrade);

  return (
    <StudentDialogFrame
      title={t.title.replace("{name}", () => studentName)}
      description={t.description}
      busy={isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {message && (
            <p role="alert" className="text-sm text-destructive">
              {message}
            </p>
          )}
          <div className="flex flex-wrap gap-3 sm:gap-4">
            <Button type="submit" form={formId} className="h-11 px-5 sm:px-10" disabled={isPending}>
              {isPending ? t.saving : t.save}
            </Button>
            <Button type="button" variant="outline" className="h-11 border-primary/80 px-5 sm:px-10" disabled={isPending} onClick={onClose}>
              {t.cancel}
            </Button>
          </div>
        </>
      }
    >
      <form ref={formEl} id={formId} noValidate className="min-h-0 space-y-6 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8" onSubmit={(event) => void onSubmit(event)}>
        {(changed || start.dropped > 0 || !latest) && (
          <div role="status" className="space-y-1 rounded-xl border border-primary/40 bg-primary-tint px-4 py-3 text-sm">
            {changed && <p>{t.changed}</p>}
            {start.dropped > 0 && <p>{t.dropped.replace("{count}", String(start.dropped))}</p>}
            {!latest && <p>{t.emptyStart}</p>}
          </div>
        )}
        <fieldset disabled={isPending} aria-busy={isPending} className="min-w-0 space-y-6">
          <section className="space-y-4">
            <h3 className="text-base font-bold">{t.sections.about}</h3>
            <FieldBlock group id={id + "country"} label={t.labels.country} error={err("country")}>
              <RadioChoices name={id + "country"} options={countryOptions} value={form.country} labelOf={(c) => ownLabel("country", c)} onChange={(v) => set("country", v)} />
            </FieldBlock>
            <FieldBlock group id={id + "edu"} label={t.labels.edu} error={err("edu")}>
              <RadioChoices name={id + "edu"} options={eduOptions(legacyEdu)} value={form.edu} labelOf={(c) => label("edu", c)} onChange={setEdu} />
            </FieldBlock>
            {form.edu === "hs_grad" && (
              <FieldBlock id={id + "year"} label={t.labels.gradYear} error={err("gradYear")}>
                <Input id={id + "year"} inputMode="numeric" maxLength={4} value={form.gradYear} aria-invalid={!!shown.gradYear} aria-describedby={shown.gradYear ? id + "year-err" : undefined} onChange={(e) => set("gradYear", e.target.value.replace(/\D/g, ""))} />
              </FieldBlock>
            )}
            <FieldBlock id={id + "grade"} label={t.labels.grade} error={err("grade")}>
              <SelectChoice
                id={id + "grade"}
                value={form.grade}
                options={grades}
                blank={t.choose}
                labelOf={(c) => (c === legacyGrade ? t.legacyGrade.replace("{label}", ownLabel("grade", c)) : ownLabel("grade", c))}
                invalid={!!shown.grade}
                describedBy={shown.grade ? id + "grade-err" : undefined}
                onChange={(v) => set("grade", v)}
              />
            </FieldBlock>
            <FieldBlock id={id + "birth"} label={t.labels.birth} help={t.birthHelp} error={err("birth")}>
              <Input id={id + "birth"} inputMode="numeric" maxLength={4} value={form.birth} aria-invalid={!!shown.birth} aria-describedby={id + "birth-help" + (shown.birth ? " " + id + "birth-err" : "")} onChange={(e) => set("birth", e.target.value.replace(/\D/g, ""))} />
            </FieldBlock>
          </section>

          <section className="space-y-4">
            <h3 className="text-base font-bold">{t.sections.study}</h3>
            <FieldBlock group id={id + "goal"} label={t.labels.goal} error={err("goal")}>
              <RadioChoices name={id + "goal"} options={goalOptions} value={form.goal} labelOf={(c) => label("goal", c)} onChange={(v) => set("goal", v)} />
            </FieldBlock>
            <FieldBlock group id={id + "field"} label={t.labels.field} help={t.fieldHelp} error={err("field")}>
              <CheckChoices options={fieldOptions} value={form.field} max={MAX_FIELDS} alone="any" labelOf={(c) => label("field", c)} onChange={(v) => set("field", v)} />
            </FieldBlock>
            <FieldBlock group id={id + "when"} label={t.labels.when} error={err("when")}>
              <RadioChoices name={id + "when"} options={whenOptions} value={form.when} labelOf={(c) => label("timing", c)} onChange={(v) => set("when", v)} />
            </FieldBlock>
          </section>

          <section className="space-y-4">
            <h3 className="text-base font-bold">{t.sections.language}</h3>
            <FieldBlock id={id + "topik"} label={t.labels.topik} error={err("topik")}>
              <SelectChoice id={id + "topik"} value={form.topik} options={topikOptions} blank={t.choose} labelOf={(c) => label("korean", c)} invalid={!!shown.topik} describedBy={shown.topik ? id + "topik-err" : undefined} onChange={(v) => set("topik", v)} />
            </FieldBlock>
            <FieldBlock id={id + "eng"} label={t.labels.eng} error={err("eng")}>
              <SelectChoice id={id + "eng"} value={form.eng} options={engOptions} blank={needEng ? t.choose : t.engNone} labelOf={(c) => label("english", c)} invalid={!!shown.eng} describedBy={shown.eng ? id + "eng-err" : undefined} onChange={(v) => set("eng", v)} />
            </FieldBlock>
          </section>

          <section className="space-y-4">
            <h3 className="text-base font-bold">{t.sections.contact}</h3>
            <FieldBlock id={id + "phone"} label={t.labels.phone} help={t.phoneHelp} error={err("phone")}>
              <Input id={id + "phone"} type="tel" inputMode="tel" autoComplete="off" value={form.phone} aria-invalid={!!shown.phone} aria-describedby={id + "phone-help" + (shown.phone ? " " + id + "phone-err" : "")} onChange={(e) => set("phone", e.target.value)} />
            </FieldBlock>
            <FieldBlock group id={id + "by"} label={t.labels.contactBy} error={err("contactBy")}>
              <RadioChoices name={id + "by"} options={["", ...contactByOptions]} value={form.contactBy} labelOf={(c) => (c ? label("contactBy", c) : t.noContactBy)} onChange={(v) => set("contactBy", v)} />
            </FieldBlock>
            <FieldBlock group id={id + "passport"} label={t.labels.passport} error={err("passport")}>
              <RadioChoices name={id + "passport"} options={passportOptions} value={form.passport} labelOf={(c) => label("passport", c)} onChange={(v) => set("passport", v)} />
            </FieldBlock>
          </section>

          <section className="space-y-4">
            <FieldBlock group id={id + "saved"} label={t.labels.saved} help={t.savedHelp} error={err("saved")}>
              <SavedUniversityRows idPrefix={id} rows={form.saved} options={options} invalid={!!shown.saved} dead={dead} onChange={(v) => set("saved", v)} />
            </FieldBlock>
          </section>
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
