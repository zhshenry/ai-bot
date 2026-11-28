export function exitAfterFlush(code: number): void {
  process.exitCode = code;
}

/** `ai-bot status | head` closes the pipe early: that ends the output, it is not a crash. */
export function endQuietlyOnClosedPipe(): void {
  for (const stream of [process.stdout, process.stderr]) {
    stream.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") throw error;
      process.exit(process.exitCode ?? 0);
    });
  }
}
