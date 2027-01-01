import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { JobStatus } from '../../shared/types.ts';

interface StatusTextProps {
  status: JobStatus;
  className?: string;
}

export function StatusText({ status, className = '' }: StatusTextProps) {
  switch (status) {
    case 'completed':
      return (
        <span className={`inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap ${className}`}>
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Completed
        </span>
      );
    case 'processing':
      return (
        <span className={`inline-flex items-center gap-1.5 text-xs font-medium text-[#E8A317] whitespace-nowrap ${className}`}>
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
          Processing
        </span>
      );
    case 'queued':
      return (
        <span className={`inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 whitespace-nowrap ${className}`}>
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Queued
        </span>
      );
    case 'failed':
      return (
        <span className={`inline-flex items-center gap-1.5 text-xs font-medium text-red-400 whitespace-nowrap ${className}`}>
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Failed
        </span>
      );
  }
}
