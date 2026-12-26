# AI Bot design rules

A role-only profile receipt uses the explicit “角色设定已更新” / “Role instructions updated” completion line. Keep the complete recorded before/after content in Details instead of showing an inline role diff, including short changes. Other fields, multi-field summaries, grouping and Undo retain their current behavior. See [REL009 verification](docs/requirements/shared/rel009-bot-profile-and-collaboration-permissions/qa-receipt-role-status-20261215.md).

Profile-update receipt identities show the Bot portrait and name without a job subtitle. Keep the saved job data and any actual job changes in the original change content and Details; creation receipts still show the job. Executor visibility, grouping and Undo retain their existing behavior. See [REL009 verification](docs/requirements/shared/rel009-bot-profile-and-collaboration-permissions/qa-receipt-job-label-20261215.md).

Long pasted text is a compact attachment inside the composer above its input row. Use one composer outline, a quiet filled attachment without its own border, a single-line excerpt, line/size metadata, and visible Expand into input and Remove actions. The desktop attachment is 472px wide with a 68px minimum height and shrinks to its container. Under a 420px composer container, place Expand on a second row so the excerpt stays readable. Keep full draft text, independent attachment removal, other attachment kinds and the existing send controls; see [REL005 implementation and verification](docs/requirements/shared/rel005-upstream-retirement-and-identity/qa-pasted-text-composer-20261215.md).

Desktop sidebar Search and Ctrl+K open one Bot directory dialog. Use a 552×608px frame with 20px corners and a 16px search input. Match the sidebar’s 14px medium names and 42px portrait canvas (36px visible ring) in 56px Bot rows. Use 13px for the saved job or description and section headings. Keep the primary Bot and existing pin/section order; do not rank an empty directory by activity. Type filters and keyboard hints remain fixed below the internally scrolling results. The frame adapts to narrow or short windows without changing size between loading, results, empty and error states. Reuse theme surfaces and real portraits; see [REL005 selected design and verification](docs/requirements/shared/rel005-upstream-retirement-and-identity/qa-search-directory-20261214.md).

The product host and desktop release target is Windows x64. Antigravity account, sign-in, install and update controls are retired. Saved accounts and history remain intact; retired connections do not enter the running fleet. Windows-hosted private desktops and remote Linux work environments keep their existing scope. See [REL005 retirement verification](docs/requirements/shared/rel005-upstream-retirement-and-identity/platform-antigravity-retirement-20261202.md).

Bot sidebar sections are called teams in product copy: 添加团队, 创建团队, 团队名称, 团队记忆, and Team in English. Team map stays 团队地图. The sidebar and map use the same membership; shared instructions, memory, skills, defaults, filters, receipts and errors use the same term. Group chats and generic settings/tool/data groupings retain their meanings. Storage fields and routes such as section and department keep their contracts; labels do not create another entity or expand permissions.

The product display name is AI Bot; its package/executable is `ai-bot` and desktop
application ID is `com.aibot.app`. Use the existing product icon, theme tokens and
shared components. User-authored Bot names and historical conversation content
remain user data; only recognized built-in default names follow the product name.

Modified for AI Bot: product name and local first-run entry. The visual system
below is adopted from AI Bot, with the ONOSAN Bot identity described here. `src/styles.css` remains
the runtime token owner; type scale stays unchanged. ONOSAN's optional finishes
are owned by `src/onosan-appearance.css` and use the same semantic tokens.
Local entry follows [UX-CONTRACT.md](UX-CONTRACT.md): open the workspace before
model setup; configure model APIs from Settings and native CLIs from Connect apps. First-run welcome content remains available to its initial setup flow; manual welcome replay is retired. The nine-step app spotlight tour and its replay entry are retired.
The template gallery shows ready-made Bots and the organization's library. Community templates, their repository shortcut, catalog loading and package import actions are absent from this gallery.
The Bot template gallery places the existing category chips above a full-width rounded search field. Ready-made Bots use quiet, borderless avatar cards, with one native button per card leading to the existing preview. Cards show name and job; descriptions remain available to assistive technology and in details. Category filtering and search apply to ready-made Bots; an unmatched search shows an empty state with guidance. Use the existing names and avatars without adding creator badges. Read-only Bot details have a return-to-templates action and a stacked avatar/name introduction; Create remains in the modal footer.
The first chat welcome omits the Connect email chip; its message bubbles and existing app connection settings remain available.
The sidebar entry and gallery title read “BOT模板” in Chinese and “Bot templates” in English.
The bundled team definitions in `server/team-templates.json` remain available to existing server workflows and Chief suggestions, without appearing as community cards in the template gallery. Existing bots are not rewritten.
Creating a ready-made Bot opens a read-only preview: avatar, name, job and description above section navigation for Role instructions, Memory, Skills, Routines and Apps. Use the existing Bot avatar, theme surfaces and schedule labels. The preview shows the actual creation draft and its enabled or paused states; customization uses the existing Bot settings after creation. Creation audience and approval checks retain their current rules. New Bot defaults keep their full editor without AI avatar generation; the saved Bot editor retains generation. Identity editing fields read Name and Job; the Chinese labels are 名称、职务. Settings and creation do not edit a public display description. A previously saved description stays stored, is not a behavior instruction, and is separate from role instructions. An empty chat shows the job. The stored title field remains the Bot's job; there is no separate short-name field. Bots have no sidebar hide action. Accessible, unarchived Bots remain listed even if older records contain a sidebarHidden flag. Account visibility and archive rules retain their existing behavior.
Bot profile labels are Name, Job and Role instructions;
the Chinese labels are 名称、职务、角色设定. Reuse them in editors,
template navigation, previews, change receipts and history. Keep SOUL.md as a
technical file name, and retain shared-group and skill instruction terminology.
The read-only role preview belongs to the role editor, reads SOUL or its current
creation draft, and has an explicit empty state without a public-bio fallback.
Reuse the existing modal, focus return, theme and typography. Its trigger can
wrap with the field heading at narrow widths; closing it preserves the editor.
On Bot Overview, Role instructions is one row: the label 角色设定 and its jump
control. The row opens that same modal to view and edit the instructions. The
change journal is not shown on the details page. Job is edited under the name
in the profile header and is not repeated in the details list. Model, permissions and reply style stay on their Overview rows and open menus there. Permissions uses the existing ApprovalModeSelector; remembered always-allow commands stay under that row. More settings and context editors use the shared editor dialog; switches act directly. The selector retains its provider choices, confirmation and command allowlist. Each mode’s note stays on one line; 代我批准 reads AI 独立审核.

Vault keeps local saved logins, secrets and credential recovery. 1Password and Bitwarden integrations are retired; legacy sealed fields remain private and inert.
The main interface always uses the compact sidebar, chat header and pill composer.
Unread Bots stay in their existing sidebar groups and saved order. There is no built-in Unread section or read-time relocation. Row unread markers, collapsed-group attention, Inbox counts, Chief and pinned positions, and active-first ordering within each group retain their existing behavior.
Ordinary Bot rows offer no extra-chat or folder creation; existing work-record disclosures and group-chat controls retain their own behavior.
Bot profiles use Overview, Library and Computer tabs in that order. Overview merges settings and activity under the existing avatar and tab strip. Follow the selected task-first layout: Routines, Bot settings, Preferences and More, followed by existing context and access groups. Each group has one small gray heading outside a white theme-backed rounded box; multiple rows share the box. Routines show their actual name, schedule and Bot-colored switch. Task text opens the existing editor; its switch only changes enablement. The editor retains Save/Cancel and a run-records entry. Model, permissions and reply style open menus on their Overview rows. More settings and context entries open the role editor’s dialog shell, preserving existing save, authority and return-focus rules. Computer shows a compact environment summary and an Open action; screen previews and environment controls live in the computer column. Browser sign-ins retain BrowserLogins and its permission and busy states. See [REL005 selected design](docs/requirements/shared/rel005-upstream-retirement-and-identity/design/bot-overview-merge-20261214/revision-2/README.md).
The Chief of Staff role is labelled “总BOT” throughout the Chinese interface, including creation, permissions, badges, onboarding and error copy.
Model text units retain “Token” / “Tokens” in the Chinese interface, including usage, context and execution records.

The composer's context popup shows measured Tokens, the known window and usage share directly on every open. There is no Detailed settings row or disclosure. Provider category details appear when available; unknown limits and missing or stale readings retain their own states. Closed popups do not fetch counts.
Bot collections are named “Group” / “Groups” in English and “分组” in Chinese across sidebar actions, dialogs, shared memory, maps and error copy. Group chats use their existing separate name.
Bot message bubbles align to the composer's outer left edge across chat widths,
scrollbar states and side-panel widths. Their internal content padding is preserved.
On desktop, chat, Bot profile and computer occupy independent columns in that order. The header, transcript, user and Bot messages, chat overlays and composer use the actual chat column and its existing content cap; no message or input control sits behind either right column. Opening, closing or resizing a column reflows the available chat space without an overlay clearance offset.
The unread boundary reads “以下为未读消息” in Chinese and “Unread messages” in English;
its read cursor, placement and fade behavior remain unchanged.
There is no global interface-mode switch or mode-dependent product tree. Low-frequency maintenance controls use local disclosures; search and old links open the correct disclosure without changing the main layout.
Global and per-bot Spending pages and monetary dashboards remain absent. Settings → Token usage follows the selected [composition design](docs/requirements/settings/rel010-token-usage/design/token-composition-20261215/README.md): choose one recorded Bot or All Bots, then a single today/month/all-time period for the summary, composition and models. Default to this month and its first recorded Bot, retaining the selected Bot across periods and refresh. Show the selected total and, for one Bot, the workspace total and share. A proportional bar splits cached input, uncached input and output; cache is included in input and is never counted twice. Model bars use the selected total as their denominator; All Bots combines only the same recorded connection/model. Use local blue/teal/gold chart tokens, the original settings frame, fonts and saved avatars; an overflowing Bot strip scrolls internally. Keep viewer-device time zones, integer/K/M values with at most two decimals, exact-value popovers and explicit refresh. Missing reports retain lower bounds or unknown values and withhold unconfirmed composition and shares. Retain historical and unidentified records instead of using current model selection. No amounts, prices, time-series charts, export or limit forms appear. The entry follows owner/admin usage permission and is hidden from remote clients. Execution records, the underlying ledger and saved safety limits remain available. Legacy Spending links land on General or Bot settings.
Usage analytics is absent: no settings row or search result, PostHog dependency,
product-event collector, daily setup snapshot or desktop launch reporting. Local
onboarding progress and diagnostic logs remain available.
Bot profiles occupy a 320px column. The computer is a separate rightmost column with a 400px default and saved resize width, constrained to 360–960px and the available workspace. It uses the existing theme canvas and divider, with the current Bot name in its title. The profile pill and computer icon toggle their own panes independently. Aim for 520px of chat, allowing it to flex down to 480px before folding navigation to its 92px icon column, then automatically hiding the profile when both right panes no longer fit. Restore automatic navigation expansion only with 64px of additional room. Keep hidden panes mounted and inert, retaining their tab, inner page, scroll and computer view. At intermediate widths the corresponding entry selects one right pane; widening restores both. Keep a usable 360px chat minimum; below that, or on phones, show a full-width right workspace with header entries to switch between profile and computer. Close and Escape dismiss only the relevant pane; phone Back dismisses the selected pane first. Resizing must not steal focus from a chat draft. Chat remains interactive whenever visible, without a dimmed backdrop.
The desktop sidebar header always offers an accessible expand/collapse button, including after automatic folding. Use the existing header button size and focus treatment, localized action labels, aria-expanded and Ctrl+\\. Manual expansion takes precedence while side content remains open: select one right pane when both no longer fit, retaining their state. Return to automatic layout after all side content closes; an explicit icon-only preference remains saved. Phones retain their existing navigation without a second toggle.
Chat model settings expose the selected model only. Provider startup failures,
usage limits and sign-outs do not switch to another AI or show backup-model controls.

Automation creation receipts share the operation receipt surface: 560px maximum
width, 26px corners and 16px inset. Put the saved task name in a single-line
heading with its full title available on hover, its instruction sentence and
run state beneath, and the responsible Bot and existing controls in the footer.
Applied routine changes use the same surface and dimensions, with the saved
operation result above its original summary and Undo/Details in the footer.
Applied account shared-memory writes and webhook changes use that receipt
surface too. Keep the memory content and account scope visible by default;
expand saved webhook before/after values in label/value rows. Keep the original
record behind a disclosure and leave current configuration out of historical receipts.

Conversation answer cards follow the approved Grok Bot / ONOSAN reference:
560px maximum width, 26px outer corners and 16px inset. Choice questions retain
a 262px minimum height (222px for answered choice pages). Input cards size to
their content, including text, date/time and combined fields; answered free-text
pages also size to their content. They do not reserve an empty area above the footer.
These cards use 40px borderless option rows with 24px letter badges; only the
hovered or focused row has a neutral ink wash, while selected badges use the
owning Bot's button tokens. Their field corners are 10px. The primary action
is an ink pill and secondary actions use a quiet ink wash. Text and surfaces
use the existing skin tokens and fonts; touch controls grow to 44px.
Structured questions put progress dots at the lower left and Back, Skip and
Next/Done at the lower right. Answered pages show only selected answers with
their original letters and allow read-only navigation. Ordinary answer cards
have two layouts: choice and input. Choice cards use single or multiple selection;
legacy dropdowns share the radio group, descriptive lists are rich options, and
weekdays are a compact checkbox group. A reply-only button group requires a
selection and confirmation, using its original action reference and payload;
client commands and destructive buttons keep their operation controls.
Input cards use one growing text control for short, long and custom answers;
Enter inserts a line and the footer submits. Date and time are fields within
the input layout. Typed email, number and pattern-constrained fields retain
native validation. Secure credentials keep their separate safety flow.
Inbox question answers reuse these choices, growing inputs and explicit footer
actions in a content-sized card. The reading view owns the question heading;
recommendations, descriptions, number shortcuts and optional answer notes remain available.
This scoped reference takes precedence over the general transcript
radius and leading-label rules below.

Current-product copy, tray controls, bot identity prompts and native permission
display names use AI Bot. A bot keeps its chosen name. Upstream attribution,
external service names, published CLI commands and compatibility identifiers
retain their actual names. Help-center links are removed and feedback stays reserved until the product has its own receiver.
The startup failure page embeds the same AI Bot icon as the desktop window, so it displays before the server is available.
The shelf assistant entry and main-window island toggle reuse the default Bot avatar renderer and colour, with their existing icon canvas sizes.

General directly shows the shared personal-profile editor for name, photo, email and about me. Profile fields belong to the workspace; language, typing, call mode and desktop notifications belong to this device. Bot-wide notification controls remain in Bot settings. Bot defaults no longer expose a new-bot reasoning-strength control or prompt-cache keepalive.

Message menus in bot and group chats omit Edit message, Pin message, Copy
message ID, Fork conversation from here and Read this aloud. Reply, Copy message and the
remaining bot actions keep their shared menu, focus and keyboard behavior.
Sidebar bot menus omit Mark unread.
They also omit Rename, Copy conversation ID, Hide from sidebar, Edit profile,
Pause bot, Pause all bots, Chief assignment changes and Duplicate. An empty
More submenu has no trigger. Pin, Move to Group and the default bot's Demote
action remain available under their existing permissions.
Overview omits Find in conversation and Start fresh; the chat's existing
Start fresh actions remain available.
Overview also omits the default Bot's Try asking heading and example-question buttons; model, execution records and resource rows keep their existing behavior.
Bot API is retired: no card, enable switch, key generation or external message
endpoint. Historical records remain readable. Independent Webhooks remain available.
Bot API teammates on other servers are retired: no Settings or search entry,
remote roster entries, task dispatch or result polling. Their old management
routes return 410; saved teammate credentials and work records remain inert.

ModelGo sponsorship is removed: no automatic card, sponsored onboarding row,
campaign links or sponsorship events. Retired notice records cannot trigger it.
Existing provider configurations keep their ordinary key setup and storage.

App publishing through Netlify, upstream page sharing and the upstream Cloud
plan's hosting is retired. Menus omit Published apps; local page previews keep
versions, Point, Save to device, full screen and pins. Generic web previews and
template copy-link controls remain. Legacy publishing requests return 410 and
never upload, delete a remote site or restart automatic publishing.

Connect apps includes McDonald's China, Luckin Coffee, Amap Maps, Amap Ride and DiDi as official remote
MCP cards, alongside the ordinary IMAP/SMTP Email integration, Local AI
applications and custom MCP servers. These cards reuse the hosted key input,
connection test, failure feedback, connected filter and Bot access controls.
Group catalog rows under headings matching the category tabs and their order.
Hide empty groups after filtering or searching. Keep CLI and Desktop as
subgroups of Local AI applications; custom connected MCP servers form the
last group. Grouping reuses the existing connection inventory and detail flow.
The Desktop subgroup is labeled Desktop apps (桌面应用). TRAE CN and Qoder CN keep one application entry with separate check-in and Desktop chats connections. The primary connection opens browser authorization for independent HTTP check-in; only the Desktop chats action starts the native application. Either connection can make the catalog row connected, while details show each purpose's actual state. Detection checks the executable and application package, excludes pending updates and keeps all discovered sources visible. WorkBuddy separates check-in, saved-chat reading and desktop control in its existing detail page. Desktop control starts a private bridge after the person closes an externally launched client normally; it preserves native chat IDs and configuration. Disconnecting control preserves check-in and saved-chat access and leaves the application running. Native rename, delete and stop use the existing explicit operation confirmation. CSV is a personal file task, not a built-in connector feature.
Gmail is a separate official Google MCP card under Email, using its bundled
brand icon. Connect reveals the Google setup guide, Client ID and masked
client secret fields; authorization opens Google's browser consent flow.
Cancel or Escape clears the draft and restores Connect focus. Keep the card
disabled until sign-in and tool discovery succeed. Google's action previews
use the existing chat confirmation card with allow-once or decline, including
Full access; no lasting approval is offered. Disconnect disables the connection
and revokes its OAuth token. Keep the ordinary IMAP/SMTP mail card alongside it.
GitHub is an official remote MCP card under Developer tools, with its bundled
official mark. Reuse the existing key setup and connection controls, with
GitHub-specific personal access token instructions. The token page opens only
on initial setup or the setup link. Explain repository and Issue permissions,
encrypt the token, enable only after a passing probe, and keep any existing
non-authentication headers when replacing a token. Normal Bot approval settings
govern Issue and PR operations. Disconnect removes the local connection and
saved token; the person manages the token's revocation in GitHub.
CodeHub and WeLink show CLI status, file location, versions and the company
download source in their app details. Keep version checks separate from
upgrades. Explain the switch to a managed copy before upgrading an external CLI.

WeLink and Employee Assistant are two native office app cards. WeLink groups
messages, contacts, enterprise mail, calendars, meetings and OneBox. Employee
Assistant provides meeting materials through its own local component. Reuse
the existing card layout, search, connected count and collapsed Bot access
disclosure. Show component setup and QR authorization within the selected card;
closing Apps cancels an unfinished authorization. Platform credentials remain
with the installed components. Native office apps require a personal Windows
host; WeLink writes always require one explicit confirmation in main chat.
Employee Assistant also lists configured models and submits tasks to its own
default agent. Task submission uses the same per-call office confirmation and
reports acceptance only, with Agent and trace IDs. Keep this scope in the
existing description and access disclosure; do not imply completed work,
task polling, cancellation or control of an existing chat.
WeLink's saved binding and live CLI login health are separate. Keep the list
compact; the detail shows a short checking, renewing, expired, closed-client or
account-changed message. Offer authorization or a recheck in place. Preserve
Disconnect and Bot access while login is unavailable. An expired binding must
not show the connected checkmark. Background renewal never opens QR login.
The list distinguishes checking, recovering, temporarily unavailable, authorization
needed, closed-client and account-mismatch states. Saved office bindings remain in
the connected inventory while login health is unavailable. Health refreshes must
not wait for the MCP permissions list; each clears its own recovered error. Keep
the last verified login, renewal outcome and planned retry in a collapsed record.
Show only Connect initially; clicking it opens the official token page in the
browser and reveals copy-and-paste instructions, a focused password input and
a Connect action. Submitting or retrying a token does not reopen the browser;
the setup link can reopen the official page.
Cancel or Escape clears the draft and returns focus to the card's Connect.
Keep the food apps' existing logos and use the official App Store artwork for travel. Amap Maps and Amap Ride share the Amap app icon; DiDi uses its own app icon. Bundle these original images locally and retain their source records. Luckin's description states pickup only.
Travel keys are pasted through the same password input and kept in the encrypted vault. Amap Maps and Amap Ride are separate connections that may use the same Web Service key. DiDi capabilities depend on the account's access. Ride bookings and cancellations always ask once in the main Bot conversation, including at Full access; CLI applications cannot submit these transactions. Explain account prerequisites in the existing permissions disclosure.
Whop, Agentcard, AgentMail, Vapi, Telnyx,
AgentPhone, BubblaV, Higgsfield, X/treg and Postiz are retired: no app tiles,
search matches, connected counts, key setup or bot research controls. Saved
connections stay on disk but cannot mount tools, sign in, test or reconnect.
App details omit per-Bot access lists and preserve existing restrictions.
CodeHub retains its inline Bot and model controls for explicit source code access.
Bot settings has no separate Available apps page. Legacy app and MCP links
open the unified Apps window.
Apps uses wrapping filter pills in this order: All, Company, Messaging, Travel, Food &
drink, Email, Developer tools, Local AI applications, MCP servers. Company contains WeLink,
Employee Assistant and CodeHub. Messaging contains WeChat, QQ and Feishu for personal workspace owners or admins outside remote-client mode. Travel contains Amap Maps, Amap Ride and DiDi; Food & drink
contains McDonald's and Luckin. Email contains Gmail and ordinary IMAP/SMTP mail.
Developer tools contains GitHub; native CLI and desktop AI apps keep their own filter.
Search stays within the selected category and clearing it restores that category.
Connected is a separate global view with the existing connection count.
The full MCP server manager appears only under the MCP servers filter pill.
All other filters use compact app rows: a 40px icon, one-line name and either
a quiet Connect pill or a checkmark with Connected. Keep the existing two-column
wide layout and one-column narrow layout; omit descriptions, versions, model
controls and permission disclosures from these rows. Each row is one button
that opens its detail page within the same modal, without starting a connection.
Details use a 56px icon, full name and the original connection action. Their
explanations have three titled sections: What can it do?, Current connection
status, and Usage tips. Descriptions belong to capabilities; detection,
authorization and connection feedback belong to status; instructions and
limitations belong to tips. CLI, Desktop, office, email, hosted apps and custom
MCP details share this structure. Keep their configuration and Bot access
controls, compact catalog rows and verified capability boundaries. Keep the modal frame
stable, with Back at the upper left and Close at the upper right. Back restores
the catalog search, filter, scroll and entry focus; focus search if that row is
removed or hidden. Nested editors handle Escape first, then detail returns to
the catalog, then the catalog closes. Returning unmounts the detail and uses the
existing draft and authorization cleanup. A custom MCP detail links to the
existing full server manager. Do not invent sharing, skills or publisher data.

The sidebar's 36×36 circular Apps button keeps its exact footprint in both the
expanded footer and the collapsed 80/92px icon rail without encroaching on the
account name. When installed or active legacy connectors or managed apps have
updates (product-deduplicated to match the Apps panel's Updates count), the
circle wears a 1.5px theme accent ring (`--color-accent`) with a soft outer
halo, an accent icon, and a top-right accent count pill (`1`–`9`, `9+`) cut out
against `--color-panel` so it stays visually distinct from the adjacent solid
main-app `UpdateIndicator`. While a batch upgrade runs in the background, the
pill switches to a spinning loader micro-badge and returns to the calm default
circle once updates clear. When 0 updates exist or the catalog is offline, the
button stays calm with no error dot or badge. Hovering (180ms enter delay,
220ms bridge leave) or keyboard-focusing opens a viewport-clamped portaled
quick-preview popover (`268px` wide, `220px` when up to date) above the footer
or to the right of the collapsed rail edge, showing up to three updatable
products with single-line change notes and quiet status chips (in use, new
permissions, sign-in refresh), background progress, or an honest offline retry
state; `Escape` closes it and returns focus to the button, while touch taps go
straight to Apps. Left-clicking with updates opens Apps on the Updates filter;
single-item clicks open that app's detail; Update all opens the existing batch
confirmation dialog. Background checks remain read-only and never silently
download or install. See [REL027 verification](docs/requirements/desktop/rel027-sidebar-connector-update-indicator/qa.md).

Local coding-agent details use three compact label/value rows: Capabilities,
Get started and Limits, above the existing model and configuration controls.
Use short copy with bold labels; omit repeated delegation and handoff paragraphs.
Capabilities use fixed functional terms: Coding, Debugging, Testing and Session
management; DSH uses Session listing for its limited session capability.
Keep DSH's history/model conditions and Desktop's window boundary prominent.
These explanations stay out of the compact catalog rows.

Settings has twelve top-level pages: General, Appearance, Desktop island, Keyboard shortcuts, AI, Token usage, Bot defaults and rules, Runtime environments, Data and backups, Vault, BETA, About. Their stable IDs are app, appearance, island, shortcuts, ai, usage, bots, desktops, data, vault, beta and about. Desktop island appears only in the desktop app outside remote-client mode. The registry, search catalog and Bot-facing settings map share these destinations; old links resolve to the corresponding section.
Every desktop entry is a 32px row with 13px text and a 16px outline icon; the narrow list uses 44px touch rows with 14px text. Keep consistent icon alignment, active-page styling, search and arrow/Home/End navigation.
General contains personal profile, language, device notifications/call mode, typing and startup/background behavior. Keyboard shortcuts is a searchable page using shared SettingsGroup, SettingsRows and SettingRow; its send/newline chords follow the current send-key preference. The account-menu shortcut entry and `?` open this same page without a second dialog. About shows the application icon, name, version, platform and project links directly in the page, followed by updates, feedback and diagnostics. Diagnostic export stays visible; Open logs folder is inside a default-closed Troubleshooting disclosure, with its path and error feedback. Log search opens that disclosure. The account menu opens this same About page without a second dialog. Its Help group omits welcome replay. Team away-email appears only when an authorized team preference is available. Appearance keeps theme, material, message display, font and width. Windows uses the custom title bar and rounded content frame with no switch, restart prompt or Bot-editable frame preference; saved frame choices do not change it. Other platforms retain native window chrome. Manually configured URL shortcuts are retired: no title-bar entries, Appearance controls, search results or Bot-editable setting. Saved URL records remain inert. Local chat-page previews and their pins remain available. Tool layout, circle pins and universal pin options are retired.

Notifications offer device notices and sounds. There is no notification-list
setting, bell, tray or tray pin; saved list preferences do not restore them.
Keep ordinary notification delivery, click navigation and read synchronization.
Runtime environments owns local CLI/screen/private-desktop status, browser controls/proxy, private and cloud desktop connections, VPS, browser profiles and advanced maintenance/saved steps. Add-device pairing, saved remote-device management, company backup, workspace-to-cloud migration and remote-client setup are retired. Persisted private records are not erased. The local background-run switch keeps login startup, AC-only idle-sleep prevention and service recovery; it does not create a remote device connection. USB Android viewing/control is retired; bot-operated USB Android tools retain their existing permissions.
Desktop maintenance is a collapsed row with an inventory count, an empty label or an unavailable status. Expanded content lists created desktops with the owning Bot, environment, state and a Manage action; unconfigured providers do not add empty cards. Each desktop's management dialog reuses its existing lifecycle controls, confirmations and busy protections. Local runtime, image and path details and resource policies stay behind Technical details. The private-desktop setup dialog keeps setup steps and technical configuration; desktop inventory and stop/delete actions belong to maintenance. Connection rows use Local private desktops, Cloud desktops and Your Linux servers, with explicit descriptions of their scope.

The sidebar account menu omits Announcements and its unread badge.
Announcements lists only AI Bot's published releases and product announcements.
Keep the existing release row: rocket mark, localized publication date, version
title, the first two change leads as its short summary, See all changes disclosure
with titled sections and bullet points, and a current-version chip only on the
version running here. Keep newest-first order and the existing empty state.
Publishing details and the data format live in `docs/announcements.md`.

Settings → AI → Model connections configures the API address, key, protocol and
model IDs used by the embedded Pi Agent. Chat Completions, Responses and Anthropic
Messages are separate protocols. A saved connection is not a verified inference
claim. Model pickers show only these connections and their configured IDs.
The primary picker directly lists configured models,
with the selected model shown once. It has no engine or API-key group headings
and no collapsed suggestions. Every model row shows its model name first and its
connection name beneath it, including when only one connection exists. The saved
current row uses the same labels instead of the bot-scope explanatory sentence;
availability warnings remain separate.
Keep search, bounded scrolling, keyboard selection and the connection settings
entry; an empty catalog shows an empty state without fabricated choices.
Keys never return in API metadata; blank edits keep the key, and changing an
address requires explicitly entering its key again.
The model connection editor uses individual ID inputs with Add model and remove
actions. Enter adds another row; long lists scroll internally. Save commits the
connection and its model rows together; Cancel or Escape discards the draft.

Connect apps groups seven CLI tools and four desktop app engines as Local AI
applications, using individual tiles with the same grid as other available apps.
All shows this group before other apps. A Local AI applications filter pill sits
beside MCP servers and shows these eleven connections; search stays in that category.
The selected category is remembered when reopening the Apps panel.
Reuse the app tile geometry, icon size, title/description scale and Connect action;
use one column in narrow windows and two when the app grid has room. Search,
Connected filtering and its count include both source groups. Models and setup
expands only that tile, retaining Check again and the existing setup fields.
Each connection starts disconnected until the owner explicitly connects it. Connecting
requires a detected executable and local configuration; detection does not prove
authentication or a successful task. Disconnecting keeps CLI credentials and files.
Only connected applications are offered to Pi; every delegated call rechecks the
saved connection. Changing a CLI path disconnects it until explicitly reconnected.
Local AI applications has two groups: seven CLI tools and four desktop app engines.
Claude Code, Codex, Cursor and DSH each have independent CLI and Desktop
connection IDs, saved paths and connection states. Grok, pi and Hermes are CLI
tools. Show the source in each name and status and the resolved path in expanded
setup. The path editor lists only programs from that connection's source;
validation and saving remain explicit. Automatic lookup stays within the source,
while a saved path wins. A missing source never borrows the other one.
Windows discovery reads the installed Codex package and its relocated runtime,
never the Desktop GUI launcher. Check again refreshes Desktop locations after
updates; an unavailable fixed path stays visible for repair. Source detection
does not connect an app or establish authentication. Both sources use the same
native configuration, driver and Pi delegation contract.
Cursor, Claude Code and DSH use the same independent source connections on
Windows. Discover Cursor's downloaded Agent runtime, Claude Desktop's Code
engine cache (including MSIX redirected storage), and DeepSeek Harness's
bundled dsh dispatcher. Invoke Cursor with its sibling Node executable and DSH
with the dispatcher's Electron Node environment. Never use a desktop window
launcher as a task engine. Agent/Code caches may require a first session in the
desktop application; configuration and sign-in follow the native CLI, without
copying desktop account tokens. DSH delegation uses its ACP profile and leaves
the desktop plugin profile alone.
Desktop app engines use their bundled runtime without taking over open desktop
windows or conversations. Migration keeps legacy Desktop paths, environment
and connection state, and records disconnected source entries to prevent later
automatic source changes. Each source has its own model refresh and Pi target;
vendor-local configuration and sign-in may still be shared.
A config folder can exist
without a detected executable; label the directory separately and keep Open
config folder there, once. Model reading and terminal setup require a detected,
correct CLI.
Expanded setup has Models and Local configuration sections. Show model names,
IDs, the configured CLI default and any existing availability restrictions in
a bounded, internally scrolling list. Follow CLI is not a model or part of its
count. Refresh retains the previous list until the shared model action replaces
it; errors remain visible with retry available. Do not display the setup command
or repeat the shared CLI explanation in every expanded row.
Each CLI application displays models returned by that CLI or declared by its
local connection, without bundled candidates. These catalogs describe the CLI
application and do not populate the bot’s primary model picker.
Resolve configured aliases for display and counting; Follow CLI still passes the
native default inside a delegated CLI call. A connection change invalidates
earlier discovery. Saved choices outside the current API catalog stay saved
with a warning.
Label the native model section Configured models and show Follow CLI → the
resolved default. Claude's other bundled candidates live in a separate, initially
collapsed Reference catalog, marked unverified for the current connection. Its
read-only list has its own count and never enters model pickers or configured
counts; omit candidates already declared or discovered by this connection.
Setup opens the native configuration folder, copies the CLI command into a
blank terminal, or validates and saves an executable path. No app-managed
login or API key form appears for these native applications. Delegated calls
follow their own local model configuration. The bot itself runs Pi in the
API/background execution process, and keeps its own API model connection.
Startup checks versions and safe metadata only. Model discovery is explicit;
agent processes start when work needs them. Bot memory and files keep their existing ownership and storage. Each bot has
one stable continuous main chat. Retire new, fork and switch-conversation
controls, including header tabs, shortcuts and the new-chat hint after context
compression. Keep compression summaries and excerpts. Keep Start fresh in the composer
menu as a context reset. Preserve older direct chats as history without merging
them into the main chat. Routine runs, bot-to-bot work and group records remain
independent. A CLI call returns a tool result to Pi; it never takes over the bot
or its main session. Confined guest turns cannot delegate to host CLIs.

AI Bot reuses the ONOSAN Workbench product icon from `build/icon-source.png`.
Desktop and web icon variants use that same image. Startup opens the main
window without a separate splash window.

The desktop frame bar is 36px tall. Its caption buttons share that height;
settings stays in the account menu instead of the title bar.
The centre stays empty, without a computer or workspace name and icon.
Every framed main page shares an 18px top-left curve against the sidebar colour,
matching the ONOSAN Workbench panel radius. The top-right edge is square.
The shared main surface owns the curve and clipping across chat, Team map, files
and tools. Its sidebar divider is
transparent, with its original border width retained so page content does not shift.

The Simple sidebar footer shows a 36px account avatar and a single-line account
name on the left, with a round 36px grid-plus Apps button on the right. The
account row is transparent at rest, with a quiet avatar fill; long names truncate.
Its hover and open states use the shared ink tint. The Apps button uses the
opaque menu surface, white in light and ONOSAN skins and dark in dark skins.
Keep account menu, Apps dialog, status indicators and keyboard focus behaviour.
The footer has no top padding and 8px bottom padding, leaving 4px between the
Inbox button and account row when no status card is present.
The desktop Inbox row sits in the fixed sidebar footer, above account and app
controls, outside the scrolling bot list. Phone navigation keeps its existing placement.
Inbox replaces the open right-side panel rather than adding a column. Opening
Bot details, Computer, execution records, a room or a preview
replaces Inbox in turn. Closing Inbox leaves the previous panel closed. Keep
Inbox counts, reading, actions, expand and phone-sheet behaviour unchanged.
The read, idle conversation section is labelled “Recently read” / “最近已读”. System-welcome-only conversations stay out of it until a person message or a work record exists; titles do not determine eligibility.
The sidebar's plus menu offers bot, group, department and template
actions. Arbitrary package import is removed, including its dialog, HTTP endpoint, bot action and desktop install links. The template gallery and settings backup restore remain available.

Sidebar groups organize Bots and do not select shared instructions or memory.
Their menus contain membership and organization actions only. Settings → Bot
defaults and rules owns account shared memory beside the rules for every Bot.
The memory manager has one account scope, with sources, revisions, pinning and
search capacity visible; it uses the shared menu Select and modal Layer so
Escape closes the front dialog before Settings. Bot Activity → Memory continues
to manage that Bot's private notes. Shared skills are used for relevant tasks.
Legacy group context stays archived and is never merged into account memory.
Memory surfaces use one name, “Memory” / “记忆”. The fixed Bot dialog header
explains private use and explicit sharing. Do not repeat “Only this Bot” / “仅这个 Bot”
as a visible body heading; retain it as the private group's accessible label.
The Bot page edits its common and subject-specific records together. The first
editor is “Common notes” / “常用内容” and detailed editors use their topic names.
Its fixed header switches between This Bot and All Bots, defaulting to This Bot.
Keep both scopes in the same 760px dialog, constrained by the viewport, with separate
drafts and scroll positions. Load shared notes on the first visit and reuse the
existing account-memory editor; settings retains its standalone dialog. Escape
closes a native picker before the memory dialog and returns focus to the entry.
Do not show conversation-note fields
or save-to-conversation receipts. Work preferences stay private unless explicitly shared.
See [REL018](docs/requirements/shared/rel018-bot-memory-simplification/proposal.md).

The Bot panel's scroll owner reserves a stable scrollbar gutter in both modes.
Switching Activity, Library, Computer or an inner page changes only the vertical
content: the hero, tabs and rows keep their horizontal position with or without
overflow. Keep the existing scrollbars and panel width.
The sticky profile tabs and their lower fade use the side-panel shell's surface token in both inline and overlay layouts. Keep the segmented control's existing selection and text colours.
Activity owns Memory, Skills and one Bot-wide Execution records entry. Their inner pages retain the same avatar, name and Details/Activity/Library/Computer tabs; Back returns to Activity. The Skills page lists ordinary skills, with no workflow cards, skill-link import form or Browse skills row. Skill authoring and automatic skill learning remain available; saved workflows are retired and excluded from skill loading. Its Working folder entry opens a dialog using the same editor as Computer → Files. Library shows work outputs only. Computer shows the current Bot environment, viewing and browser-session choices, with links to the global runtime editor.

Execution records combine Activity, Inspector and per-run Usage beside the chat,
following the [selected reference](docs/design/execution-records-reference.png).
Keep the compact main interface. For an existing bot, open Activity → Execution
records inside the shared Bot panel, retaining its avatar, name, tabs, width,
16px content gutters and single scroll owner. Back returns to Activity; the bot
menu and message receipts use this same inner page. Deleted-bot history retains
the standalone 400px canvas and full-width narrow overlay. Keep 34px round actions,
search, All/Failed filters and dated execution cards. Run headers use 8px vertical
padding and single-line titles with ellipsis and a full-title hover tooltip;
status, time and usage remain visible. Expand one run
for its tool steps, approvals, failures, duration, tokens and estimated cost.
Technical details disclose events, raw records and the complete timing/usage
breakdown; preserve the existing record limits, live updates, output selection,
expansion and keyboard navigation. The bot menu, Usage and message receipts open
this same panel; the chat header has no standalone execution-records button.
Missing timing or usage stays missing. Closing returns focus to its opener,
or the chat's profile button when the original control has unmounted.

After the local workspace renders, warm the Bot profile, Settings and Computer panel code during
idle time, one screen at a time. Do not mount hidden panels or fetch their data
to warm them. The monitor and Watch buttons also warm the Computer panel on hover
or focus. A cold open immediately shows a closable loading panel with the saved
width and existing theme; loading does not consume the real panel's focus intent.
Other local screens remain on demand; keep the launch bundle split.

The Computer panel follows the selected same-canvas reference: its shell and
loading frame use the chat's `bg-app`, with a quiet vertical border. Screen,
Browser, Data and Files use a flat tab strip with an accent underline, not a
segmented pill. Follow Inbox's compact hierarchy: a 50px header with a 16px
outline icon, 14px title and shared 34px round Close button; a separate 36px
tab strip uses 13px labels. All widths use 16px content gutters. Browser
permission is a divided row at least 48px tall with the standard switch. Install,
off and data-empty states use a centred, at most 256px column, 22px icon, 14px
heading where present, 13px / 18px description and 32px primary action. Keep
loading, error and retry feedback local without changing button dimensions. Keep the
saved panel width, resize handle and live viewers. There is no local detailed-mode
switch or settings gear. Screen, Browser, Data and Files stay available; a connected
USB phone viewing and takeover are retired; old Android bookmarks open Screen. Old Routines bookmarks open
Screen, and routines remain in Bot details and Automation. Private-desktop window
and deletion actions and cloud recovery controls appear directly on Screen under
their existing capability, ownership and busy-state guards. Data
shares the canvas and file groups use hairline cards instead of a grey ground.

Settings right panes follow the GROK Bot reference's spacing. The content column
has balanced 32px side gutters, a 720px maximum width and a stable scrollbar
gutter; narrow windows use 16px side gutters. Page titles start 32px below the
sheet edge, with 16px before the body. All settings pages omit the header's
scope text, identity icon and introduction. The ordinary title-only header is
72px tall; title actions, subpage navigation and missing-page notices can grow
it. Keep its typography and close button position. Narrow windows retain their
separate 48px navigation row and 16px before the body, with page actions below
the navigation when present. Setting-row descriptions and warnings remain.
Page titles and top-level group labels share the same text start, 16px inside
the content column. Group heading rows share the 32px settings control height,
including rows without an action, so their text stays vertically aligned.
Top-level group labels use SettingsGroup's heading
row and 8px gap before their card or field, including the shortcut search.
Groups are 32px apart (24px in narrow windows), with quiet regular-weight 13px
labels and 8px between a label and its card. Cards share a 14px radius, 16px
insets and hairline dividers. Rows are at least 48px tall and grow for wrapped
descriptions. Buttons, selects and segmented tracks are 32px tall; form fields
are 36px. Selects fit their selected text between 96px and 240px unless their
card assigns a shared width; narrow rows give them the full line. These sizes
belong to Settings content and its dialogs; other panels
retain their existing density. Custom lists, usage, vault, device maps and add
device steps use these shared sizes. Page ownership and save behaviour stay
with their existing components.
Settings links and search scroll to their target and keep the existing control
focus. They do not flash a section-wide background behind headings, cards or
footnotes. Expanded settings keep their normal theme surfaces and dividers.
Expanded AI capabilities use one card surface with divided rows. Image, speech
and realtime sections show their capability title once, on the disclosure.
Their descriptions, including the advanced decision section's, sit to the right
of the disclosure title in secondary text and stay visible when collapsed.
They wrap naturally on narrow windows and do not repeat in the body.
Connection Test and Edit actions share the
summary row, with results below its details. Nested SettingsRows inherit the
owning card rather than drawing another surface, edge or rounded rectangle.

Appearance selects one fixed skin, with Daylight as the default for new installs.
It has no Light or dark row or palette command and does not follow system appearance.
An existing saved system choice is pinned to its resolved skin on startup.
Appearance keeps every existing skin. Browse themes
groups the eight added finishes under My themes, before the thirteen Original
themes. Display names omit the ONOSAN prefix: Mist, Warm Sand, Celadon, Wisteria,
Rose, Oat, Windowlight and Spatial. They reuse the Workbench's background fields,
palette, surface highlights and soft shadows without its navigation geometry.
The sidebar and frame bar share one uninterrupted background field in all three
ONOSAN materials, with no separate tint on the sidebar. Theme miniatures match.
Settings Overview omits the In the sidebar group. Appearance and settings search
do not link to its removed controls; saved sidebar colours and pictures stay intact.
Runtime environments starts with local runtime status. Local AI applications count detected executables among eleven source connections: seven CLI tools and four desktop app engines, excluding embedded Pi and API connections. Detection is not connection, authentication or a successful task. Screen control reads the existing native state. Browser proxy, engine and permission-gated local-site controls appear directly in the Browser group without an Advanced disclosure. Private desktop has no duplicate status row in this summary; its configuration stays in the Desktop group. Cloud desktops and the user's Linux servers each expand their existing credential or SSH editor directly below their own row, using SettingsFoldRow; no separate Computer service connections group is shown. Keep browser/cloud/private-desktop configuration in this page, not duplicated as full editors in the Bot sidebar.
The Material row stays visible: Solid, Frosted glass or Clear glass, remembered
independently of the skin. It is disabled for Original themes, with a reason
that it applies only to My themes. Glass is confined to the
conversation surface; menus and dialog contents keep opaque readable backing.
The Apps dialog remains opaque. Software rendering and reduced transparency
use solid conversation surfaces. Backgrounds are static; no new animation or layout transition
is introduced. Windowlight uses the original static background image.

Bot portraits and their shared picker reuse the ONOSAN Workbench / `onosan-mascot`
artwork: 12 characters, 12 eye-free graphics and 10 gradient palettes. The popup,
profile and welcome use `OnoMascotPicker`; sidebar and conversation portraits use
the same `MausAvatar` entry. Existing cursor/default portraits display the blue
ONOSAN ring for chrome, and selecting a new look saves an `ono-*` body through
the existing Bot profile API. The art owns its palette; surrounding controls use
the app's skin tokens. Generated and uploaded portraits keep their existing flow.
The picker offers only these shapes and preset colours, with no custom colour
wheel, face-colour switch, expression selector or festival/More looks section.
ONOSAN eyes retain each shape's original geometry and palette ink; saved face
overrides do not alter them. Existing activity motion keeps its original flow.
Bot-coloured user messages use the mascot's rendered primary colour, including
the chrome-to-blue alias and custom body tints, with readable text contrast.
Turning that preference off restores the theme's user bubble surface.
The chat composer's Send and idle Call button share that bubble's fill and readable
ink. The composer has no call-availability dot; its existing help remains on click.
While a turn runs, retain the Context, dictation and voice controls in their existing right-aligned positions; Stop precedes them on the left. Dictation remains available for a follow-up draft.
Active calls keep their danger colour and queued messages keep their quiet clock.
Use the existing activity and motion props for the SVG layers. Idle portraits
are still; working, hand-off and waiting have distinct motion. Pause activity
offscreen and while the document is hidden, and honour reduced motion. No canvas
or continuous JavaScript frame loop is used for the ONOSAN artwork.

These are the rules for how AI Bot looks, reads and behaves. They cover
the desktop and web app in `src/`. Every UI change follows them, whoever
writes it: a maintainer, a first-time contributor or a coding agent.

They are rules, not suggestions. A reviewer can point at a section number and
ask for a change. If a rule stops you from doing the right thing, change the
rule in the same PR and say why in the description. Don't quietly break it.

Older screens don't all follow these rules yet. New and changed UI does. Fix
what you touch as you go; don't restyle the app in sweeps, which conflict with
everyone else's work.

Several rules are enforced by tests and scripts; [section 15](#15-what-the-checks-enforce)
lists them. The rest rely on review.

## 1. Principles

1. **Calm by default.** The resting screen is quiet. Nothing blinks, counts
   or competes for attention unless the person needs to act. When in doubt,
   leave it out.
2. **One product.** A new screen looks like it was always there. Use the
   tokens, components and words that already exist. A one-off style is a bug.
3. **Name it, don't explain it.** A good label beats a paragraph. If a
   control needs a sentence of help text to be understood, rename or redesign
   it first.
4. **Plain words.** Say what a person knows, not what the code calls it:
   "AI", not "engine"; "cloud desktop", not "VM".
5. **Every state is designed.** Empty, loading, error, long text, narrow
   window, light and dark skins. Nobody ships only the happy path.
6. **Everyone can use it.** Keyboard, touch, screen readers, right-to-left
   languages and reduced motion are part of the design, not a follow-up.
7. **Borrow the feel, never the form.** Another product can inspire the
   finish. Don't copy its signature parts; build ours.

## 2. Where things go

The app has three places: the **sidebar** (bots and conversations), the
**chat**, and the **bot panel** (everything about one bot). Put new things
where they belong instead of adding new places.

- **No new header buttons.** The chat header shows the bot, its model and its
  screen; Advanced mode's composer shows the model under its field instead. Anything else goes in the bot panel, a menu or the command palette.
  A button that exists only while the conversation has what it shows (its
  pinned message) is fine: it opens a menu and is gone when there is nothing
  to show. The bot has one continuous main chat; its header opens
  its profile, with no New thread control, thread tabs or conversation switcher.
- **No count badges and no "needs you" summaries** above the sidebar list or
  in the header. A status mark on the row it belongs to is fine.
- **Settings for one bot live in its bot panel.** App-wide settings live in
  Settings. Don't add a second home for the same setting.
- **No new settings.** No new global settings, toggles or hidden flags. Make
  the behaviour automatic with a good default. An optional field on something
  the person sets up is fine. One exception: **Settings → Features**, a short
  list of plain on/off switches for whole features some people don't want
  (thread tabs). It's there so
  Simple mode can turn off one feature at a time without switching to
  Advanced. A switch goes there only when its off state is clean: the feature
  is hidden whole, and nothing the person made is lost.
- **No new asks.** No new permission asks, approval cards, confirm dialogs,
  nags or waits that interrupt the person, and no default below Full access.
  A bot gets on with the work; a change that needs undoing gets **Undo**.
- **Bots set themselves up.** A new bot asks its questions in chat
  (`/setup`). Don't add form fields for things the bot can learn by asking.
- **Simple mode comes first.** It is the default for new installs. Design the
  Simple version, then decide what Advanced adds (see [section 13](#13-simple-and-advanced-mode)).
- **Don't hide everyday features.** A thing most people use must be reachable
  in two clicks from the chat in Simple mode.

## 3. Colour

Every colour comes from a token in [`src/styles.css`](src/styles.css). Use
them through Tailwind (`bg-panel`, `text-ink-secondary`, `border-hairline`).

| Job | Tokens |
|---|---|
| Surfaces | `app` (chat), `panel` (sidebar), `card`, `raised` / `raised-hover` (selected row), `inset` (search field), `control`, `menu` / `menu-hover` / `menu-active`, `composer` |
| Text | `ink` (primary), `ink-secondary` (supporting), `ink-tertiary` (timestamps, hints, placeholders) |
| Lines | `hairline` (borders, dividers), `edge` (where two panes meet) |
| Accent | `accent`, `accent-text` (accent-coloured text), `accent-ink` (text on an accent fill), `focus` (keyboard ring) |
| Status | `success`, `warning`, `danger`, each with an `-ink` for text on its fill |
| Bots | `identity-*`, one per bot colour |

Rules:

- **No raw colours.** No hex, `rgb()`, or Tailwind palette classes
  (`text-gray-500`, `bg-white`, `text-black`). A skin can't restyle them.
  Exceptions are a third-party logo that needs its own plate and the canonical
  ONOSAN mascot artwork's gradients and facial inks.
- **Hover and pressed fills are ink at low opacity:** `hover:bg-ink/[0.06]`,
  `active:bg-ink/[0.08]`. They work on every skin.
- **Hierarchy comes from ink, not colour.** Use the three ink levels and
  size. Don't use grey hex values or extra opacity to make a fourth level.
- **Accent is rare.** Use it for links, focus and the selected state. In
  Midnight and Daylight the primary button is a neutral ink pill, not an
  accent one. Give a view one primary action at most.
- **Status colours mean status.** Use `danger` for destructive actions and
  errors only, never as decoration.
- **Bot colours belong to bots.** Use `identity-*` only for things owned by
  one bot: its mark, its bubble, `.bot-button`.
- **A new token goes in every skin.** `src/lib/skins.test.ts` fails
  otherwise. Run `pnpm check:contrast`: text clears 4.5:1 on every surface it
  sits on.
- **Check both reference skins.** Midnight (dark) and Daylight (light) are the
  reference skins; every change is checked in both. The other skins restyle
  tokens, so a change that only uses tokens works there too.

## 4. Type

Midnight and Daylight use **Geist** for text and **Geist Mono** for code, keys
and paths. A skin may choose its own face; components never set `font-family`
and never add fonts.

Regular text is weight 415 (`--font-weight-normal`, which `font-normal` uses):
Geist is a variable font, so this sits a touch above 400 and a static face
rounds it to 400. Text tracks at +0.012em (`--tracking-ui`, set once on
`body`); a skin or a theme with its own face resets it to 0, and code and keys
are never tracked. Titles of 17px and up keep `tracking-[-0.01em]`.

| Use | Size / line height | Weight | Ink |
|---|---|---|---|
| Page or dialog title | 20px, `tracking-[-0.01em]` | 600 | `ink` |
| Sheet, section or Settings page title | 17px | 600 | `ink` |
| Chat text, both modes | 15 / 22px | 415 | `ink` |
| Inline code | 0.93em of its text, on ink at 4% | 415 | `ink-secondary` |
| Menu item (`MENU_ITEM`) | 14 / 18px; the composer's menu 14 / 20px in 32px rows | 415 | `ink` |
| Body, rows, menu rows (`MENU_ROW`) | 13 / 18px | 415 | `ink` or `ink-secondary` |
| Names in lists (bots in the sidebar 14 / 20px) | 13 / 18px | 500 | `ink` |
| Sidebar group labels ("Bots", "Tools", a department) | 13 / 18px | 415 | `ink-secondary` |
| Sidebar places (the rows under "Tools") | 14 / 20px | 415 | `ink` |
| Pinned bot captions | 12 / 16px | 415 | `ink` |
| Speaker names in transcripts (people and bots) | 13px | 600 | bot colour, else `ink-secondary` |
| Meta, hints, menu group labels | 12 / 16px | 415 (menu group labels 500) | `ink-tertiary` |
| Timestamps | 12 / 16px | 500 | `ink-tertiary` or `ink-secondary` |
| Keycaps (`ShortcutHint`), tiny badges | 11px | 415 | `ink-secondary` or `ink-tertiary` |

Rules:

- **Buttons size their own labels.** `.ui-button` and its variants set the
  size and weight; don't add text classes to them.
- **Stick to the table.** No 16px or 18px body text. Nothing under 12px
  except keycaps and tiny badges, in both modes: Advanced uses the same scale
  as Simple.
- **Three weights:** 415 for text (`font-normal`), 500 for names, labels and
  timestamps, 600 for titles and for speaker names in transcripts. No 700.
- **Sentence case everywhere.** Titles, buttons, menu items and labels.
  No ALL CAPS labels and no Title Case.
- **One line for titles and rows.** Truncate with `truncate` and keep the
  full text reachable (a `title` or the opened view). Let body text wrap.
- **Numbers that change in place** (timers, counts, usage) use
  `tabular-nums` so they don't jitter.

## 5. Shape

Midnight and Daylight share one radius scale. Other skins, and phone-width
windows, retune the radius tokens, which is why you use the class for the
element's job and never a pixel value:

| Element | Radius | Class |
|---|---|---|
| Buttons, pills, chips, avatars | full | the button and chip classes, `rounded-full` |
| Menu rows | 6px | `rounded-md` |
| Fields, controls | 8px | `rounded-lg` |
| Cards, menus, popovers, sidebar rows and pinned bots | 12px | `rounded-xl` |
| Dialogs | 14px | `.ui-modal` |
| Bubbles, cards in the transcript | 18px; a bubble in a run of its sender's bubbles keeps a 6px tail at its bottom corner on its own side (`joinedCorners`) | `rounded-4xl` |
| Composer | 22px (18px once it wraps, and always in Advanced mode, whose field sits above a footer row) | set by the composer |
| Window panes | 0 | |

- **No in-between values** (`rounded-[10px]`, `rounded-[14px]`). Pick the step
  for the element's job.
- **A nested shape is smaller than its container.** A card (12) in a dialog
  (14) is right; a 12px card inside a 12px menu is not.

## 6. Space and layout

- **Use the 4px grid.** Tailwind's spacing scale. An arbitrary value like
  `py-[7px]` belongs in a shared recipe with a reason, not in a one-off.
- **One inset per surface.** Everything in a panel, menu or card starts at the
  same left edge and ends at the same right edge. Leading icons sit in a fixed
  gutter (`MENU_GUTTER`, 16px) so labels line up whether or not a row has an
  icon.
- **Labels line up with their heading.** Put shortcut letters, counts and
  chevrons at the end of a row, not before the label.
- **Control heights: 24, 28, 32 or 36px.** Menu rows are 30px (32px in the
  composer's menu). The chat header's controls and the sidebar's top buttons
  are 36px; beside the thread tabs band both are 32px, on the same centre
  line. On touch screens, targets grow to 40–44px with the `touch:`
  variant.
- **Inline compact buttons are 22px** (`.ui-button-xs`, 行内紧凑按钮). The one
  step below 24, and only inside an app detail's status rows: an action that
  belongs to a row (connect, manage, update, ⋯) matches the 22px status pill
  beside it. A page or section action never takes it; it stays at 36px.
- **Sidebar rows:** Simple's rows have 8px padding and a 10px gap after the
  36px avatar; every row hovers at `bg-ink/[0.06]`. The sidebar is 280px wide
  in both modes; pinned bots are 95 × 92px tiles with a 60px avatar. Pinned
  pages never join them: a bot's context pages are in Activity, and outputs are in Library.
- **Group chats show their current conversation.** Existing topics remain
  accessible through the sidebar and thread picker. Notifications and Inbox
  entries open the topic in the main chat; sending continues that topic.
- **The sidebar stays open beside a side panel** while the chat keeps 440px:
  from 1040px with a 320px panel (a room, Simple's inbox), from
  1280px with a wider one. Narrower, it folds to its avatars.
- **Simple's bot panel never moves the sidebar.** Opening or closing it leaves
  the sidebar's width and its pinned bots exactly as they were. The chat makes
  the room; under 920px, where the chat would get less than 320px, the panel
  floats over the chat's edge instead.
- **Simple's chat header floats over the transcript** (see [section 8](#8-surfaces-and-depth)):
  the first message rests just below it at the top of the history, and only its
  controls take clicks.
- **The chat header's model pill folds to its AI's mark** while a side panel
  narrows the chat, in a round button the size of the header's others; its
  label still names the model.
- **Group with space before you group with lines.** Add a divider only between
  groups that space alone can't separate. Never a divider under a heading.
- **No cards inside cards.** If a card needs sections, use spacing and a group
  label.
- **Use logical properties.** Write `ms-`, `me-`, `ps-`, `pe-`, `start-` and
  `end-`, never `ml-` or `left-`, so right-to-left layouts mirror. Directional
  icons flip with `rtl:-scale-x-100`.
- **Design for 1440×900 and check it narrow.** Nothing may clip or overlap at
  the smallest window the app allows.

## 7. Icons

- **Use `lucide-react` only.** No emoji as icons, no icon fonts, no
  hand-drawn SVGs for things Lucide has. Product marks (the Maus, third-party
  logos) are the exception.
- **Sizes:** 16px in menus, rows and toolbars, and in every 36px or 28px
  button; 14px next to 12–13px text; 12px for disclosure chevrons.
- **Don't set `strokeWidth`.** The stylesheet draws every Lucide icon at 1.9,
  menus included. The only exceptions are a glyph on a filled control (the
  send arrow) and deliberately heavy marks (a check, a filled badge).
- **Icons are bare.** Don't put them in tinted squares or circles. A bot's
  avatar is the only mark that gets a plate.
- **Decorative icons get `aria-hidden="true"`.** An icon-only button needs an
  `aria-label`, and a `title` when its meaning isn't obvious.
- **One icon, one meaning.** If an icon already means something in the app,
  don't reuse it for something else.

## 8. Surfaces and depth

- **Only floating things cast shadows:** menus, popovers and dialogs. Use
  `menu-surface` or `popover-surface`, which carry each skin's shadow. Cards
  in the page are flat, with a `hairline` border or a tint. Two things in the
  chat also float, over the scrolling transcript: the chat header's pill and
  controls (`shadow-(--shadow-float)`, through `ELEVATED_FLOAT`) and the
  composer (`shadow-(--shadow-composer)`, through `ELEVATED_COMPOSER`). The
  lift shows on light grounds only; in Daylight the composer drops its 0.5px
  ring at rest and gets it back on hover and focus.
- **Simple's chat header has no band.** The transcript runs up to the
  window's top edge under the floating pill and buttons and fades in, in even
  steps, over the header's 60px (a mask on the scroller, so any skin's ground
  shows through). A solid band cut messages off at the header; the floating
  controls already carry their own lift. Advanced keeps its band.
- **Borders are 1px `hairline`.** Panes meet on a 0.5px `edge`. An element in
  the page gets a border or a tint, not both, and no shadow. Floating surfaces
  take their surface class, which already balances all three. One exception:
  a bot's bubble is a tint finished with a faint top-lit sheen and a 0.5px
  inset line of ink at 6% (`BOT_BUBBLE_FINISH`), on light grounds only; a
  dark ground keeps the flat tint.
- **Rich content in a reply stays in the bubble.** Tables, code and quotes are
  drawn alike: no fill of their own, a 1px hairline and a faint tint. One
  reply is one bubble.
- **Scrims** (`ui-scrim`) dim the app behind a modal dialog; nothing else
  dims the app.

## 9. Components

Reuse what exists. If something is missing, add it once to the shared module
and use it everywhere, rather than styling a one-off.

| You need | Use |
|---|---|
| Class merging | `cn()` from `src/lib/cn.ts` |
| A button | `.ui-button` with `-sm` / `-md` / `-lg`, `-pill`, `-primary`, or `.ui-icon-button` |
| A chip or pill | `.ui-chip` (static), `.ui-pill` (clickable) |
| A menu | `MENU_SHEET`, `MENU_ROW`, `MENU_LABEL`, `MENU_SEPARATOR`, `MENU_META` and the rest of `src/components/menu-recipe.ts`; `SidebarPopoverMenu` for anchored menus; `useMenuMotion` |
| A dropdown | `Select` from `src/components/Select.tsx`; never a page-local native `<select>` |
| A dialog | `.ui-modal`; `useModalDialog` for the focus trap, Escape and returning focus |
| A confirmation | Don't add one (see [section 2](#2-where-things-go)). Existing ones use `ConfirmDialog` |
| Closing on Escape or outside click | `usePopoverDismiss` |
| A switch | `Switch` from `src/components/SettingsPrimitives.tsx` |
| Settings rows | `SettingsGroup`, `SettingRow`, `SettingsDisclosureRow` |
| Bot panel rows | `src/components/bot-panel/rows.tsx` (`NavRow`, `SwitchRow`, `Segmented`, `ItemRow` and more) |
| A keyboard shortcut hint | `ShortcutHint` |
| Copy to clipboard | `copyText` from `src/lib/copy-text.ts` |

`Select` owns the trigger styling, label association, disabled state and focus treatment. In Settings, its expanded single-select list follows the [composer's add-menu reference](docs/requirements/shared/rel005-upstream-retirement-and-identity/design/settings-select-reference.png): a 12px radius, 0.5px settings edge, opaque `menu` background, 4px inset and the skin's shared `--shadow-popover`. Options use 14/20px text, a 32px minimum height, 8px horizontal inset and 6px corners. Hover and keyboard focus use `menu-hover`; selection uses a trailing checkmark instead of a solid accent row.

Settings popups keep the trigger's width when it is at least 200px; shorter controls open a 200px menu so labels have room beside the checkmark. Align to the trigger's inline-start edge, allowing viewport collision handling to shift or open upward. Cap width at the viewport minus 16px and height at the smaller of 320px and 60dvh; long labels wrap and long lists scroll. Trigger dimensions keep their existing settings rhythm. Closed settings selects use inline flex with centered alignment, zero vertical padding and a 20px line height; the selected label and chevron share the control's vertical center in enabled, disabled and narrow layouts. Verify both the closed trigger and open picker.

Styled menus use `appearance: base-select` on the shared native control and its top-layer picker. The browser retains form values, label association, typeahead, disabled options, focus and keyboard navigation. Escape closes the picker before an owning editor or dialog. Browsers without this capability retain the native picker. Settings selects use this menu automatically. The Bot selector in New automation and the CodeHub site picker use `Select popup="menu"` to share the same popup rules while retaining their existing closed-control dimensions. Other selects outside Settings keep their existing appearance.

## 10. Motion

Motion explains a change. It never decorates.

- **Use the tokens:** `animate-pop-in` / `pop-out` (menus, 200ms),
  `animate-panel-in` (240ms), `animate-msg-in` (180ms), `animate-fade-in`.
  Movement eases with `cubic-bezier(0.22, 1, 0.36, 1)`; fades use `ease-out`.
- **Panes keep their width while they move.** A side panel slides in and out
  over the window's edge at its full width (`animate-panel-beside-in`, 240ms)
  while the room it takes grows or shrinks, so the chat glides and nothing in
  the panel rewraps. Words leaving a control fade, drift a few pixels and soften
  rather than being cut off; they never wrap mid-way.
- **300ms ceiling.** Only first-run onboarding and a streaming reply's blocks
  fading in (600ms, `ease-out`, once per block) may run longer.
- **Nothing scales in from zero.** Things grow from about 96% and fade.
- **Hover and press transitions are 120ms** on colour and opacity only. Don't
  animate layout. One exception: buttons (`.ui-button`, `.ui-icon-button`)
  and the sidebar's bot rows and pinned bots shrink to 98% while pressed, over
  50ms, and not at all with reduced motion. The stylesheet does this; don't
  add your own press scale.
- **No loops** except a live status that is really live (a bot working).
  Never animate something just to draw the eye.
- **Mascots hold still at rest.** A mascot moves while its bot is doing
  something, for a beat that explains a change, and under the pointer (its
  eyes follow, it blinks). Every change blends in over about 300ms, and it
  settles and stops when the reason ends.
- **Respect reduced motion.** Pair every transition with
  `motion-reduce:transition-none` and every animation with
  `motion-reduce:animate-none`, or gate it in CSS on
  `prefers-reduced-motion` and `[data-reduced-motion="true"]`.

## 11. Words

The words are part of the design. Write the way a calm, competent colleague
talks.

- **Sentence case, short sentences, no exclamation marks.** No marketing
  excitement inside the app.
- **Buttons say what they do:** "Save", "Connect Gmail", "Delete bot". Not
  "OK", "Submit" or "Yes".
- **Errors say what happened and what to do next:** "Couldn't reach Gmail.
  Check that you're online and try again." Never blame the person, never show
  a raw error code without a sentence before it.
- **Name controls exactly as they're labelled.** If copy says "open
  Automations", the button reads "Automations" (a test checks this).
- **Use the product's words.** "AI Bot Cloud" or "the Cloud", "cloud
  desktop", "This computer", "AI", "Organization". The vocabulary tests list
  the retired ones and the internal words to avoid.
- **Show values, not explanations.** "Theme · Midnight" beats a sentence about
  themes. "Your name · Not set yet" beats an empty field with grey text.
- **Empty states are one line and one action.** Say what goes here and how
  to add the first one. No paragraphs, no illustrations made for the occasion.
- **Never promise.** No "coming soon" and no teasers for unbuilt features.
- **Use "…" (one character)** for work in progress ("Saving…") and for a
  command that asks for more before acting ("Rename…").
- **Every string goes through `t("…")`** with its English in
  `src/locales/en.json`. Changing the English of an existing key makes its
  translations stale; follow [`docs/localization.md`](docs/localization.md).
  Simplified Chinese covers every source key, including native UI and accessible
  names; `pnpm i18n:check` rejects missing entries. Real product names, model IDs,
  commands, addresses and protocol names keep their spelling.
  Placeholders are never labels: a field has a visible label or a clear
  `aria-label`.

## 12. States

Before a UI change is done, it handles each of these:

- **Default, hover, focus-visible, pressed, disabled.** The shared classes
  dim disabled controls themselves; a custom row uses `disabled:opacity-50`
  and drops its hover fill. Say why it's disabled when the reason isn't
  obvious.
- **Loading.** Keep the layout steady; reserve the space. A spinner only if it
  takes over 300ms. No skeletons for things that load in under a second.
- **Empty.** See [section 11](#11-words).
- **Error.** Inline, next to what failed, with a way to retry.
- **Long and odd content.** A 60-character name, a 2,000-row table, an emoji,
  Arabic or Hebrew text, no avatar.
- **Narrow window, touch screen, light and dark skins.**

## 13. Compact layout and detailed controls

The main interface uses the compact sidebar, chat header and pill composer.
There is no global mode switch. Old mode choices and mode notices are retired;
fonts, chat width, pinned pages, drafts and saved bot settings are retained.

All settings pages use their recorded permission rules. Primary controls are visible; maintenance and optional service groups use local disclosures. Search and old links expand and locate the target. Opening a disclosure never changes permission, approval level or a saved Bot setting.
Bot defaults and rules shows Runtime limits directly as an ordinary group. BETA, immediately before About, contains early-access browser controls and skill authoring, automatic learning and learned-skill sharing. Keep their existing permissions, capability checks, labels, descriptions and save handlers. Browser enablement, proxy and profiles remain in Runtime environments. Its groups are Browser and Skill learning and sharing; each uses a single heading, without the generic early-feature introduction. Skill authoring is the capability switch; Automatically create and improve skills enables background conversation reviews that may create or update skills. Their labels, descriptions, accessibility names and prerequisite hints use the same terminology. Search, old experimental links and the Bot-facing settings map point to BETA; opening the page never enables a control or changes saved values.
A Bot's Overview contains its single settings surface. Unique low-frequency permissions, voice and history controls live in the More settings dialog. Saved settings-page links land on Overview and keep their requested editor or group. There is no second complete detailed-settings tree. Default call mode lives in AI → Voice and calls beside speech replies and realtime calls, and explicitly applies only to the current device. General retains the device preference for team members and remote clients without the AI page. Computer and context diagnostics keep their own local details without changing the layout.

An ordinary Bot has one continuous chat. Its approval card has one shared ApprovalModeSelector; the composer, Add menu and phone footer have no approval choices or override chips. Keep provider-supported levels, local Auto confirmation and the Bot command allowlist in that selector. Display the continuous chat's effective level for legacy data without writing on open; an explicit selection synchronizes the Bot and existing work through the established save path. The popup fits the owning card, and Escape returns focus without closing Bot settings.

## 14. Accessibility

- **Never remove the focus ring without a replacement.** The global
  `:focus-visible` ring uses `--color-focus`. Menu rows show focus as their
  hover fill; text fields colour their border.
- **Everything works from the keyboard.** Menus move with the arrows, Home and
  End, type-ahead, Enter and Escape (`src/components/model-menu-keys.ts`,
  `src/lib/menu-keys.ts`). Tab never lands on something hidden.
- **Hover-only controls also show on touch and on keyboard focus.** Pair
  `group-hover:opacity-100` with a `touch:` rule and a `focus-visible` or
  `focus-within` rule. A test enforces this.
- **Disclosures** use a button with `aria-expanded` and `aria-controls`, and
  hide their content with the `hidden` attribute.
- **Dialogs trap focus and give it back** (`useModalDialog`, or
  `ConfirmDialog`, which does it itself). A destructive
  confirmation focuses Cancel, so a stray Enter never deletes anything.
- **Use the right role:** `role="switch"` with `aria-checked` for switches,
  `aria-pressed` for segmented buttons, `aria-live="polite"` or
  `role="status"` for messages that appear on their own.
- **Contrast:** text 4.5:1, focus rings and control edges 3:1, on every skin.
- **Chat text and inputs use `dir="auto"`** so mixed-direction text reads
  correctly.

## 15. What the checks enforce

| Check | Rule |
|---|---|
| `pnpm check:contrast` | Every skin's text clears 4.5:1 on its surfaces |
| `src/lib/skins.test.ts` | Every skin defines every token |
| `src/lib/control-scale.test.ts` | Button heights 32 / 28 / 24px, on skin tokens |
| `src/components/Select.guard.test.ts` | No native `<select>` |
| `src/components/touch-actions.test.ts` | Hover reveals have touch and focus versions |
| `src/components/chat-dir-auto.test.ts` | Chat inputs use `dir="auto"` |
| `src/lib/copy-text.guard.test.ts` | Clipboard writes go through `copyText` |
| `src/locales/vocabulary.test.ts`, `everyday-words.test.ts`, `words.test.ts`, `welcome-words.test.ts` | Product words, no internal words, no retired names, no em dashes in the welcome |
| `pnpm i18n:check` | Locale structure, placeholders, stale translations |
| `scripts/testing/file-size-ratchet.test.ts` | No file grows past its line limit |

## 16. Before you open a UI pull request

- [ ] It follows sections 1–14, or the PR changes this file and says why.
- [ ] Only tokens, the radius scale, the type table and existing components.
- [ ] Checked in **Midnight and Daylight**, in **Simple mode** (and Advanced
      if you touched it), at 1440×900 and at a narrow width.
- [ ] Every state in [section 12](#12-states) handled.
- [ ] Works with the keyboard alone; focus is visible throughout.
- [ ] New strings go through `t()`; `pnpm i18n:check` passes.
- [ ] Before/after screenshots in the PR for both skins; a short video for
      anything that moves.
- [ ] Screenshots use test data, never real accounts, names or messages.

The Apps panel lists native integrations and direct MCP applications only. Composio catalog tiles, category previews, recommendations and project-key setup prompts are not shown. Keep the existing opaque popup, search, Connected filter, MCP management and native connection cards. The sidebar uses its neutral Apps icon instead of third-party catalog logos.
AI's Other services and Settings search omit the Composio project-key row. Old
key links cannot restore it; saved credentials and backend compatibility remain.

Model connections use one Pi form for API protocols, address, key and individual
model rows. Keep Read models beside Add model; reading updates the draft without
saving, preserves manual entries and ignores results for an old address. The
legacy compatible-API form stays hidden. Ollama and LM Studio quick detection
add to the same Pi connections; a listed model is not a verified invocation.

AI settings put chat connections first, then image generation, voice and calls,
and decision-model configuration. Local-model setup is last. Each setup
category uses its own SettingsRows card and a meaningful category mark. Images
and Decisions use the same heading style, spacing and text start as Voice and
calls. Keep connection names, model-count tags and wrapping API addresses distinct. Reuse
the dedicated image/helper forms rather than repeating their credential catalog;
explicit key links still reveal their original editor and keep it mounted.

The MCP manager puts its servers first, followed by one Claude Code local
configuration group and a quiet information footer. The empty server area has
a solid hairline and a neutral tint. The two Claude Code switches share one
opaque card with a divider, short descriptions and independently expandable
details. Keep the primary Add action at the top, the existing type scale and
theme tokens, and the current save and server-management behaviour.

Device pairing pages retain their navigation and back/focus behavior. Add computer, connect server, re-pair and the pairing-code page show localized “In development” content and do not generate codes or probe hosts. Existing devices and local always-on controls remain.

Credential recovery belongs to Settings → Vault, after the existing Vault controls.
Use SettingsGroup, SettingsRows, SettingRow, the shared Select and SettingsDialog;
keep their current theme tokens, 13px form text and narrow-window layout. Offer
only the scopes returned for the signed-in user: personal on the local workspace,
team shared plus own member for team admins, own member for other team members.
The backup password stays masked with an explicit show/hide control. Export
confirms the password; restore validates it, previews metadata and requires a
separate replacement checkbox when credentials exist. Block dialog dismissal
during a request, keep errors in place, restore focus on cancel and clear drafts
on exit or success. Member recovery refreshes Vault and connection status;
personal/team recovery uses the existing restart notice. Never display secret
values or implementation paths in the preview.

Folder access uses the existing AskCard in pending approvals. Show the requesting
Bot, complete canonical folder path, read-only or read-and-modify scope and the
reason before the Allow button. A folder picker only selects and validates the
path; confirmation remains a separate action. Reuse AskDetail and AskError, keep
buttons stable while saving, and wrap long paths at narrow widths. A settled
transcript result uses that same AskCard shell: the existing approved, declined,
or ended title, and the path in AskDetail, with no actions. An unhandled
transcript request stays plain text; the card above the composer is still the
only place to allow or cancel.
Working folder and extra-folder permissions share one editor in Computer → Files and the Overview Working folder dialog. Library is the single collection for created or modified files, pages and apps. Show the actual working path with wrapping, an inline Change action, a native picker or manual path fallback, and an explicit Use private folder action. A confirmed change saves the Bot default and its continuous main chat together while idle; existing files stay in place. Saved Bot editors and old folder links open the dialog without selecting a different chat or closing Overview. Creation drafts retain their initial directory selection.
Extra-folder permissions start collapsed and load on expansion. Reuse SettingsRows and SettingRow for approved folders and per-folder Revoke buttons. Do not display the Bot memory directory as its execution folder. Preserve loading, retry, empty and revoked states, existing reply-file grants, English/Chinese strings and both skins.

AI settings group connections by capability: chat models, image generation,
speech replies, realtime calls and Jev decisions. Reuse SettingsGroup,
SettingsRows, SettingRow and the shared service ConnectionCard. Each connection
edits its supplier, API address, masked key and model in one draft and one save;
speech also edits the voice. Built-in addresses and protocol-owned models stay
read-only. Compatible endpoints keep editable addresses and model IDs. Model
suggestions use the platform-owned datalist; arbitrary supported IDs remain
editable. Keep saved keys out of the DOM, preserve them on unchanged addresses,
clear draft keys on supplier changes, focus invalid fields and retain failed
drafts for retry. Shared credential scopes are stated beside the key field.

SiliconFlow and MiniMax speech use the same connection editor, with fixed native
API addresses, separate masked credentials and editable model and voice IDs.
Voice suggestions reuse the native datalist. A sample plays the saved connection;
its button can stop preparation or playback. Show sample errors in place, allow
retry, and stop the sample when its provider, model or voice changes or settings
close. Bot voice choices use these suppliers without adding another key editor.

Seedream and Bailian image generation use the single image service connection
card. Its API base URL remains editable for account endpoints and regional
workspaces. Each image credential belongs to its supplier and saved address;
changing the address requires a fresh key. Model suggestions use the existing
datalist, with account-specific IDs still editable. The native configuration
check states its limited result; authentication and output require a generation
request. The settings show the image service and per-reply image limit. Generation,
editing and avatars use the selected service and report its failures without
switching provider. Existing provider credentials remain saved; old backup
metadata is ignored when reading and removed on a normal save.

Native image editing uses these same saved connections and the existing
`edit_image` tool. Explain which suggested models require a reference image;
never substitute a different model silently. Seedream and Bailian Qwen-Image
accept one reference with a text instruction; SiliconFlow uses Qwen-Image-Edit
or Kolors. Transparent markup remains specific to OpenAI GPT-Image-2.6. Keep
source files within the bot's authorized folders and edited results in chat
attachments, sharing image limits and cancellation with generation.

SiliconFlow images, Qwen-TTS, Seed TTS, Tencent speech and Qwen/Doubao realtime
reuse these functional connection cards. Keep credentials separate by capability.
Qwen regional/workspace addresses remain editable and require new credentials on
destination changes. Tencent exposes its encrypted SecretId/SecretKey pair and
voice ID, without an internal model parameter. Doubao realtime exposes App ID and
Access Token together; changing the App ID requires the matching token. Native
realtime voice choices and credential links follow the selected supplier in call
settings. Preserve captions, muting, interruption, Bot delegation and hangup;
the server holds provider credentials and the client gets a per-call capability.

Jev is the sole auxiliary decision supplier; it classifies, scores and routes,
and does not provide auxiliary field extraction. Cloud desktop and VPS credentials
belong to Runtime environments. Vault owns local secrets and credential recovery. Old links and settings
search must resolve to these functional owners. New service cards do not change
the existing typography, colors, field sizes, section spacing or settings shell.

Settings and Bot context editors reuse SettingsPrimitives, SettingsDialog, Select and ConfirmDialog. Select is the shared native-backed owner; Settings styles its top-layer picker with the menu recipe above while preserving browser keyboard and form behavior. Forms validate through their own handlers and show errors inline; textareas use fixed minimum heights, internal scrolling and resize-none. Simple switches save immediately, complex connection drafts use Save/Cancel, and destructive operations focus Cancel in the shared confirmation dialog. One capability has one full editor; other entries show a summary and navigate to it.

About → Updates shows Automatic updates, on by default, followed by Receive prerelease updates, off by default with its BETA tag. Both use the existing update card, SettingRow and shared Switch and save independently on this device. Automatic updates controls background checks and downloads; installation still needs explicit confirmation. Turning it off cancels pending updates and leaves manual checks and installation available. The preview preference selects prerelease and stable releases without downgrading; changing it while automatic updates are off does not start a check. Disable both switches during saves or installation and show persistence failures inline without changing the saved value. Older bridges expose only the controls they support. There is no duplicate control in BETA.

Phone pairing, remote device management, phone app permissions and the hosted account relay are retired. Their old links may open the runtime summary, but cannot start provisioning or grant access. USB Android viewing and manual control are retired; bot-operated USB Android tools retain their existing permissions. Browser and terminal sign-in to a person's own standalone server remain available; the desktop app uses its own terminal approval flow. Legacy enterprise deployment settings fail closed instead of enabling a local workspace with broader access.

## Desktop island and feedback migration

The desktop island uses the Workbench desktop surface. Its edge-attached black shell, concave top corners, ring mascot, Phosphor glyphs, type scale, clock, shelf grid and note editor follow that surface in every app skin. Hovering the summary opens the shelf. The mascot opens an anchored 400 × 610 assistant with Chat and Messages tabs. The shelf is the single enabled page. Its collapsed summary displays actual local file and note counts.

Show a new or redocked shelf only after the renderer acknowledges its current layout. Dock changes apply the target geometry without width/height interpolation; expansion and collapse on the same edge keep their existing animation. A delayed acknowledgement from an older layout cannot reveal the window.

The shelf sits flush with its work-area edge. There is no configurable docking gap; saved gap values are ignored without replacing files, notes or drafts. The settings page retains its six other controls.

Shelf files are local references. Drag files into the three-column grid, open shortcuts once or ordinary files twice, and clear references through the file menu. Notes support copy, edit, inline confirmations and draft recovery. The shelf is 580 × 40 / 580 × 270 at the top and 64 × 360 / 320 × 560 at the sides. Expansion lasts 200 ms and collapse 160 ms. The assistant and main window share the default Bot thread and maintain independent drafts. The gear opens Settings → Desktop island. Its independent page reuses IslandSettings, shared settings rows and the existing device preferences; Appearance has no duplicate controls.

Feedback lives in Settings → About → Help using SettingsDialog, shared Select and current settings tokens. Its scoped dialog is at most 560px wide; shared dialogs keep their existing width. Description and up to five explicitly selected or pasted images → saved redacted preview → explicit send. Confirmation has one heading, the exact saved description, image thumbnails, a short privacy note, one delivery row and a fixed footer. Diagnostics and UUID stay inside the collapsed Feedback details disclosure. Image viewing reuses the same dialog and restores thumbnail focus on close. Local history, text receipts, image receipts and summary delivery remain separate. Intranet delivery saves JSON for text alone or ZIP for images and sends only a WeLink summary. Detection reuses the existing company/public reachability probe. Failure retains the record and allows same-UUID retry, image supplement and export. No automatic screenshot, chat, file or clipboard collection is introduced. See [REL003 implementation and isolated verification](docs/requirements/shared/rel003-private-feedback-and-welink-handoff/implementation-20261209.md) for scope and evidence.

The previous thirteen built-in Bot templates are retired, including Sigma and Lens. The template library now offers the explicitly requested dr eggbot alongside organization packages. Its red drop avatar stays still; one card opens the actual role, memory and four full skill texts before creation. Its two healthcheck skills run only on request and bring no automations. Creation uses the existing default AI/access, consent, submission lock and rollback flow; the template adds no management grant. Imported presets remain independent, and existing Bots, memories and routines are not migrated. See [REL011](docs/requirements/shared/rel011-dr-eggbot-template/proposal.md).

## Workspace switching

The desktop account menu retains “Switch workspace” even when the places rail is visible. Use the menu's existing disabled style while no other workspace can open, or the native chooser is unavailable; only other entries that can open count as destinations. Keep the native chooser and data boundaries unchanged.

## Routine scheduling controls

The routine editor shows the owning Bot as read-only text. Its time section groups the saved user timezone, exact/flexible execution, independent early/late minute fields and chat/silent results. Reuse the shared select and input styles; keep Save and Cancel reachable in a 430 × 800 window. Recurring work defaults to a 15-minute window on each side, one-time reminders to exact. Show timing and silent status in the routine list. Remove executor selection, routine attachments, overlap, timeout, previous-result continuity, startup-run and Run now controls without changing calendar-call attachments or historical records. See [REL012](docs/requirements/shared/rel012-routine-scheduling-alignment/proposal.md).

## Tool approval cards

Place Cancel turn on the left of the pending action footer and the decision buttons on the right. Keep cancellation outside Details; show the disclosure only when actual tool approval records exist. Preserve the distinction between rejecting one request and stopping its turn.

One-time computer permission and ordinary tool approval cards share the receipt-card surface: 560px maximum width, 26px corners and 16px inset, with content-sized height. Show the requester, real purpose when known and the full permission scope. Pending decisions live in the chat; settled records collapse, with individual decisions and raw tool parameters behind inline disclosure. Use a neutral shield while waiting and a small success-color check for permission granted only. Preserve the Bot avatar and theme typography. Special business proposals and their original actions retain their existing surfaces. See [REL005 approval-card verification](docs/requirements/shared/rel005-upstream-retirement-and-identity/qa-computer-approval-cards-20261206.md).
