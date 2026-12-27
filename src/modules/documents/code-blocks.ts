import { common, createLowlight } from 'lowlight';

export const codeBlockOptions = {
  defaultLanguage: null,
  lowlight: createLowlight(common),
};

export const codeLanguageOptions = [
  { value: 'plaintext', label: 'Plain text' },
  ...codeBlockOptions.lowlight
    .listLanguages()
    .filter((language) => language !== 'plaintext')
    .sort()
    .map((language) => ({
      value: language,
      label: language,
    })),
];
