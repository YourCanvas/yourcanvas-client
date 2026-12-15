export const serverLink = (account: string) => `#/assistant/mcp/${encodeURIComponent(account)}`;
export const toolLink = (account: string, tool: string) => `${serverLink(account)}/tool/${encodeURIComponent(tool)}`;
