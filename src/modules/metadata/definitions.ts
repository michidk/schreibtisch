import { z } from 'zod';

export const metadataTypeSchema = z.enum(['text', 'date', 'number', 'image']);
export const propertyDefinitionSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine(
      (key) => !['__proto__', 'constructor', 'prototype'].includes(key),
      'Choose another property name',
    ),
  description: z.string().trim().max(500).default(''),
  type: metadataTypeSchema,
});
export type PropertyDefinition = z.infer<typeof propertyDefinitionSchema>;
export const propertySettingsSchema = z.object({
  revision: z.number().int().positive(),
  fields: z
    .array(propertyDefinitionSchema)
    .max(100)
    .superRefine((fields, context) => {
      const names = new Set<string>();
      fields.forEach((field, index) => {
        const name = field.key.toLowerCase();
        if (names.has(name))
          context.addIssue({
            code: 'custom',
            message: 'Property names must be unique',
            path: [index, 'key'],
          });
        names.add(name);
      });
    }),
});
export const resolvedPropertiesSchema = z.array(
  propertyDefinitionSchema.extend({ projectId: z.string().nullable() }),
);
