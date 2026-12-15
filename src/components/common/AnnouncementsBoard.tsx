import React, { useState } from 'react';
import {
  Megaphone,
  AlertCircle,
  CreditCard,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import type { AnnouncementCategory } from '../../types';
import { formatDate } from '../../utils/formatters';
import { Button } from './Button';
import { Badge } from './Badge';
import { cn } from '../../utils/cn';

export interface AnnouncementsBoardProps {
  mode: 'treasurer' | 'member';
  className?: string;
}

const CATEGORY_META: Record<
  AnnouncementCategory,
  {
    label: string;
    badgeVariant: 'zinc' | 'emerald' | 'amber';
    iconBg: string;
    Icon: React.ComponentType<{ className?: string }>;
  }
> = {
  info: {
    label: 'General',
    badgeVariant: 'zinc',
    iconBg: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
    Icon: Megaphone,
  },
  payment: {
    label: 'Payment Info',
    badgeVariant: 'emerald',
    iconBg: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400',
    Icon: CreditCard,
  },
  important: {
    label: 'Important',
    badgeVariant: 'amber',
    iconBg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400',
    Icon: AlertCircle,
  },
};

export const AnnouncementsBoard: React.FC<AnnouncementsBoardProps> = ({
  mode,
  className,
}) => {
  const { announcements = [], createAnnouncement, deleteAnnouncement } = useData();
  const { showToast } = useToast();

  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<AnnouncementCategory>('payment');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const activeAnnouncements = announcements.filter((a) => a.isActive !== false);

  // Members only see the board when there is an active notice
  if (mode === 'member' && activeAnnouncements.length === 0) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!title.trim() || !message.trim()) {
      setFormError('Please enter both a notice title and message.');
      return;
    }
    if (!createAnnouncement) {
      setFormError('Notice board posting is currently unavailable.');
      return;
    }

    setIsSubmitting(true);
    try {
      await createAnnouncement({
        title: title.trim(),
        message: message.trim(),
        category,
      });
      showToast('Announcement posted to all members.', 'success');
      setTitle('');
      setMessage('');
      setCategory('payment');
      setIsComposerOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to post announcement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!deleteAnnouncement) return;
    setDeletingId(id);
    try {
      await deleteAnnouncement(id);
      showToast('Announcement removed.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Failed to remove announcement.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      data-testid="announcements-board"
      aria-label="Cooperative notice board"
      className={cn(
        'rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden',
        className
      )}
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Megaphone className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                Cooperative Notice Board
              </h2>
              {activeAnnouncements.length > 0 && (
                <Badge variant="emerald" size="sm">
                  {activeAnnouncements.length}
                </Badge>
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {mode === 'treasurer'
                ? 'Share GCash payment details, cutoff dates, and cooperative updates'
                : 'Official updates and payment details from the Treasurer'}
            </p>
          </div>
        </div>

        {mode === 'treasurer' && (
          <Button
            variant={isComposerOpen ? 'ghost' : 'outline'}
            size="sm"
            className="rounded-xl shrink-0"
            onClick={() => {
              setFormError(null);
              setIsComposerOpen((prev) => !prev);
            }}
            icon={
              isComposerOpen ? (
                <X className="w-3.5 h-3.5" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )
            }
            data-testid="open-announcement-form-btn"
          >
            {isComposerOpen ? 'Close' : 'Post Notice'}
          </Button>
        )}
      </div>

      {/* Inline Treasurer Composer */}
      {mode === 'treasurer' && isComposerOpen && (
        <form
          onSubmit={handleSubmit}
          data-testid="announcement-form"
          className="p-4 sm:px-5 bg-zinc-50/70 dark:bg-zinc-850/60 border-b border-zinc-200/80 dark:border-zinc-800 space-y-3"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {(['payment', 'important', 'info'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                data-testid={`announcement-cat-${cat}`}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer',
                  category === cat
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                    : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-300'
                )}
              >
                {CATEGORY_META[cat].label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Notice title (e.g., Official GCash Payment Account)"
              maxLength={120}
              data-testid="announcement-title-input"
              className="w-full min-h-[42px] px-3.5 py-2 text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write details for members (e.g., Send share & loan payments to GCash 09XX-XXX-XXXX and include your reference number)."
              maxLength={600}
              data-testid="announcement-message-input"
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 resize-y"
            />
          </div>

          {formError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsComposerOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="rounded-xl"
              isLoading={isSubmitting}
              data-testid="submit-announcement-btn"
            >
              Publish to Members
            </Button>
          </div>
        </form>
      )}

      {/* Active Notices List */}
      {activeAnnouncements.length === 0 ? (
        <div className="px-4 sm:px-5 py-4 text-xs text-zinc-500 dark:text-zinc-400">
          No active notices yet. Post GCash payment instructions, share enrollment deadlines, or year-end dividend dates so every member sees them on login.
        </div>
      ) : (
        <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
          {activeAnnouncements.slice(0, 5).map((item) => {
            const meta = CATEGORY_META[item.category] ?? CATEGORY_META.info;
            const Icon = meta.Icon;
            const dateStr = item.createdAt ? item.createdAt.split('T')[0] : '';

            return (
              <div
                key={item.id}
                data-testid={`announcement-item-${item.id}`}
                className="px-4 sm:px-5 py-3.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={cn(
                      'w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5',
                      meta.iconBg
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                        {item.title}
                      </h3>
                      <Badge variant={meta.badgeVariant} size="sm">
                        {meta.label}
                      </Badge>
                    </div>
                    <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 whitespace-pre-line leading-relaxed">
                      {item.message}
                    </p>
                    <div className="text-[11px] text-zinc-400 dark:text-zinc-500">
                      Posted by {item.createdBy}
                      {dateStr ? ` · ${formatDate(dateStr)}` : ''}
                    </div>
                  </div>
                </div>

                {mode === 'treasurer' && (
                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    disabled={deletingId === item.id}
                    aria-label={`Delete announcement ${item.title}`}
                    title="Remove notice"
                    data-testid={`delete-announcement-${item.id}`}
                    className="p-2 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
