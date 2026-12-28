import type { Closure } from '../shared/types.ts';
import { pacificOffsetSeconds } from '../shared/time.ts';
import { CloseButton } from './VehicleCard.tsx';

function dateText(epoch: number): string {
  // A second earlier, so a day that ends at midnight keeps its own date.
  const at = epoch - 1;
  return new Date((at + pacificOffsetSeconds(at)) * 1000)
    .toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
}

export function ClosureCard({ closure, onClose }: { closure: Closure; onClose: () => void }) {
  return (
    <section className="vehicle-card" aria-label="Road closure">
      <header>
        <span className={`sign ${closure.kind}`} aria-hidden="true" />
        <h1>{closure.title}</h1>
        <CloseButton onClose={onClose} />
      </header>
      <p>
        <strong className={closure.kind === 'closed' ? 'late' : undefined}>{closure.status}</strong>
        {closure.until && ` until ${dateText(closure.until)} (expected)`}
      </p>
      {closure.detail && <p className="detail">{closure.detail}</p>}
      <p className="small">Source: {closure.source}</p>
    </section>
  );
}
