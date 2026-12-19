'use strict';
/**
 * Parse the Received: headers of an e-mail into a list of relay hops.
 *
 * JavaScript port of the Python package "mailhops". Each hop records who
 * handed the message over (from), who accepted it (by), the protocol (with),
 * the queue id, the timestamp and the delay relative to the previous hop.
 * No dependencies; works in Node.js 18+ and in browsers.
 */

const CLAUSE_RE = /(?<![\w.-])(from|by|via|with|id|for)\s+/gi;
const BRACKET_RE = /\[(?:IPv6:)?([0-9A-Fa-f:.]+)\]/g;
const BARE_IPV4_RE = /(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])/g;
const DATE_RE = /^(?:[A-Za-z]{3,},?\s*)?(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([+-]\d{4}|[A-Za-z]{1,5})?/;
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// RFC 5322 obsolete zone names, offsets in minutes; unknown names count as UTC
const ZONES = { ut: 0, utc: 0, gmt: 0, z: 0, est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420 };

class Hop {
  constructor(raw) {
    this.raw = raw;
    this.fromHost = null;
    this.fromIp = null;
    this.byHost = null;
    this.withProto = null;
    this.id = null;
    this.forAddr = null;
    /** @type {Date|null} instant of the hop */
    this.timestamp = null;
    /** @type {number|null} UTC offset written in the header, in minutes */
    this.tzOffset = null;
    this.delaySeconds = null;
    this.ips = [];
  }

  /** Timestamp as ISO 8601 with the original offset, e.g. 2026-12-08T19:01:39+01:00 */
  isoTimestamp() {
    return this.timestamp ? formatIso(this.timestamp, this.tzOffset || 0) : null;
  }

  toJSON() {
    return { ...this, timestamp: this.isoTimestamp() };
  }
}

function formatIso(date, offset) {
  const local = new Date(date.getTime() + offset * 60000).toISOString().slice(0, 19);
  const sign = offset < 0 ? '-' : '+';
  const a = Math.abs(offset);
  return `${local}${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

function unfold(value) {
  return String(value).replace(/\s+/g, ' ').trim();
}

/** Remove (possibly nested) parenthesised comments. */
function stripComments(text) {
  let out = '';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth) depth -= 1;
    else if (depth === 0) out += ch;
  }
  return out;
}

/** Return the canonical form of an IPv4/IPv6 address, or null. */
function validIp(candidate) {
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(candidate)) {
    const parts = candidate.split('.');
    const ok = parts.every((p) => (p === '0' || !p.startsWith('0')) && Number(p) <= 255);
    return ok ? parts.join('.') : null;
  }
  if (candidate.includes(':')) {
    try {
      const host = new URL(`http://[${candidate}]/`).hostname; // canonical, e.g. [2001:db8::1]
      return host.slice(1, -1);
    } catch {
      return null;
    }
  }
  return null;
}

function extractIps(text) {
  const found = [];
  const cands = [...text.matchAll(BRACKET_RE)].map((m) => m[1])
    .concat([...text.matchAll(BARE_IPV4_RE)].map((m) => m[1]));
  for (const cand of cands) {
    const ip = validIp(cand);
    if (ip && !found.includes(ip)) found.push(ip);
  }
  return found;
}

/**
 * Parse an RFC 5322 date such as "Tue, 08 Dec 2026 18:02:10 +0000 (UTC)".
 * @returns {{date: Date, offset: number}|null}
 */
function parseDate(text) {
  const m = DATE_RE.exec(stripComments(String(text)).trim());
  if (!m) return null;
  const mon = MONTHS[m[2].toLowerCase()];
  if (mon === undefined) return null;
  let year = Number(m[3]);
  if (m[3].length === 2) year += year < 50 ? 2000 : 1900;
  else if (m[3].length === 3) year += 1900;
  const day = Number(m[1]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Math.min(m[6] ? Number(m[6]) : 0, 59);
  if (hour > 23 || min > 59) return null;
  let offset = 0;
  const zone = m[7] || '';
  if (zone[0] === '+' || zone[0] === '-') {
    offset = (zone[0] === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3, 5)));
  } else if (zone) {
    offset = ZONES[zone.toLowerCase()] ?? 0;
  }
  const utc = Date.UTC(year, mon, day, hour, min, sec);
  const check = new Date(utc);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== mon) return null; // e.g. 31 Feb
  return { date: new Date(utc - offset * 60000), offset };
}

/** Parse the value of one Received: header. */
function parseReceived(value) {
  const raw = unfold(value);
  const cut = raw.lastIndexOf(';');
  const body = cut > 0 ? raw.slice(0, cut) : raw;
  const datePart = cut > 0 ? raw.slice(cut + 1) : '';

  const hop = new Hop(raw);
  if (datePart.trim()) {
    const d = parseDate(datePart);
    if (d) {
      hop.timestamp = d.date;
      hop.tzOffset = d.offset;
    }
  }

  // split the body into clauses ("from X (...)", "by Y", ...)
  const matches = [...body.matchAll(CLAUSE_RE)];
  matches.forEach((m, i) => {
    const key = m[1].toLowerCase();
    const end = i + 1 < matches.length ? matches[i + 1].index : body.length;
    const chunk = body.slice(m.index + m[0].length, end).trim();
    const words = stripComments(chunk).split(/\s+/).filter(Boolean);
    const first = words.length ? words[0].replace(/^[<>;]+|[<>;]+$/g, '') || null : null;
    if (key === 'from') {
      hop.fromHost = first;
      hop.fromIp = extractIps(chunk)[0] || null;
    } else if (key === 'by' && hop.byHost === null) {
      hop.byHost = first;
    } else if (key === 'with' && hop.withProto === null) {
      hop.withProto = first;
    } else if (key === 'id' && hop.id === null) {
      hop.id = first;
    } else if (key === 'for' && hop.forAddr === null) {
      hop.forAddr = first;
    }
  });
  hop.ips = extractIps(body);
  return hop;
}

/** Values of all Received: headers of a raw message, top (newest) first. */
function receivedHeaders(message) {
  const text = typeof message === 'string' ? message : new TextDecoder('latin1').decode(message);
  const head = text.split(/\r?\n\r?\n/, 1)[0];
  return head
    .split(/\r?\n(?=[^ \t])/)
    .filter((line) => /^received[ \t]*:/i.test(line))
    .map((line) => line.slice(line.indexOf(':') + 1));
}

/**
 * Return hops of a raw message (string, Buffer or Uint8Array) in chronological
 * order (first relay first). delaySeconds is the time since the previous hop
 * when both timestamps are known.
 */
function hopsFromMessage(message) {
  const hops = receivedHeaders(message).reverse().map(parseReceived);
  let prev = null;
  for (const hop of hops) {
    if (hop.timestamp && prev) {
      hop.delaySeconds = (hop.timestamp.getTime() - prev.timestamp.getTime()) / 1000;
    }
    if (hop.timestamp) prev = hop;
  }
  return hops;
}

module.exports = { Hop, parseReceived, parseDate, receivedHeaders, hopsFromMessage };
