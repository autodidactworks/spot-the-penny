import type { Statement } from "./types";

type Account = Pick<Statement, "account" | "code">;

/** One of 97 codes from the four digits that are not kept. About a hundred numbers share each code, so it cannot give the number back. */
const codeOf = (digits: string) => Number(digits.slice(-8, -4)) % 97;

/** What a statement keeps about its account: the last four digits, and a code when the file prints the whole number. */
export const accountOf = (digits: string | null): Account =>
  digits ? { account: `ending ${digits.slice(-4)}`, ...(/^\d{8,}$/.test(digits) ? { code: codeOf(digits) } : {}) } : { account: null };

/** False when the last four digits, or the codes, differ. */
export const sameAccount = (a: Account, b: Account) =>
  a.account !== null && a.account === b.account && (a.code === undefined || b.code === undefined || a.code === b.code);
