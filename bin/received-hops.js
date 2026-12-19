#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const { hopsFromMessage } = require('../src/index.js');
const { version } = require('../package.json');

const USAGE = `usage: received-hops [--json] FILE.eml [FILE.eml ...]   ('-' reads stdin)

Show the relay path of an e-mail from its Received headers.`;

function fmtDelay(sec) {
  if (sec === null || sec === undefined) return '-';
  const a = Math.abs(sec);
  if (a < 120) return `${sec.toFixed(0)}s`;
  if (a < 7200) return `${(sec / 60).toFixed(1)}m`;
  return `${(sec / 3600).toFixed(1)}h`;
}

function fmtTime(hop) {
  const iso = hop.isoTimestamp();
  if (!iso) return '?';
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} ${iso.slice(19).replace(':', '')}`;
}

function main(argv, out = process.stdout, err = process.stderr) {
  const files = [];
  let json = false;
  for (const a of argv) {
    if (a === '--json') json = true;
    else if (a === '--version') { out.write(`received-hops ${version}\n`); return 0; }
    else if (a === '-h' || a === '--help') { out.write(`${USAGE}\n`); return 0; }
    else if (a.startsWith('--')) { err.write(`unknown option ${a}\n${USAGE}\n`); return 2; }
    else files.push(a);
  }
  if (!files.length) { err.write(`${USAGE}\n`); return 2; }

  const result = {};
  for (const path of files) {
    let data;
    try {
      data = fs.readFileSync(path === '-' ? 0 : path);
    } catch (e) {
      err.write(`received-hops: ${path}: ${e.message}\n`);
      return 1;
    }
    const hops = hopsFromMessage(data);
    if (json) { result[path] = hops; continue; }
    out.write(`== ${path}: ${hops.length} hop(s)\n`);
    hops.forEach((h, i) => {
      out.write(`${String(i + 1).padStart(2)}. ${fmtTime(h).padEnd(25)} ${fmtDelay(h.delaySeconds).padStart(7)}  `
        + `${h.fromHost || '?'} [${h.fromIp || '-'}] -> ${h.byHost || '?'} (${h.withProto || '-'})\n`);
    });
  }
  if (json) out.write(`${JSON.stringify(result, null, 2)}\n`);
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { main };
