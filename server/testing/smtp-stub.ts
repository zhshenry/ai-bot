import { createServer, type Socket } from "node:net";

export interface MailStub {
  url: string;
  readonly otp: string;
  calls: string[];
  close(): Promise<void>;
}

export async function startMailStub(): Promise<MailStub> {
  const sockets = new Set<Socket>();
  const calls: string[] = [];
  let otp = "";
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.setEncoding("utf8");
    socket.write("220 fixture.example.test ESMTP\r\n");
    let pending = "", data = false;
    let message: string[] = [];
    socket.on("data", chunk => {
      pending += chunk;
      for (;;) {
        const end = pending.indexOf("\r\n");
        if (end < 0) return;
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (data) {
          if (line !== ".") { message.push(line); continue; }
          otp = /(\d{4}) (\d{4})/.exec(message.join("\n"))?.slice(1).join("") ?? "";
          calls.push("MAIL");
          data = false;
          message = [];
          socket.write("250 accepted\r\n");
        } else if (/^(EHLO|HELO) /i.test(line)) socket.write("250 fixture.example.test\r\n");
        else if (/^(MAIL FROM|RCPT TO|RSET|NOOP)/i.test(line)) socket.write("250 accepted\r\n");
        else if (line === "DATA") { data = true; socket.write("354 end with a dot\r\n"); }
        else if (line === "QUIT") socket.end("221 goodbye\r\n");
        else socket.write("500 unsupported\r\n");
      }
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return {
    url: `smtp://127.0.0.1:${port}`,
    get otp() { return otp; },
    calls,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}
