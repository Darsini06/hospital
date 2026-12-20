const STATUS_CLASSES: Record<string, string> = {
  Active: "badge-green",
  Available: "badge-green",
  Attended: "badge-green",
  Paid: "badge-green",
  Completed: "badge-green",
  Approved: "badge-green",
  Processed: "badge-green",
  Present: "badge-green",
  Income: "badge-green",
  Scheduled: "badge-blue",
  Issued: "badge-blue",
  "Checked-In": "badge-blue",
  "Vitals-Recorded": "badge-blue",
  "In-Consultation": "badge-purple",
  "Partially-Paid": "badge-amber",
  Occupied: "badge-amber",
  Admitted: "badge-amber",
  Pending: "badge-amber",
  Waiting: "badge-amber",
  Discharged: "badge-gray",
  Inactive: "badge-gray",
  Draft: "badge-gray",
  Cancelled: "badge-red",
  Missed: "badge-red",
  Maintenance: "badge-red",
  Refunded: "badge-red",
  Rejected: "badge-red",
  Expense: "badge-red",
  Absent: "badge-red"
};

export function StatusBadge({ status, tone }: { status: string; tone?: string }) {
  const cls = tone || STATUS_CLASSES[status] || "badge-primary";
  return <span className={`badge ${cls}`}>{status}</span>;
}
