import { readFile } from "node:fs/promises";
import path from "node:path";
import { HttpError } from "./errors.js";

type AreaCoordinates = {
  lat: number;
  lng: number;
};

let areaCoordinates: Map<string, AreaCoordinates> | undefined;

async function loadAreaCoordinates(): Promise<Map<string, AreaCoordinates>> {
  if (areaCoordinates) return areaCoordinates;
  const file = await readFile(path.resolve(process.cwd(), "project-datas", "hospital-directory.json"), "utf8");
  const parsed = JSON.parse(file) as {
    hospitals?: Array<{ area?: unknown; lat?: unknown; lng?: unknown }>;
  };
  const areas = new Map<string, AreaCoordinates>();
  for (const hospital of parsed.hospitals ?? []) {
    if (typeof hospital.area !== "string"
      || typeof hospital.lat !== "number"
      || typeof hospital.lng !== "number"
      || areas.has(hospital.area)) continue;
    areas.set(hospital.area, { lat: hospital.lat, lng: hospital.lng });
  }
  areaCoordinates = areas;
  return areas;
}

export async function getCoimbatoreAreaCoordinates(area: string): Promise<AreaCoordinates> {
  const coordinates = (await loadAreaCoordinates()).get(area);
  if (!coordinates) throw new HttpError(400, `Choose a listed Coimbatore area.`);
  return coordinates;
}
