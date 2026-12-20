import {
  getDonorDistanceKm,
  isDonorEligible,
  type DonorRecord,
  type HospitalRecord,
} from "@/lib/localData";

export const initialDonorRadiusKm = 5;
export const expandedDonorRadiusKm = 20;

export type DonorScanRecord = {
  donor: DonorRecord;
  distanceKm: number;
  bloodGroupMatches: boolean;
  eligible: boolean;
};

export function buildDonorScanRecords(
  donors: DonorRecord[],
  hospital: HospitalRecord,
  bloodGroup: string,
  now = new Date(),
): DonorScanRecord[] {
  const seenDonorIds = new Set<string>();
  return donors
    .filter(donor => donor.verified)
    .filter(donor => {
      if (seenDonorIds.has(donor.id)) return false;
      seenDonorIds.add(donor.id);
      return true;
    })
    .map(donor => ({
      donor,
      distanceKm: getDonorDistanceKm(donor, hospital),
      bloodGroupMatches: donor.blood_group === bloodGroup,
      eligible: isDonorEligible(donor, now),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm || a.donor.id.localeCompare(b.donor.id));
}

export function getAlertCandidates(records: DonorScanRecord[], radiusKm: number): DonorScanRecord[] {
  return records.filter(record =>
    record.bloodGroupMatches && record.eligible && record.distanceKm <= radiusKm
  );
}
