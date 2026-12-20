import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { backendRequest } from "@/lib/backend";
import { toast } from "sonner";

function isToday(value: string): boolean {
  const date = new Date(value);
  const now = new Date();
  return date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
}

type Request = {
  id: string;
  hospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  status: string;
  createdAt: string;
  fulfilledByCollegeName?: string;
  fulfilledStudents?: Array<{ id: string; name: string }>;
};

export default function CollegeOlderHistory() {
  const [requests, setRequests] = useState<Request[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    void backendRequest<Request[]>("/api/college-blood-requests")
      .then(records => setRequests(records.filter(record => record.status === "fulfilled" || !isToday(record.createdAt))))
      .catch(error => {
        toast.error(error instanceof Error ? error.message : "Could not load older request history.");
      });
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="text-3xl font-bold">Older History</h1>
        <p className="text-muted-foreground">Past and fulfilled hospital requests, including the students who donated.</p>
      </header>
      {requests.length === 0 ? (
        <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">No older requests.</p>
      ) : requests.map(request => {
        const open = openId === request.id;
        return (
          <article key={request.id} className="overflow-hidden rounded-xl border bg-card">
            <button type="button" className="flex w-full items-center justify-between p-5 text-left" onClick={() => setOpenId(open ? null : request.id)}>
              <div>
                <p className="font-bold">{request.hospitalName} · {request.bloodGroup}</p>
                <p className="text-sm text-muted-foreground">{new Date(request.createdAt).toLocaleString()}</p>
              </div>
              <ChevronDown className={`h-5 w-5 transition ${open ? "rotate-180" : ""}`} />
            </button>
            {open && (
              <div className="space-y-2 border-t p-5 text-sm">
                <p><span className="font-semibold">Units:</span> {request.unitsNeeded}</p>
                <p><span className="font-semibold">Fulfilled by:</span> {request.fulfilledByCollegeName ?? "Another college / hospital"}</p>
                <p><span className="font-semibold">Status:</span> {request.status === "fulfilled" ? "Fulfilled" : request.status}</p>
                {!!request.fulfilledStudents?.length && (
                  <div>
                    <p className="font-semibold">Students who donated:</p>
                    <ul className="mt-1 list-inside list-disc space-y-1">
                      {request.fulfilledStudents.map(student => (
                        <li key={student.id}>{student.name} <span className="font-mono text-muted-foreground">({student.id})</span></li>
                      ))}
                    </ul>
                  </div>
                )}
                {request.status === "fulfilled" && !request.fulfilledStudents?.length && (
                  <p className="text-muted-foreground">Student details are unavailable for this request.</p>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
