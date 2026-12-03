import assert from "node:assert/strict";
import test from "node:test";
import { publicationChannel, releaseTag, releaseVersion } from "./release-version.mjs";

test("RC and formal tags retain the base version and reject other prerelease formats", () => {
  assert.deepEqual(releaseTag("v0.2.2-rc.1"), { version: "0.2.2-rc.1", base: "0.2.2", rc: "1", prerelease: true });
  assert.equal(releaseVersion("0.2.2").prerelease, false);
  for (const version of ["0.2.2-alpha.1", "0.2.2-beta.1", "0.2.2-rc.0", "0.2.2-rc.01", "00.2.2", "0.2.2-rc.1+changed", "0.2.2-rc.1\n"]) assert.throws(() => releaseVersion(version), undefined, version);
});

test("publication defaults to RC and cannot silently turn an RC into a formal release", () => {
  assert.equal(publicationChannel("0.2.2-rc.1"), true);
  assert.throws(() => publicationChannel("0.2.2"), /default to RC/);
  assert.equal(publicationChannel("0.2.2", { stable: true }), false);
  assert.equal(publicationChannel("0.2.1", { readOnly: true }), false);
  assert.throws(() => publicationChannel("0.2.2-rc.1", { stable: true }), /remain/);
  assert.throws(() => publicationChannel("0.2.2", { prerelease: true }), /require/);
});
