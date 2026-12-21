'use strict';

const wcagContrast = require('wcag-contrast');
const { calcAPCA } = require('apca-w3');
const { parseAttributes } = require('./structure');

function normalizeHex(input) {
  if (!input) return null;
  const s = input.trim().toLowerCase();

  const hexMatch = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hexMatch) {
    const raw = hexMatch[1];
    const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
    return `#${full}`;
  }

  const rgbMatch = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgbMatch) {
    const toHex = (n) => Math.min(255, Math.max(0, Math.round(Number(n)))).toString(16).padStart(2, '0');
    return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`;
  }

  return null;
}

function evaluatePair(context, fgRaw, bgRaw) {
  const fg = normalizeHex(fgRaw);
  const bg = normalizeHex(bgRaw);
  if (!fg || !bg) return null;

  const wcagRatio = Number(wcagContrast.hex(fg, bg).toFixed(2));
  const apcaLc = Number(Number(calcAPCA(fg, bg)).toFixed(1));

  return {
    context,
    fg,
    bg,
    wcagRatio,
    wcagAA: wcagRatio >= 4.5,
    wcagAAA: wcagRatio >= 7,
    apcaLc
  };
}

function checkAccessibility(html, cssList) {
  const checks = [];
  const issues = [];
  const contrastPairs = [];

  const htmlMatch = html.match(/<html\b([^>]*)>/i);
  const htmlLang = htmlMatch ? parseAttributes(htmlMatch[1]).lang || '' : '';
  checks.push({ name: 'html_lang', value: htmlLang || null });
  if (!htmlLang) issues.push('У <html> не указан атрибут lang.');

  const headings = [...html.matchAll(/<h([1-6])\b[^>]*>/gi)].map((x) => Number(x[1]));
  checks.push({ name: 'headings_order', value: headings });
  for (let i = 1; i < headings.length; i++) {
    if (headings[i] - headings[i - 1] > 1) {
      issues.push(`Пропущен уровень заголовка: h${headings[i - 1]} -> h${headings[i]}.`);
    }
  }

  const ariaCount = [...html.matchAll(/\baria-[a-z0-9-]+\s*=/gi)].length;
  checks.push({ name: 'aria_attributes_count', value: ariaCount });
  if (ariaCount === 0) issues.push('Не найдено ни одного aria-* атрибута.');

  // Inline-стили
  for (const sm of html.matchAll(/\bstyle\s*=\s*["']([^"']*)["']/gi)) {
    const decls = sm[1];
    const colorM = decls.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
    const bgM = decls.match(/background(?:-color)?\s*:\s*([^;]+)/i);
    if (colorM && bgM) {
      const pair = evaluatePair('inline', colorM[1], bgM[1]);
      if (pair) {
        contrastPairs.push(pair);
        if (!pair.wcagAA) {
          issues.push(
            `Контраст inline (${pair.fg} / ${pair.bg}): WCAG ${pair.wcagRatio}:1 (<4.5:1), APCA ${pair.apcaLc} Lc.`
          );
        }
      }
    }
  }

  // CSS-правила (без разрешения кастомных свойств --* и тем — статическая сверка)
  const combinedCss = cssList.join('\n');
  for (const rm of combinedCss.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
    const selector = rm[1].trim();
    const body = rm[2];
    const colorM = body.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
    const bgM = body.match(/background(?:-color)?\s*:\s*([^;]+)/i);
    if (colorM && bgM) {
      const pair = evaluatePair(selector, colorM[1], bgM[1]);
      if (pair) {
        contrastPairs.push(pair);
        if (!pair.wcagAA) {
          issues.push(
            `Контраст ${selector} (${pair.fg} / ${pair.bg}): WCAG ${pair.wcagRatio}:1 (<4.5:1), APCA ${pair.apcaLc} Lc.`
          );
        }
      }
    }
  }

  checks.push({ name: 'contrast_pairs_checked', value: contrastPairs.length });

  return {
    checks,
    issues,
    contrastPairs: contrastPairs.slice(0, 20)
  };
}

module.exports = { checkAccessibility };