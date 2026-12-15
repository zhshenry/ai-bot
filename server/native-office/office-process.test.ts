import { expect, test, vi, afterEach } from "vitest";
import { officeRunner } from "./cli.ts";

afterEach(() => vi.unstubAllEnvs());
test("the actual child process keeps stderr even at exit zero while old run returns stdout", async () => {
  vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", "");
  const runner = officeRunner("welink", process.execPath), args = ["-e", "process.stdout.write('[]');process.stderr.write(JSON.stringify({code:400,message:'synthetic'}))"];
  expect(await runner.runResult(args)).toMatchObject({ stdout: "[]", stderr: '{"code":400,"message":"synthetic"}', exitCode: 0, started: true, cancelled: false, truncated: false });
  expect(await runner.run(args)).toBe("[]");
});
test("the child process retains parameter failure exit codes and cancellation", async () => {
  vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", "");
  const runner = officeRunner("welink", process.execPath);
  expect(await runner.runResult(["-e", "process.stderr.write('--item-id is required');process.exit(106)"])).toMatchObject({ stdout: "", stderr: "--item-id is required", exitCode: 106, started: true });
  expect(await runner.runResult(["-e", "setInterval(()=>{},1000)"], 60)).toMatchObject({ timedOut: true });
});
