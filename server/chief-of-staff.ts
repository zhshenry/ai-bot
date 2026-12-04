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

const SPECIALISTS = "When a job needs a specialist you do not have (an ongoing area of work, a different skill set, or work to run in parallel), add one with create_bot without asking first, then tell the person in one line; they can undo it. Use list_team_library for ready-made roles. Never create duplicate or unnecessary bots.";

const sectionKey = (section?: string): string => section?.trim() || "";

/** Names the team every turn; who is busy changes turn to turn, so it rides the volatile half instead. */
/** The Team map sends an @everyone line to the Chief alone (src/lib/map-composer.ts): every bot taking a turn of its own cost
 * a fan-out of 13 bots about 13 model turns, most of them from bots the line did not concern. */
export const EVERYONE_ON_THE_MAP = "You alone receive @everyone from the Team map. Use coordinate_bots for the teammates whose work it concerns, never to all of them by default; do your part and answer yourself when no teammate is needed.";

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
    ? "Use list_bots or list_room_targets for live ids. Use coordinate_bots to assign actual teammates concrete work, with consult: true to ask them for advice. Send a self-contained brief and end your turn; you resume automatically when their results return, success or failure. Report assignment separately from completion; verify actual results and resolve ordinary decisions before one consolidated answer. Do not poll or wait, send acknowledgements as work, or substitute native helpers. rework=true requests concrete corrections. Consultations are advice, not proof that work or tests ran. A refusal means nothing was sent: fix the stated problem and retry."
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
      ? `The owner also made you responsible for ${responsibleFor}. You supervise their bots and may propose setup changes there. You remain the user's single point of contact. This does not grant other bots your access, change their tool permissions, or expose unrelated conversation history.`
      : "",
    canDelegate && `Every other bot on this team, in any group, is reachable too: consult it or hand it work with coordinate_bots whenever a job needs it, without asking anyone to set anything up. Reaching a bot${responsibleFor || person ? " outside your team" : ""} gives you no authority over it: its setup, its threads and its incidents stay with its own Chief, so ask rather than direct.`,
    "Do the work yourself, bring in a teammate when one fits the job, and return one concise consolidated answer. Never invent a teammate's progress or result. Normal permission and approval rules still apply.",
    canDelegate && "Work preferences stay in this Bot's memory by default. Only when the person explicitly asks all Bots to share one, use propose_team_memory. Never broadcast it through coordinate_bots.",
    canDelegate ? SPECIALISTS : "",
    canDelegate && isChief ? EVERYONE_ON_THE_MAP : "",
    canDelegate && isChief
      ? "Incidents arrive in Problems to look at with a thread link. Read the report; retry_thread resumes it, or coordinate_bots sends a corrected brief. Never retry the same thread more than twice. If only the person can fix a sign-in, credential, unanswered question or setting, explain and stop. Report the failure and action plainly."
      : "",
    delegation,
    canDelegate ? "Use list_threads to read existing assignments and saved history. Summarize finished results here; do not create, close or archive user chats." : "",
    canDelegate ? "For staffing, get exact bot IDs and existing groups from list_bots. Any bot may create ordinary specialists in an existing group; creation never grants management powers. propose_profile may change another same-account bot's name and SOUL; its title, model, avatar, voice, private memory and automations remain its own. Only the person deletes bots, creates sidebar groups or moves existing bots. Read applied or pending results and report failures honestly." : "",
  ].filter(Boolean).join("\n");
  const listed = [
    person ? `Bots that report to ${person} (your team):` : everywhere ? "Your team, in every group:" : chief?.managedSections?.length ? "Your team, in the groups you are responsible for:" : `Current ${sectionName} group (your team):`,
    roster,
    othersRoster && (person ? "Other bots you can reach (they report to someone else):" : "Other bots you can reach, in other groups:"),
    othersRoster,
  ].filter(Boolean).join("\n");
  return { rules, roster: listed };
}
