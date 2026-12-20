import { Play, Square, RotateCcw, Lightbulb, Target, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useEffect } from "react";
import { getCorridorSimulationStartedAt, startCorridorSimulation, stopCorridorSimulation } from "@/lib/localData";
import { toast } from "sonner";

const simulationDurationMs = 30_000;

type Direction = "north" | "south" | "east" | "west";
type SignalState = "red" | "yellow" | "green";

type TrafficVehicle = {
  id: string;
  direction: Direction;
  kind: "car" | "motorcycle";
  index: number;
  color: string;
  rotated?: boolean;
};

const trafficVehicles: TrafficVehicle[] = [
  { id: "north-car", direction: "north", kind: "car", index: 0, color: "bg-info" },
  { id: "south-car", direction: "south", kind: "car", index: 0, color: "bg-success", rotated: true },
  { id: "east-bike", direction: "east", kind: "motorcycle", index: 0, color: "bg-warning/80" },
  { id: "west-bike", direction: "west", kind: "motorcycle", index: 0, color: "bg-primary/80", rotated: true },
];

function getSignalState(direction: Direction, elapsed: number, hasStarted: boolean, isRunning: boolean): SignalState {
  const isNorthSouth = direction === "north" || direction === "south";
  if (!hasStarted) return isNorthSouth ? "green" : "red";
  if (!isRunning) return "red";
  if (elapsed < 6_000) return isNorthSouth ? "green" : "red";
  if (elapsed < 8_000) return isNorthSouth ? "yellow" : "red";
  if (elapsed < 9_000) return "red";
  if (elapsed < 15_000) return isNorthSouth ? "red" : "green";
  if (elapsed < 17_000) return isNorthSouth ? "red" : "yellow";
  if (elapsed < 19_000) return "red";
  return isNorthSouth ? "green" : "red";
}

function getVehiclePosition(vehicle: TrafficVehicle, elapsed: number, hasStarted: boolean, isRunning: boolean) {
  const queue = {
    north: { top: 29, left: 44 },
    south: { top: 71, left: 56 },
    east: { top: 44, left: 71 },
    west: { top: 56, left: 29 },
  }[vehicle.direction];

  if (!hasStarted || !isRunning) return { ...queue, status: "waiting" as const };

  if (elapsed >= 15_000) {
    const yieldPosition = {
      north: { top: 29, left: 35 },
      south: { top: 71, left: 65 },
      east: { top: 35, left: 71 },
      west: { top: 65, left: 29 },
    }[vehicle.direction];
    return { ...yieldPosition, status: "yielding" as const };
  }

  const isNorthSouth = vehicle.direction === "north" || vehicle.direction === "south";
  const greenStart = isNorthSouth ? 0 : 9_000;
  const greenEnd = isNorthSouth ? 6_000 : 15_000;
  const state = getSignalState(vehicle.direction, elapsed, hasStarted, isRunning);

  if (elapsed >= greenEnd) return null;
  if (elapsed < greenStart || state !== "green") return { ...queue, status: "stopped" as const };

  const movementProgress = Math.min(1, Math.max(0, (elapsed - greenStart) / 4_000));
  const exit = {
    north: { top: 94, left: queue.left },
    south: { top: 6, left: queue.left },
    east: { top: queue.top, left: 6 },
    west: { top: queue.top, left: 94 },
  }[vehicle.direction];

  return {
    top: queue.top + (exit.top - queue.top) * movementProgress,
    left: queue.left + (exit.left - queue.left) * movementProgress,
    status: "moving" as const,
  };
}

export default function Simulations() {
  const [startedAt, setStartedAt] = useState<number | null>(() => getCorridorSimulationStartedAt());
  const [now, setNow] = useState(Date.now());
  const elapsed = startedAt === null ? 0 : Math.max(0, now - startedAt);
  const progress = Math.min(1, elapsed / simulationDurationMs);
  const ambulanceDistance = Math.ceil(500 * (1 - progress));
  const soundLevel = Math.min(100, progress * 100);
  const phase = ambulanceDistance <= 0 ? 4
    : ambulanceDistance <= 100 ? 3
      : ambulanceDistance <= 200 ? 2
        : ambulanceDistance <= 350 ? 1
          : 0;
  const isRunning = startedAt !== null && ambulanceDistance > 0;
  const vehiclesYielding = isRunning && elapsed >= 15_000;
  const currentVehicles = trafficVehicles.flatMap(vehicle => {
    const position = getVehiclePosition(vehicle, elapsed, startedAt !== null, isRunning);
    return position ? [{ vehicle, position }] : [];
  });

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
      setStartedAt(getCorridorSimulationStartedAt());
    }, 200);
    return () => clearInterval(interval);
  }, []);

  const startSimulation = async () => {
    try {
      const newStartedAt = await startCorridorSimulation(true);
      setStartedAt(newStartedAt);
      setNow(newStartedAt);
    } catch (error) {
      console.error("Could not start the corridor simulation:", error);
      toast.error("Could not start the corridor simulation.");
    }
  };

  const stopSimulation = async () => {
    try {
      await stopCorridorSimulation();
      setStartedAt(null);
      setNow(Date.now());
    } catch (error) {
      console.error("Could not stop the corridor simulation:", error);
      toast.error("Could not stop the corridor simulation.");
    }
  };

  const phases = [
    {
      name: "Normal Traffic Flow",
      desc: "The illustrative Coimbatore route is waiting for an emergency activation or replay.",
      explanation: "The corridor simulation is ready."
    },
    {
      name: "Ambulance Simulation - 350m Away",
      desc: "Elapsed simulation time moves the ambulance along the route.",
      explanation: "🚑 The local corridor simulation is running."
    },
    {
      name: "Green Corridor Preparing - 200m Away",
      desc: "Illustrative signals prepare the intersection as the ambulance approaches.",
      explanation: "⚠️ The simulation is showing its approach phase."
    },
    {
      name: "Clear Path Activated - 100m Away",
      desc: "The route display shows a clear corridor in this illustrative phase.",
      explanation: "✅ The simulation is showing its clear-path phase."
    },
    {
      name: "Simulation Complete",
      desc: "The ambulance route animation has finished.",
      explanation: "✓ Simulation complete. Replay when you want to run the corridor again."
    },
  ];

  const signalStates = {
    north: getSignalState("north", elapsed, startedAt !== null, isRunning),
    south: getSignalState("south", elapsed, startedAt !== null, isRunning),
    east: getSignalState("east", elapsed, startedAt !== null, isRunning),
    west: getSignalState("west", elapsed, startedAt !== null, isRunning),
  };
  const ambulanceTop = elapsed < 17_000
    ? 2 + (elapsed / 17_000) * 15
    : 17 + ((elapsed - 17_000) / (simulationDurationMs - 17_000)) * 65;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">Green Corridor Live Simulation</h1>
        <p className="text-muted-foreground">A time-based local simulation that continues across pages</p>
      </div>

      <div className="glass rounded-xl p-6 border-2 border-primary/30">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-lg bg-primary/20 flex items-center justify-center flex-shrink-0">
            <Target className="w-6 h-6 text-primary" />
          </div>
          <div>
            <h3 className="text-lg font-bold mb-2">Coimbatore Green Corridor Demonstration</h3>
            <p className="text-sm text-muted-foreground mb-3">
              This demonstration visualizes an ambulance route and illustrative signal phases. It is not connected to live traffic or emergency dispatch.
            </p>
            <div className="grid md:grid-cols-2 gap-3 text-sm">
              <div className="p-3 bg-emergency/10 rounded border border-emergency/30">
                <p className="font-semibold text-emergency mb-1">❌ Current System:</p>
                <p className="text-muted-foreground">This is an illustrative scenario, not measured response data.</p>
              </div>
              <div className="p-3 bg-success/10 rounded border border-success/30">
                <p className="font-semibold text-success mb-1">✓ LifeLink Grid:</p>
                <p className="text-muted-foreground">Local timer → Animated route → Replay available</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="glass rounded-xl p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-xl font-bold mb-1">Live Demonstration</h2>
            <p className="text-sm text-muted-foreground">
              {phases[phase]?.explanation}
            </p>
          </div>
          <div className="flex gap-3">
            {!isRunning ? (
              <Button onClick={startSimulation} size="lg" className="gap-2">
                <Play className="w-4 h-4" />
                Start Simulation
              </Button>
            ) : (
              <Button onClick={stopSimulation} size="lg" variant="destructive" className="gap-2">
                <Square className="w-4 h-4" />
                Stop
              </Button>
            )}
            <Button onClick={startSimulation} size="lg" variant="outline" className="gap-2">
              <RotateCcw className="w-4 h-4" />
              Replay
            </Button>
          </div>
        </div>

        {isRunning && soundLevel > 0 && (
          <div className="p-4 bg-warning/10 rounded-lg border border-warning/30 mb-4">
            <div className="flex items-center gap-3">
              <Volume2 className={`w-6 h-6 text-warning ${soundLevel > 50 ? 'animate-pulse' : ''}`} />
              <div className="flex-1">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-semibold">🔊 Emergency Siren Volume</p>
                  <p className="text-xs text-muted-foreground">{Math.round(soundLevel)}% | {ambulanceDistance}m away</p>
                </div>
                <div className="w-full bg-muted rounded-full h-2">
                  <div
                    className="bg-warning rounded-full h-2 transition-all duration-200"
                    style={{ width: `${soundLevel}%` }}
                  />
                </div>
              </div>
            </div>
            {vehiclesYielding && (
              <p className="text-xs text-warning mt-2 font-medium">⚠️ Siren active: vehicles are moving aside for the ambulance.</p>
            )}
          </div>
        )}
      </div>

      <div className="glass rounded-xl p-12">
        <div className="relative w-full aspect-square max-w-2xl mx-auto">
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="absolute w-40 h-full bg-muted/40 border-x-4 border-dashed border-muted-foreground/30">
              <div className="absolute left-1/2 top-0 bottom-0 w-1 bg-warning/50 border-x border-warning/30" style={{ transform: "translateX(-50%)" }} />
            </div>

            <div className="absolute h-40 w-full bg-muted/40 border-y-4 border-dashed border-muted-foreground/30">
              <div className="absolute top-1/2 left-0 right-0 h-1 bg-warning/50 border-y border-warning/30" style={{ transform: "translateY(-50%)" }} />
            </div>

            <div className="absolute w-40 h-40 bg-muted/60 border-2 border-dashed border-muted-foreground/40" />

            <div className="absolute -top-4 left-1/2 -translate-x-1/2">
              <TrafficLight direction="North" state={signalStates.north} />
            </div>
            <div className="absolute -bottom-4 left-1/2 -translate-x-1/2">
              <TrafficLight direction="South" state={signalStates.south} />
            </div>
            <div className="absolute -right-4 top-1/2 -translate-y-1/2">
              <TrafficLight direction="East" state={signalStates.east} />
            </div>
            <div className="absolute -left-4 top-1/2 -translate-y-1/2">
              <TrafficLight direction="West" state={signalStates.west} />
            </div>

            {isRunning && (
              <div
                className="absolute transition-all duration-200 ease-linear"
                style={{ top: `${ambulanceTop}%`, left: "50%", transform: "translateX(-50%)" }}
              >
                <div className={`w-16 h-20 bg-emergency rounded-lg flex items-center justify-center text-3xl ${
                  soundLevel > 50 ? "glow-emergency animate-pulse" : ""
                } shadow-lg relative`}>
                  🚑
                  {soundLevel > 30 && (
                    <div className="absolute -top-2 -right-2 w-6 h-6 bg-warning rounded-full flex items-center justify-center animate-pulse">
                      <Volume2 className="w-3 h-3 text-warning-foreground" />
                    </div>
                  )}
                </div>
              </div>
            )}

            {currentVehicles.map(({ vehicle, position }) => (
              <div
                key={vehicle.id}
                className="absolute transition-all duration-500 ease-in-out"
                style={{
                  top: `${position.top}%`,
                  left: `${position.left}%`,
                  transform: "translate(-50%, -50%)",
                }}
                aria-label={`${vehicle.direction}bound ${vehicle.kind}, ${position.status}`}
              >
                <div className={`${
                  vehicle.kind === "car" ? "w-12 h-8 text-xl" : "w-8 h-6 text-base"
                } ${vehicle.color} rounded flex items-center justify-center shadow ${
                  vehicle.rotated ? "rotate-180" : ""
                }`}>
                  {vehicle.kind === "car" ? "🚗" : "🏍️"}
                </div>
              </div>
            ))}
          </div>
        </div>

        {phase > 0 && (
          <div className="mt-6 p-4 bg-primary/10 rounded-lg border border-primary/30 text-center">
            <p className="font-bold text-primary mb-1">{phases[phase]?.name}</p>
            <p className="text-sm text-muted-foreground">{phases[phase]?.desc}</p>
          </div>
        )}
      </div>

      <div className="glass rounded-xl p-6">
        <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
          <Lightbulb className="w-5 h-5 text-warning" />
          How The System Works - 5 Automated Steps
        </h3>
        <div className="space-y-2">
          {phases.map((p, i) => (
            <div
              key={i}
              className={`p-4 rounded-lg border transition-all ${
                phase === i ? "bg-primary/10 border-primary/30 scale-[1.02]" : "bg-card border-border opacity-60"
              }`}
            >
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold flex-shrink-0 ${
                  phase === i ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                }`}>
                  {i + 1}
                </div>
                <div className="flex-1">
                  <p className="font-bold">{p.name}</p>
                  <p className="text-sm text-muted-foreground">{p.desc}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="glass rounded-xl p-6">
        <h3 className="text-lg font-bold mb-4">Technical Implementation</h3>
        <div className="grid md:grid-cols-2 gap-4 text-sm">
          <div className="p-4 bg-card rounded-lg border border-border">
            <p className="font-semibold mb-2 text-primary">📡 Local Simulation State:</p>
            <ul className="space-y-1 text-muted-foreground">
              <li>• Start timestamp saved in browser local storage</li>
              <li>• Elapsed time drives the simulation progress</li>
              <li>• Route position stays consistent between pages</li>
              <li>• Replay starts a new local simulation run</li>
              <li>• No external controller or message service is connected</li>
            </ul>
          </div>
          <div className="p-4 bg-card rounded-lg border border-border">
            <p className="font-semibold mb-2 text-primary">🚑 Route Visualization:</p>
            <ul className="space-y-1 text-muted-foreground">
              <li>• Illustrative route starts at 500m</li>
              <li>• Distance is calculated from elapsed time</li>
              <li>• Signal phases are visual examples only</li>
              <li>• Emergency Mode starts the route simulation</li>
              <li>• No GPS feed or real traffic signals are controlled</li>
            </ul>
          </div>
        </div>
        <div className="mt-4 p-4 bg-success/10 rounded-lg border border-success/30">
          <p className="text-sm font-semibold text-success mb-1">🎯 Illustrative Coimbatore Scenario:</p>
          <p className="text-sm text-muted-foreground">
            This page is an educational animation and does not represent measured transit savings or live emergency response.
          </p>
        </div>
      </div>

      <div className="glass rounded-xl p-6">
        <h3 className="text-lg font-bold mb-4">🏆 Why This System Beats Others</h3>
        <div className="grid md:grid-cols-3 gap-4">
          <div className="p-4 bg-primary/10 rounded-lg border border-primary/30">
            <p className="font-bold text-primary mb-2">✓ Fully Automated</p>
            <p className="text-sm text-muted-foreground">Emergency Mode or Replay starts the local route animation.</p>
          </div>
          <div className="p-4 bg-success/10 rounded-lg border border-success/30">
            <p className="font-bold text-success mb-2">✓ Driver-Friendly</p>
            <p className="text-sm text-muted-foreground">The simulation shows an illustrative route and signal progression.</p>
          </div>
          <div className="p-4 bg-warning/10 rounded-lg border border-warning/30">
            <p className="font-bold text-warning mb-2">✓ Public Safety</p>
            <p className="text-sm text-muted-foreground">The animation depicts vehicle movement and signal phases; no real control is performed.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TrafficLight({ direction, state }: { direction: string; state: SignalState }) {
  return (
    <div className="glass rounded-lg p-2 shadow-lg" aria-label={`${direction} traffic signal: ${state}`}>
      <p className="text-[10px] font-bold text-center mb-1">{direction}</p>
      <div className="space-y-1">
        <div className={`w-6 h-6 rounded-full border border-border transition-all ${
          state === "red" ? "bg-emergency shadow-lg shadow-emergency/50" : "bg-muted/50"
        }`} />
        <div className={`w-6 h-6 rounded-full border border-border transition-all ${
          state === "yellow" ? "bg-warning shadow-lg shadow-warning/50" : "bg-muted/50"
        }`} />
        <div className={`w-6 h-6 rounded-full border border-border transition-all ${
          state === "green" ? "bg-success shadow-lg shadow-success/50" : "bg-muted/50"
        }`} />
      </div>
    </div>
  );
}
