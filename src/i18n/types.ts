import type { en } from './locales/en';

export type MessageKey = keyof typeof en;
export type MessageCatalog = Record<MessageKey, string>;
export type PartialMessageCatalog = Partial<MessageCatalog>;
export type TranslationParams = Record<string, string | number>;
