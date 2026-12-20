import { Trophy, Star, Gift, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { demoColleges, getLocalRecords, type DonorRecord } from "@/lib/localData";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";

type LeaderboardCollege = {
  name: string;
  donors: number;
};

function buildLeaderboard(donors: DonorRecord[]): LeaderboardCollege[] {
  const totals = new Map<string, LeaderboardCollege>(
    demoColleges.map(college => [college.name, { name: college.name, donors: 0 }]),
  );
  donors.filter(donor => donor.verified).forEach(donor => {
    const current = totals.get(donor.college);
    if (current) current.donors += 1;
  });
  return Array.from(totals.values()).sort((a, b) => b.donors - a.donors || a.name.localeCompare(b.name));
}

export default function Gamification() {
  const [colleges, setColleges] = useState<LeaderboardCollege[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLeaderboard = async () => {
      try {
        const donors = getLocalRecords("donors");
        setColleges(buildLeaderboard(donors));
      } catch (error) {
        console.error("Could not load the college leaderboard:", error);
        toast.error("Could not load the local college leaderboard.");
      } finally {
        setLoading(false);
      }
    };

    fetchLeaderboard();
  }, []);

  const incentives = [{
    title: "Free Medical Check-up Vouchers",
    desc: "Complimentary health check-ups for registered donors",
    icon: "🩺"
  }, {
    title: "Medical Insurance",
    desc: "Medical insurance benefits for donor members",
    icon: "🏥"
  }];
  return <div className="max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">Gamified Blood Economy</h1>
        <p className="text-muted-foreground">Placeholder college standings from the shared verified donor demo dataset</p>
        <span className="mt-2 inline-flex rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
          Sample data: 1,000 demo donors
        </span>
      </div>

      {/* Your Stats */}
      <div className="glass rounded-xl p-6">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-2xl font-bold mb-1">Your Profile</h2>
            <p className="text-muted-foreground">Demo profile - no donor account is signed in</p>
          </div>
          <div className="text-right">
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-warning/20 rounded-full mb-2">
              <Star className="w-5 h-5 text-warning" />
              <span className="text-lg font-bold text-warning">Demo Profile</span>
            </div>
            <p className="text-sm text-muted-foreground">Personal rank unavailable</p>
          </div>
        </div>
        <div className="grid grid-cols-4 gap-6">
          <div className="text-center p-4 bg-success/10 rounded-lg border border-success/30">
            <p className="text-4xl font-bold text-success">—</p>
            <p className="text-sm text-muted-foreground mt-1">Total Points</p>
          </div>
          <div className="text-center p-4 bg-primary/10 rounded-lg border border-primary/30">
            <p className="text-4xl font-bold text-primary">—</p>
            <p className="text-sm text-muted-foreground mt-1">Donations</p>
          </div>
          <div className="text-center p-4 bg-warning/10 rounded-lg border border-warning/30">
            <p className="text-4xl font-bold text-warning">—</p>
            <p className="text-sm text-muted-foreground mt-1">Lives Saved (Demo)</p>
          </div>
          <div className="text-center p-4 bg-info/10 rounded-lg border border-info/30">
            <p className="text-4xl font-bold text-info">—</p>
            <p className="text-sm text-muted-foreground mt-1">Quick Response</p>
          </div>
        </div>
      </div>

      {/* College Leaderboard */}
      <div className="glass rounded-xl p-6">
        <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
          <Trophy className="w-6 h-6 text-warning" />
          College Leaderboard
        </h2>
        <div className="space-y-3">
          {loading ? Array(3).fill(0).map((_, index) => <Skeleton key={index} className="h-24 w-full" />) :
          colleges.length === 0 ? (
            <p className="p-8 text-center text-muted-foreground">No college donor records are available yet.</p>
          ) : colleges.map((college, i) => <div key={college.name} className={`p-5 rounded-lg border-2 transition-all hover:scale-[1.02] ${i === 0 ? "bg-gradient-to-r from-warning/20 via-warning/10 to-warning/20 border-warning shadow-lg shadow-warning/20" : i === 1 ? "bg-muted/50 border-border" : i === 2 ? "bg-warning/5 border-warning/20" : "bg-card border-border"}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center text-2xl font-bold ${i === 0 ? "bg-warning text-warning-foreground animate-pulse" : i === 1 ? "bg-muted-foreground/20" : i === 2 ? "bg-warning/30" : "bg-muted"}`}>
                    {i === 0 ? "👑" : i + 1}
                  </div>
                  <div>
                    <h3 className="text-lg font-bold">{college.name}</h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      {college.donors} verified demo donors
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="flex items-center justify-end gap-2 text-3xl font-bold text-primary">
                    <Users className="h-5 w-5" />
                    {college.donors}
                  </p>
                  <p className="text-sm text-muted-foreground">Registered demo records</p>
                </div>
              </div>
            </div>)}
        </div>
      </div>

      {/* Incentives */}
      <div className="glass rounded-xl p-6">
        <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
          <Gift className="w-6 h-6 text-primary" />
        Donor Incentives Approaches:
        </h2>
        <div className="grid md:grid-cols-2 gap-4">
          {incentives.map((incentive, i) => <div key={i} className="p-5 bg-primary/5 rounded-lg border border-primary/20 hover:bg-primary/10 transition-colors">
              <div className="flex items-start gap-3">
                <div className="text-4xl">{incentive.icon}</div>
                <div>
                  <h3 className="font-bold text-lg mb-1">{incentive.title}</h3>
                  <p className="text-sm text-muted-foreground">{incentive.desc}</p>
                </div>
              </div>
            </div>)}
        </div>
      </div>
    </div>;
}