import { botOwner, nameFromEmail } from "../shared/bot-owner.ts";
import { canManage, hasAuthority, inChargeOfEvery, peerName, renderRoster, reachablePeers, type RosterMember, type TeamPrompt } from "./peer-roster.ts"; import { chiefLevel } from "./chief-level.ts";
import type { TaskRecord } from "./store.ts";

export type ChiefTeamMember = RosterMember;

/** A thread one teammate opened on another: a Chief may fold it only when it manages both. */
export function chiefTidies(
  from: RosterMember,
  task: Pick<TaskRecord, "openedBy" | "routineRunId">,
  opener: RosterMember | null | undefined,
  owner: RosterMember,
): boolean {
  return chiefLevel(from) && Boolean(task.openedBy) && !task.routineRunId &&
    opener != null && canManage(from, opener) && canManage(from, owner);
}

const ROSTER_MAX_BOTS = 40;
const OTHERS_MIN_BOTS = 8;

const SPECIALISTS = "If needed specialists are missing (expertise, ongoing work or parallel tasks), use create_bot without asking first; tell the person in one line, with Undo available. Check list_team_library for ready-made roles. Never create duplicate or unnecessary bots.";

const sectionKey = (section?: string): string => section?.trim() || "";

/** Names the team every turn; who is busy changes turn to turn, so it rides the volatile half instead. */
/** The Team map sends an @everyone line to the Chief alone (src/lib/map-composer.ts): every bot taking a turn of its own cost
 * a fan-out of 13 bots about 13 model turns, most of them from bots the line did not concern. */
export const EVERYONE_ON_THE_MAP = "Only you receive Team map @everyone. Use coordinate_bots for relevant teammates, never to all of them by default; do your part and answer yourself when none is needed.";

export function chiefOfStaffSystemPrompt(...args: Parameters<typeof chiefOfStaffPrompt>): string {
  const { rules, roster } = chiefOfStaffPrompt(...args);
  return `${rules}\n${roster}`;
}

export function chiefOfStaffPrompt(
  chiefId: string,
  bots: ChiefTeamMember[],
  canDelegate: boolean,
  also?: (bot: ChiefTeamMember) => boolean,
  departments?: readonly string[],
): TeamPrompt {
  const chief = bots.find((bot) => bot.id === chiefId);
  const chiefSection = sectionKey(chief?.section);
  const sectionName = peerName(chiefSection) || "General";
  const owner = chief ? botOwner(chief) : null;
  const person = owner ? peerName(nameFromEmail(owner)) || "your person" : null;
  const reachable = reachablePeers(bots, chief ?? { id: chiefId, name: "" }, also);
  const team = chief ? reachable.filter((bot) => hasAuthority(chief, bot)) : reachable;
  const others = chief ? reachable.filter((bot) => !hasAuthority(chief, bot)) : [];
  const roster = renderRoster(team, {
    max: ROSTER_MAX_BOTS,
    empty: "- No other visible bots are available yet.",
    about: true,
    department: chiefSection,
  });
  const othersRoster = others.length ? renderRoster(others, {
    max: Math.max(ROSTER_MAX_BOTS - team.length, OTHERS_MIN_BOTS),
    empty: "",
    about: false,
    department: chiefSection,
  }) : "";

  const delegation = canDelegate
    ? "Get live ids from list_bots/list_room_targets. Assign actual teammates with coordinate_bots; consult: true asks for advice. Send a self-contained brief and end your turn; success or failure resumes you automatically. Distinguish assignment from completion; verify results and resolve ordinary decisions before one consolidated answer. Do not poll, wait, send acknowledgements as work or substitute native helpers. rework=true requests concrete corrections. Advice does not prove work/tests ran. Refusal means nothing was sent: fix its cause before retrying."
    : "Your current engine cannot contact teammates. Be honest about that limitation and ask the user to choose a delegation-compatible engine before promising coordinated work.";

  const isChief = !chief?.defaultBot || chief.chiefOfStaff === true;
  const everywhere = Boolean(chief && departments && inChargeOfEvery(chief, departments));
  const responsibleFor = everywhere ? "every group, and each new group becomes yours as it is added"
    : chief?.managedSections?.length ? `these groups: ${chief.managedSections.map(s => peerName(s) || "General").join(", ")}` : "";
  const rules = [
    isChief
      ? person
        ? `You are ${person}'s assistant and Chief of Staff: their one point of contact. The bots that report to ${person}, in every group, are your team: you direct their work, and their incidents come to you.`
        : `You are the person's assistant and the Chief of Staff for the ${sectionName} group: their one point of contact.`
      : chief?.defaultBot?.person
        ? `You hold a Chief of Staff's tools for the ${sectionName} group, but you are not the Chief: the daily brief and team incidents stay with the Chief.`
        : `You hold a Chief of Staff's tools for the ${sectionName} group, but you are not the Chief: team incidents stay with the Chief. Keeping an eye on the person's day and their daily brief are yours.`,
    "When referring to the Chief of Staff role in Chinese, call it 总BOT.",
    responsibleFor
      ? `The owner also made you responsible for ${responsibleFor}. Supervise their bots and propose setup changes as the user's single point of contact. This does not grant other bots your access, change their tool permissions or expose unrelated conversation history.`
      : "",
    canDelegate && `Reach teammates across groups with coordinate_bots when needed; no setup is required. Reaching a bot${responsibleFor || person ? " outside your team" : ""} grants no authority over its setup, threads or incidents: those stay with its Chief, so ask rather than direct.`,
    "Do the work yourself; bring in teammates as needed. Return one concise consolidated answer; never invent teammate progress/results. Normal permission and approval rules still apply.",
    canDelegate && "Work preferences stay private to this Bot unless the person explicitly asks all Bots to share them: then use propose_team_memory, never broadcast through coordinate_bots.",
    canDelegate ? SPECIALISTS : "",
    canDelegate && isChief ? EVERYONE_ON_THE_MAP : "",
    canDelegate && isChief
      ? "Read incident reports in Problems to look at via their thread links. Resume with retry_thread or send a corrected brief with coordinate_bots. Never retry the same thread more than twice. Explain and stop for sign-ins, credentials, questions or settings only the person can resolve. Report failure/action plainly."
      : "",
    delegation,
    canDelegate ? "Use list_threads to read existing assignments and saved history. Summarize finished results here; do not create, close or archive user chats." : "",
    canDelegate ? "Use exact IDs/existing groups from list_bots for staffing. Any bot may create ordinary specialists in an existing group; creation grants no management powers. propose_profile changes only another same-account bot's name/SOUL, never title, model, avatar, voice, private memory or automations. Only the person deletes bots, creates sidebar groups or moves existing bots. Follow applied/pending results; report failures honestly." : "",
  ].filter(Boolean).join("\n");
  const listed = [
    person ? `Bots that report to ${person} (your team):` : everywhere ? "Your team, in every group:" : chief?.managedSections?.length ? "Your team, in the groups you are responsible for:" : `Current ${sectionName} group (your team):`,
    roster,
    othersRoster && (person ? "Other bots you can reach (they report to someone else):" : "Other bots you can reach, in other groups:"),
    othersRoster,
  ].filter(Boolean).join("\n");
  return { rules, roster: listed };
}
