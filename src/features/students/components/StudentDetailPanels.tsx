"use client";
import { useState, type ReactNode } from "react";
import { ChangeOwnerDialog } from "@/features/students/components/ChangeOwnerDialog";
import { channelLabel } from "@/features/students/lib/detail-labels";
import { yangonToday } from "@/features/students/lib/student-workflow";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  StudentDetail,
  StudentOnboarding,
} from "@/features/students/types/detail";
import { useLocale } from "@/providers/locale-provider";
import { useRouteNames } from "@/features/universities/route-names";

const dash = "—";

/** 36.6: the pill that opens a staff profile dialog (outline, like the other staff-acts-for-student pills). */
function ProfilePill({
  label,
  onOpen,
}: {
  label: string;
  onOpen: (element: HTMLElement) => void;
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-auto min-h-9 max-w-full rounded-full px-4 py-1.5 text-sm whitespace-normal"
      onClick={(event) => onOpen(event.currentTarget)}
    >
      {label}
    </Button>
  );
}

/** 36.6: her name, email and city, with the staff edit pill for a signed-up, active student. */
export function ProfileCard({
  profile,
  email,
  canEdit,
  onEdit,
}: {
  profile: StudentDetail["profile"];
  email: string | null;
  canEdit: boolean;
  onEdit: (element: HTMLElement) => void;
}) {
  const { dictionary } = useLocale();
  const t = dictionary.profileForStudent;
  const rows: [string, string][] = [
    [t.card.name, profile.name],
    [t.card.email, email ?? dash],
    [t.card.city, profile.city ?? t.card.cityEmpty],
  ];
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
        <CardTitle>{t.card.title}</CardTitle>
        {canEdit && <ProfilePill label={t.buttons.editProfile} onOpen={onEdit} />}
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {rows.map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt className="text-xs font-semibold text-muted-foreground">{name}</dt>
              <dd className="mt-1 text-sm leading-5 wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

export function OnboardingAnswers({
  onboarding,
  canEdit = false,
  onFill,
}: {
  onboarding: StudentOnboarding | null;
  /** 36.6: a signed-up, active student: the Fill in onboarding pill shows. */
  canEdit?: boolean;
  onFill?: (element: HTMLElement) => void;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const opts: Record<string, Record<string, string>> = s.detailOptions;
  // Own keys only: a code like "constructor" must print as text, not as an inherited function.
  const label = (group: string, code: string | null) => {
    if (!code) return dash;
    const options = Object.hasOwn(opts, group) ? opts[group] : undefined;
    return options && Object.hasOwn(options, code) ? options[code] : code;
  };
  const rows = onboarding && [
    [s.detailLabels.goal, label("goal", onboarding.goal)],
    [s.detailLabels.timing, label("timing", onboarding.timing)],
    [s.detailLabels.education, label("edu", onboarding.education)],
    [
      s.detailLabels.fields,
      onboarding.fields.length
        ? onboarding.fields.map((code) => label("field", code)).join(", ")
        : dash,
    ],
    [s.detailLabels.korean, label("korean", onboarding.korean)],
    [s.detailLabels.english, label("english", onboarding.english)],
    [s.detailLabels.passport, label("passport", onboarding.passport)],
    [s.detailLabels.birthYear, onboarding.birthYear?.toString() ?? dash],
    [s.detailLabels.phone, onboarding.phone ?? dash],
    [s.detailLabels.contactBy, label("contactBy", onboarding.contactBy)],
  ];
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 pb-4">
        <CardTitle>{s.detailOnboarding}</CardTitle>
        {canEdit && onFill && (
          <ProfilePill label={dictionary.profileForStudent.buttons.fillOnboarding} onOpen={onFill} />
        )}
        {onboarding?.latest.writtenByStaff && (
          <p className="w-full text-xs font-semibold text-primary-hover">
            {dictionary.profileForStudent.filledByMeetta}
          </p>
        )}
        {onboarding && (
          <p className="text-xs font-medium text-muted-foreground">
            {s.detailSubmitted.replace(
              "{date}",
              new Intl.DateTimeFormat("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
                timeZone: "Asia/Yangon",
              }).format(new Date(onboarding.submittedAt)),
            )}
          </p>
        )}
      </CardHeader>
      <CardContent>
        {rows ? (
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {rows.map(([name, value]) => (
              <div key={name} className="min-w-0">
                <dt className="text-xs font-semibold text-muted-foreground">
                  {name}
                </dt>
                <dd className="mt-1 text-sm leading-5 wrap-anywhere">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">
            {s.detailOnboardingEmpty}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

export function SavedUniversities({
  items,
}: {
  items: StudentDetail["savedUniversities"];
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const { routes } = useRouteNames();
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{s.detailSaved}</CardTitle>
      </CardHeader>
      <CardContent>
        {items.length ? (
          <ul className="space-y-3">
            {items.map((item, index) => (
              <li key={index}>
                <p className="text-sm font-semibold wrap-anywhere">
                  {item.universityName}
                </p>
                <p className="text-sm text-muted-foreground wrap-anywhere">
                  {item.routeId
                    ? Object.hasOwn(routes, item.routeId)
                      ? routes[item.routeId]
                      : item.routeId
                    : dash}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{s.detailSavedEmpty}</p>
        )}
      </CardContent>
    </Card>
  );
}

export function ContactIntake({
  journey,
  firstChannel,
  fallbackPhone,
  onboarding,
  action,
}: {
  journey: StudentDetail["journey"];
  firstChannel: StudentDetail["firstChannel"];
  fallbackPhone: string | null;
  onboarding: StudentOnboarding | null;
  action?: ReactNode;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const channels: Record<string, string> = s.addChannels;
  const opts: Record<string, Record<string, string>> = s.detailOptions;
  const label = (group: string, code: string | null | undefined) => {
    if (!code) return dash;
    const options = Object.hasOwn(opts, group) ? opts[group] : undefined;
    return options && Object.hasOwn(options, code) ? options[code] : code;
  };
  const h = dictionary.contactHistory;
  const person = journey?.contactPerson;
  const contact = [
    journey?.phone ?? fallbackPhone,
    channelLabel(channels, journey?.contactChannel),
    person && channelLabel(h.options.people, person),
  ]
    .filter(Boolean)
    .join(" · ");
  const rows = [
    [h.rows.contact, contact || dash],
    [
      h.rows.firstChannel,
      channelLabel(h.options.channels, journey?.cameInBy ?? firstChannel) ??
        dash,
    ],
    [
      h.rows.heardFrom,
      channelLabel(h.options.heardFrom, journey?.heardFrom) ?? dash,
    ],
    [s.detailLabels.goal, label("goal", onboarding?.goal)],
    [s.detailLabels.timing, label("timing", onboarding?.timing)],
    [s.detailLabels.education, label("edu", onboarding?.education)],
  ];
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2 pb-4">
        <CardTitle>{dictionary.detailLayout.contactTitle}</CardTitle>
        {action}
      </CardHeader>
      <CardContent>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          {rows.map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt className="text-xs font-semibold text-muted-foreground">
                {name}
              </dt>
              <dd className="mt-1 text-sm leading-5 wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

export function NextActionCard({
  studentId,
  studentName,
  journey,
  readOnly = false,
}: {
  studentId: number;
  studentName: string;
  journey: StudentDetail["journey"];
  /** 16.2: a deactivated student: no owner Change button. */
  readOnly?: boolean;
}) {
  const { dictionary } = useLocale();
  const s = dictionary.students;
  const t = dictionary.studentWorkspace;
  const [ownerOpen, setOwnerOpen] = useState(false);
  if (!journey) return null;
  const due = journey.nextCheck
    ? journey.nextCheck === yangonToday()
      ? t.today
      : new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(journey.nextCheck + "T00:00:00Z"))
    : t.noDate;
  const rows: [string, ReactNode][] = [
    [
      dictionary.detailLayout.actionLabel,
      journey.customAction || s.detailNoAction,
    ],
    [s.detailDue, due],
    [
      s.detailOwner,
      <>
        {journey.owner?.name ?? dash}{" "}
        {!readOnly && (
        <button
          type="button"
          onClick={() => setOwnerOpen(true)}
          className="cursor-pointer rounded-sm font-semibold text-primary-hover underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {s.owner.change}
        </button>
        )}
      </>,
    ],
  ];
  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle>{dictionary.detailLayout.nextTitle}</CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="space-y-4">
          {rows.map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt className="text-xs font-semibold text-muted-foreground">
                {name}
              </dt>
              <dd className="mt-1 text-sm leading-5 wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
        <ChangeOwnerDialog
          studentId={studentId}
          studentName={studentName}
          journey={journey}
          open={ownerOpen}
          onOpenChange={setOwnerOpen}
        />
      </CardContent>
    </Card>
  );
}
