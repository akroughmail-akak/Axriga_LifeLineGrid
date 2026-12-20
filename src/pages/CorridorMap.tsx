import { useEffect, useState } from "react";
import { Activity, Clock, MapPin, Navigation, Radio, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getCorridorSimulationStartedAt, startCorridorSimulation } from "@/lib/localData";
import { toast } from "sonner";

const simulationDurationMs = 30_000;
const routeCenter = "72%";
const signals = [
  { id: 1, name: "Rathinam Junction", location: "Eachanari", distance: "200m" },
  { id: 2, name: "Sundarapuram Junction", location: "Sundarapuram", distance: "800m" },
  { id: 3, name: "Ukkadam Junction", location: "Ukkadam", distance: "2.1km" },
  { id: 4, name: "KMCH Signal", location: "Avinashi Road", distance: "3.5km" },
];

export default function CorridorMap() {
  const [startedAt, setStartedAt] = useState<number | null>(() => getCorridorSimulationStartedAt());
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
      setStartedAt(getCorridorSimulationStartedAt());
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  const elapsed = startedAt === null ? 0 : Math.max(0, now - startedAt);
  const routeProgress = Math.min(100, (elapsed / simulationDurationMs) * 100);
  const complete = startedAt !== null && routeProgress >= 100;
  const currentSignalIndex = Math.min(signals.length - 1, Math.floor(routeProgress / 25));
  const currentSignal = signals[currentSignalIndex];
  const currentLocation = startedAt === null
    ? "Rathinam Technical Campus, Eachanari"
    : complete
      ? "KMCH Hospital"
      : currentSignal.location;
  const eta = complete ? "Arrived" : startedAt === null ? "Not started" : `${Math.max(1, Math.ceil((simulationDurationMs - elapsed) / 60_000))} min`;

  const replay = async () => {
    try {
      const newStartedAt = await startCorridorSimulation(true);
      setStartedAt(newStartedAt);
      setNow(newStartedAt);
      toast.success("Corridor simulation replayed.");
    } catch (error) {
      console.error("Could not replay the corridor simulation:", error);
      toast.error("Could not start the corridor simulation.");
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold mb-2">Green Corridor AI - Control Room</h1>
          <p className="text-muted-foreground">Ambulance route and illustrative signal states</p>
        </div>
        <div className="flex items-center gap-3">
          <div className={`flex items-center gap-2 rounded-full px-4 py-2 ${
            complete ? "bg-success/20" : startedAt ? "bg-warning/20" : "bg-muted"
          }`}>
            <div className={`h-2 w-2 rounded-full ${
              complete ? "bg-success" : startedAt ? "bg-warning animate-pulse" : "bg-muted-foreground"
            }`} />
            <span className={`text-xs font-bold ${complete ? "text-success" : startedAt ? "text-warning" : "text-muted-foreground"}`}>
              {complete ? "● ARRIVED" : startedAt ? "● SIMULATED" : "● WAITING"}
            </span>
          </div>
          <Button onClick={replay} variant="outline" className="shrink-0 gap-2">
            <RotateCcw className="h-4 w-4" />
            Replay
          </Button>
        </div>
      </div>

      <div className="glass rounded-xl p-6">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-bold">
          <Activity className="h-5 w-5 text-success" />
          Active Ambulances
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border-2 border-success/30 bg-success/10 p-5 glow-success">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="text-xl font-bold">AMB-001</h3>
                <p className="text-sm text-muted-foreground">{currentLocation}</p>
              </div>
              <div className="rounded-full bg-success/20 px-3 py-1">
                <span className="text-xs font-bold uppercase text-success">{complete ? "Arrived" : startedAt ? "Active" : "Waiting"}</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-muted-foreground">Current Signal</p>
                <p className="font-bold">{startedAt ? currentSignal.name : "Waiting for activation"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Speed</p>
                <p className="font-bold">{startedAt && !complete ? "25 km/h" : "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Destination</p>
                <p className="font-bold">KMCH Hospital</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">ETA</p>
                <p className="font-bold text-success">{eta}</p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 p-5">
            <p className="text-sm italic text-muted-foreground">Waiting for secondary emergency activation...</p>
          </div>
        </div>
      </div>

      <div className="glass rounded-xl p-6">
        <h2 className="mb-4 flex items-center gap-2 text-xl font-bold">
          <Navigation className="h-5 w-5 text-primary" />
          Demonstration Route Map
        </h2>
        <div className="relative h-96 overflow-hidden rounded-lg border-2 border-border bg-gradient-to-br from-primary/5 to-success/5">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,hsl(var(--border)/0.55)_1px,transparent_0)] [background-size:24px_24px]" />

          <div
            className="absolute left-12 right-12 z-0 h-8 -translate-y-1/2 rounded-md border-y-2 border-zinc-700 bg-zinc-950 shadow-inner"
            style={{ top: routeCenter }}
          >
            <div className="absolute inset-x-0 top-1/2 z-10 border-t-2 border-dashed border-white/90" />
          </div>

          <div className="absolute inset-x-12 top-5 bottom-16 z-10 grid grid-cols-4">
            {signals.map((signal, index) => {
              const status = complete || index < currentSignalIndex
                ? "red"
                : index === currentSignalIndex
                  ? "green"
                  : index === currentSignalIndex + 1
                    ? "yellow"
                    : "red";
              return (
                <div key={signal.id} className="flex min-w-0 flex-col items-center text-center">
                  <div className="h-10 w-full px-1">
                    <p className="truncate text-xs font-bold sm:text-sm">{signal.name}</p>
                    <p className="truncate text-[10px] text-muted-foreground sm:text-xs">{signal.location}</p>
                  </div>
                  <MapPin
                    className={`mt-2 h-6 w-6 shrink-0 ${
                      index < currentSignalIndex || complete ? "text-muted-foreground" : "text-primary"
                    }`}
                  />
                  <div className="mt-3 flex flex-col items-center">
                    <TrafficLight state={status} />
                    <span className={`mt-1 text-[9px] font-bold uppercase tracking-wider sm:text-[10px] ${
                      status === "green" ? "text-success" : status === "yellow" ? "text-warning" : "text-emergency"
                    }`}>
                      {index < currentSignalIndex ? "Passed" : complete ? "Stopped" : status}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {signals.map((signal, index) => (
            <span
              key={`distance-${signal.id}`}
              className="absolute bottom-8 z-10 -translate-x-1/2 text-[10px] font-medium text-muted-foreground sm:text-xs"
              style={{ left: `${12 + index * (76 / (signals.length - 1))}%` }}
            >
              {signal.distance}
            </span>
          ))}

          {startedAt && !complete && (
            <div
              className="absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-all duration-1000"
              style={{ top: routeCenter, left: `${12 + routeProgress * 0.76}%` }}
            >
              <div className="relative">
                <div className="flex h-12 w-12 rotate-90 items-center justify-center rounded-lg bg-emergency shadow-lg glow-emergency">
                  <Activity className="h-8 w-8 -rotate-90 text-white" />
                </div>
                <div className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap">
                  <div className="rounded bg-emergency px-2 py-1 text-xs font-bold text-white">AMB-001</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="glass rounded-xl p-6">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-success/20">
              <Clock className="h-5 w-5 text-success" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Elapsed Transit</p>
              <p className="text-2xl font-bold text-success">{startedAt ? `${Math.floor(elapsed / 1000)} sec` : "—"}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{complete ? "Route simulation complete" : "Time-based local simulation"}</p>
        </div>

        <div className="glass rounded-xl p-6">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/20">
              <Navigation className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Signals on Route</p>
              <p className="text-2xl font-bold">{signals.length}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Illustrative signal states only</p>
        </div>

        <div className="glass rounded-xl p-6">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-warning/20">
              <Radio className="h-5 w-5 text-warning" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Corridor Status</p>
              <p className="text-2xl font-bold">{startedAt && !complete ? "Active" : complete ? "Complete" : "Ready"}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">No real traffic signals are controlled</p>
        </div>
      </div>
    </div>
  );
}

function TrafficLight({ state }: { state: "green" | "yellow" | "red" }) {
  const lights = [
    { color: "red", active: state === "red", activeClass: "bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.8)]", inactiveClass: "bg-red-950" },
    { color: "yellow", active: state === "yellow", activeClass: "bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.8)]", inactiveClass: "bg-amber-950" },
    { color: "green", active: state === "green", activeClass: "bg-green-500 shadow-[0_0_12px_rgba(34,197,94,0.8)]", inactiveClass: "bg-green-950" },
  ];

  return (
    <div className="flex flex-col items-center gap-1 rounded-md border border-slate-600 bg-slate-900 p-1.5 shadow-lg" aria-label={`${state} traffic signal`}>
      {lights.map(light => (
        <span
          key={light.color}
          className={`h-3.5 w-3.5 rounded-full border border-white/10 transition-colors duration-300 sm:h-4 sm:w-4 ${
            light.active ? light.activeClass : light.inactiveClass
          }`}
        />
      ))}
    </div>
  );
}
