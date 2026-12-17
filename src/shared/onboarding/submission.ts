import { z } from 'zod';
import { countryCodes, educationCodes, fieldCodes, topikCodes } from './index';
import {
  gradeCodes,
  highSchoolGradeCodes,
  universityGradeCodes,
} from './grades';

export const submissionAnswersSchema = z
  .object({
    edu: z.enum(educationCodes),
    goal: z.enum(['degree', 'job', 'scholar', 'fast', 'family']),
    field: z
      .array(z.enum(fieldCodes))
      .min(1)
      .max(3)
      .refine((fields) => new Set(fields).size === fields.length)
      .refine((fields) => !fields.includes('any') || fields.length === 1),
    birth: z
      .string()
      .regex(/^\d{4}$/)
      .refine((value) => {
        const age = new Date().getFullYear() - Number(value);
        return age >= 10 && age < 100;
      })
      .or(z.literal('')),
    grade: z.enum(gradeCodes),
    topik: z.enum(topikCodes),
    eng: z.enum(['none', 'daily', 'class', 'cert', '']),
    when: z.enum(['asap', 'year', 'slow']),
  })
  .superRefine((answers, ctx) => {
    const graduate = answers.edu === 'bachelor' || answers.edu === 'master';
    if (graduate && !answers.eng)
      ctx.addIssue({
        code: 'custom',
        path: ['eng'],
        message: 'English level is required',
      });
  });

export const contactSchema = z.object({
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d ()-]{7,30}$/)
    .or(z.literal('')),
  contactBy: z.enum(['', 'phone', 'viber', 'telegram', 'whatsapp']),
  passport: z.enum(['pe', 'pj', 'pv', 'no', 'unk']),
});
export type OnboardingContact = z.infer<typeof contactSchema>;
export const savedUniversitySchema = z.object({
  universityId: z.string().regex(/^\d+$/),
  routeId: z.string().min(1).max(30),
});
export type SavedUniversity = z.infer<typeof savedUniversitySchema>;
// At most 3, and each university once (decision 19). The messages are the API error codes.
const savedUniversitiesSchema = z
  .array(savedUniversitySchema)
  .max(3, 'saved_limit')
  .refine(
    (list) =>
      new Set(list.map((item) => item.universityId)).size === list.length,
    'saved_duplicate',
  );
const graduationYearSchema = z.number().int().min(1900);

export const saveSubmissionSchema = z
  .object({
    requestId: z.uuid(),
    countryCode: z.enum(countryCodes),
    highSchoolGraduationYear: graduationYearSchema.nullable(),
    answers: submissionAnswersSchema,
    contact: contactSchema,
    savedUniversities: savedUniversitiesSchema.default([]),
  })
  .superRefine(({ answers, highSchoolGraduationYear }, ctx) => {
    const validGraduationYear =
      answers.edu === 'hs_grad'
        ? highSchoolGraduationYear !== null &&
          highSchoolGraduationYear <= new Date().getFullYear()
        : highSchoolGraduationYear === null;
    if (!validGraduationYear) {
      ctx.addIssue({
        code: 'custom',
        path: ['highSchoolGraduationYear'],
        message: 'Choose a valid graduation year for your education',
      });
    }

    const university = ['diploma', 'bachelor', 'master'].includes(answers.edu);
    const options: readonly string[] = university
      ? universityGradeCodes
      : highSchoolGradeCodes;
    const legacy =
      answers.birth !== '' && ['top', 'mid'].includes(answers.grade);
    if (!options.includes(answers.grade) && !legacy) {
      ctx.addIssue({
        code: 'custom',
        path: ['answers', 'grade'],
        message: 'Choose a grade range for your education',
      });
    }
  });
export type SaveSubmission = z.infer<typeof saveSubmissionSchema>;
export const savedSubmissionSchema = z.object({
  id: z.string(),
  countryCode: z.enum(countryCodes).nullable().optional(),
  highSchoolGraduationYear: graduationYearSchema.nullable().optional(),
  answers: submissionAnswersSchema,
  contact: contactSchema,
  savedUniversities: savedUniversitiesSchema.default([]),
});
export type SavedSubmission = z.infer<typeof savedSubmissionSchema>;
