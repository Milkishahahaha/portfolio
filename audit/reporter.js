'use strict';

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function printReport(report) {
  console.log('\n=== ОТЧЁТ АУДИТА ПОРТФОЛИО ===');
  console.log(`Цель: ${report.target} (${report.mode})`);

  console.log('\n[SEO]');
  for (const c of report.seo.checks) {
    console.log(`  - ${c.name}: ${Array.isArray(c.value) ? c.value.join(', ') || 'нет' : c.value ?? 'нет'}`);
  }
  for (const issue of report.seo.issues) console.log(`  ! ${issue}`);

  console.log('\n[Доступность]');
  for (const c of report.a11y.checks) {
    console.log(`  - ${c.name}: ${Array.isArray(c.value) ? c.value.join(' -> ') || 'нет' : c.value ?? 'нет'}`);
  }
  for (const p of report.a11y.contrastPairs) {
    console.log(`  * ${p.context}: ${p.fg} на ${p.bg} | WCAG ${p.wcagRatio}:1 | APCA ${p.apcaLc} Lc`);
  }
  for (const issue of report.a11y.issues) console.log(`  ! ${issue}`);

  console.log('\n[Производительность]');
  console.log(`  - запросов/файлов: ${report.performance.requestsCount}`);
  console.log(`  - суммарный размер: ${formatBytes(report.performance.totalBytes)}`);
  if (report.performance.largestFiles.length) {
    console.log(
      `  - самые тяжёлые: ${report.performance.largestFiles
        .map((f) => `${f.name} (${formatBytes(f.bytes)})`)
        .join(', ')}`
    );
  }
  for (const missing of report.performance.missingAssets) {
    console.log(`  ! битый ресурс: ${missing}`);
  }

  console.log('\n[Безопасность]');
  for (const c of report.security.checks) {
    console.log(`  - ${c.name}: ${Array.isArray(c.value) ? c.value.length : c.value}`);
  }
  for (const issue of report.security.issues) console.log(`  ! ${issue}`);
  console.log('');
}

module.exports = { printReport };