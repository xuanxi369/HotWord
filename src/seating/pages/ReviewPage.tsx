import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Loader2 } from 'lucide-react';
import type { RosterWorkspace } from '../hooks/useRosterWorkspace';
import { ZoneOverview } from '../components/ZoneOverview';
import { ReviewIssues } from '../components/ReviewIssues';
import { RosterTable } from '../components/RosterTable';
import { UnassignedPanel } from '../components/UnassignedPanel';
import { IgnoredPanel } from '../components/IgnoredPanel';
import { SourcePreview } from '../components/SourcePreview';
import { SeatRuleDialog } from '../components/SeatRuleDialog';

export function ReviewPage({ work, onMapping }: { work: RosterWorkspace; onMapping: () => void }) {
  const [filter, setFilter] = useState<string | null>(null);
  const [seatingZoneId, setSeatingZoneId] = useState<string | null>(null);
  const { plan, image, demo } = work.workspace;
  const {
    review,
    calculated,
    ignoredCells,
    activeSheets,
    acknowledged,
    setAcknowledged,
    canExport,
    exporting,
    exported,
    exportExcel,
  } = work;
  useEffect(() => setFilter(null), [plan?.zones]);
  if (work.manualPlanNeedsConfirmation)
    return (
      <>
        <div className="notice-box">
          请检查原表范围和表格布局，然后点击「应用分区」。
          <button className="text-btn" onClick={onMapping}>
            确认分区
          </button>
        </div>
        <SourcePreview sheets={activeSheets} />
      </>
    );
  if (!review || !plan)
    return (
      <div className="error-box">
        {calculated.error || '请先上传表格并设置分区。'}
        <button className="text-btn" onClick={onMapping}>
          修改分区
        </button>
      </div>
    );
  const seatingZone = review.zones.find((zone) => zone.id === seatingZoneId);
  const staleZoneNames = review.zones.filter((zone) => work.seatingStatus.staleZones.has(zone.id))
    .map((zone) => zone.label);
  return (
    <>
      <ZoneOverview
        review={review}
        image={image}
        demo={demo}
        filter={filter}
        setFilter={setFilter}
        onMapping={onMapping}
      />
      <ReviewIssues review={review} plan={plan} demo={demo} />
      <UnassignedPanel review={review} onAssign={work.assign} onIgnore={work.exclude} />
      <RosterTable
        review={review}
        filter={filter}
        setFilter={setFilter}
        editPerson={work.editPerson}
        exclude={work.exclude}
        seating={work.seatingStatus}
        onArrange={setSeatingZoneId}
      />
      {seatingZone && (
        <SeatRuleDialog
          key={seatingZone.id}
          zone={seatingZone}
          people={review.people.filter((person) => person.zoneId === seatingZone.id)}
          initial={Object.hasOwn(work.workspace.seating, seatingZone.id)
            ? work.workspace.seating[seatingZone.id].options : undefined}
          onClose={() => setSeatingZoneId(null)}
          onApply={(options) => {
            if (work.applySeating(seatingZone.id, options)) setSeatingZoneId(null);
          }}
        />
      )}
      <IgnoredPanel cells={ignoredCells} plan={plan} onRestore={work.restore} />
      <SourcePreview sheets={activeSheets} people={review.people} />
      <section className={'export-panel ' + (exported ? 'exported' : '')}>
        <label className="acknowledgement">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(event) => setAcknowledged(event.target.checked)}
          />
          <span>
            <strong>我已核对分区、名单与人数</strong>
            <small>包括重名、姓名备注、缺失信息，以及人数多于或少于座位容量的情况。</small>
            {!!staleZoneNames.length && <small className="roster-seating-warning">
              {staleZoneNames.join('、')} 的人员已变动，重新排座后才会导出这些分区的座位。
            </small>}
          </span>
        </label>
        <button
          className="primary-btn export-btn"
          disabled={!canExport}
          onClick={exportExcel}
        >
          {exporting ? (
            <Loader2 className="spin" size={18} />
          ) : exported ? (
            <CheckCircle2 size={18} />
          ) : (
            <Download size={18} />
          )}
          导出人员库 .xlsx
        </button>
      </section>
    </>
  );
}
