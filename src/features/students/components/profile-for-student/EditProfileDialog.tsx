"use client";
import { useId, useState } from "react";
import { updateStudentProfile } from "@/app/(workspace)/students/profile-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StudentDialogFrame } from "@/features/students/components/StudentDialogFrame";
import { useLocale } from "@/providers/locale-provider";
import { useProfileForStudentWrite } from "./useProfileForStudentWrite";

const NAME_MAX = 255;
const CITY_MAX = 120;

/** 36.6: staff edit a signed-up student's name and city. Mount per open; the id is fixed at the click. */
export function EditProfileDialog({
  studentId,
  profile,
  onClose,
  returnFocus,
}: {
  studentId: number;
  profile: { name: string; city: string | null };
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.profileForStudent.edit;
  const id = useId();
  const [initial] = useState(profile);
  const [name, setName] = useState(initial.name);
  const [city, setCity] = useState(initial.city ?? "");
  const [touched, setTouched] = useState(false);
  const cleanName = name.trim();
  const cleanCity = city.trim();
  const nameError = cleanName === "" ? t.nameRequired : cleanName.length > NAME_MAX ? t.nameLong : "";
  const cityError = cleanCity === "" ? t.cityRequired : cleanCity.length > CITY_MAX ? t.cityLong : "";
  const { submit, isPending, error } = useProfileForStudentWrite(
    () => updateStudentProfile({ studentId, name: cleanName, city: cleanCity }),
    () => t.toast,
    onClose,
  );

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (nameError || cityError || isPending) return;
    void submit();
  }

  const formId = id + "form";
  return (
    <StudentDialogFrame
      title={t.title.replace("{name}", () => initial.name)}
      description={t.description}
      busy={isPending}
      onClose={onClose}
      returnFocus={returnFocus}
      footer={
        <>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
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
      <form id={formId} noValidate className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8" onSubmit={onSubmit}>
        <fieldset disabled={isPending} aria-busy={isPending} className="min-w-0 space-y-5">
          <div className="space-y-2">
            <label htmlFor={id + "name"} className="text-sm font-semibold">
              {t.name}
            </label>
            <Input
              id={id + "name"}
              value={name}
              autoComplete="off"
              aria-invalid={touched && !!nameError}
              aria-describedby={touched && nameError ? id + "name-err" : undefined}
              onChange={(event) => setName(event.target.value)}
            />
            {touched && nameError && (
              <p id={id + "name-err"} role="alert" className="text-sm text-destructive">
                {nameError}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <label htmlFor={id + "city"} className="text-sm font-semibold">
              {t.city}
            </label>
            <Input
              id={id + "city"}
              value={city}
              autoComplete="off"
              aria-invalid={touched && !!cityError}
              aria-describedby={touched && cityError ? id + "city-err" : undefined}
              onChange={(event) => setCity(event.target.value)}
            />
            {touched && cityError && (
              <p id={id + "city-err"} role="alert" className="text-sm text-destructive">
                {cityError}
              </p>
            )}
          </div>
        </fieldset>
      </form>
    </StudentDialogFrame>
  );
}
