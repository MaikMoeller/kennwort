/** 16 bytes in base64url, as every vault and entry has it: the last letter carries only two bits */
const ID = /^[A-Za-z0-9_-]{21}[AQgw]$/;

/**
 * Whether a text is meant as an ID. Then it stands for nothing else: were the vault or entry gone,
 * one another member named like its ID would otherwise take its place unnoticed.
 */
export const isId = (text: string) => ID.test(text.trim());
