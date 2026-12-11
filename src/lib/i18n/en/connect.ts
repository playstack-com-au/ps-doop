/** Connect AI: the agent picker, each agent's setup steps, and the desktop Codex hand-off. */
export const connect = {
  blurbClaudeCode: 'Connect from your terminal',
  blurbClaude: 'Add Playstack to Claude',
  blurbChatgpt: 'Connect in your browser',
  blurbCodex: 'ChatGPT desktop and Codex CLI',
  blurbVibe: 'Vibe CLI and Vibe Desktop',
  blurbCursor: 'Add Playstack to Cursor',
  otherClientName: 'Other MCP client',
  headlessName: 'Headless agent or server',
  blurbHeadless: 'n8n, Mastra, CI and scripts, with an agent key',
  blurbOtherClient: 'Use a manual connection',

  chooseTitle: 'Choose your agent',
  chooseLede:
    'Let an agent you already use work on this canvas via MCP. Choose yours to see its connection instructions.',

  pointAtTitle: 'Point it at this canvas',
  pointAtWithPrompt: 'Paste this as your first message. Everything else the agent needs comes from the server.',
  pointAtNoPrompt: 'Open a canvas and tell the agent to work on it. Everything else it needs comes from the server.',
  approveSignInTitle: 'Approve the sign-in',

  claudeCodeLede: 'Three steps, about a minute. Claude Code then designs on this canvas as you.',
  claudeCodeAddTitle: 'Add Playstack as an MCP server',
  claudeCodeAddBefore: 'Run this once in any terminal. It registers the ',
  claudeCodeAddAfter: ' server for every project.',
  claudeCodeSignInTitle: 'Sign in from Claude Code',
  claudeCodeSignInBefore: 'Inside Claude Code type ',
  claudeCodeSignInPick: ', pick ',
  claudeCodeSignInThen: ', then ',
  claudeCodeSignInAfter: '. A browser tab opens so you can approve the connection.',

  claudeDesktopLede: 'Add Playstack from the desktop app, confirm in Claude, and start designing together.',
  claudeDesktopAddTitle: 'Add Playstack to Claude Desktop',
  claudeDesktopAddBody:
    'Click Add to Claude in the Playstack desktop app, then confirm the installation in Claude. Your Playstack server address is filled in for you.',
  claudeDesktopConnectTitle: 'Connect your Playstack account',
  claudeDesktopConnectBody:
    'Enable the extension in Claude. Sign in to Playstack in the browser that opens and approve the connection.',
  claudeDesktopPointWithPrompt:
    'Start a new Claude chat, enable Playstack in the tools menu, and send this as your first message.',
  claudeDesktopPointNoPrompt:
    'Start a new Claude chat, enable Playstack in the tools menu, and tell it which canvas to work on.',

  claudePublicLede: 'Claude’s online connector needs a publicly reachable HTTPS server.',
  claudeLocalTitle: 'Use the desktop connection for this server',
  claudeLocalBody:
    'This Playstack address is local or uses HTTP. Choose Desktop app above to connect from your computer, or open Playstack at its public HTTPS address.',

  claudeWebLede:
    'Add Playstack to your Claude account, approve the connection, and start designing. No download needed.',
  claudeWebAddTitle: 'Add Playstack to Claude',
  claudeWebAddBody:
    'Open Claude with Playstack’s name and server address already filled in. Review the details and add the connector.',
  addToClaude: 'Add to Claude',
  claudeWebApproveBody: 'Click Connect on the new connector. A browser tab opens so you can approve the connection.',
  claudeWebPointWithPrompt: 'In a new chat enable Playstack under the tools menu and send this as your first message.',
  claudeWebPointNoPrompt: 'In a new chat enable Playstack under the tools menu and tell it which canvas to work on.',

  chatgptPublicLede: 'ChatGPT needs a public HTTPS address or a secure tunnel to reach this Playstack server.',
  chatgptReachTitle: 'Make your Playstack server reachable',
  chatgptReachBody:
    'ChatGPT cannot reach this address directly. Open your public HTTPS Playstack address and start this connection there, or configure an OpenAI Secure MCP Tunnel for this server.',
  chatgptGuide: 'View ChatGPT setup guide',

  chatgptLede: 'No download. Open ChatGPT, paste the server address below, and approve the Playstack connection.',
  chatgptOpenTitle: 'Open ChatGPT plugins',
  chatgptOpenBefore: 'Click the ',
  chatgptOpenMiddle: ' button on the Plugins page, then ',
  chatgptOpenAfter: '. Your account or workspace must allow custom servers.',
  chatgptOpenButton: 'Open ChatGPT setup',
  chatgptAddTitle: 'Add Playstack and sign in',
  chatgptAddBefore: 'Name it ',
  chatgptAddDescribe: ', describe it as a design canvas, and paste this as the MCP server URL. Choose ',
  chatgptAddReview: ', review the permissions, then select ',
  chatgptAddAfter: '. Sign in to Playstack when prompted and install the resulting plugin.',
  chatgptPointWithPrompt: 'Start a new chat, type @ and select Playstack, then send this as your first message.',
  chatgptPointNoPrompt: 'Start a new chat, type @ and select Playstack, then tell it which canvas to work on.',

  codexLede: 'Add Playstack from the desktop app, sign in, and start designing with Codex.',
  codexAddTitle: 'Add Playstack to Codex',
  codexAddBody:
    'Playstack Desktop configures Codex for you. This works with Codex CLI and the Codex tab in the ChatGPT desktop app.',
  codexSignInTitle: 'Sign in from Codex',
  codexSignInBody:
    'Open a new Codex chat. If Playstack needs authentication, sign in from its MCP settings. For Codex CLI, run the command below and approve the connection in your browser.',

  vibeLede: 'Add Playstack from the desktop app, sign in, and start designing with Vibe.',
  vibeAddTitle: 'Add Playstack to Vibe',
  vibeAddBody:
    'Playstack Desktop configures Vibe for you. This works with the Vibe CLI and Vibe Desktop, which share one configuration.',
  vibeSignInTitle: 'Sign in from Vibe',
  vibeSignInBody:
    'Adding the server opens your browser to approve the connection. In a Vibe session, run the command below if Playstack asks you to sign in again.',

  cursorLede: 'Add Playstack to Cursor, sign in, and start designing together.',
  cursorAddTitle: 'Add Playstack to Cursor',
  cursorAddBody: 'Open Cursor and review the server connection. No file download needed.',
  cursorApproveBody:
    'Enable the doop server in Cursor and complete its browser sign-in. Your agent can then work on the canvases you can access.',
  cursorPointWithPrompt: 'Open the Agent chat and send this as your first message.',
  cursorPointNoPrompt: 'Open the Agent chat and tell it which canvas to work on.',

  mcpLede: 'Playstack is a streamable-HTTP MCP server with OAuth. Any client that supports that can design here.',
  mcpConfigTitle: "Add this server to your client's MCP config",
  mcpConfigBefore: 'Windsurf, Zed, Cline and VS Code all read a JSON file like this. Paste the ',
  mcpConfigAfter: ' entry into it.',
  mcpApproveBody:
    'The first time your client connects, a browser tab opens to authorize it. The agent then works as you, and its edits are attributed to you.',

  connectAgentTitle: 'Connect {name}',
  claudeMethodAria: 'Claude connection method',
  desktopApp: 'Desktop app',
  connectOnline: 'Connect online',
  connectionHelp: 'Connection help',
  helpBefore: 'If Claude asks you to sign in first, return here and click Add to Claude again. You can also use ',
  helpAfter: ' in Claude with this address:',
  mcpMethodAria: 'How the client signs in',
  mcpBrowser: 'Sign in with a browser',
  mcpAgentKey: 'Agent key (headless)',
  agentKeyLede:
    'For agents that run without a person at a browser. The key acts as you, on the canvases you can reach.',
  agentKeyCreateTitle: 'Create an agent key',
  agentKeyCreateBody:
    'Name it after the agent that will use it. Copy the key when it appears: it is shown only once, and you can revoke it there at any time.',
  agentKeyOpen: 'Open Settings → Agent keys',
  agentKeySendTitle: 'Send it with every request',
  agentKeySendBody:
    'Add the server with your key as a bearer header, replacing dpk_… with it. n8n’s MCP Client node, Mastra’s MCPClient and most MCP SDKs take headers like this.',
  done: 'Done',

  arrived: '{name} is here — it worked',
  listening: 'listening for {name}…',
  yourAgent: 'your agent',

  codexSetupTitle: 'Open the matching Playstack server',
  codexSetupBody:
    'This setup link is for a different Playstack server or is incomplete. Open Connect AI in the desktop app for that server, or use the manual Codex setup in your browser.',
  vibeSetupTitle: 'Open the matching Playstack server',
  vibeSetupBody:
    'This setup link is for a different Playstack server or is incomplete. Open Connect AI in the desktop app for that server, or use the manual Vibe setup in your browser.',
  backToDoop: 'Back to Playstack',
} as const
