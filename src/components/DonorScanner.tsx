import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { donorScanDurationPerCollegeMs } from "@/lib/localData";
import { expandedDonorRadiusKm, initialDonorRadiusKm, type DonorScanRecord } from "@/lib/donorMatching";

const collegeScanDurationMs = donorScanDurationPerCollegeMs;
const visibleRowsPerScan = 9;
const collegeDisplayNames: Record<string, string> = {
  "Demo College 1": "Rathinam",
  "Demo College 2": "Karpagam",
  "Demo College 3": "Hindusthan",
  "Demo College 4": "SNS",
  "Demo College 5": "Christ King",
};

function donorGroupName(donor: DonorScanRecord["donor"]): string {
  const collegeName = donor.college_name ?? donor.college;
  return collegeDisplayNames[collegeName] ?? donor.area ?? collegeName;
}

type Props = {
  startedAt: number;
  open: boolean;
  hospitalName: string;
  bloodGroup: string;
  description?: string;
  distanceFiltered?: boolean;
  records: DonorScanRecord[];
  candidates: DonorScanRecord[];
  expandedCandidates: DonorScanRecord[];
  onOpenChange: (open: boolean) => void;
  onComplete: (candidates: DonorScanRecord[]) => boolean;
  onViewResponses: () => void;
};

function formatDonationDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleDateString("en-IN");
}

export default function DonorScanner({
  startedAt,
  open,
  hospitalName,
  bloodGroup,
  description,
  distanceFiltered = true,
  records,
  candidates,
  expandedCandidates,
  onOpenChange,
  onComplete,
  onViewResponses,
}: Props) {
  const [skipAnimation, setSkipAnimation] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [recorded, setRecorded] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const completionAttempted = useRef(false);
  const lastScannedPosition = useRef<{ groupName: string; index: number } | null>(null);
  const profileMatchTimeout = useRef<number | null>(null);
  const scanGroups = useMemo(
    () => [...new Set(records.map(record => donorGroupName(record.donor)))].sort(),
    [records],
  );
  const totalScanDurationMs = collegeScanDurationMs * Math.max(1, scanGroups.length);

  useEffect(() => {
    if (!open || skipAnimation || recorded) return;
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, [open, skipAnimation, recorded]);

  const elapsed = skipAnimation
    ? totalScanDurationMs
    : Math.min(totalScanDurationMs, Math.max(0, now - startedAt));
  const scanComplete = elapsed >= totalScanDurationMs;
  const groupIndex = Math.min(Math.max(0, scanGroups.length - 1), Math.floor(elapsed / collegeScanDurationMs));
  const groupName = scanGroups[groupIndex] ?? "No donor groups";
  const currentCollegeRows = useMemo(
    () => records.filter(record => donorGroupName(record.donor) === groupName),
    [records, groupName],
  );
  const elapsedInCollege = scanComplete ? collegeScanDurationMs : elapsed % collegeScanDurationMs;
  const scanIndex = currentCollegeRows.length === 0
    ? 0
    : Math.min(currentCollegeRows.length - 1, Math.floor((elapsedInCollege / collegeScanDurationMs) * currentCollegeRows.length));
  const visibleStart = Math.max(0, Math.min(
    currentCollegeRows.length - visibleRowsPerScan,
    scanIndex - Math.floor(visibleRowsPerScan / 2),
  ));
  const visibleRows = currentCollegeRows.slice(visibleStart, visibleStart + visibleRowsPerScan);
  const currentMatchIds = useMemo(
    () => new Set(candidates.map(candidate => candidate.donor.id)),
    [candidates],
  );
  const [profileMatch, setProfileMatch] = useState<DonorScanRecord | null>(null);
  const finalCandidates = candidates.length > 0 ? candidates : expandedCandidates;
  const visibleProfileMatch = donorGroupName(profileMatch?.donor ?? { college: "", area: "" } as DonorScanRecord["donor"]) === groupName
    ? profileMatch
    : null;
  const displayedDonor = visibleProfileMatch?.donor;
  const scannedCollegeCount = scanComplete ? scanGroups.length : groupIndex;
  const matchesFound = candidates.filter(candidate => {
    const matchGroupIndex = scanGroups.indexOf(donorGroupName(candidate.donor));
    if (scanComplete || matchGroupIndex < groupIndex) return true;
    if (matchGroupIndex > groupIndex) return false;
    const recordIndex = currentCollegeRows.findIndex(record => record.donor.id === candidate.donor.id);
    return recordIndex >= 0 && recordIndex <= scanIndex;
  }).length;

  useEffect(() => {
    if (!open || scanComplete) return;
    const previousPosition = lastScannedPosition.current;
    const firstUnseenIndex = previousPosition?.groupName === groupName
      ? previousPosition.index + 1
      : 0;
    const matchedRecord = currentCollegeRows
      .slice(firstUnseenIndex, scanIndex + 1)
      .find(record => currentMatchIds.has(record.donor.id));
    lastScannedPosition.current = { groupName, index: scanIndex };
    if (!matchedRecord) return;

    const match = candidates.find(candidate => candidate.donor.id === matchedRecord.donor.id);
    if (!match) return;
    setProfileMatch(match);
    if (profileMatchTimeout.current !== null) window.clearTimeout(profileMatchTimeout.current);
    profileMatchTimeout.current = window.setTimeout(() => setProfileMatch(null), 900);
  }, [candidates, groupName, currentCollegeRows, currentMatchIds, open, scanComplete, scanIndex]);

  useEffect(() => () => {
    if (profileMatchTimeout.current !== null) window.clearTimeout(profileMatchTimeout.current);
  }, []);

  const saveAlert = useCallback(() => {
    if (completionAttempted.current) return;
    completionAttempted.current = true;
    const success = onComplete(finalCandidates);
    setRecorded(success);
    setSaveFailed(!success);
    if (!success) completionAttempted.current = false;
  }, [finalCandidates, onComplete]);

  useEffect(() => {
    if (scanComplete && !completionAttempted.current) saveAlert();
  }, [scanComplete, saveAlert]);

  const expandedMatchCount = expandedCandidates.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Verified Donor Scanner</DialogTitle>
          <DialogDescription>
            {description ?? `${bloodGroup} donors near ${hospitalName} · Demo scan only`}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-emergency">{groupName}</span>
            <Badge variant="outline">Group {groupIndex + 1} of {scanGroups.length}</Badge>
            <span className="text-xs text-muted-foreground">
              {scanComplete ? "Scan complete" : "Scanning verified demo records"}
            </span>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <Switch
              checked={skipAnimation}
              onCheckedChange={setSkipAnimation}
              aria-label="Skip scanner animation"
            />
            Skip animation
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-[1.25fr_0.75fr]">
          <div className="min-w-0 rounded-lg border border-border bg-card/60 p-3">
            <div className="mb-2 grid grid-cols-[1fr_auto_auto] gap-3 px-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              <span>Verified donor</span>
              <span>Blood group</span>
              <span>Scan</span>
            </div>
            <div className="space-y-1 overflow-hidden">
              {visibleRows.map((record, index) => {
                const rowIndex = visibleStart + index;
                const isCurrent = rowIndex === scanIndex && !scanComplete;
                const isScanned = rowIndex <= scanIndex || scanComplete;
                const isMatch = currentMatchIds.has(record.donor.id);
                return (
                  <div
                    key={record.donor.id}
                    className={`grid grid-cols-[1fr_auto_auto] items-center gap-3 rounded-md border px-2 py-1.5 text-xs transition-all ${
                      isMatch
                        ? "border-success/30 bg-success/10"
                        : isCurrent
                          ? "border-emergency/50 bg-emergency/10 animate-pulse"
                          : isScanned
                            ? "border-transparent bg-muted/30 opacity-50 line-through"
                            : "border-transparent bg-muted/20"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Avatar className="h-6 w-6 text-[9px]">
                        <AvatarFallback className="bg-primary/15 text-primary">{record.donor.avatar}</AvatarFallback>
                      </Avatar>
                      <span className="truncate">{record.donor.name}</span>
                    </span>
                    <span className="rounded bg-primary/10 px-2 py-1 font-bold text-primary">
                      {record.donor.blood_group}
                    </span>
                    <span className={isMatch ? "text-success" : isScanned ? "text-emergency" : "text-muted-foreground"}>
                      {isMatch ? "MATCH" : isScanned ? "ELIMINATED" : "SEARCHING"}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
              <span>Showing {visibleRows.length} of {currentCollegeRows.length} verified records</span>
              <span>{matchesFound} matches found</span>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center rounded-lg border border-border bg-card/60 p-5 text-center">
            <div className={`relative mb-4 aspect-[4/3] w-full max-w-[19rem] overflow-hidden rounded-xl border border-red-500/70 bg-slate-950 shadow-[0_0_24px_rgba(239,68,68,0.2),inset_0_0_28px_rgba(239,68,68,0.08)] ${visibleProfileMatch ? "ring-1 ring-emerald-400/70" : ""}`}>
              <div className="pointer-events-none absolute inset-3 z-10">
                <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-md border-l-2 border-t-2 border-red-400 shadow-[-2px_-2px_12px_rgba(248,113,113,0.7)]" />
                <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-md border-r-2 border-t-2 border-red-400 shadow-[2px_-2px_12px_rgba(248,113,113,0.7)]" />
                <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-md border-b-2 border-l-2 border-red-400 shadow-[-2px_2px_12px_rgba(248,113,113,0.7)]" />
                <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-md border-b-2 border-r-2 border-red-400 shadow-[2px_2px_12px_rgba(248,113,113,0.7)]" />
              </div>
              <div className="absolute inset-0 flex items-end justify-center">
                <ScanningPortrait className={visibleProfileMatch ? "opacity-100" : "opacity-0"} />
              </div>
              <div className="scanner-beam absolute left-5 right-5 top-4 z-20 h-[2px] bg-emerald-300 shadow-[0_0_8px_3px_rgba(52,211,153,0.75)]" />
              <div className="absolute inset-x-0 bottom-2 z-20 text-[10px] font-semibold uppercase tracking-[0.3em] text-emerald-200/90">
                Profile scan active
              </div>
            </div>
            {visibleProfileMatch && displayedDonor ? (
              <div className="w-full space-y-2 text-left">
                <p className="mb-2 text-center text-xs font-bold uppercase tracking-widest text-success">Eligible match</p>
                <p className="text-center text-lg font-bold">{displayedDonor.name}</p>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <Detail label="Blood group" value={displayedDonor.blood_group} />
                  <Detail label="College / Area" value={donorGroupName(displayedDonor)} />
                  <Detail label="Distance" value={`${visibleProfileMatch.distanceKm.toFixed(2)} km`} />
                  <Detail label="Last donation" value={formatDonationDate(displayedDonor.last_donation_date)} />
                </div>
                <p className="flex items-center justify-center gap-1 pt-1 text-sm font-bold text-success">
                  <CheckCircle2 className="h-4 w-4" />
                  Eligible
                </p>
              </div>
            ) : (
              <div>
                <p className="font-semibold">Waiting for next eligible profile</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {distanceFiltered
                    ? "Scanning verified donors by blood group, eligibility, and distance"
                    : "Scanning this college roster by blood group and eligibility"}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
          <div className="flex items-center gap-2 text-sm">
            {recorded ? (
              <CheckCircle2 className="h-4 w-4 text-success" />
            ) : scanComplete && saveFailed ? (
              <XCircle className="h-4 w-4 text-emergency" />
            ) : (
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
            )}
            <span>
              {scanComplete
                ? candidates.length > 0
                  ? distanceFiltered
                    ? `${candidates.length} eligible donor(s) found in the initial radius.`
                    : `${candidates.length} eligible donor(s) found in this roster.`
                  : !distanceFiltered
                    ? "No eligible, consenting donor found in this college roster."
                  : expandedMatchCount > 0
                    ? `No eligible donor within ${initialDonorRadiusKm} km, widening radius to ${expandedDonorRadiusKm} km.`
                    : "No eligible donor, widening radius."
                : stageDescription(scannedCollegeCount, groupIndex, scanGroups.length)}
            </span>
          </div>
          {recorded ? (
            <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={onViewResponses}>
              View donor responses
            </button>
          ) : scanComplete && saveFailed ? (
            <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={saveAlert}>
              Retry recording alert
            </button>
          ) : !scanComplete && distanceFiltered ? (
            <Button type="button" variant="destructive" size="sm" onClick={() => onOpenChange(false)}>
              Stop & reset radius
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function stageDescription(scannedCollegeCount: number, groupIndex: number, groupCount: number) {
  return `Scanning group ${groupIndex + 1} of ${groupCount} · ${scannedCollegeCount} group(s) complete`;
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-muted/40 p-2">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className="truncate font-medium">{value}</p>
    </div>
  );
}

function ScanningPortrait({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 240 250" className={`h-[92%] w-auto transition-opacity duration-300 ${className}`} role="img" aria-label="Generated donor profile illustration">
      <path d="M22 250c4-48 24-67 68-78l30 17 30-17c44 11 64 30 68 78H22Z" fill="#087f8c" />
      <path d="m88 176 32 22 32-22-9-28h-46l-9 28Z" fill="#e7b76f" />
      <path d="M69 94c0-43 22-68 51-68s51 25 51 68v37c0 38-25 64-51 64s-51-26-51-64V94Z" fill="#f3c77f" />
      <path d="M66 107c-10-12-11-31-5-48 7-22 26-40 53-44 24-4 49 6 62 25 14 19 15 43 7 63l-6-20c-5-16-14-26-24-33-15 12-36 17-57 14-7 11-17 19-30 22v21Z" fill="#25252b" />
      <path d="M92 121c5-4 11-4 16 0M132 121c5-4 11-4 16 0" fill="none" stroke="#67472f" strokeLinecap="round" strokeWidth="3" />
      <path d="M116 126c-2 9-4 15-3 19 2 3 6 4 10 2" fill="none" stroke="#d19b63" strokeLinecap="round" strokeWidth="2.5" />
      <path d="M107 158c8 5 18 5 26 0" fill="none" stroke="#9e5e55" strokeLinecap="round" strokeWidth="3" />
      <path d="m83 178 37 25-26 20-20-36 9-9ZM157 178l-37 25 26 20 20-36-9-9Z" fill="#07596b" />
    </svg>
  );
}
