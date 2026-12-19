'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseReceived, parseDate, hopsFromMessage } = require('../src/index.js');

const SAMPLE = [
  'Received: from mx.example.net (mx.example.net [203.0.113.7])',
  '\tby inbox.example.org (Postfix) with ESMTPS id 4AbCdE',
  '\tfor <alice@example.org>; Tue, 08 Dec 2026 18:02:10 +0000 (UTC)',
  'Received: from [10.0.0.5] (helo=laptop)',
  '\tby mx.example.net with ESMTPSA id XYZ; Tue, 08 Dec 2026 18:01:40 +0000',
  'Received: from localhost (localhost [IPv6:::1]) by laptop (Postfix) with ESMTP id 1;',
  ' Tue, 08 Dec 2026 19:01:39 +0100',
  'From: bob@example.net',
  'To: alice@example.org',
  'Subject: hi',
  '',
  'Received: this line is in the body and must be ignored',
  '',
].join('\n');

test('single header', () => {
  const h = parseReceived(
    'from mx.example.net (mx.example.net [203.0.113.7]) by inbox.example.org '
    + '(Postfix) with ESMTPS id 4AbCdE for <alice@example.org>; '
    + 'Tue, 08 Dec 2026 18:02:10 +0000',
  );
  assert.equal(h.fromHost, 'mx.example.net');
  assert.equal(h.fromIp, '203.0.113.7');
  assert.equal(h.byHost, 'inbox.example.org');
  assert.equal(h.withProto, 'ESMTPS');
  assert.equal(h.id, '4AbCdE');
  assert.equal(h.forAddr, 'alice@example.org');
  assert.equal(h.isoTimestamp(), '2026-12-08T18:02:10+00:00');
});

test('message order and delays', () => {
  const hops = hopsFromMessage(SAMPLE);
  assert.equal(hops.length, 3);
  assert.equal(hops[0].byHost, 'laptop');
  assert.equal(hops[0].fromIp, '::1');
  assert.equal(hops[0].delaySeconds, null);
  assert.equal(hops[1].fromIp, '10.0.0.5');
  assert.equal(hops[1].delaySeconds, 1); // 19:01:39+01 -> 18:01:40Z
  assert.equal(hops[2].delaySeconds, 30);
});

test('CRLF line endings and Buffer input', () => {
  const hops = hopsFromMessage(Buffer.from(SAMPLE.replace(/\n/g, '\r\n'), 'latin1'));
  assert.equal(hops.length, 3);
  assert.equal(hops[2].byHost, 'inbox.example.org');
});

test('missing date', () => {
  const h = parseReceived('from a by b with SMTP');
  assert.equal(h.timestamp, null);
  assert.equal(h.byHost, 'b');
});

test('invalid IP ignored', () => {
  const h = parseReceived('from x ([999.1.1.1]) by y; Tue, 08 Dec 2026 18:00:00 +0000');
  assert.equal(h.fromIp, null);
  assert.equal(parseReceived('from x ([01.2.3.4]) by y').fromIp, null);
});

test('IPv6 is normalised', () => {
  const h = parseReceived('from x (x [IPv6:2001:DB8:0:0::1]) by y with ESMTP');
  assert.equal(h.fromIp, '2001:db8::1');
});

test('dates: named zones, comments, two-digit years, invalid days', () => {
  assert.equal(parseDate('Tue, 8 Dec 2026 13:02:10 EST').date.toISOString(), '2026-12-08T18:02:10.000Z');
  assert.equal(parseDate('8 Dec 26 18:02 GMT (comment)').date.toISOString(), '2026-12-08T18:02:00.000Z');
  assert.equal(parseDate('31 Feb 2026 10:00:00 +0000'), null);
  assert.equal(parseDate('not a date'), null);
});

test('JSON keeps the original offset', () => {
  const [hop] = hopsFromMessage('Received: from a by b; Tue, 08 Dec 2026 19:01:39 +0100\n\nbody');
  assert.equal(JSON.parse(JSON.stringify(hop)).timestamp, '2026-12-08T19:01:39+01:00');
});

test('command line, table and --json', () => {
  const bin = path.join(__dirname, '..', 'bin', 'received-hops.js');
  const table = spawnSync(process.execPath, [bin, '-'], { input: SAMPLE, encoding: 'utf8' });
  assert.equal(table.status, 0);
  assert.match(table.stdout, /3 hop\(s\)/);
  assert.match(table.stdout, / 3\. 2026-12-08 18:02:10 \+0000 +30s {2}mx\.example\.net \[203\.0\.113\.7\] -> inbox\.example\.org \(ESMTPS\)/);
  const json = spawnSync(process.execPath, [bin, '--json', '-'], { input: SAMPLE, encoding: 'utf8' });
  assert.equal(json.status, 0);
  assert.equal(JSON.parse(json.stdout)['-'][1].withProto, 'ESMTPSA');
  assert.equal(spawnSync(process.execPath, [bin], { encoding: 'utf8' }).status, 2);
});
