import type {
  LongTermBank,
  LongTermEnteredBy,
  LongTermGoals,
  LongTermTopik,
} from "@/features/students/types/long-term-goals";

export type { LongTermGoals };
export type TopikGoals = LongTermTopik;
export type BankGoals = LongTermBank;
export type EnteredBy = LongTermEnteredBy;
export type GoalStatus = NonNullable<LongTermTopik["certificate"]>["status"];
