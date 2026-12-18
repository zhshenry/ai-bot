// Normalized events from a trusted adapter only. No vendor wire format is assumed.
export function groupRoute({ tenantId, robotId, botId, allowedGroups }) {
  const valid = value => typeof value === "string" && value.trim() !== "" && value.length <= 256;
  if (![tenantId, robotId, botId].every(valid)) throw new Error("Missing channel identity");
  const seen = new Set();
  return event => {
    if (!event || ![event.eventId, event.groupId, event.senderId].every(valid)
        || event.tenantId !== tenantId || event.robotId !== robotId || !allowedGroups.has(event.groupId)
        || event.senderType !== "user" || event.senderId === robotId
        || !Array.isArray(event.mentions) || !event.mentions.includes(robotId)
        || typeof event.text !== "string" || !event.text.trim()) return;
    const key = JSON.stringify([event.groupId, event.eventId]);
    if (seen.has(key)) return;
    seen.add(key);
    if (seen.size > 1024) seen.delete(seen.values().next().value);
    return {
      botId, text: event.text, senderId: event.senderId,
      replyTo: { tenantId, robotId, groupId: event.groupId, eventId: event.eventId },
    };
  };
}

export function groupResponder(options, { verify, claim, ask, send }) {
  const route = groupRoute(options);
  return async envelope => {
    const message = route(await verify(envelope));
    if (!message) return "ignored";
    const { replyTo, botId, senderId, text } = message;
    if (!await claim(replyTo)) return "duplicate";
    const answer = await ask({ botId, senderId, text, audience: "group", groupId: replyTo.groupId });
    if (!options.allowedGroups.has(replyTo.groupId)) return "revoked";
    if (typeof answer !== "string" || !answer.trim()) return "no-answer";
    try {
      return await send(replyTo, answer) === true ? "accepted" : "unverified";
    } catch { return "unverified"; }
  };
}
