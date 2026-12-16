import React, { useMemo, useState } from 'react';
import { Ban, Eye, EyeOff, Pencil } from 'lucide-react';
import { Badge, type BadgeVariant } from '../common/Badge';
import { Button } from '../common/Button';
import { useData } from '../../context/DataContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { EditShareRequestModal } from './EditShareRequestModal';
import { VoidShareRequestModal } from './VoidShareRequestModal';
import type { ShareRequest } from '../../types';
import { cn } from '../../utils/cn';

const PAGE_SIZE = 8;

const statusVariant: Record<ShareRequest['status'], BadgeVariant> = {
  pending: 'amber',
  approved: 'emerald',
  rejected: 'rose',
  cancelled: 'zinc',
};

/** Treasurer-only list of every share request, with corrections. */
export const ShareRequestHistory: React.FC = () => {
  const { shareRequests = [], voidedShareRequests = [], settings } = useData();
  const currency = settings?.currencySymbol || '₱';

  const [showVoided, setShowVoided] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<ShareRequest | null>(null);
  const [voiding, setVoiding] = useState<ShareRequest | null>(null);

  const rows = useMemo(
    () =>
      [...shareRequests, ...(showVoided ? voidedShareRequests : [])].sort((a, b) =>
        b.requestedDate.localeCompare(a.requestedDate)
      ),
    [shareRequests, voidedShareRequests, showVoided]
  );
  const visibleRows = showAll ? rows : rows.slice(0, PAGE_SIZE);

  if (shareRequests.length === 0 && voidedShareRequests.length === 0) return null;

  return (
    <section
      aria-labelledby="share-history-heading"
      className="space-y-3"
      data-testid="share-request-history"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="share-history-heading"
            className="text-base font-semibold text-zinc-900 dark:text-zinc-100"
          >
            Share request history
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Correct a reference, or void a request together with its ledger entry.
          </p>
        </div>
        {voidedShareRequests.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowVoided((value) => !value)}
            aria-pressed={showVoided}
            data-testid="toggle-voided-share-requests"
            icon={
              showVoided ? (
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              )
            }
          >
            {showVoided ? 'Hide' : 'Show'} voided ({voidedShareRequests.length})
          </Button>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-4 py-6 text-sm text-zinc-500 dark:text-zinc-400">
          Every share request has been voided.
        </p>
      ) : (
        <ul className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-zinc-200/75 dark:divide-zinc-800">
          {visibleRows.map((request) => (
            <li
              key={request.id}
              data-testid={`share-request-row-${request.id}`}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'text-sm font-medium text-zinc-900 dark:text-zinc-100',
                      request.voided && 'line-through text-zinc-500 dark:text-zinc-400'
                    )}
                  >
                    {request.memberName}
                  </span>
                  <Badge variant={request.voided ? 'zinc' : statusVariant[request.status]} size="sm">
                    {request.voided ? 'voided' : request.status}
                  </Badge>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 break-words">
                  {request.sharesCount} {request.requestType || 'paid'}{' '}
                  {request.sharesCount === 1 ? 'share' : 'shares'} ·{' '}
                  {formatDate(request.requestedDate)}
                  {request.referenceNo && (
                    <>
                      {' '}
                      · <span className="font-mono">{request.referenceNo}</span>
                    </>
                  )}
                </p>
                {request.voided ? (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words">
                    Voided by {request.voidedBy || 'Treasurer'}
                    {request.voidedAt ? ` on ${formatDate(request.voidedAt)}` : ''}:{' '}
                    {request.voidReason}
                  </p>
                ) : (
                  request.editedAt && (
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 break-words">
                      Edited by {request.editedBy || 'Treasurer'} on {formatDate(request.editedAt)}:{' '}
                      {request.editReason}
                    </p>
                  )
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <span
                  className={cn(
                    'font-mono text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100',
                    request.voided && 'line-through text-zinc-400 dark:text-zinc-500'
                  )}
                >
                  {formatCurrency(request.amount, currency)}
                </span>
                {!request.voided && (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditing(request)}
                      aria-label={`Edit share request of ${request.memberName}`}
                      icon={<Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
                    >
                      Edit
                    </Button>
                    {(request.status === 'pending' || request.status === 'approved') && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setVoiding(request)}
                        aria-label={`Void share request of ${request.memberName}`}
                        icon={<Ban className="w-3.5 h-3.5" aria-hidden="true" />}
                      >
                        Void
                      </Button>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {rows.length > PAGE_SIZE && (
        <Button variant="ghost" size="sm" onClick={() => setShowAll((value) => !value)}>
          {showAll ? 'Show fewer' : `Show all ${rows.length} requests`}
        </Button>
      )}

      <EditShareRequestModal request={editing} onClose={() => setEditing(null)} />
      <VoidShareRequestModal request={voiding} onClose={() => setVoiding(null)} />
    </section>
  );
};

export default ShareRequestHistory;
