import { useEffect, useState } from "react";
import { MapPin, Navigation } from "lucide-react";
import { Button } from "@/components/ui/button";
import { backendRequest } from "@/lib/backend";
import { toast } from "sonner";

type Trip = {
  id: string;
  destination_hospital_id: string;
  status: "live" | "arrived" | "signal_lost";
  started_at: string;
  eta_minutes: number;
};

export default function AmbulancePage() {
  const [hospitalId, setHospitalId] = useState("nrp");
  const [trip, setTrip] = useState<Trip | null>(null);
  const [gpsEnabled, setGpsEnabled] = useState(false);

  const load = async () => {
    try {
      setTrip(await backendRequest<Trip | null>("/api/trips/own"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load trip.");
    }
  };

  useEffect(() => { void load(); }, []);

  const enableGps = () => {
    if (!navigator.geolocation) {
      toast.error("Location services are not available.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      () => setGpsEnabled(true),
      () => setGpsEnabled(false),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const startTrip = async () => {
    if (!gpsEnabled) {
      toast.error("Turn on location to share the route.");
      return;
    }
    try {
      await backendRequest("/api/trips", {
        method: "POST",
        body: JSON.stringify({ hospitalId, etaMinutes: 20 }),
      });
      await load();
      toast.success("Trip started. Traffic officer notified.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not start trip.");
    }
  };

  const arrive = async () => {
    if (!trip) return;
    try {
      await backendRequest(`/api/trips/${encodeURIComponent(trip.id)}/arrived`, { method: "POST", body: JSON.stringify({}) });
      await load();
      toast.success("Arrived. Trip closed.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not close trip.");
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-3xl font-bold">Ambulance Driver</h1>
        <p className="text-muted-foreground">Start a trip and share route position with the traffic officer.</p>
      </header>
      <section className="glass rounded-xl p-6">
        {trip?.status === "live" ? (
          <div className="space-y-4">
            <p className="flex items-center gap-2 font-bold"><Navigation className="h-5 w-5 text-primary" />Trip live</p>
            <p className="text-sm text-muted-foreground">Destination: {trip.destination_hospital_id} · ETA {trip.eta_minutes} min</p>
            <Button className="w-full" onClick={() => void arrive()}>Arrived</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="space-y-2 text-sm font-semibold block">
              Destination hospital
              <select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={hospitalId} onChange={event => setHospitalId(event.target.value)}>
                <option value="nrp">NRP Hospital</option>
                <option value="fims">FIMS Hospital</option>
                <option value="abirami">Abirami Hospital</option>
              </select>
            </label>
            <Button type="button" variant={gpsEnabled ? "outline" : "default"} onClick={enableGps}>
              <MapPin className="mr-2 h-4 w-4" />{gpsEnabled ? "Location enabled" : "Enable location"}
            </Button>
            <Button className="w-full" onClick={() => void startTrip()} disabled={!gpsEnabled}>Start trip</Button>
          </div>
        )}
      </section>
    </div>
  );
}
