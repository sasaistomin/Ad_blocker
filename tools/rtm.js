#!/usr/bin/env node
/*
 * Генератор матрицы трассируемости требований (RTM).
 *   источник:  tests/rtm.json  +  ID и названия тестов из tests/*.test.js
 *   результат: tests/RTM.csv (Excel / Google Таблицы) и таблица в tests/README.md
 *
 * Запуск: npm run rtm
 * Тест SMK-10 проверяет, что RTM полна и сгенерированные файлы актуальны.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TESTS = path.join(ROOT, 'tests');
const SUITES = {
  UNIT: 'Unit', SMK: 'Smoke', SAN: 'Sanity', REG: 'Regression', SEC: 'Security', STB: 'Stability', UI: 'UI'
};

/** Все тесты: id → { id, name, file, suite }. */
function collectTests() {
  const out = new Map();
  for (const f of fs.readdirSync(TESTS).filter((x) => x.endsWith('.test.js')).sort()) {
    const src = fs.readFileSync(path.join(TESTS, f), 'utf8');
    for (const m of src.matchAll(/test\('([A-Z]+)-(\d+) ([^']*)'/g)) {
      const id = `${m[1]}-${m[2]}`;
      if (out.has(id)) throw new Error('повтор ID теста ' + id);
      out.set(id, { id, name: m[3], file: 'tests/' + f, suite: SUITES[m[1]] || m[1] });
    }
  }
  return out;
}

function loadRtm() {
  return JSON.parse(fs.readFileSync(path.join(TESTS, 'rtm.json'), 'utf8')).requirements;
}

/** Проблемы трассируемости (пустой массив — всё в порядке). */
function validate(reqs = loadRtm(), tests = collectTests()) {
  const problems = [];
  const used = new Set();
  const reqIds = new Set();
  for (const r of reqs) {
    if (reqIds.has(r.id)) problems.push('повтор требования ' + r.id);
    reqIds.add(r.id);
    if (!r.tests.length && r.status !== 'Вручную') problems.push(`${r.id}: нет тестов, но статус «${r.status}»`);
    for (const t of r.tests) {
      if (!tests.has(t)) problems.push(`${r.id}: ссылка на несуществующий тест ${t}`);
      used.add(t);
    }
  }
  for (const id of tests.keys()) if (!used.has(id)) problems.push(`тест ${id} не привязан ни к одному требованию`);
  return problems;
}

const suitesOf = (r, tests) => [...new Set(r.tests.map((t) => tests.get(t) && tests.get(t).suite).filter(Boolean))];

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** CSV с разделителем «;» и BOM — корректно открывается в Excel с русской локалью. */
function buildCsv(reqs = loadRtm(), tests = collectTests()) {
  const head = ['ID требования', 'Группа', 'Требование', 'Источник', 'Приоритет', 'Наборы тестов', 'ID тестов', 'Названия тестов', 'Кол-во тестов', 'Статус покрытия', 'Примечание'];
  const rows = reqs.map((r) => [
    r.id, r.group, r.title, r.source, r.priority,
    suitesOf(r, tests).join(', '),
    r.tests.join(', '),
    r.tests.map((t) => `${t}: ${tests.get(t) ? tests.get(t).name : '?'}`).join('\n'),
    r.tests.length, r.status, r.note || ''
  ]);
  return '﻿' + [head, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

/** Сводная таблица RTM в Markdown. */
function buildMarkdown(reqs = loadRtm(), tests = collectTests()) {
  const esc = (s) => String(s).replace(/\|/g, '\\|');
  const lines = [
    '| ID | Требование | Приоритет | Наборы | Тесты | Статус |',
    '|---|---|---|---|---|---|'
  ];
  for (const r of reqs) {
    const status = { 'Покрыто': '✅ Покрыто', 'Частично': '🟡 Частично', 'Вручную': '📝 Вручную' }[r.status] || r.status;
    lines.push(`| **${r.id}** | ${esc(r.title)}${r.note ? `<br><sub>${esc(r.note)}</sub>` : ''} | ${r.priority} | ${suitesOf(r, tests).join(', ') || '—'} | ${r.tests.map((t) => '`' + t + '`').join(' ') || '—'} | ${status} |`);
  }
  const by = (s) => reqs.filter((r) => r.status === s).length;
  lines.push('', `**Итого:** требований — ${reqs.length}; покрыто полностью — ${by('Покрыто')}, частично — ${by('Частично')}, вручную — ${by('Вручную')}. Тестов — ${tests.size}, каждый привязан хотя бы к одному требованию.`);
  return lines.join('\n');
}

const START = '<!-- RTM:START (генерируется: npm run rtm) -->';
const END = '<!-- RTM:END -->';

function injectReadme(readme, md) {
  const a = readme.indexOf(START);
  const b = readme.indexOf(END);
  if (a < 0 || b < 0) throw new Error('в tests/README.md нет маркеров RTM');
  return readme.slice(0, a + START.length) + '\n' + md + '\n' + readme.slice(b);
}

module.exports = { collectTests, loadRtm, validate, buildCsv, buildMarkdown, injectReadme, START, END };

if (require.main === module) {
  const problems = validate();
  if (problems.length) {
    console.error('RTM неполна:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  fs.writeFileSync(path.join(TESTS, 'RTM.csv'), buildCsv());
  const readmePath = path.join(TESTS, 'README.md');
  fs.writeFileSync(readmePath, injectReadme(fs.readFileSync(readmePath, 'utf8'), buildMarkdown()));
  console.log('Готово: tests/RTM.csv и таблица в tests/README.md обновлены');
}
