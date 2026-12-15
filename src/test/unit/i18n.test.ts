import * as assert from 'node:assert/strict';
import {
  DEFAULT_LOCALE,
  LOCALES,
  formatMessage,
  getLocale,
  getSupportedLocales,
  initI18n,
  resolveLocale,
  setLocale,
  t,
  type MessageKey,
} from '../../i18n';

function extractPlaceholders(template: string): string[] {
  const matches = [...template.matchAll(/\{([a-zA-Z0-9_]+)\}/gu)];
  return matches.map((match) => match[1]).sort();
}

suite('i18n', () => {
  teardown(() => {
    setLocale(DEFAULT_LOCALE);
  });

  test('resolves supported VS Code language tags and falls back to English', () => {
    assert.equal(resolveLocale('en'), 'en');
    assert.equal(resolveLocale('en-US'), 'en');
    assert.equal(resolveLocale('en_GB'), 'en');

    assert.equal(resolveLocale('zh-cn'), 'zh-cn');
    assert.equal(resolveLocale('zh-CN'), 'zh-cn');
    assert.equal(resolveLocale('zh_CN'), 'zh-cn');
    assert.equal(resolveLocale('zh-Hans'), 'zh-cn');
    assert.equal(resolveLocale('zh-Hans-CN'), 'zh-cn');
    assert.equal(resolveLocale('zh'), 'zh-cn');

    assert.equal(resolveLocale('ja'), 'ja');
    assert.equal(resolveLocale('ja-JP'), 'ja');
    assert.equal(resolveLocale('ja_JP'), 'ja');

    assert.equal(resolveLocale('fr'), 'en');
    assert.equal(resolveLocale('de-DE'), 'en');
    assert.equal(resolveLocale(''), 'en');
    assert.equal(resolveLocale(undefined), 'en');
  });

  test('switches active locale via initI18n and setLocale', () => {
    assert.equal(getLocale(), 'en');

    assert.equal(initI18n('zh-CN'), 'zh-cn');
    assert.equal(getLocale(), 'zh-cn');
    assert.equal(t('common.openOutput'), '打开输出');

    assert.equal(initI18n('ja-JP'), 'ja');
    assert.equal(getLocale(), 'ja');
    assert.equal(t('common.openOutput'), '出力を開く');

    assert.equal(initI18n('ko'), 'en');
    assert.equal(getLocale(), 'en');
    assert.equal(t('common.openOutput'), 'Open Output');
  });

  test('formats named placeholders and preserves unknown placeholders', () => {
    assert.equal(
      formatMessage('Exit code {code} in {file}', { code: 1, file: 'a.mio' }),
      'Exit code 1 in a.mio',
    );
    assert.equal(
      formatMessage('Keep {missing} intact', { other: 'x' }),
      'Keep {missing} intact',
    );
  });

  test('provides complete translations and matching placeholders for every locale', () => {
    const locales = getSupportedLocales();
    assert.deepEqual(locales, ['en', 'zh-cn', 'ja']);

    const englishKeys = Object.keys(LOCALES.en) as MessageKey[];
    assert.ok(englishKeys.length > 0);

    for (const locale of locales) {
      const catalog = LOCALES[locale];
      for (const key of englishKeys) {
        const value = catalog[key];
        assert.equal(
          typeof value,
          'string',
          `missing translation for ${locale}.${key}`,
        );
        assert.notEqual(
          value.trim(),
          '',
          `empty translation for ${locale}.${key}`,
        );
        assert.deepEqual(
          extractPlaceholders(value),
          extractPlaceholders(LOCALES.en[key]),
          `placeholder mismatch for ${locale}.${key}`,
        );
      }
    }
  });
});
