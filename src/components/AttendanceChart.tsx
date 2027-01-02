import type { BoardingRecord, Bus, BusTrip, Route, Student } from '../types';

interface AttendanceChartProps {
  buses: Bus[];
  routes: Route[];
  students: Student[];
  trips: BusTrip[];
  boardingRecords: BoardingRecord[];
}

export function AttendanceChart({
  buses,
  routes,
  students,
  trips,
  boardingRecords,
}: AttendanceChartProps) {
  const busStats = buses.map((bus) => {
    const assigned = students.filter((s) => s.assignedBusId === bus.id);
    const activeOrLatestTrip = trips.find((t) => t.busId === bus.id && t.status === 'in_progress') || trips.find((t) => t.busId === bus.id);
    const verifiedIds = new Set(
      boardingRecords
        .filter((r) => (!activeOrLatestTrip || r.tripId === activeOrLatestTrip.id) && r.busId === bus.id && r.verificationStatus === 'VERIFIED')
        .map((r) => r.studentId)
    );
    const verified = assigned.filter((s) => verifiedIds.has(s.id)).length;
    const total = assigned.length;
    const pct = total > 0 ? Math.round((verified / total) * 100) : 0;
    const route = routes.find((r) => r.id === bus.routeId);
    return {
      busNumber: bus.busNumber,
      routeCode: route?.code || 'N/A',
      verified,
      notVerified: Math.max(0, total - verified),
      total,
      pct,
    };
  });

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold font-display">Bus-Wise Boarding Verification</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Counts reflect genuine hardware RFID scans recorded for active or latest trips.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-emerald-600 inline-block rounded-xs" /> Verified
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-slate-300 dark:bg-slate-700 inline-block rounded-xs" /> Not Yet Verified
          </span>
        </div>
      </div>

      {busStats.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400 py-4">No buses configured yet.</p>
      ) : (
        <div className="space-y-3.5">
          {busStats.map((stat) => (
            <div key={stat.busNumber} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {stat.busNumber} <span className="text-slate-500 dark:text-slate-400">· {stat.routeCode}</span>
                </span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {stat.verified}/{stat.total} verified ({stat.pct}%)
                </span>
              </div>
              <div className="h-3 w-full bg-slate-200 dark:bg-slate-800 rounded-md overflow-hidden flex">
                <div
                  className="bg-emerald-600 h-full transition-all duration-300"
                  style={{ width: `${stat.pct}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
