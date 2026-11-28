import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { FolderAccessMode, FolderAccessRequest } from "../../shared/folder-access.ts";
import { newId } from "../contracts.ts";
import { FolderAccessStore } from "../folder-access.ts";
import type { Store } from "../store.ts";
import { redactSecretsInText } from "../redact.ts";

export function createFolderAccess(options: {
  dataDir: string;
  home: string;
  store: Pick<Store, "bot" | "messagesFor" | "appendMessage" | "patchMessage">;
  answer(threadId: string, messageId: string, text: string): boolean;
}) {
  const permissions = new FolderAccessStore(options.dataDir, options.home);
  const { store } = options;
  const busy = new Set<string>();
  return {
    permissions,
    async propose(botId: string, threadId: string, body: { path?: unknown; access?: unknown; reason?: unknown }, active: () => void) {
      const bot = store.bot(botId);
      if (!bot) throw Object.assign(new Error("This bot no longer exists."), { status: 404 });
      if (body.access !== undefined && body.access !== "read" && body.access !== "write") throw Object.assign(new Error("Choose read or write access."), { status: 400 });
      const access: FolderAccessMode = body.access === "write" ? "write" : "read";
      const folder = body.path === undefined || body.path === "" ? undefined : await permissions.folder(body.path);
      if (folder) {
        try {
          await permissions.assert(botId, folder.path, access === "write");
          active();
          return { alreadyApproved: true, path: folder.path, text: `This bot already has ${access === "write" ? "read and write" : "read"} access to ${folder.path}. Continue the task without asking again.` };
        } catch (cause) { if ((cause as { status?: number }).status !== 403) throw cause; }
      }
      active();
      const requestId = newId();
      const request: FolderAccessRequest = { botId, botName: bot.name, threadId, requestId, access,
        reason: typeof body.reason === "string" ? redactSecretsInText(body.reason.trim().slice(0, 500)) : "",
        ...(folder ? { path: folder.path, identity: { dev: folder.dev, ino: folder.ino } } : {}),
      };
      for (const message of store.messagesFor(threadId)) {
        const earlier = message.card?.folderAccess;
        if (earlier?.botId === botId && earlier.path === request.path && earlier.access === access && !message.card?.answered && !message.card?.expired && !message.card?.dismissed) {
          return { requestId: earlier.requestId, text: "The folder access card is already waiting. End this turn and wait for the person to confirm it." };
        }
      }
      store.appendMessage(threadId, { role: "bot", kind: "options", from: { botId, name: bot.name, color: bot.color }, card: {
        title: serverLine(conversationLanguage(threadId), "server.folderAccess.requestTitle", { name: bot.name }), subtitle: [request.path ?? "Choose a folder", access === "write" ? "Read and modify files" : "Read files only", request.reason].filter(Boolean).join("\n"),
        options: ["Allow", "Deny"], fixedOptions: true, requestType: "permission", requestId, tool: "request_folder_access", folderAccess: request,
      } });
      return { requestId, text: "A folder access card is now visible. End this turn and wait. Only the person's confirmation grants access; chat text and automatic execution modes do not." };
    },
    async respond(botId: string, threadId: string, requestId: string, behavior: unknown, chosenPath: unknown, authorized: () => boolean) {
      if (!authorized()) throw Object.assign(new Error("Only the local owner can approve folder access."), { status: 403 });
      const message = store.messagesFor(threadId).find(message => message.card?.requestId === requestId && message.card.folderAccess);
      const card = message?.card, request = card?.folderAccess;
      if (!message || !card || !request || request.botId !== botId || request.threadId !== threadId) throw Object.assign(new Error("This folder request belongs to another conversation."), { status: 404 });
      if (behavior !== "allow" && behavior !== "deny" && behavior !== "choose") throw Object.assign(new Error("Choose Allow or Deny on the folder card."), { status: 400 });
      if (card.expired || card.dismissed || card.stopped) throw Object.assign(new Error("This folder request has ended. Request access again."), { status: 409 });
      if (busy.has(requestId)) throw Object.assign(new Error("This folder request is already being answered."), { status: 409 });
      busy.add(requestId);
      try {
        if (behavior === "choose") {
          if (card.answered || request.result) throw Object.assign(new Error("This request has already been answered."), { status: 409 });
          const selected = await permissions.folder(chosenPath);
          const current = store.messagesFor(threadId).find(line => line.id === message.id)?.card;
          if (!authorized() || !current || current.answered || current.expired || current.dismissed || current.stopped) throw Object.assign(new Error("This folder request has ended."), { status: 409 });
          const updated = { ...request, path: selected.path, identity: { dev: selected.dev, ino: selected.ino } };
          store.patchMessage(threadId, message.id, { card: { ...current, folderAccess: updated } });
          return { ok: true, request: updated, path: selected.path };
        }
        let settled = request;
        if (!request.result && !card.answered) {
          if (behavior === "allow") {
            if (!request.path || !request.identity || chosenPath !== request.path) throw Object.assign(new Error("Confirm the folder shown on the card. If it changed, request access again."), { status: 409 });
            const grant = await permissions.grant(botId, request.path, request.access, request.identity, () => {
              const current = store.messagesFor(threadId).find(line => line.id === message.id)?.card;
              return authorized() && Boolean(current && !current.answered && !current.expired && !current.dismissed && !current.stopped);
            });
            settled = { ...request, path: grant.path, result: "allowed" };
          } else settled = { ...request, result: "denied" };
          store.patchMessage(threadId, message.id, { card: { ...card, answered: settled.result === "allowed" ? "allow" : "deny", folderAccess: settled } });
        }
        if (settled.result && !settled.resumed && options.answer(threadId, message.id, settled.result === "allowed"
          ? `Folder access approved for this bot only: ${settled.path} (${settled.access === "write" ? "read and write" : "read only"}). Continue the original task; changing directories does not expand these permissions.`
          : "The person declined folder access. Continue without that folder and do not request it again unless they ask.")) {
          const current = store.messagesFor(threadId).find(line => line.id === message.id)?.card ?? card;
          store.patchMessage(threadId, message.id, { card: { ...current, folderAccess: { ...settled, resumed: true } } });
        }
        return { ok: true, result: settled.result, path: settled.path };
      } finally { busy.delete(requestId); }
    },
  };
}

export type FolderAccessHost = ReturnType<typeof createFolderAccess>;
