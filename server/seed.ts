import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { pool } from "./db.js";

const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"] as const;

const donorSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  college: z.string(),
  blood_group: z.enum(bloodGroups),
  sex: z.enum(["male", "female"]),
  last_donation_date: z.string(),
  consent: z.boolean(),
  verified: z.literal(true),
  avatar: z.string(),
});

const hospitalSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  zone: z.enum(["Central", "East", "West", "South"]),
  area: z.string(),
  address: z.string(),
  lat: z.number(),
  lng: z.number(),
  units: z.array(z.number().int().nonnegative()).length(bloodGroups.length).optional(),
});

const collegeSchema = z.object({
  name: z.string().min(1),
  lat: z.number(),
  lng: z.number(),
});

const seedDirectory = path.resolve(process.cwd(), "project-datas");

async function readJson(filePath: string): Promise<unknown> {
  return JSON.parse(await readFile(filePath, "utf8")) as unknown;
}

async function loadDonors() {
  const studentsDirectory = path.join(seedDirectory, "students");
  const entries = await readdir(studentsDirectory, { withFileTypes: true });
  const folders = entries.filter(entry => entry.isDirectory() && entry.name.startsWith("demo-college-"));
  const donorSets = await Promise.all(folders.map(async folder => {
    const value = await readJson(path.join(studentsDirectory, folder.name, "donors.json"));
    return z.array(donorSchema).parse(value);
  }));
  const donors = donorSets.flat();
  if (new Set(donors.map(donor => donor.id)).size !== donors.length) {
    throw new Error("Demo donor seed IDs must be unique.");
  }
  return donors;
}

export async function seedDatabase(): Promise<void> {
  const directoryData = z.object({ hospitals: z.array(hospitalSchema) })
    .parse(await readJson(path.join(seedDirectory, "hospital-directory.json")));
  const colleges = z.array(collegeSchema)
    .parse(await readJson(path.join(seedDirectory, "students", "colleges.json")));
  const sampleData = z.object({
    auditLogs: z.array(z.record(z.string(), z.unknown())),
    responses: z.array(z.record(z.string(), z.unknown())),
    emergencies: z.array(z.record(z.string(), z.unknown())),
    transferRequests: z.array(z.record(z.string(), z.unknown())),
  }).parse(await readJson(path.join(seedDirectory, "sample-data.json")));
  const donors = await loadDonors();
  const patientDonors = directoryData.hospitals.flatMap(hospital =>
    Array.from({ length: 200 }, (_, index) => {
      const bloodCycle = ["O+", "A+", "B+", "O-", "AB+", "A-", "B-", "AB-"];
      const bloodGroup = bloodCycle[(index + directoryData.hospitals.findIndex(item => item.id === hospital.id)) % bloodCycle.length];
      const suffix = String(index + 1).padStart(3, "0");
      return {
        id: `PAT-${hospital.id.toUpperCase()}-${suffix}`,
        name: `Sample Patient Donor ${suffix}`,
        college: "Patient Donor",
        blood_group: bloodGroup,
        sex: index % 2 === 0 ? "male" : "female",
        last_donation_date: index % 5 === 0 ? "2026-01-01" : "",
        consent: true,
        verified: true,
        avatar: `P${suffix}`,
        hospital_id: hospital.id,
        registration_type: "hospital",
        area: hospital.area,
      };
    }),
  );

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (const college of colleges) {
      await client.query(
        `INSERT INTO colleges (name, lat, lng) VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE SET lat = EXCLUDED.lat, lng = EXCLUDED.lng`,
        [college.name, college.lat, college.lng],
      );
    }

    for (const [hospitalIndex, rawHospital] of directoryData.hospitals.entries()) {
      const hospital = hospitalSchema.parse(rawHospital);
      await client.query(
        `INSERT INTO hospitals (id, name, zone, area, address, lat, lng)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, zone = EXCLUDED.zone,
           area = EXCLUDED.area, address = EXCLUDED.address, lat = EXCLUDED.lat,
           lng = EXCLUDED.lng, updated_at = now()`,
        [hospital.id, hospital.name, hospital.zone, hospital.area, hospital.address, hospital.lat, hospital.lng],
      );

      const units = hospital.units ?? bloodGroups.map((_, bloodIndex) => ((hospitalIndex + bloodIndex * 2) % 8) + 1);
      for (const [bloodIndex, bloodGroup] of bloodGroups.entries()) {
        await client.query(
          `INSERT INTO inventory (hospital_id, blood_group, units)
           VALUES ($1, $2, $3) ON CONFLICT (hospital_id, blood_group) DO NOTHING`,
          [hospital.id, bloodGroup, units[bloodIndex]],
        );
      }
    }

    const donorCount = await client.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM app_records WHERE collection = 'donors'",
    );
    const hasInitializedRoster = Number(donorCount.rows[0]?.count ?? 0) > 0;
    const initialRecords = [
      ...donors.map(record => ({ collection: "donors", record })),
      ...patientDonors.map(record => ({ collection: "donors", record })),
      ...(!hasInitializedRoster
        ? [
            ...sampleData.auditLogs.map(record => ({ collection: "auditLogs", record })),
            ...sampleData.responses.map(record => ({ collection: "responses", record })),
            ...sampleData.emergencies.map(record => ({ collection: "emergencies", record })),
            ...sampleData.transferRequests.map(record => ({ collection: "transferRequests", record })),
          ]
        : []),
    ];

    for (const { collection, record } of initialRecords) {
      if (typeof record.id !== "string" || record.id.length === 0) {
        throw new Error(`Seeded ${collection} record is missing its ID.`);
      }
      await client.query(
        `INSERT INTO app_records (collection, id, record)
         VALUES ($1, $2, $3::jsonb) ON CONFLICT (collection, id) DO NOTHING`,
        [collection, record.id, JSON.stringify(record)],
      );
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw new Error("Database seed failed.", { cause: error });
  } finally {
    client.release();
  }
}
