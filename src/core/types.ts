/** All money is whole pence. Money in is positive, money out is negative. */
export interface Row {
  date: string; // yyyy-mm-dd
  description: string;
  amount: number;
  balance: number | null;
}

export interface Check {
  status: "matched" | "mismatch" | "unchecked";
  /** Rows where the printed balance and the running total part ways. */
  breaks: { row: number; difference: number }[];
}

export interface Statement {
  file: string;
  account: string | null;
  /** Worked out from the whole account number, which is not kept. Tells apart accounts with the same last four digits. */
  code?: number;
  opening: number | null;
  closing: number | null;
  rows: Row[];
  /** The first and last day the statement says it covers. */
  period?: [string, string];
  check: Check;
  /** Some of the file looked like payments but could not be read. */
  incomplete?: boolean;
  /** Things the reader could not prove, in words for the person checking. */
  notes?: string[];
}

/** A run of text on a page. y grows downwards. */
export interface Word {
  text: string;
  x: number;
  right: number;
  y: number;
}
export type Page = Word[];
