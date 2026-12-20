import { useEffect, useState } from "react";
import { RadioTower } from "lucide-react";
import { backendRequest } from "@/lib/backend";
import { toast } from "sonner";

type Trip = {
  id: string;
  driver_id: string;
  destination_hospital_id: string;
  status: "live" | "arrived" | "signal_lost";
  started_at: string;
  eta_minutes: number;
};

export default function TrafficOfficerPage() {
  const [trips, setTrips] = useState<Trip[]>([]);

  const load = async () => {
    try {
      setTrips(await backendRequest<Trip[]>("/api/trips"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load corridor trips.");
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 2_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="flex items-center gap-2 text-3xl font-bold"><RadioTower className="h-7 w-7" />Traffic Corridor</h1>
        <p className="text-muted-foreground">Active ambulance trips in the officer zone.</p>
      </header>
      {trips.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">No active trips.</p>
      ) : trips.map(trip => (
        <article key={trip.id} className="rounded-xl border border-cyan-400/30 bg-slate-950 p-5 text-white">
          <p className="font-bold">Ambulance · {trip.id.slice(0, 8)}</p>
          <p className="mt-1 text-sm text-cyan-200">Destination {trip.destination_hospital_id} · ETA {trip.eta_minutes} min · {trip.status}</p>
          <p className="mt-2 text-xs text-slate-400">Started {new Date(trip.started_at).toLocaleTimeString()}</p>
        </article>
      ))}
    </main>
  );
}
