import { z } from 'zod';
import { email, pagination, password, phone, requiredText, searchQuery, text } from './common.js';

export const createMechanicSchema = z.object({
  name: requiredText('Full name', 80),
  email,
  phone,
  specialization: text(80).default(''),
  password,
});

export const updateStaffSchema = z
  .object({
    name: requiredText('Full name', 80),
    phone,
    specialization: text(80),
    isActive: z.boolean(),
  })
  .partial();

export const createCustomerSchema = z.object({
  name: requiredText('Full name', 80),
  email,
  phone,
  address: text(200).default(''),
});

export const listCustomersQuery = pagination.extend({ search: searchQuery });
export const globalSearchQuery = z.object({ q: z.string().trim().min(2, 'Type at least 2 characters').max(80) });
