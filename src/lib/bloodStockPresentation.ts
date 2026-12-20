export function getBloodStockPresentation(units: number) {
  if (units < 3) {
    return { status: "Critical", colorClass: "border-emergency/40 bg-emergency/10 text-emergency" };
  }
  if (units < 5) {
    return { status: "Low", colorClass: "border-warning/40 bg-warning/10 text-warning" };
  }
  return { status: "Available", colorClass: "border-success/40 bg-success/10 text-success" };
}
