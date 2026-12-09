import { isGroupPurchaseTeam } from "./teams";

export function compactSchoolName(value?: string | null): string {
  return (value ?? "").replace(/\s+/gu, "").toLowerCase();
}

export function expandSchoolAbbreviation(name: string): string {
  if (name.endsWith("초") || name.endsWith("고")) return name + "등학교";
  if (name.endsWith("중")) return name + "학교";
  return name;
}

type SchoolResult = { name: string; nameEn: string | null; team?: string | null };

export function registrationSchoolMatch<T extends SchoolResult>(schools: T[], query: string): T | null {
  const key = compactSchoolName(query);
  if (key.length < 2) return null;
  const expanded = expandSchoolAbbreviation(key);
  const matches = schools.filter(school => {
    const name = compactSchoolName(school.name);
    return name === key || name === expanded || compactSchoolName(school.nameEn) === key;
  });
  if (matches.length) return matches.length === 1 && matches[0].team !== "취소" ? matches[0] : null;
  return schools.length === 1 && isGroupPurchaseTeam(schools[0].team) ? schools[0] : null;
}
