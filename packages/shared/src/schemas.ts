import { z } from 'zod';

export const strongPassword = z
  .string()
  .min(8, 'At least 8 characters')
  .max(72, 'At most 72 characters')
  .regex(/[A-Za-z]/, 'Must contain a letter')
  .regex(/[0-9]/, 'Must contain a number');

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

export const bdMobile = z
  .string()
  .trim()
  .regex(/^(?:\+?88)?01[3-9]\d{8}$/, 'Invalid Bangladeshi mobile number');

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Required'),
  password: z.string().min(1, 'Required'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Required'),
  newPassword: strongPassword,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const forgotPasswordSchema = z.object({ username: z.string().trim().min(1, 'Required') });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  newPassword: strongPassword,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const adminResetPasswordSchema = z.object({ newPassword: strongPassword });
export type AdminResetPasswordInput = z.infer<typeof adminResetPasswordSchema>;

export const userTypeSchema = z.enum(['ADMIN', 'TEACHER', 'STAFF']);

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9_.-]+$/, 'Letters, numbers, _ . - only'),
  fullName: z.string().trim().min(1, 'Required').max(150),
  email: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)),
  mobile: bdMobile.optional().or(z.literal('').transform(() => undefined)),
  userType: userTypeSchema,
  designation: optionalText(100),
  password: strongPassword,
  roleIds: z.array(z.string().uuid()).min(1, 'Select at least one role'),
  isActive: z.boolean().default(true),
});
export type CreateUserInput = z.input<typeof createUserSchema>;

export const updateUserSchema = createUserSchema.omit({ password: true, username: true }).partial();
export type UpdateUserInput = z.input<typeof updateUserSchema>;

export const roleSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: optionalText(255),
  permissions: z.array(z.string()).default([]),
});
export type RoleInput = z.input<typeof roleSchema>;

export const instituteSchema = z.object({
  name: z.string().trim().min(1, 'Required').max(200),
  nameBn: optionalText(200),
  eiin: optionalText(20),
  instituteCode: optionalText(20),
  address: optionalText(500),
  phone: optionalText(30),
  email: z.string().trim().email().optional().or(z.literal('').transform(() => undefined)),
  website: optionalText(200),
  headTeacherName: optionalText(150),
});
export type InstituteInput = z.input<typeof instituteSchema>;

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  search: z.string().trim().optional(),
});
export type PaginationQuery = z.infer<typeof paginationSchema>;
