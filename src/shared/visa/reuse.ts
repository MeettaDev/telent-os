// Visa paper reuse (09.0 builds, 11 specifies): source map, bank freshness and the derived status of
// one visa-papers paper. Spec: meetta-v3 docs/features/11-visa.md "Reuse rule" and "Fresh".
// Pure; callers load the inputs under the journey lock. Dates are YYYY-MM-DD (Asia/Yangon).
// Byte-identical in meetta-v3/shared/visa and telent-os/src/shared/visa.

import { yangonToday } from '../checklist/status';

/** The step whose approved evidence a reusable visa paper points at (on the active checklist). */
export const VISA_REUSE_SOURCES: Readonly<Record<string, string>> = {
  passport: 'passport-copy:upload',
  tb: 'tb-test',
  school: 'legalized-papers:stage-embassy',
  identity: 'legalized-papers:stage-embassy',
  topik: 'topik:upload',
  bank: 'bank-balance:upload',
  admission: 'acceptance-tuition',
  tuition: 'tuition-receipt',
  plan: 'study-plan',
};

/** Embassy date (latest visa_appointment), or the request date of a latest more_documents result. */
export type FreshAnchor = { embassyDate: string } | { requestDate: string };

const addDays = (day: string, days: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** First issue date that is still fresh: 30 days before the anchor date. */
export const freshFrom = (anchorDate: string): string => addDays(anchorDate, -30);

/** Embassy: within 30 days before and not after the embassy date. More documents: 30 days before the request, not after today. */
export function bankFresh(issuedOn: string | null, anchor: FreshAnchor | null, today: string): boolean {
  if (issuedOn === null || anchor === null) return false;
  if ('embassyDate' in anchor) return issuedOn >= freshFrom(anchor.embassyDate) && issuedOn <= anchor.embassyDate;
  return issuedOn >= freshFrom(anchor.requestDate) && issuedOn <= today;
}

/** The fresh-date anchor: a latest more_documents result's date, else the latest embassy appointment's date. */
export function anchorOf(input: { moreDocumentsAt: string | Date | null; embassyAt: string | Date | null }): FreshAnchor | null {
  if (input.moreDocumentsAt !== null) return { requestDate: yangonToday(new Date(input.moreDocumentsAt)) };
  if (input.embassyAt !== null) return { embassyDate: yangonToday(new Date(input.embassyAt)) };
  return null;
}

const anchorDate = (anchor: FreshAnchor | null) =>
  anchor === null ? null : 'embassyDate' in anchor ? anchor.embassyDate : anchor.requestDate;

export type ReuseRef = { attemptId: string } | { recordId: string };
/** What the server loaded about one reusable paper's source step on the active checklist. */
export type ReuseFacts = {
  /** The source step (null: not on the active checklist). */
  step: { status: string } | null;
  /** bank: the bank-certificate paper on bank-balance:upload, its newest reviewed attempt and issue date. */
  bank: { approved: boolean; attemptId: string | null; issuedOn: string | null } | null;
  /** admission: the latest admission_certificate record. */
  admissionRecordId: string | null;
  approvedAttemptId: string | null;
  latestAttemptId: string | null;
};

/** A paper's reuse source: the bank rule, admission from the record, else the approved attempt, then the latest. */
export function pickReuseSource(code: string, f: ReuseFacts): PaperInput['source'] {
  if (!f.step) return null;
  if (code === 'bank')
    return f.bank?.approved && f.bank.attemptId ? { approved: true, ref: { attemptId: f.bank.attemptId }, issuedOn: f.bank.issuedOn } : null;
  if (f.step.status !== 'completed') return { approved: false, ref: { attemptId: '' }, issuedOn: null };
  if (code === 'admission') return f.admissionRecordId ? { approved: true, ref: { recordId: f.admissionRecordId }, issuedOn: null } : null;
  const attemptId = f.approvedAttemptId ?? f.latestAttemptId;
  return attemptId ? { approved: true, ref: { attemptId }, issuedOn: null } : null;
}

export type PaperStatus = 'to_do' | 'checking' | 'changes_requested' | 'approved';

export type PaperInput = {
  code: string;
  /** task_papers.config.reuseEarlierEvidence */
  reuse: boolean;
  /** task_papers.config.requiresFreshIssueDate (the bank certificate) */
  requiresFreshIssueDate: boolean;
  /** visa-papers is completed: nothing is re-derived until it reopens. */
  stepCompleted: boolean;
  /** The latest visa_result when it is more_documents. */
  moreDocuments: { recordedAt: string; paperCodes: readonly string[]; message: string } | null;
  /** The latest visa-papers attempt holding this paper, with its 08 status and latest issued_on. */
  /** sentAt and moreDocuments.recordedAt: ISO strings from Date.toISOString() (compared as text). */
  own: { status: 'checking' | 'changes_requested' | 'approved'; sentAt: string; issuedOn: string | null } | null;
  /** The source's state on the active checklist ("Approved means" in the spec table). */
  source: { approved: boolean; ref: ReuseRef; issuedOn: string | null } | null;
  anchor: FreshAnchor | null;
  today: string;
};

export type DerivedPaper = {
  status: PaperStatus;
  reusedFrom?: { source: string } & ({ attemptId: string } | { recordId: string });
  renewal?: { issuedOn: string | null; freshFrom: string | null };
  feedback?: { message: string; reasons: ['other'] };
};

/** First match wins: step completed, flagged by the Embassy, own attempts, reused, To do. */
export function derivePaperStatus(p: PaperInput): DerivedPaper {
  const sourceKey = VISA_REUSE_SOURCES[p.code];
  const source = p.reuse && sourceKey !== undefined && p.source?.approved ? { key: sourceKey, ...p.source } : null;
  const fresh = (issuedOn: string | null) => !p.requiresFreshIssueDate || bankFresh(issuedOn, p.anchor, p.today);
  const from = anchorDate(p.anchor);
  const renewal = (issuedOn: string | null) => ({ issuedOn, freshFrom: from === null ? null : freshFrom(from) });
  const reused = (s: { key: string; ref: ReuseRef }): DerivedPaper => ({ status: 'approved', reusedFrom: { source: s.key, ...s.ref } });

  if (p.stepCompleted) return p.own === null && source ? reused(source) : { status: 'approved' };

  const flagged = p.moreDocuments;
  if (flagged && flagged.paperCodes.includes(p.code) && !(p.own && p.own.sentAt > flagged.recordedAt))
    return { status: 'changes_requested', feedback: { message: flagged.message, reasons: ['other'] } };

  if (p.own) {
    if (p.own.status === 'approved' && !fresh(p.own.issuedOn)) return { status: 'to_do', renewal: renewal(p.own.issuedOn) };
    return { status: p.own.status };
  }

  if (source) return fresh(source.issuedOn) ? reused(source) : { status: 'to_do', renewal: renewal(source.issuedOn) };
  return { status: 'to_do' };
}
