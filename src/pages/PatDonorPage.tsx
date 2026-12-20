export default function PatDonorPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-6">
      <header>
        <h1 className="text-3xl font-bold">Patient Donor Alert</h1>
        <p className="text-muted-foreground">Patient donors receive hospital WhatsApp alerts only. There is no login or patient data in this flow.</p>
      </header>
      <section className="rounded-xl border border-border bg-card p-6">
        <p className="font-bold">SAMPLE DATA · WHATSAPP SIMULATED</p>
        <p className="mt-3 text-sm">Hospital name, area, blood group, hospital phone and an opt-out instruction are shown. Patient details are never included.</p>
      </section>
    </main>
  );
}
