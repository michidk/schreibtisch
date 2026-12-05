import { z } from 'zod';

export const documentSettingsSectionSchema = z.enum([
  'Instructions',
  'Writing style',
  'Metadata',
]);
export const documentSettingsSections = documentSettingsSectionSchema.options;
export type DocumentSettingsSection = z.infer<
  typeof documentSettingsSectionSchema
>;
export const documentSettingsSearchSchema = z.object({
  section: documentSettingsSectionSchema.catch('Instructions'),
});
