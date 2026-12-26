// Only a single query in this grammar is supported. Unknown syntax, fragments,
// directives, persisted operations and batched documents require a handoff.
export function graphqlRead(body: string | undefined): boolean {
  if (!body || body.length > 65536) return false;
  try {
    const payload = JSON.parse(body);
    if (!payload || typeof payload.query !== "string" || Array.isArray(payload)
      || Object.keys(payload).some(k => !["query", "operationName", "variables"].includes(k))) return false;
    const text: string = payload.query;
    const lexer = /[\s,\uFEFF]+|#[^\r\n]*|[_a-zA-Z][_a-zA-Z0-9]*|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|"(?:[^"\\\r\n]|\\["\\/bfnrt]|\\u[\da-fA-F]{4})*"|[!$():=[\]{}]/y;
    const tokens: string[] = [];
    while (lexer.lastIndex < text.length) {
      const token = lexer.exec(text)?.[0];
      if (!token || tokens.length > 4096) return false;
      if (!/^[\s,#\uFEFF]/.test(token)) tokens.push(token);
    }
    let i = 0;
    const peek = () => tokens[i] ?? "";
    const take = (v: string) => peek() === v && !!++i;
    function need(ok: boolean) { if (!ok) throw Error("Unsupported GraphQL"); }
    function name() {
      need(/^[_a-zA-Z]/.test(peek()) && !peek().startsWith("__"));
      return tokens[i++]!;
    }
    function group(close: string, part: () => void) {
      do { part(); } while (!take(close));
    }
    function value(depth: number) {
      need(depth < 24);
      if (take("$")) name();
      else if (take("[")) group("]", () => value(depth + 1));
      else if (take("{")) group("}", () => { name(); need(take(":")); value(depth + 1); });
      else if (/^[-0-9"]/.test(peek())) JSON.parse(tokens[i++]!);
      else name();
    }
    function fields(depth: number) {
      need(depth < 24 && take("{"));
      group("}", () => {
        name();
        if (take(":")) name();
        if (take("(")) group(")", () => { name(); need(take(":")); value(0); });
        if (peek() === "{") fields(depth + 1);
      });
    }
    let op: string | undefined;
    if (take("query")) {
      if (/^[_a-zA-Z]/.test(peek())) op = name();
      if (take("(")) group(")", () => {
        need(take("$")); name(); need(take(":"));
        const list = take("[");
        name(); take("!");
        if (list) { need(take("]")); take("!"); }
        if (take("=")) value(0);
      });
    }
    fields(0);
    return i === tokens.length && (payload.operationName == null || payload.operationName === op);
  } catch { return false; }
}
