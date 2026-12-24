/** The two names a new company starts with (#178): what is wrong with them, the company's first */
import { cleanMemberName } from "@kennwort/core";

export type NamesProblem = "company-missing" | "company-invalid" | "name-missing" | "name-invalid";

export const namesProblem = (company: string, name: string): NamesProblem | undefined =>
  company.trim() === ""
    ? "company-missing"
    : cleanMemberName(company) === undefined
      ? "company-invalid"
      : name.trim() === ""
        ? "name-missing"
        : cleanMemberName(name) === undefined
          ? "name-invalid"
          : undefined;
