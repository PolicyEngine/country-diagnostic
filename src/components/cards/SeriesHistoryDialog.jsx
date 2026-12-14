import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@policyengine/ui-kit/primitives";
import SeriesCard from "./SeriesCard";

/**
 * A measure's history in a dialog (PLAN.md section 5: Enter or a click on
 * a heat-map row; section 3: a dial's History link): its chart card, with
 * the range, table view, downloads and "About this chart". Escape, the
 * close button or a click outside closes it and returns focus to where it
 * was opened.
 *
 * @param {Object} props
 * @param {string} props.seriesId - The series file's id
 * @param {string} props.title - The measure's name
 * @param {() => void} props.onClose
 */
export default function SeriesHistoryDialog({ seriesId, title, onClose }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="series-history-dialog">
        <DialogHeader>
          <DialogTitle>{title}: history</DialogTitle>
          <DialogDescription>Every published value, with the 2016-19 baseline years shaded.</DialogDescription>
        </DialogHeader>
        <div className="series-history-body">
          <SeriesCard card={{ id: `history-${seriesId}`, title, series: [seriesId], name: title, line: `${title} over time.` }} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
