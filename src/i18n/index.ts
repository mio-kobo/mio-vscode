import { en } from './locales/en';
import { ja } from './locales/ja';
import { zhCn } from './locales/zh-cn';
import type {
  MessageKey,
  PartialMessageCatalog,
  TranslationParams,
} from './types';

export type { MessageCatalog, MessageKey, PartialMessageCatalog, TranslationParams } from './types';

export const DEFAULT_LOCALE = 'en' as const;

// 注册表驱动的多语言映射：新增语言只需在 locales/ 下添加翻译文件并在此注册即可。
export const LOCALES = {
  en,
  'zh-cn': zhCn,
  ja,
} as const satisfies Record<string, PartialMessageCatalog>;

export type SupportedLocale = keyof typeof LOCALES;

// 将常见语言标签或地区变体映射到受支持的语言包。
const LOCALE_ALIASES: Readonly<Record<string, SupportedLocale>> = {
  zh: 'zh-cn',
  'zh-hans': 'zh-cn',
  'zh-sg': 'zh-cn',
  jp: 'ja',
};

let currentLocale: SupportedLocale = DEFAULT_LOCALE;

function isSupportedLocale(value: string): value is SupportedLocale {
  return Object.prototype.hasOwnProperty.call(LOCALES, value);
}

/**
 * 将 VS Code 语言标签（如 `zh-CN`、`ja-JP`、`en-US`）规范化为受支持的语言；
 * 不支持的语言统一回退到英文 (`en`)。
 */
export function resolveLocale(rawLanguage?: string): SupportedLocale {
  const normalized = (rawLanguage ?? '').trim().toLowerCase().replace(/_/gu, '-');
  if (normalized === '') {
    return DEFAULT_LOCALE;
  }
  if (isSupportedLocale(normalized)) {
    return normalized;
  }
  const directAlias = LOCALE_ALIASES[normalized];
  if (directAlias !== undefined) {
    return directAlias;
  }

  // 逐级剥离地区/脚本子标签（例如 `zh-hans-cn` -> `zh-hans` -> `zh`、`ja-jp` -> `ja`）。
  const parts = normalized.split('-').filter((part) => part !== '');
  for (let length = parts.length - 1; length >= 1; length -= 1) {
    const prefix = parts.slice(0, length).join('-');
    if (isSupportedLocale(prefix)) {
      return prefix;
    }
    const prefixAlias = LOCALE_ALIASES[prefix];
    if (prefixAlias !== undefined) {
      return prefixAlias;
    }
  }

  return DEFAULT_LOCALE;
}

export function initI18n(vscodeLanguage?: string): SupportedLocale {
  currentLocale = resolveLocale(vscodeLanguage);
  return currentLocale;
}

export function setLocale(locale: SupportedLocale): void {
  currentLocale = locale;
}

export function getLocale(): SupportedLocale {
  return currentLocale;
}

export function getSupportedLocales(): SupportedLocale[] {
  return Object.keys(LOCALES) as SupportedLocale[];
}

export function formatMessage(
  template: string,
  params?: TranslationParams,
): string {
  if (params === undefined) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/gu, (match, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, key)) {
      return match;
    }
    return String(params[key]);
  });
}

/**
 * 根据当前语言返回本地化文案；若当前语言缺少该键，则回退到英文。
 */
export function t(key: MessageKey, params?: TranslationParams): string {
  const catalog: PartialMessageCatalog = LOCALES[currentLocale];
  const template = catalog[key] ?? LOCALES[DEFAULT_LOCALE][key];
  return formatMessage(template, params);
}
