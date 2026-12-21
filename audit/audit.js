#!/usr/bin/env node
'use strict';

const { loadTarget } = require('./source');
const { checkStructureAndSeo } = require('./checks/structure');
const { checkAccessibility } = require('./checks/a11y');
const { printReport } = require('./reporter');

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const target = args.find((a) => !a.startsWith('--'));

  if (!target) {
    console.error('Использование: node audit.js <папка или URL> [--json]');
    process.exit(1);
  }

  try {
    const loaded = await loadTarget(target);
    const { seo, security } = checkStructureAndSeo(loaded.html);
    const a11y = checkAccessibility(loaded.html, loaded.cssList);

    const report = {
      target: loaded.target,
      mode: loaded.mode,
      checkedAt: new Date().toISOString(),
      seo,
      a11y,
      performance: loaded.performance,
      security
    };

    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      printReport(report);
    }
  } catch (err) {
    console.error(`Ошибка аудита: ${err.message}`);
    process.exit(1);
  }
}

main();
