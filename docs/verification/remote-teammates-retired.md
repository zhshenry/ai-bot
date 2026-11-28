# Retired remote Bot API teammates

Run the regression against an isolated fake-engine server:

```sh
pnpm exec vitest run server/routes/remote-teammates.test.ts server/retired-remote-teammates.e2e.test.ts
```

The fixture creates its own saved teammate credentials and work records, plus
a loopback remote endpoint. List, add, check and remove return 410 with
`code: "remote_teammates_retired"`, make no remote request, and leave both files
unchanged. Ordinary local bot listing remains available.

In an isolated renderer, open Settings → BOT and search for remote teammates.
The section, form and search result must be absent, with no request to
`/api/remote-teammates`. Local coordination uses its existing regression tests.
