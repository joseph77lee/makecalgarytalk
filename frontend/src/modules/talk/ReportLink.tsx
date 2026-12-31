import { ReportButton, type SendReport } from '../common';
import { REPORT_REASONS, type ReportReason } from './talk';

/** "Report" on a comment or a guestbook entry (requirement v2.7 §12.1). */
export function ReportLink({ reported, onReport }: { reported: boolean; onReport: SendReport<ReportReason> }) {
  return (
    <div className="mt-1.5">
      <ReportButton small reasons={REPORT_REASONS} reported={reported} onReport={onReport} />
    </div>
  );
}
