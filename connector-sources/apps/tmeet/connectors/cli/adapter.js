export default (operation, input) => {
  if (operation === "login-label") {
    return ["authorize url", "authorization url", "login url", "授权链接"].includes(input.label)
  }
  if (operation === "read-plan") {
    const commands = {
      upcoming: ["meeting", "list"], ended: ["meeting", "list-ended"], search: ["meeting", "search"],
      details: ["meeting", "get"], recordings: ["record", "search"], invitees: ["meeting", "invitees-list"],
      participants: ["report", "participants"], minutes: ["record", "content"], todos: ["record", "content"],
      transcript: ["record", "content"]
    }
    const command = commands[input.action]
    if (!command) throw new Error("Unsupported meeting query")
    const fields = ["material", "target", "when", "paragraph", "query", "size", "token", "compact"]
      .filter(field => input.fields.includes(field))
    return fields.includes("size") ? { command, fields, pageSize: 5 } : { command, fields }
  }
  if (operation === "read-result") {
    const schedule = ["meeting_info_list", "meeting_list", "meetings"]
    const expected = {
      upcoming: schedule, ended: schedule, search: schedule,
      minutes: ["minutes", "smart_minutes"], todos: ["todos"], transcript: ["transcript"],
      recordings: ["recordings"], participants: ["participants"], invitees: ["invitees"]
    }[input.action] || []
    const match = input.candidates.find(candidate => candidate.fields.some(field => expected.includes(field)))
    const selected = match || input.candidates.find(candidate => candidate.present) || input.candidates[0]
    return selected ? selected.name : null
  }
  throw new Error("Unknown meeting operation")
}
