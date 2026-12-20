import { Search, Shield, Award, QrCode, Copy, Download, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useState, useRef, useCallback, useEffect } from "react";
import { getLocalRecords, isDonorEligible, type DonorRecord } from "@/lib/localData";
import { useAuth } from "@/lib/authContext";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export default function BloodPassport() {
  const { user } = useAuth();
  const isStudent = user?.role === "student";
  const isDonor = user?.role === "donor";
  const isOwnPassport = isStudent || isDonor;
  const accountDonorId = isStudent ? user?.studentId : isDonor ? user?.donorId : null;
  const [searchQuery, setSearchQuery] = useState("");
  const [showResult, setShowResult] = useState(false);
  const [loading, setLoading] = useState(false);
  const [donorData, setDonorData] = useState<DonorRecord | null>(null);
  const [txHash, setTxHash] = useState("");
  const certificateRef = useRef<HTMLDivElement>(null);
  const eligibleNow = donorData ? isDonorEligible(donorData) : false;
  const achievements = [
    ...(donorData?.verified ? [isOwnPassport ? "Verified donor" : "Verified demo donor"] : []),
    ...(donorData?.consent ? ["Stored consent"] : []),
    ...(eligibleNow ? ["Eligible now"] : []),
  ];

  const generateHash = async (data: DonorRecord) => {
    const dataString = JSON.stringify({
      id: data.id,
      name: data.name,
      blood_group: data.blood_group,
      college: data.college,
      sex: data.sex,
      last_donation_date: data.last_donation_date,
      consent: data.consent,
      verified: data.verified,
    });
    const msgBuffer = new TextEncoder().encode(dataString);
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
  };

  const handleSearch = useCallback(async (query: string) => {
    const value = query.trim();
    if (!value) {
      toast.error(isOwnPassport ? "Your donor account ID is unavailable." : "Enter a demo donor ID.");
      return;
    }

    setLoading(true);
    setShowResult(false);
    setDonorData(null);
    try {
      const donors = getLocalRecords("donors");
      const foundDonor = donors.find(donor => donor.id.toLowerCase() === value.toLowerCase() && donor.verified) ?? null;

      if (!foundDonor) {
        toast.info(isOwnPassport
          ? "Your verified donor record could not be found."
          : "No verified demo donor matched that ID.");
        return;
      }

      setDonorData(foundDonor);
      const hash = await generateHash(foundDonor);
      setTxHash(hash);
      setShowResult(true);
    } catch (error) {
      console.error(error);
      toast.error("Could not search local donor records.");
    } finally {
      setLoading(false);
    }
  }, [isOwnPassport]);

  useEffect(() => {
    if (!isOwnPassport || !accountDonorId) return;
    setSearchQuery(accountDonorId);
    void handleSearch(accountDonorId);
  }, [accountDonorId, handleSearch, isOwnPassport]);

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(txHash);
      toast.success("Record fingerprint copied.");
    } catch (error) {
      console.error("Clipboard copy failed:", error);
      toast.error("Could not copy the fingerprint. Check browser clipboard permissions.");
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <style>
        {`
          @media print {
            body * {
              visibility: hidden;
            }
            #printable-certificate, #printable-certificate * {
              visibility: visible;
            }
            #printable-certificate {
              position: absolute;
              left: 0;
              top: 0;
              width: 100%;
              margin: 0;
              padding: 2rem;
              background: white !important;
              color: black !important;
              border: 2px solid #ccc;
            }
            .no-print {
              display: none !important;
            }
          }
        `}
      </style>
      <div>
        <h1 className="text-3xl font-bold mb-2">{isOwnPassport ? "My Blood Passport" : "Blood Passport Verification"}</h1>
        <p className="text-muted-foreground">
          {isOwnPassport
            ? "Your verified donor record and eligibility."
            : "Look up a verified demo donor and generate a local SHA-256 record fingerprint"}
        </p>
        {!isOwnPassport && (
          <span className="mt-2 inline-flex rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
            Sample data: 1,000 demo donors
          </span>
        )}
      </div>

      {/* Search Section */}
      {!isOwnPassport && (
        <div className="glass rounded-xl p-6 no-print">
          <div className="flex gap-3">
            <Input
              placeholder="Enter demo donor ID (e.g. STU-1001)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void handleSearch(searchQuery)}
              className="flex-1"
            />
            <Button onClick={() => void handleSearch(searchQuery)} size="lg" className="gap-2" disabled={loading}>
              <Search className="w-4 h-4" />
              {loading ? "Searching..." : "Search"}
            </Button>
          </div>
        </div>
      )}
      {isOwnPassport && loading && <p role="status" className="text-sm text-muted-foreground">Loading your Blood Passport…</p>}
      {isOwnPassport && !accountDonorId && (
        <p role="status" className="rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
          This account does not have a linked donor ID yet.
        </p>
      )}

      {/* Result Display */}
      {showResult && donorData && (
        <div
          id="printable-certificate"
          ref={certificateRef}
          className="glass rounded-xl p-8 space-y-6 animate-in fade-in slide-in-from-bottom-4"
        >
          {/* Certificate Header */}
          <div className="text-center border-b border-border pb-6">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-success/20 rounded-full mb-4 no-print">
              <Shield className="w-5 h-5 text-success" />
              <span className="text-sm font-bold text-success">RECORD FINGERPRINT GENERATED</span>
            </div>
            <h2 className="text-3xl font-bold mb-2">Digital Blood Passport</h2>
            <p className="text-muted-foreground">
              {isOwnPassport ? `${isStudent ? "Student" : "Donor"} ID` : "Demo record"} #{donorData.id}
            </p>
          </div>

          {/* Donor Information */}
          <div className="grid md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div>
                <label className="text-sm text-muted-foreground">Donor Name</label>
                <p className="text-xl font-bold">{donorData.name ?? "Name unavailable"}</p>
              </div>
              <div>
                <label className="text-sm text-muted-foreground">Blood Group</label>
                <p className="text-2xl font-bold text-emergency">{donorData.blood_group}</p>
              </div>
              <div>
                <label className="text-sm text-muted-foreground">Donor ID</label>
                <p className="font-mono text-sm">{donorData.id}</p>
              </div>
              <div>
                <label className="text-sm text-muted-foreground">Placeholder College</label>
                <p className="font-medium">{donorData.college}</p>
              </div>
            </div>

            {/* QR Code */}
            <div className="flex flex-col items-center justify-center bg-medical p-6 rounded-lg border-2 border-border">
              <div className="w-48 h-48 bg-foreground/10 rounded-lg flex items-center justify-center mb-3">
                <QrCode className="w-32 h-32 text-foreground/30" />
              </div>
              <p className="text-xs text-muted-foreground text-center">Record fingerprint</p>
              <p className="text-xs font-mono text-muted-foreground mt-1">{txHash.substring(0, 10)}...{txHash.substring(txHash.length - 10)}</p>
            </div>
          </div>

          {/* Donation Statistics */}
          <div className="grid grid-cols-3 gap-4 pt-6 border-t border-border">
            <div className="text-center">
              <p className="text-xl font-bold text-success">{donorData.verified ? "Yes" : "No"}</p>
              <p className="text-sm text-muted-foreground">{isOwnPassport ? "Verified donor record" : "Verified demo record"}</p>
            </div>
            <div className="text-center">
              <p className="text-xl font-bold text-primary">{donorData.consent ? "Stored" : "Not stored"}</p>
              <p className="text-sm text-muted-foreground">Consent</p>
            </div>
            <div className="text-center">
              <p className="text-xl font-bold text-warning">{eligibleNow ? "Eligible" : "Not eligible"}</p>
              <p className="text-sm text-muted-foreground">Computed eligibility</p>
            </div>
          </div>

          {/* Badges */}
          <div className="pt-6 border-t border-border">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <Award className="w-5 h-5 text-warning" />
              Achievements
            </h3>
            <div className="flex flex-wrap gap-3">
              {achievements.length > 0 ? achievements.map((badge) => (
                <div key={badge} className="px-4 py-2 bg-warning/20 border border-warning/30 rounded-full">
                  <span className="text-sm font-medium text-warning">{badge}</span>
                </div>
              )) : <p className="text-sm text-muted-foreground">No achievements are recorded for this donor.</p>}
            </div>
          </div>

          {/* Cryptographic Verification */}
          <div className="p-4 bg-success/10 border border-success/30 rounded-lg">
            <div className="flex items-start gap-3">
              <Shield className="w-6 h-6 text-success mt-1" />
              <div className="flex-1 overflow-hidden">
                <div className="flex items-center gap-2">
                  <p className="font-bold text-success">Record Fingerprint</p>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Info className="w-4 h-4 text-success cursor-help" />
                      </TooltipTrigger>
                      <TooltipContent>
                        <p className="w-64 text-xs">
                          SHA-256 fingerprint of the donor ID, name, blood type, and registration date. This is not a blockchain verification.
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <p className="text-xs font-mono text-muted-foreground break-all mt-1">
                  SHA-256: {txHash}
                </p>
                <div className="flex gap-2 mt-3 no-print">
                  <Button variant="outline" size="sm" onClick={copyToClipboard} className="gap-2 text-xs">
                    <Copy className="w-3 h-3" />
                    Copy Hash
                  </Button>
                  <Button variant="outline" size="sm" onClick={handlePrint} className="gap-2 text-xs">
                    <Download className="w-3 h-3" />
                    Download Certificate
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Info Box */}
      {!showResult && !isOwnPassport && (
        <div className="glass rounded-xl p-6 no-print">
          <h3 className="text-lg font-bold mb-3">How it works</h3>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>• Search by the verified demo donor ID</li>
            <li>• The fingerprint is generated from the matching local donor record</li>
            <li>• Eligibility is calculated from consent and the last donation date</li>
            <li>• This demo fingerprint is not a blockchain transaction or medical verification</li>
          </ul>
        </div>
      )}
    </div>
  );
}
