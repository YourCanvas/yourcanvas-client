/** Whether a server's plain question is about a file of someone outside the person's organization (Google Workspace's words). */
export const outsideOrg = (question: string | undefined): boolean => !!question && /\bexternal user\b/i.test(question);

export const shownQuestion = (question: string): string => question.replace(/\*\*|__/g, "");
