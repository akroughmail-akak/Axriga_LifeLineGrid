export const collegeAliases: Record<string, string> = {
  Rathinam: "Demo College 1",
  Karpagam: "Demo College 2",
  Hindusthan: "Demo College 3",
  SNS: "Demo College 4",
  "Christ King": "Demo College 5",
};

export function getCollegeAlias(collegeName: string): string {
  return collegeAliases[collegeName] ?? collegeName;
}
