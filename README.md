# received-hops

Show the relay path of an e-mail. `received-hops` reads the `Received:` headers
of an `.eml` file and lists every hop in chronological order: sending host, its
IP, receiving host, protocol and the delay since the previous hop.

JavaScript port of the Python package [mailhops](https://pypi.org/project/mailhops/).
No dependencies, Node.js 18+ (the parser also runs in browsers).

## Install

```
npm install received-hops
```

## Command line

```
$ npx received-hops message.eml
== message.eml: 3 hop(s)
 1. 2026-12-08 19:01:39 +0100       -  localhost [::1] -> laptop (ESMTP)
 2. 2026-12-08 18:01:40 +0000      1s  [10.0.0.5] [10.0.0.5] -> mx.example.net (ESMTPSA)
 3. 2026-12-08 18:02:10 +0000     30s  mx.example.net [203.0.113.7] -> inbox.example.org (ESMTPS)

$ npx received-hops --json message.eml    # machine-readable output
$ cat message.eml | npx received-hops -   # read from stdin
```

## API

```js
const fs = require('node:fs');
const { hopsFromMessage, parseReceived } = require('received-hops');

for (const hop of hopsFromMessage(fs.readFileSync('message.eml'))) {
  console.log(hop.fromHost, hop.fromIp, '->', hop.byHost, hop.delaySeconds);
}

parseReceived('from a.example (a.example [192.0.2.1]) by b.example; Tue, 08 Dec 2026 18:00:00 +0000');
```

Each hop has `fromHost`, `fromIp`, `byHost`, `withProto`, `id`, `forAddr`,
`timestamp` (a `Date`), `tzOffset` (minutes), `delaySeconds`, `ips` and `raw`.
`JSON.stringify(hop)` writes the timestamp as ISO 8601 with the original offset.

## Notes

- `Received:` headers below your own servers can be forged by the sender; only
  hops added by servers you trust are reliable.
- Clauses inside comments (`(...)`) are ignored when reading host names, but IP
  addresses in comments (`[203.0.113.7]`) are extracted.
- Unknown time zone names are read as UTC.

## Tests

```
npm test
```

## Contact

Maintainer: Adrian Wilczynski,
[adrian.wilczynski.d2@research.strp.space](mailto:adrian.wilczynski.d2@research.strp.space).
Please read the [code of conduct](CODE_OF_CONDUCT.md) before contributing.

## License

MIT
