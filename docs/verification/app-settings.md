# Bot profile and app settings

Run these checks in an isolated fixture.

```sh
pnpm exec vitest run server/app-settings.e2e.test.ts server/themes.tool.e2e.test.ts
pnpm exec vitest run server/app-settings server/routes/app-settings.test.ts
pnpm exec tsc -p tsconfig.server.json --noEmit
```

The end-to-end tests start a temporary server and send scripted model responses through the Pi SDK. Bot requests reach the `app_settings` tool through its actual MCP connection. Requests from the person use the settings APIs with the fixture owner's session.

## What the tests check

- A Bot can find settings, change its own name and workspace picture, and undo those changes. The test reads the stored profile and fetches the picture from the attachment API.
- An invalid image or a picture outside the Bot's workspace is refused. The person's profile and photo stay under the person's control.
- Workspace limits, provider addresses and keys, engine connections, permissions, window preferences and themes are changed by the person. The fixture verifies the Bot receives a refusal, the attempted write leaves no approved change, and saved credentials do not appear in the conversation.
- Full access, an open desktop window and a webhook turn each exercise the same boundary. The live window still receives the person's theme changes and can restore the previous theme from history.
- Theme import validates the uploaded assets before saving a theme. The theme tests also cover applying a saved theme and restoring it after a different selection.

The fixture verifies the server, tool results and persisted data. Rendering the controls or inspecting an installed application needs a separate UI or installation test.
