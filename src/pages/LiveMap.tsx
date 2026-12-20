import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, MapPin } from "lucide-react";
import { getLocalRecords, type InventoryRecord } from "@/lib/localData";
import { getBloodStockPresentation } from "@/lib/bloodStockPresentation";
import { toast } from "sonner";

const bloodTypes = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const zones = [
  { id: "Central", label: "Coimbatore Central" },
  { id: "East", label: "Coimbatore East" },
  { id: "West", label: "Coimbatore West" },
  { id: "South", label: "Coimbatore South" },
] as const;

type Zone = (typeof zones)[number]["id"];

type Hospital = {
  id: string;
  name: string;
  zone: Zone;
  area: string;
  address: string;
  lat: number;
  lng: number;
  blood: Record<string, number>;
};

function buildHospitals(inventory: InventoryRecord[]): Hospital[] {
  const grouped = new Map<string, Hospital>();
  inventory.forEach(item => {
    let hospital = grouped.get(item.hospital_id);
    if (!hospital) {
      hospital = {
        id: item.hospital_id,
        name: item.hospital_name,
        zone: item.zone,
        area: item.area,
        address: item.address,
        lat: item.lat,
        lng: item.lng,
        blood: {},
      };
      grouped.set(item.hospital_id, hospital);
    }
    hospital.blood[item.blood_type] = item.units;
  });
  return Array.from(grouped.values());
}

function sortAreas(first: string, second: string, zone: Zone) {
  if (zone === "South" && first === "Sundarapuram") return -1;
  if (zone === "South" && second === "Sundarapuram") return 1;
  return first.localeCompare(second);
}

export default function LiveMap() {
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [selectedHospitalId, setSelectedHospitalId] = useState<string | null>(null);
  const [expandedZones, setExpandedZones] = useState<Record<string, boolean>>({ South: true });
  const [expandedAreas, setExpandedAreas] = useState<Record<string, boolean>>({ "South:Sundarapuram": true });

  useEffect(() => {
    const refresh = () => {
      try {
        const localInventory = getLocalRecords("inventory") as InventoryRecord[];
        const hospitalList = buildHospitals(localInventory);
        setHospitals(hospitalList);
        setSelectedHospitalId(current =>
          hospitalList.some(hospital => hospital.id === current) ? current : hospitalList[0]?.id ?? null
        );
      } catch (error) {
        console.error("Could not load hospital inventory:", error);
        toast.error("Could not load hospital inventory.");
      }
    };
    refresh();
    window.addEventListener("lifelink-local-data-changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("lifelink-local-data-changed", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const hospitalsByZone = useMemo(() => {
    const grouped = new Map<Zone, Hospital[]>();
    zones.forEach(zone => grouped.set(zone.id, []));
    hospitals.forEach(hospital => {
      grouped.set(hospital.zone, [...(grouped.get(hospital.zone) ?? []), hospital]);
    });
    return grouped;
  }, [hospitals]);

  const selectedHospital = hospitals.find(hospital => hospital.id === selectedHospitalId);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header>
        <h1 className="mb-2 text-3xl font-bold">Live Blood Availability Map</h1>
        <p className="text-muted-foreground">Coimbatore district · Hospital directory and shared sample blood stock</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[350px_1fr]">
        <aside className="rounded-xl border border-border bg-card p-5">
          <h2 className="mb-1 text-xl font-bold text-emergency">Coimbatore District</h2>
          <p className="mb-4 text-sm text-muted-foreground">Choose a zone, area, then hospital</p>
          <div className="space-y-3">
            {zones.map(zone => {
              const isZoneExpanded = expandedZones[zone.id] ?? false;
              const zoneHospitals = hospitalsByZone.get(zone.id) ?? [];
              const areas = Array.from(new Set(zoneHospitals.map(hospital => hospital.area)))
                .sort((first, second) => sortAreas(first, second, zone.id));
              const hospitalsByArea = new Map(
                areas.map(area => [area, zoneHospitals.filter(hospital => hospital.area === area)]),
              );
              return (
                <section key={zone.id} className="overflow-hidden rounded-lg border border-border">
                  <button
                    type="button"
                    aria-expanded={isZoneExpanded}
                    onClick={() => setExpandedZones(previous => ({
                      ...previous,
                      [zone.id]: !isZoneExpanded,
                    }))}
                    className="flex w-full items-center justify-between bg-emergency/10 px-3 py-3 text-left text-[15px] font-bold text-emergency transition-colors hover:bg-emergency/15"
                  >
                    <span>{zone.label}</span>
                    <span className="flex items-center gap-2">
                      <span className="text-xs font-semibold">{zoneHospitals.length}</span>
                      {isZoneExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </span>
                  </button>
                  {isZoneExpanded && (
                    <div className="space-y-2 p-2">
                      {areas.map(area => {
                        const areaKey = `${zone.id}:${area}`;
                        const isAreaExpanded = expandedAreas[areaKey] ?? false;
                        const areaHospitals = hospitalsByArea.get(area) ?? [];
                        return (
                          <section key={areaKey} className="overflow-hidden rounded-md border border-border/70">
                            <button
                              type="button"
                              aria-expanded={isAreaExpanded}
                              onClick={() => setExpandedAreas(previous => ({
                                ...previous,
                                [areaKey]: !isAreaExpanded,
                              }))}
                              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-semibold text-foreground hover:bg-muted/70"
                            >
                              <span>{area}</span>
                              <span className="flex items-center gap-2">
                                <span className="text-xs text-muted-foreground">{areaHospitals.length}</span>
                                {isAreaExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                              </span>
                            </button>
                            {isAreaExpanded && (
                              <div className="space-y-1 border-t border-border/70 p-1.5">
                                {areaHospitals.map(hospital => {
                                  const selected = hospital.id === selectedHospitalId;
                                  return (
                                    <button
                                      key={hospital.id}
                                      type="button"
                                      onClick={() => setSelectedHospitalId(selected ? null : hospital.id)}
                                      aria-expanded={selected}
                                      className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors ${
                                        selected ? "bg-accent text-accent-foreground" : "hover:bg-muted"
                                      }`}
                                    >
                                      <span className="min-w-0 truncate">{hospital.name}</span>
                                      {selected ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </section>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
            Names and location data: <a className="underline underline-offset-2" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>. Blood units are generated demo values, not live hospital inventory.
          </p>
        </aside>

        <section className="min-h-[440px] rounded-xl border border-border bg-card p-6">
          {selectedHospital ? (
            <>
              <div className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border pb-5">
                <MapPin className="h-5 w-5 shrink-0 text-emergency" />
                <h2 className="text-xl font-bold">{selectedHospital.name}</h2>
                <span className="text-sm text-muted-foreground">{selectedHospital.address}</span>
                <span className="text-xs text-muted-foreground">
                  {selectedHospital.lat.toFixed(4)}° N, {selectedHospital.lng.toFixed(4)}° E
                </span>
              </div>
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Blood units and availability · demo data
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {bloodTypes.map(type => {
                  const units = selectedHospital.blood[type] ?? 0;
                  const { status, colorClass } = getBloodStockPresentation(units);
                  return (
                    <div key={type} className={`rounded-lg border p-4 ${colorClass}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold">{type}</span>
                        <span className="text-xs font-medium">{status}</span>
                      </div>
                      <p className="mt-3 text-3xl font-bold">{units}</p>
                      <p className="text-xs opacity-80">units available</p>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="flex h-full min-h-[380px] items-center justify-center text-center text-muted-foreground">
              <p>Select a hospital to view its blood group stock.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
