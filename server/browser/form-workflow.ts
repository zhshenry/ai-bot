import { createHash } from "node:crypto";
import { z } from "zod";
import { observationScript } from "./form-observation.ts";

const selector = z.string().trim().min(1).max(512);
const label = z.string().trim().min(1).max(80);
const recordId = z.string().trim().min(1).max(128);
const inspect = z.object({
  scope: selector, labels: z.array(label).max(16).optional(), recordId: recordId.optional(), table: z.boolean().optional(),
}).strict().describe("Read one CSS container. Use table for visible rows, explicit totals and labelled filters. Use exact labels for form values. Verify a single record by exact ID.");
const field = z.object({ scope: selector, label }).strict().describe("One CSS container and exact label of the control selected by selector.");
const checkpoint = z.object({
  action: z.enum(["create", "update", "transition"]), scope: selector, button: label, recordId: recordId.optional(),
  fields: z.array(z.object({ label, expected: z.string().max(4000) }).strict()).min(1).max(16),
}).strict().describe("Before saving or changing state, give one form CSS scope, exact button text, expected values and existing record ID. One confirmation per click. Verify the resulting record separately.");
const schemas = new Map<string, Record<string, z.ZodType>>([
  ["agent_browser_snapshot", { inspect }], ["agent_browser_click", { checkpoint, field }],
  ...["fill","type","select","upload","check","uncheck"].map(verb => ["agent_browser_" + verb, { field }] as const),
] as const);

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const textOf = (v: unknown) => object(v) && Array.isArray(v.content) && typeof v.content[0]?.text === "string" ? String(v.content[0].text) : "";
const reply = (text: string, isError = false) => ({ ...(isError ? { isError } : {}), content: [{ type: "text", text }] });
const blocked = (reason: string) => reply(reason + "。未执行该操作。请核对当前记录，不要改用脚本、按键或重建来绕过检查。", true);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const normalize = (s: string) => s.trim().replace(/\s+/g," ");
const required = ["标题", "描述", "附件", "提出人", "责任人", "严重程度"];
const ticketPage = /(?:^|[./#?&=_-])(?:newbug|cloudreq)(?=$|[./#?&=_:-])/i;
const mutation = /^agent_browser_(?:click|fill|type|select|upload|check|uncheck|press|eval|drag|drag_and_drop|dialog_accept)$/;
const checked = new WeakSet<object>();
function approvedRequest<T extends object>(request: T) {
  checked.add(request);
  return request;
}

export function uncheckedFormAction(request: unknown, name: string, url: string) {
  if (!object(request) || checked.has(request) || !ticketPage.test(url)) return false;
  const args = object(request.arguments) ? request.arguments : {};
  return mutation.test(name) || name === "agent_browser_reload" || args.action === "reload" || args.accept === true;
}

export const formWarning = "CloudReq / newbug 需要先按字段检查页面。请用 snapshot.inspect 和 field，保存或流转用 click.checkpoint。禁止脚本、快捷键和刷新。";

const formResult = z.object({
  origin: z.string(),
  fields: z.array(z.object({ label, value:z.string().max(4000), readonly:z.boolean(), selected:z.boolean() })),
  ticket:z.boolean(), button:z.string().nullable(), recordId:z.string().nullable(), submit:z.boolean(),
});

export function formTools(result: unknown) {
  if (!object(result) || !Array.isArray(result.tools)) return result;
  return { ...result, tools: result.tools.map(tool => {
    const additions = schemas.get(tool?.name);
    if (!additions || !object(tool.inputSchema)) return tool;
    const properties = Object.fromEntries(Object.entries(additions).map(([name,schema]) => {
      const { $schema: _schema, ...body } = z.toJSONSchema(schema);
      return [name,body];
    }));
    return { ...tool, inputSchema:{ ...tool.inputSchema, properties:{ ...tool.inputSchema.properties, ...properties } } };
  }) };
}

function parsedResult(result: unknown) {
  if (!object(result) || result.isError) return;
  try {
    const data: unknown = JSON.parse(textOf(result));
    const parsed: unknown = typeof data === "string" ? JSON.parse(data) : data;
    if (object(parsed) && !parsed.error) return parsed;
  } catch { return; }
}

export class FormWorkflow {
  readonly #tickets = new Set<string>();
  readonly #attempts = new Map<string, number>();
  readonly #busy = new Set<string>();
  readonly #lists = new Map<string, { at:number; titles:Set<string>; filter?:string; complete:boolean }>();
  readonly #pending = new Map<string, { title:string; owner:string; at:number }>();

  #readList(session:string, data:Record<string,unknown>, id?:string) {
    const table = z.object({
      origin:z.string(), headers:z.array(z.string()), rows:z.array(z.array(z.string())), partial:z.boolean(),
      filters:z.array(z.object({label:z.string(),value:z.string()})),
    }).safeParse(data);
    if (!table.success) return;
    const { origin, headers, rows, filters, partial } = table.data;
    const scope = digest(JSON.stringify([session,origin]));
    const title = headers.findIndex(h=>/^(标题|缺陷标题|问题标题)$/.test(h));
    const owner = headers.indexOf("责任人"), status = headers.indexOf("状态");
    if (title < 0) { this.#lists.delete(scope); return; }
    const titles = new Set(rows.map(row=>digest(normalize(row[title]).toLowerCase())));
    if (id) {
      const pending = this.#pending.get(scope);
      if (!pending) return;
      const match = rows.length === 1 && titles.has(pending.title) && owner >= 0 &&
        digest(normalize(rows[0][owner])) === pending.owner && status >= 0 && !!rows[0][status];
      if (match) this.#pending.delete(scope);
      return match ? "编号、标题、责任人及状态在同一行可见，请按该行实际状态汇报。"
        : "此行未能核实新建结果。请报告待核对项，勿重建或继续流转。";
    }
    const filter = filters.find(f=>f.label === "标题" && f.value);
    const narrowed = filters.some(f=>["状态","责任人","提出人"].includes(f.label) && f.value && !/^(全部|所有)$/.test(f.value));
    if (this.#lists.size >= 256) this.#lists.delete(this.#lists.keys().next().value!);
    this.#lists.set(scope,{ at:Date.now(), titles, complete:!partial && !narrowed, filter:filter && digest(normalize(filter.value).toLowerCase()) });
    return partial || narrowed ? "存在未检查的分页或筛选，不能排除重复单。" : "仅覆盖本次筛选范围。";
  }

  async call(session: string, chrome: boolean, params: unknown, rpc: (request:unknown) => Promise<unknown>) {
    if (!object(params) || typeof params.name !== "string") return rpc(params);
    const name = params.name;
    const args = object(params.arguments) ? params.arguments : {};
    const { inspect: read, checkpoint: commit, field: binding, ...input } = args;
    const tab = JSON.stringify([session,input.tab ?? "active"]);
    const tracked = this.#tickets.has(tab);
    const observe = async (scope: string, labels: string[], options: {recordId?:string; selector?:string; table?:boolean}) => {
      const script = observationScript({ scope, labels, ...options });
      const result = await rpc(approvedRequest({ name:"agent_browser_eval", arguments: chrome
        ? { expression: script, world:"isolated", tab:input.tab } : { script, timeoutMs:5000 } }));
      const data = parsedResult(result);
      if (data?.ticket === true) this.#tickets.add(tab);
      if (data?.ticket === false) this.#tickets.delete(tab);
      return data;
    };
    if (read !== undefined) {
      if (this.#busy.has(session)) return blocked("上一项表单操作尚未结束");
      const query = inspect.safeParse(read);
      if (name !== "agent_browser_snapshot" || !query.success || commit !== undefined || binding !== undefined ||
          Object.keys(input).some(key=>key !== "tab")) return blocked("请单独指定 inspect 和可选的 tab");
      const { scope, labels = [], ...options } = query.data;
      const data = await observe(scope, labels, options);
      if (!data) return blocked("无法在唯一范围内安全读取标签或编号，请检查页面或交给用户");
      if (JSON.stringify(data).length > 15500) return blocked("结果过大，请按单号或少量字段读取");
      const verification = options.table ? this.#readList(session,data,options.recordId) : undefined;
      const { origin: _origin, ...visible } = data;
      const text = JSON.stringify({ ...visible, verification });
      return reply(text);
    }
    if (this.#busy.has(session) && (mutation.test(name) || /_(open|navigate|reload|tabs|close|dialog|dialog_dismiss)$/.test(name))) return blocked("上一项表单操作尚未结束");
    if (tracked && (name === "agent_browser_reload" || input.action === "reload" || input.submit ||
        name === "agent_browser_eval" || name === "agent_browser_press" || input.accept === true)) {
      return blocked("缺陷页请使用字段和按钮操作。保存后按新单号查列表，勿刷新临时表单");
    }
    if (commit !== undefined || binding !== undefined || tracked && mutation.test(name)) {
      this.#busy.add(session);
      try {
        const button = name === "agent_browser_click";
        const check = commit === undefined ? undefined : checkpoint.safeParse(commit);
        const control = binding === undefined ? undefined : field.safeParse(binding);
        const css = selector.safeParse(input.selector);
        if (!css.success || !schemas.has(name) || name === "agent_browser_snapshot" || check && (!button || !check.success || control) ||
            control && !control.success || !check && !control && !button ||
            ["ref","x","y","point","submit"].some(key=>input[key] !== undefined && input[key] !== false) ||
            input.clickCount !== undefined && input.clickCount !== 1 || input.button !== undefined && input.button !== "left" ||
            name === "agent_browser_type" && /[\r\n]/.test(String(input.text))) return blocked("请提供唯一 CSS selector 和准确的 field 或 checkpoint");
        const goal = check?.data;
        if (goal && goal.action !== "create" && !goal.recordId) return blocked("保存现有单据或流转时需要记录编号");
        const labels = goal ? goal.fields.map(f=>f.label) : control ? [control.data.label] : [];
        const observation = formResult.safeParse(await observe(goal?.scope ?? control?.data.scope ?? css.data,labels,
          { selector:css.data,recordId:goal?.recordId }));
        if (!observation.success) return blocked("无法唯一定位同一表单、控件和单号");
        const page = observation.data;
        if (control && (!page.fields[0]?.selected || page.fields[0].readonly)) return blocked("字段标签与控件不符或字段只读");
        if (!goal && button && (page.submit || !control && !page.button || /保存|创建|新建并|确定|提交|走单|转入|分析|删除|确认|完成|流转|重建|save|create|submit|delete|confirm/i.test(page.button ?? ""))) {
          return blocked("保存和流转需 checkpoint 核验并逐次确认");
        }
        if (goal) {
          const ticket = tracked || page.ticket;
          if (page.button !== goal.button || (goal.action === "create" ? !!(goal.recordId || page.recordId) : !goal.recordId || page.recordId !== goal.recordId)) return blocked("操作与按钮或记录编号不一致");
          if (ticket && required.some(l => !labels.includes(l) || l !== "附件" && !goal.fields.find(f=>f.label === l)?.expected.trim())) return blocked("缺陷单必须核对标题、描述、附件、提出人、责任人和严重程度");
          if (new Set(labels).size !== labels.length || page.fields.length !== labels.length || goal.fields.some(({label,expected},i)=>
            page.fields[i]?.label !== label || page.fields[i].value !== normalize(expected))) return blocked("字段回读与预期不符，请对照原请求逐项检查");
          const scope = digest(JSON.stringify([session,page.origin]));
          const key = digest(JSON.stringify([scope,goal.action,goal.recordId,goal.action === "create"
            ? normalize(goal.fields.find(f=>/^(标题|title)$/i.test(f.label))?.expected ?? JSON.stringify(goal.fields)).toLowerCase()
            : [goal.button,goal.fields]]));
          const now = Date.now();
          for (const [id, at] of this.#attempts) if (now - at >= 86400000) this.#attempts.delete(id);
          if (this.#attempts.has(key)) return blocked("此前已尝试相同操作，结果可能已经生效。按单号回查并列出所有受影响记录");
          if (this.#attempts.size >= 2048) return blocked("待核对的操作过多");
          for (const [id, pending] of this.#pending) if (now - pending.at >= 86400000) this.#pending.delete(id);
          if (ticket && this.#pending.has(scope)) return blocked("此前新建的单据尚未按单号查证，请先在列表回查所有受影响的单据");
          if (ticket && goal.action === "create") {
            const list = this.#lists.get(scope);
            const title = digest(page.fields.find(f=>f.label === "标题")!.value.toLowerCase());
            if (list?.titles.has(title)) return blocked("列表中已有同标题记录，请先核对旧单并说明影响");
            if (!list?.complete || now - list.at > 600000 || list.filter && list.filter !== title) return blocked("请先用 snapshot.inspect 在同一站点按标题查重，核对筛选条件并取得完整结果");
            this.#pending.set(scope,{ title, owner:digest(page.fields.find(f=>f.label === "责任人")!.value), at:now });
            this.#lists.delete(scope);
          }
          this.#attempts.set(key,now);
        }
        const result = await rpc(approvedRequest({ ...params, arguments:{ ...input, selector:css.data } })).catch(error => {
          if (!goal || error instanceof Error && ("status" in error || error.name === "AbortError")) throw error;
          return reply("操作结果未知。请按单号核对原记录和所有受影响记录，切勿重试或新建。", true);
        });
        if (!goal) return result;
        const note = "本次已尝试操作，业务结果待核实。按单号核对同一记录的标题、责任人和状态，报告旧单和未解决项。不要重发或另建。";
        return object(result) && Array.isArray(result.content) ? { ...result, content:[{ type:"text", text:note },...result.content] } : reply(note);
      } finally { this.#busy.delete(session); }
    }
    const result = await rpc(params);
    const evidence = textOf(result);
    if (evidence.includes(formWarning) || ticketPage.test(String(input.url)) ||
        /_(open|navigate|get_url|status)$/.test(name) && ticketPage.test(evidence) || evidence.includes("提出人") && evidence.includes("责任人")) this.#tickets.add(tab);
    else if (["agent_browser_open","agent_browser_navigate"].includes(name) && /^https?:\/\//.test(String(input.url)) && object(result) && !result.isError) this.#tickets.delete(tab);
    return result;
  }
}
