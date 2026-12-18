// Normalized events from a trusted adapter only. No vendor wire format is assumed.
export function groupRoute({ tenantId, robotId, botId, allowedGroups }) {
  const seen = new Set();
  return event => {
    if (event.tenantId !== tenantId || event.robotId !== robotId || !allowedGroups.has(event.groupId)
        || event.senderType !== "user" || !event.senderId || event.senderId === robotId
        || !Array.isArray(event.mentions) || !event.mentions.includes(robotId)
        || !event.eventId || typeof event.text !== "string" || !event.text.trim()) return;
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
